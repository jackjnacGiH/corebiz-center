import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import ts from 'typescript';

const migration10mSql = readFileSync(
  new URL('../supabase/migrations/20261216162000_bot_auto_resume_10m_cron.sql', import.meta.url),
  'utf8',
);
const migrationUnreadSql = readFileSync(
  new URL('../supabase/migrations/20261216163000_per_admin_chat_unread.sql', import.meta.url),
  'utf8',
);
const migration5mSql = readFileSync(
  new URL('../supabase/migrations/20261216181500_bot_auto_resume_5m.sql', import.meta.url),
  'utf8',
);

const ADMIN_1 = '00000000-0000-4000-8000-0000000000a1';
const ADMIN_2 = '00000000-0000-4000-8000-0000000000a2';

const botPauseSource = stripTypeScriptTypes(
  readFileSync(new URL('../frontend/src/lib/botPause.ts', import.meta.url), 'utf8'),
);
const {
  STAFF_REPLY_AUTO_RESUME_MS,
  formatBotPauseStatus,
  isBotEffectivelyEnabled,
  nextAutoResumeDelayMs,
} = runInNewContext(
  botPauseSource.replace(/export\s+/g, '') +
    '\n;({ STAFF_REPLY_AUTO_RESUME_MS, formatBotPauseStatus, isBotEffectivelyEnabled, nextAutoResumeDelayMs })',
  { Date, Math, Number },
);

async function createDb({ apply5mMigration = true } = {}) {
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
      conversation_id uuid NOT NULL REFERENCES public.chat_conversations(id),
      sender_type text NOT NULL,
      sender_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
      content text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now()
    );

    INSERT INTO auth.users (id) VALUES ('${ADMIN_1}'), ('${ADMIN_2}');
    INSERT INTO public.profiles (id, role, is_active, full_name) VALUES
      ('${ADMIN_1}', 'owner', true, 'Admin 1'),
      ('${ADMIN_2}', 'admin', true, 'Admin 2');
  `);
  await db.exec(migration10mSql);
  await db.exec(migrationUnreadSql);
  if (apply5mMigration) {
    await db.exec(migration5mSql);
  }
  await db.exec(`
    CREATE TRIGGER chat_message_inserted_trigger
    AFTER INSERT ON public.chat_messages
    FOR EACH ROW
    EXECUTE FUNCTION public.tg_chat_message_inserted();
  `);
  return db;
}

test('staff reply pauses bot for 5 minutes, updates per-admin unread reads, and scheduled sweep resumes only expired staff pauses', async () => {
  const db = await createDb();
  try {
    await db.exec(`
      INSERT INTO public.chat_conversations (id, external_id, bot_enabled, bot_paused_at, bot_pause_reason, bot_auto_resume_at)
      VALUES
        ('00000000-0000-4000-8000-000000000001', 'u1', true, NULL, NULL, NULL),
        ('00000000-0000-4000-8000-000000000002', 'u2', false, now() - interval '6 minutes', 'staff_reply', now() - interval '1 minute'),
        ('00000000-0000-4000-8000-000000000003', 'u3', false, now() - interval '3 minutes', 'staff_reply', now() + interval '2 minutes'),
        ('00000000-0000-4000-8000-000000000004', 'u4', false, now() - interval '2 hours', 'manual', NULL);
    `);

    await db.exec(`
      INSERT INTO public.chat_messages (conversation_id, sender_type, content)
      VALUES ('00000000-0000-4000-8000-000000000001', 'customer', 'สอบถามสินค้าค่ะ');

      INSERT INTO public.chat_messages (conversation_id, sender_type, sender_id, content)
      VALUES ('00000000-0000-4000-8000-000000000001', 'agent', '${ADMIN_1}', 'สวัสดีค่ะ');
    `);

    const triggered = (
      await db.query(
        `SELECT bot_enabled, bot_pause_reason, extract(epoch from (bot_auto_resume_at - bot_paused_at))::int AS pause_sec
         FROM public.chat_conversations WHERE id = '00000000-0000-4000-8000-000000000001'`,
      )
    ).rows[0];
    assert.equal(triggered.bot_enabled, false);
    assert.equal(triggered.bot_pause_reason, 'staff_reply');
    assert.equal(triggered.pause_sec, 300);

    const readRows = (
      await db.query(
        `SELECT user_id, unread_count FROM public.chat_conversation_reads
         WHERE conversation_id = '00000000-0000-4000-8000-000000000001'
         ORDER BY user_id`,
      )
    ).rows;
    assert.deepEqual(readRows, [
      { user_id: ADMIN_1, unread_count: 0 },
      { user_id: ADMIN_2, unread_count: 1 },
    ]);

    const resumedCount = (await db.query(`SELECT public.resume_expired_bot_pauses() AS cnt`)).rows[0].cnt;
    assert.equal(resumedCount, 1);

    const rows = (
      await db.query(`SELECT external_id, bot_enabled, bot_pause_reason, bot_auto_resume_at FROM public.chat_conversations ORDER BY external_id`)
    ).rows;
    const byId = Object.fromEntries(rows.map((r) => [r.external_id, r]));

    assert.equal(byId.u1.bot_enabled, false);
    assert.equal(byId.u1.bot_pause_reason, 'staff_reply');
    assert.equal(byId.u2.bot_enabled, true);
    assert.equal(byId.u2.bot_pause_reason, null);
    assert.equal(byId.u2.bot_auto_resume_at, null);
    assert.equal(byId.u3.bot_enabled, false);
    assert.equal(byId.u3.bot_pause_reason, 'staff_reply');
    assert.notEqual(byId.u3.bot_auto_resume_at, null);
    assert.equal(byId.u4.bot_enabled, false);
    assert.equal(byId.u4.bot_pause_reason, 'manual');
    assert.equal(byId.u4.bot_auto_resume_at, null);

    await db.exec('SET ROLE anon');
    await assert.rejects(db.query('SELECT public.resume_expired_bot_pauses()'), /permission denied/);
    await db.exec('RESET ROLE; SET ROLE authenticated');
    await assert.rejects(db.query('SELECT public.resume_expired_bot_pauses()'), /permission denied/);
    await db.exec('RESET ROLE');
  } finally {
    await db.close();
  }
});

test('5m migration caps active 10m staff_reply pauses to 5m and preserves manual pauses', async () => {
  const db = await createDb({ apply5mMigration: false });
  try {
    await db.exec(`
      INSERT INTO public.chat_conversations (id, external_id, bot_enabled, bot_paused_at, bot_pause_reason, bot_auto_resume_at)
      VALUES
        ('00000000-0000-4000-8000-000000000011', 'cap-expired', false, now() - interval '6 minutes', 'staff_reply', now() + interval '4 minutes'),
        ('00000000-0000-4000-8000-000000000012', 'cap-active', false, now() - interval '1 minute', 'staff_reply', now() + interval '9 minutes'),
        ('00000000-0000-4000-8000-000000000013', 'manual-stay', false, now() - interval '2 hours', 'manual', NULL);
    `);

    await db.exec(migration5mSql);

    const rows = (
      await db.query(
        `SELECT external_id, bot_enabled, bot_pause_reason, bot_auto_resume_at,
                extract(epoch from (bot_auto_resume_at - bot_paused_at))::int AS pause_sec
         FROM public.chat_conversations ORDER BY external_id`,
      )
    ).rows;
    const byId = Object.fromEntries(rows.map((r) => [r.external_id, r]));

    assert.equal(byId['cap-expired'].bot_enabled, true);
    assert.equal(byId['cap-expired'].bot_pause_reason, null);
    assert.equal(byId['cap-expired'].bot_auto_resume_at, null);

    assert.equal(byId['cap-active'].bot_enabled, false);
    assert.equal(byId['cap-active'].bot_pause_reason, 'staff_reply');
    assert.equal(byId['cap-active'].pause_sec, 300);

    assert.equal(byId['manual-stay'].bot_enabled, false);
    assert.equal(byId['manual-stay'].bot_pause_reason, 'manual');
    assert.equal(byId['manual-stay'].bot_auto_resume_at, null);
  } finally {
    await db.close();
  }
});

test('botPause helpers handle expired staff pauses, active timers, and manual pauses cleanly', () => {
  assert.equal(STAFF_REPLY_AUTO_RESUME_MS, 5 * 60 * 1000);
  const now = Date.parse('2026-12-16T09:15:00.000Z');

  assert.equal(isBotEffectivelyEnabled({ bot_enabled: true }, now), true);
  assert.equal(isBotEffectivelyEnabled({ bot_enabled: false, bot_pause_reason: 'manual', bot_auto_resume_at: null }, now), false);
  assert.equal(isBotEffectivelyEnabled({ bot_enabled: false, bot_pause_reason: 'staff_reply', bot_auto_resume_at: '2026-12-16T09:10:00.000Z' }, now), true);
  assert.equal(isBotEffectivelyEnabled({ bot_enabled: false, bot_pause_reason: 'staff_reply', bot_auto_resume_at: '2026-12-16T09:20:00.000Z' }, now), false);

  assert.equal(
    formatBotPauseStatus({ bot_enabled: false, bot_pause_reason: 'staff_reply', bot_auto_resume_at: '2026-12-16T09:10:00.000Z' }, now),
    null,
  );
  assert.match(
    formatBotPauseStatus({ bot_enabled: false, bot_pause_reason: 'staff_reply', bot_auto_resume_at: '2026-12-16T09:20:00.000Z' }, now) ?? '',
    /^แอดมินตอบ · เปิดอัตโนมัติ /,
  );
  assert.equal(
    formatBotPauseStatus({ bot_enabled: false, bot_pause_reason: 'manual', bot_auto_resume_at: null }, now, 'ปิดเอง'),
    'ปิดเอง',
  );

  const delay = nextAutoResumeDelayMs(
    [
      { bot_enabled: false, bot_auto_resume_at: '2026-12-16T09:10:00.000Z' },
      { bot_enabled: false, bot_auto_resume_at: '2026-12-16T09:18:00.000Z' },
      { bot_enabled: false, bot_auto_resume_at: '2026-12-16T09:24:00.000Z' },
    ],
    now,
  );
  assert.equal(delay, 3 * 60 * 1000 + 250);
  assert.equal(nextAutoResumeDelayMs([{ bot_enabled: false, bot_auto_resume_at: null }], now), null);
});

test('facebook-webhook botEnabled auto-resumes expired staff_reply pauses and blocks active/manual pauses', async () => {
  const fbSource = readFileSync(new URL('../supabase/functions/facebook-webhook/index.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(`${fbSource}\nexport { botEnabled };`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  const makeAdmin = (convRow) => {
    const updates = [];
    const admin = {
      from: (table) => {
        let isUpdate = false;
        const builder = {
          select: () => builder,
          eq: () => builder,
          lte: () => {
            if (isUpdate) return Promise.resolve({ error: null });
            return builder;
          },
          update: (payload) => {
            isUpdate = true;
            updates.push({ table, payload });
            return builder;
          },
          maybeSingle: async () => ({
            data:
              table === 'org_settings'
                ? { bot_enabled: true }
                : table === 'ai_personas'
                  ? { bot_enabled: true }
                  : convRow,
            error: null,
          }),
        };
        return builder;
      },
    };
    return { admin, updates };
  };

  const exportsExpired = {};
  runInNewContext(compiled, {
    exports: exportsExpired,
    console,
    Request,
    Response,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    Deno: { env: { get: (k) => (k === 'META_PAGE_ID' ? '103826764792590' : k === 'FACEBOOK_PUBLIC_CHANNEL_ENABLED' ? 'true' : '') }, serve: () => {} },
    require: (name) =>
      name.includes('facebook-release-safety')
        ? { JNAC_PAGE_ID: '103826764792590', jnacRoomMatches: () => true }
        : name.includes('facebook-owner-test')
          ? { OWNER_TEST: {}, ownerTestAllowed: () => true }
          : {},
  });

  const expiredDb = makeAdmin({
    id: 'conv-1',
    channel: 'messenger',
    external_id: 'psid-1',
    metadata: { page_id: '103826764792590' },
    bot_enabled: false,
    bot_auto_resume_at: '2026-12-16T09:00:00.000Z',
  });
  assert.equal(await exportsExpired.botEnabled(expiredDb.admin, 'conv-1', { kind: 'message' }), true);
  assert.equal(expiredDb.updates.length, 1);
  assert.equal(expiredDb.updates[0].payload.bot_enabled, true);

  const manualDb = makeAdmin({
    id: 'conv-2',
    channel: 'messenger',
    external_id: 'psid-2',
    metadata: { page_id: '103826764792590' },
    bot_enabled: false,
    bot_auto_resume_at: null,
  });
  assert.equal(await exportsExpired.botEnabled(manualDb.admin, 'conv-2', { kind: 'message' }), false);
  assert.equal(manualDb.updates.length, 0);
});
