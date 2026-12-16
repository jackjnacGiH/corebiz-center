import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import ts from 'typescript';
import { conversationCursorFilter, inboxSearchPattern } from '../frontend/src/lib/chat-inbox-pagination.ts';
import { elements, mountComponent, settle, text } from './helpers/component-harness.mjs';

const migrationSql = readFileSync(
  new URL('../supabase/migrations/20261216163000_per_admin_chat_unread.sql', import.meta.url),
  'utf8',
);
const apiSource = readFileSync(new URL('../frontend/src/lib/api.ts', import.meta.url), 'utf8');

const ADMIN_1 = '00000000-0000-4000-8000-000000000001';
const ADMIN_2 = '00000000-0000-4000-8000-000000000002';
const STAFF_3 = '00000000-0000-4000-8000-000000000003';
const CUSTOMER_USER = '00000000-0000-4000-8000-000000000004';
const INACTIVE_STAFF = '00000000-0000-4000-8000-000000000005';

const CONV_1 = '10000000-0000-4000-8000-000000000001';
const CONV_2 = '10000000-0000-4000-8000-000000000002';
const CONV_3 = '10000000-0000-4000-8000-000000000003';

async function setupDb() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;

    CREATE TABLE auth.users (
      id uuid PRIMARY KEY
    );

    CREATE FUNCTION auth.uid() RETURNS uuid
    LANGUAGE sql STABLE
    AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;

    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

    CREATE TABLE public.profiles (
      id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
      role text NOT NULL,
      is_active boolean NOT NULL DEFAULT true,
      full_name text
    );
    GRANT SELECT ON public.profiles TO authenticated;

    CREATE TABLE public.chat_conversations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      channel text NOT NULL DEFAULT 'line',
      external_id text NOT NULL,
      display_name text NOT NULL DEFAULT 'Customer',
      status text NOT NULL DEFAULT 'open',
      unread_count int NOT NULL DEFAULT 0,
      last_message_at timestamptz,
      last_message_preview text,
      last_customer_message_at timestamptz,
      bot_enabled boolean NOT NULL DEFAULT true,
      bot_paused_at timestamptz,
      bot_pause_reason text,
      bot_auto_resume_at timestamptz
    );

    CREATE TABLE public.chat_messages (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      conversation_id uuid NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
      sender_type text NOT NULL,
      sender_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
      content text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now()
    );

    INSERT INTO auth.users (id) VALUES
      ('${ADMIN_1}'),
      ('${ADMIN_2}'),
      ('${CUSTOMER_USER}'),
      ('${INACTIVE_STAFF}');

    INSERT INTO public.profiles (id, role, is_active, full_name) VALUES
      ('${ADMIN_1}', 'owner', true, 'Admin 1'),
      ('${ADMIN_2}', 'admin', true, 'Admin 2'),
      ('${CUSTOMER_USER}', 'customer', true, 'Customer User'),
      ('${INACTIVE_STAFF}', 'staff', false, 'Inactive Staff');

    -- Seed one already-unread room and one already-read room before migration backfill
    INSERT INTO public.chat_conversations (id, external_id, display_name, status, unread_count, last_customer_message_at, last_message_at)
    VALUES
      ('${CONV_1}', 'line-1', 'Unread Before Migration', 'open', 2, '2026-12-16T08:00:00Z', '2026-12-16T08:00:00Z'),
      ('${CONV_2}', 'line-2', 'Read Room', 'assigned', 0, '2026-12-16T07:00:00Z', '2026-12-16T07:05:00Z');
  `);

  await db.exec(migrationSql);
  await db.exec(`
    CREATE TRIGGER chat_message_inserted_trigger
    AFTER INSERT ON public.chat_messages
    FOR EACH ROW
    EXECUTE FUNCTION public.tg_chat_message_inserted();
  `);
  return db;
}

async function asUser(db, userId, role, fn) {
  await db.exec(`
    RESET ROLE;
    SELECT set_config('request.jwt.claim.sub', '${userId ?? ''}', false);
    SET ROLE ${role};
  `);
  try {
    return await fn();
  } finally {
    await db.exec('RESET ROLE');
  }
}

test('per-admin unread migration backfills, isolates reads/replies, enforces race guard, scales to new staff, and preserves 10m bot auto-resume', async () => {
  const db = await setupDb();
  try {
    // 1) Backfill: CONV_1 (unread_count=2) backfilled only for active staff (ADMIN_1, ADMIN_2)
    const backfilled = (
      await db.query(
        `SELECT conversation_id::text, user_id::text, unread_count
         FROM public.chat_conversation_reads
         ORDER BY conversation_id, user_id`,
      )
    ).rows;
    assert.deepEqual(backfilled, [
      { conversation_id: CONV_1, user_id: ADMIN_1, unread_count: 2 },
      { conversation_id: CONV_1, user_id: ADMIN_2, unread_count: 2 },
    ]);

    // 2) Customer message in CONV_2 increments unread for BOTH active admins
    await db.query(
      `INSERT INTO public.chat_messages (conversation_id, sender_type, content, created_at)
       VALUES ($1, 'customer', 'สนใจสินค้าครับ', '2026-12-16T09:00:00Z')`,
      [CONV_2],
    );

    const a1Initial = await asUser(db, ADMIN_1, 'authenticated', async () =>
      (await db.query(`SELECT public.get_my_chat_unread_counts() AS res`)).rows[0].res,
    );
    const a2Initial = await asUser(db, ADMIN_2, 'authenticated', async () =>
      (await db.query(`SELECT public.get_my_chat_unread_counts() AS res`)).rows[0].res,
    );
    assert.equal(a1Initial.supported, true);
    assert.deepEqual(a1Initial.counts, { [CONV_1]: 2, [CONV_2]: 1 });
    assert.deepEqual(a2Initial.counts, { [CONV_1]: 2, [CONV_2]: 1 });

    // 3) Race guard: stale p_last_seen_customer_at returns false and does not clear ADMIN_1
    const staleRead = await asUser(db, ADMIN_1, 'authenticated', async () =>
      (
        await db.query(
          `SELECT public.mark_conversation_read_for_me($1, $2, 'open') AS ok`,
          [CONV_2, '2026-12-16T08:59:00Z'],
        )
      ).rows[0].ok,
    );
    assert.equal(staleRead, false);

    // Fresh mark_conversation_read_for_me by ADMIN_1 clears ADMIN_1 only and keeps ADMIN_2 unread
    const freshRead = await asUser(db, ADMIN_1, 'authenticated', async () =>
      (
        await db.query(
          `SELECT public.mark_conversation_read_for_me($1, $2, 'open') AS ok`,
          [CONV_2, '2026-12-16T09:00:00Z'],
        )
      ).rows[0].ok,
    );
    assert.equal(freshRead, true);

    const conv2Status = (
      await db.query(`SELECT status FROM public.chat_conversations WHERE id = $1`, [CONV_2])
    ).rows[0].status;
    assert.equal(conv2Status, 'assigned');

    const a1AfterRead = await asUser(db, ADMIN_1, 'authenticated', async () =>
      (await db.query(`SELECT public.get_my_chat_unread_counts($1::uuid[]) AS res`, [[CONV_1, CONV_2]])).rows[0].res,
    );
    const a2AfterA1Read = await asUser(db, ADMIN_2, 'authenticated', async () =>
      (await db.query(`SELECT public.get_my_chat_unread_counts($1::uuid[]) AS res`, [[CONV_1, CONV_2]])).rows[0].res,
    );
    assert.deepEqual(a1AfterRead.counts, { [CONV_1]: 2, [CONV_2]: 0 });
    assert.deepEqual(a2AfterA1Read.counts, { [CONV_1]: 2, [CONV_2]: 1 });

    // 4) Agent reply by ADMIN_1 in CONV_1 clears ADMIN_1 ONLY, keeps ADMIN_2 unread, AND pauses bot for 10m
    await db.query(
      `INSERT INTO public.chat_messages (conversation_id, sender_type, sender_id, content, created_at)
       VALUES ($1, 'agent', $2, 'สวัสดีครับ', '2026-12-16T09:05:00Z')`,
      [CONV_1, ADMIN_1],
    );

    const botPause = (
      await db.query(
        `SELECT bot_enabled, bot_pause_reason, extract(epoch from (bot_auto_resume_at - bot_paused_at))::int AS pause_sec
         FROM public.chat_conversations WHERE id = $1`,
        [CONV_1],
      )
    ).rows[0];
    assert.equal(botPause.bot_enabled, false);
    assert.equal(botPause.bot_pause_reason, 'staff_reply');
    assert.equal(botPause.pause_sec, 600);

    const a1AfterReply = await asUser(db, ADMIN_1, 'authenticated', async () =>
      (await db.query(`SELECT public.get_my_chat_unread_counts() AS res`)).rows[0].res,
    );
    const a2AfterReply = await asUser(db, ADMIN_2, 'authenticated', async () =>
      (await db.query(`SELECT public.get_my_chat_unread_counts() AS res`)).rows[0].res,
    );
    assert.deepEqual(a1AfterReply.counts, {});
    assert.deepEqual(a2AfterReply.counts, { [CONV_1]: 2, [CONV_2]: 1 });

    // 5) Admin 2 opens CONV_1 -> clears CONV_1 for Admin 2 only, CONV_2 stays unread for Admin 2
    const a2ReadConv1 = await asUser(db, ADMIN_2, 'authenticated', async () =>
      (
        await db.query(
          `SELECT public.mark_conversation_read_for_me($1, $2, 'open') AS ok`,
          [CONV_1, '2026-12-16T08:00:00Z'],
        )
      ).rows[0].ok,
    );
    assert.equal(a2ReadConv1, true);
    const a2CountsNow = await asUser(db, ADMIN_2, 'authenticated', async () =>
      (await db.query(`SELECT public.get_my_chat_unread_counts() AS res`)).rows[0].res,
    );
    assert.deepEqual(a2CountsNow.counts, { [CONV_2]: 1 });

    // 6) Newly added active staff (STAFF_3) receives new customer unreads automatically
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${STAFF_3}');
      INSERT INTO public.profiles (id, role, is_active, full_name) VALUES ('${STAFF_3}', 'staff', true, 'Staff 3');
      INSERT INTO public.chat_conversations (id, external_id, display_name, status, unread_count)
      VALUES ('${CONV_3}', 'line-3', 'New Room', 'open', 0);
      INSERT INTO public.chat_messages (conversation_id, sender_type, content, created_at)
      VALUES ('${CONV_3}', 'customer', 'ขอราคาครับ', '2026-12-16T09:10:00Z');
    `);

    const s3Counts = await asUser(db, STAFF_3, 'authenticated', async () =>
      (await db.query(`SELECT public.get_my_chat_unread_counts() AS res`)).rows[0].res,
    );
    assert.deepEqual(s3Counts.counts, { [CONV_3]: 1 });

    // 7) mark_all_conversations_read_for_me clears only caller's unread rows and returns ROW_COUNT
    const a2MarkAll = await asUser(db, ADMIN_2, 'authenticated', async () =>
      (await db.query(`SELECT public.mark_all_conversations_read_for_me() AS cnt`)).rows[0].cnt,
    );
    assert.equal(a2MarkAll, 2); // CONV_2 and CONV_3
    const a2AfterMarkAll = await asUser(db, ADMIN_2, 'authenticated', async () =>
      (await db.query(`SELECT public.get_my_chat_unread_counts() AS res`)).rows[0].res,
    );
    const s3AfterA2MarkAll = await asUser(db, STAFF_3, 'authenticated', async () =>
      (await db.query(`SELECT public.get_my_chat_unread_counts() AS res`)).rows[0].res,
    );
    assert.deepEqual(a2AfterMarkAll.counts, {});
    assert.deepEqual(s3AfterA2MarkAll.counts, { [CONV_3]: 1 });

    // 8) mark_conversation_unread_for_me sets unread >= 1 for caller only and opens status
    await asUser(db, ADMIN_1, 'authenticated', async () => {
      await db.query(`SELECT public.mark_conversation_unread_for_me($1)`, [CONV_1]);
    });
    const a1Reopened = await asUser(db, ADMIN_1, 'authenticated', async () =>
      (await db.query(`SELECT public.get_my_chat_unread_counts() AS res`)).rows[0].res,
    );
    const a2StillRead = await asUser(db, ADMIN_2, 'authenticated', async () =>
      (await db.query(`SELECT public.get_my_chat_unread_counts() AS res`)).rows[0].res,
    );
    const conv1Status = (
      await db.query(`SELECT status FROM public.chat_conversations WHERE id = $1`, [CONV_1])
    ).rows[0].status;
    assert.equal(conv1Status, 'open');
    assert.equal(a1Reopened.counts[CONV_1], 1);
    assert.equal(a2StillRead.counts[CONV_1], undefined);

    // 9) RLS isolation: ADMIN_1 only sees ADMIN_1's rows when querying table directly
    const rlsRows = await asUser(db, ADMIN_1, 'authenticated', async () =>
      (await db.query(`SELECT DISTINCT user_id::text FROM public.chat_conversation_reads`)).rows,
    );
    assert.deepEqual(rlsRows, [{ user_id: ADMIN_1 }]);

    // 10) Non-staff (customer, inactive staff, anon) get permission denied (42501) on all 4 RPCs
    for (const [uid, role] of [
      [CUSTOMER_USER, 'authenticated'],
      [INACTIVE_STAFF, 'authenticated'],
      [null, 'anon'],
    ]) {
      await asUser(db, uid, role, async () => {
        await assert.rejects(db.query(`SELECT public.get_my_chat_unread_counts()`), /permission denied/);
        await assert.rejects(
          db.query(`SELECT public.mark_conversation_read_for_me($1)`, [CONV_1]),
          /permission denied/,
        );
        await assert.rejects(db.query(`SELECT public.mark_all_conversations_read_for_me()`), /permission denied/);
        await assert.rejects(
          db.query(`SELECT public.mark_conversation_unread_for_me($1)`, [CONV_1]),
          /permission denied/,
        );
      });
    }
  } finally {
    await db.close();
  }
});

test('Chat.tsx isolates Admin 2 unread badge from Admin 1 chat_conversations UPDATE and updates on own chat_conversation_reads UPDATE', async () => {
  const listeners = [];
  const realtime = {
    channel(name) {
      return {
        name,
        on(_kind, filter, callback) {
          listeners.push({ filter, callback });
          return this;
        },
        subscribe(cb) {
          cb?.('SUBSCRIBED');
          return this;
        },
      };
    },
    removeChannel: async () => {},
  };

  const roomA = {
    id: CONV_1,
    channel: 'line',
    display_name: 'สโตร์ เคเอส',
    status: 'open',
    unread_count: 1,
    customer_id: null,
    last_customer_message_at: '2026-12-16T09:00:00Z',
    last_message_at: '2026-12-16T09:00:00Z',
    created_at: '2026-12-16T08:00:00Z',
    updated_at: '2026-12-16T09:00:00Z',
    tags: [],
    auto_tags: [],
    metadata: {},
  };

  const h = mountComponent(
    'frontend/src/pages/Chat.tsx',
    {},
    {
      '../lib/supabase': { supabase: realtime },
      '../lib/AuthProvider': {
        useAuth: () => ({
          profile: { id: ADMIN_2, role: 'admin', is_active: true },
          session: { user: { id: ADMIN_2 } },
        }),
      },
      '../lib/api': {
        chatProfileApi: {},
        chatInboxApi: {
          listConversations: async (_filters, onBase) => {
            const page = { conversations: [roomA], hasMore: false, cursor: null };
            onBase?.(page);
            return page;
          },
          listMessages: async () => ({ messages: [], hasMore: false }),
          markRead: async () => true,
          markAllRead: async () => {},
          setStatus: async () => {},
        },
      },
    },
  );

  try {
    await settle();
    h.render();

    // Switch to the "ยังไม่อ่าน" tab (FilterChip with label="Unread" in harness translation)
    const unreadTab = elements(h.tree, (node) => node.props?.label === 'Unread')[0];
    assert.ok(unreadTab, 'expected Unread tab FilterChip');
    unreadTab.props.onClick();
    h.render();
    await settle();
    h.render();

    assert.match(text(h.tree), /สโตร์ เคเอส/);
    assert.match(text(h.tree), /1\s+new/);

    const convListener = listeners.find((l) => l.filter.table === 'chat_conversations')?.callback;
    const readsListenerObj = listeners.find((l) => l.filter.table === 'chat_conversation_reads');
    assert.ok(convListener, 'expected chat_conversations realtime listener');
    assert.ok(readsListenerObj, 'expected chat_conversation_reads realtime listener');
    assert.equal(readsListenerObj.filter.filter, `user_id=eq.${ADMIN_2}`);

    // Admin 1 opens the room -> shared chat_conversations gets status='assigned' & unread_count=0
    convListener({
      eventType: 'UPDATE',
      new: {
        ...roomA,
        status: 'assigned',
        unread_count: 0,
        last_customer_message_at: '2026-12-16T09:00:00Z',
      },
      old: roomA,
    });
    h.render();

    // Admin 2 still sees Room A in "Unread" tab with "1 new" badge!
    assert.match(text(h.tree), /สโตร์ เคเอส/);
    assert.match(text(h.tree), /1\s+new/);

    // Customer sends a new message -> last_customer_message_at strictly advances -> badge increments to "2 new"
    convListener({
      eventType: 'UPDATE',
      new: {
        ...roomA,
        status: 'open',
        unread_count: 1,
        last_customer_message_at: '2026-12-16T09:05:00Z',
        last_message_at: '2026-12-16T09:05:00Z',
      },
      old: roomA,
    });
    h.render();
    assert.match(text(h.tree), /2\s+new/);

    // Now Admin 2 reads the room in another tab -> chat_conversation_reads UPDATE (unread_count=0) clears it
    readsListenerObj.callback({
      eventType: 'UPDATE',
      new: { conversation_id: CONV_1, user_id: ADMIN_2, unread_count: 0 },
      old: { conversation_id: CONV_1, user_id: ADMIN_2, unread_count: 2 },
    });
    h.render();

    assert.doesNotMatch(text(h.tree), /2\s+new/);
    assert.doesNotMatch(text(h.tree), /สโตร์ เคเอส/);
  } finally {
    h.unmount();
  }
});

test('chatInboxApi uses per-admin unread RPCs and falls back only on missing RPC codes', async () => {
  const start = apiSource.indexOf('function isMissingRpcError');
  const end = apiSource.indexOf('// =========================================================================\r\n// Quick-reply templates');
  const endPos = end !== -1 ? end : apiSource.indexOf('// Quick-reply templates');
  const snippet = apiSource.slice(start, endPos);

  const rpcCalls = [];
  const convUpdateCalls = [];
  const inFilters = [];

  let rpcBehavior = async (fn, args) => {
    rpcCalls.push({ fn, args });
    if (fn === 'get_my_chat_unread_counts') {
      return { data: { supported: true, counts: { [CONV_1]: 3 } }, error: null };
    }
    if (fn === 'mark_conversation_read_for_me') {
      return { data: true, error: null };
    }
    return { data: 1, error: null };
  };

  const makeConvQuery = () => {
    const q = {
      select() { return q; },
      order() { return q; },
      limit() { return q; },
      range() { return q; },
      eq() { return q; },
      is() { return q; },
      neq() { return q; },
      or() { return q; },
      in(col, vals) { inFilters.push({ col, vals }); return q; },
      update(payload) { convUpdateCalls.push(payload); return q; },
      maybeSingle() { return Promise.resolve({ data: { id: CONV_1 }, error: null }); },
      then(resolve, reject) {
        return Promise.resolve({
          data: [
            {
              id: CONV_1,
              channel: 'line',
              status: 'assigned',
              unread_count: 0,
              display_name: 'Room 1',
              created_at: '2026-12-16T08:00:00Z',
              last_message_at: '2026-12-16T09:00:00Z',
            },
          ],
          error: null,
        }).then(resolve, reject);
      },
    };
    return q;
  };

  const supabase = {
    rpc: (fn, args) => rpcBehavior(fn, args),
    from: (table) => (table === 'chat_conversations' ? makeConvQuery() : {
      select() { return this; },
      eq() { return this; },
      in() { return this; },
      order() { return this; },
      range() { return Promise.resolve({ data: [], error: null }); },
    }),
  };

  const exports = {};
  const compiled = ts.transpileModule(`export { chatInboxApi };\n${snippet}`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(compiled, {
    exports,
    supabase,
    conversationCursorFilter,
    inboxSearchPattern,
    Date,
  });

  let basePage;
  const page = await exports.chatInboxApi.listConversations({ status: 'open' }, (p) => {
    basePage = p;
  });
  assert.deepEqual(JSON.parse(JSON.stringify(inFilters)), [{ col: 'id', vals: [CONV_1] }]);
  assert.equal(basePage.conversations[0].unread_count, 3);
  assert.equal(page.conversations[0].unread_count, 3);

  const marked = await exports.chatInboxApi.markRead(CONV_1, '2026-12-16T09:00:00Z', 'open');
  assert.equal(marked, true);
  await exports.chatInboxApi.markAllRead();
  await exports.chatInboxApi.setStatus(CONV_1, 'open');
  assert.equal(convUpdateCalls.length, 0);
  assert.deepEqual(
    rpcCalls.map((c) => c.fn),
    [
      'get_my_chat_unread_counts',
      'mark_conversation_read_for_me',
      'mark_all_conversations_read_for_me',
      'mark_conversation_unread_for_me',
    ],
  );

  // Real permission error (42501) must NOT silently fallback
  rpcBehavior = async () => ({ data: null, error: { code: '42501', message: 'permission denied' } });
  await assert.rejects(
    exports.chatInboxApi.markAllRead(),
    (err) => err?.code === '42501' && /permission denied/.test(err?.message ?? ''),
  );

  // Missing RPC (42883) DOES fallback to legacy update
  rpcBehavior = async () => ({ data: null, error: { code: '42883', message: 'function does not exist' } });
  await exports.chatInboxApi.markAllRead();
  assert.equal(convUpdateCalls.length, 1);
});

test('Chat.tsx guards per-admin Realtime unread counts against double-increment races and uncached open-tab misses', () => {
  const chatSource = readFileSync(new URL('../frontend/src/pages/Chat.tsx', import.meta.url), 'utf8');
  assert.match(chatSource, /lastPerAdminReadEventRef\s*=\s*useRef/);
  assert.match(chatSource, /const\s+hasFreshPerAdminRead\s*=\s*Boolean\(\s*recentPerAdminRead\s*&&\s*Date\.now\(\)\s*-\s*recentPerAdminRead\.receivedAt\s*<\s*3_000/);
  assert.match(chatSource, /nextUnreadCount\s*=\s*hasFreshPerAdminRead\s*&&\s*recentPerAdminRead\s*\?\s*recentPerAdminRead\.unreadCount/);
  assert.match(chatSource, /else if \(chatCacheUserId && filters\.status === 'open'\)\s*\{\s*scheduleConversationRefreshRef\.current\(\);/);
});
