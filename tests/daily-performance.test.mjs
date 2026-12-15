import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { shareRead, clearReadFlights } from '../frontend/src/lib/read-flight.ts';
import { clearListCache, swrList } from '../frontend/src/lib/cache.ts';
import { mapSettledLimit } from '../frontend/src/lib/concurrent.ts';
import { conversationCursorFilter, inboxSearchPattern } from '../frontend/src/lib/chat-inbox-pagination.ts';
import { elements, mountComponent, settle, text } from './helpers/component-harness.mjs';

const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
const tick = () => new Promise(resolve => setImmediate(resolve));

test('chat prefetch and foreground share one request despite one subscriber leaving; settled reads are always fresh', async () => {
  clearReadFlights();
  const wait = deferred(); let calls = 0, upstream;
  const fetch = signal => { calls++; upstream = signal; return wait.promise; };
  const prefetch = new AbortController();
  const first = shareRead('room:one:50', fetch, prefetch.signal);
  const aborted = assert.rejects(first, { name: 'AbortError' });
  prefetch.abort();
  const foreground = shareRead('room:one:50', fetch);
  await tick();
  assert.equal(calls, 1);
  assert.equal(upstream.aborted, false);
  const rows = { messages: [{ id: 'msg' }], hasMore: true };
  wait.resolve(rows);
  assert.strictEqual(await foreground, rows);
  await aborted;
  await shareRead('room:one:50', fetch);
  assert.equal(calls, 2);
});

test('auth cache reset aborts shared reads and a new identity cannot join the old account request', async () => {
  const old = deferred(); let oldSignal;
  const read = shareRead('room:two:50', signal => { oldSignal = signal; return old.promise; });
  const rejected = assert.rejects(read, { name: 'AbortError' });
  await tick(); clearListCache();
  assert.equal(oldSignal.aborted, true);
  const fresh = await shareRead('room:two:50', async () => 'new account');
  assert.equal(fresh, 'new account');
  old.resolve('old account'); await rejected;
  assert.equal(await shareRead('room:two:50', async () => 'latest'), 'latest');
});

test('rapid navigation cancels abandoned network work after the short prefetch handoff', async () => {
  const controller = new AbortController(); let upstream;
  const read = shareRead('abandoned', async signal => { upstream = signal; return new Promise(() => {}); }, controller.signal);
  await tick(); const rejected = assert.rejects(read, { name: 'AbortError' }); controller.abort();
  await rejected; await new Promise(resolve => setTimeout(resolve, 120));
  assert.equal(upstream.aborted, true);
  assert.equal(await shareRead('abandoned', async () => 'new page'), 'new page');
});

test('room, cursor and size keys stay independent; an already aborted view starts no read', async () => {
  clearReadFlights(); let calls = 0;
  const controller = new AbortController(); controller.abort();
  await assert.rejects(shareRead('a', async () => ++calls, controller.signal), { name: 'AbortError' });
  assert.equal(calls, 0);
  assert.deepEqual(await Promise.all(['a:50', 'a:100', 'b:50', 'a:50:before'].map(key => shareRead(key, async () => ++calls))), [1, 2, 3, 4]);
});

test('bounded status queue immediately fills a free slot, preserves input order and continues after failures', async () => {
  const waits = Array.from({ length: 6 }, deferred); let running = 0, peak = 0; const started = [];
  const result = mapSettledLimit(waits, 3, async (wait, index) => {
    started.push(index); peak = Math.max(peak, ++running);
    await wait.promise; running--; if (index === 1) throw new Error('offline'); return index;
  });
  assert.deepEqual(started, [0, 1, 2]);
  waits[1].resolve(); await tick(); assert.deepEqual(started, [0, 1, 2, 3]);
  waits[3].resolve(); await tick(); assert.deepEqual(started, [0, 1, 2, 3, 4]);
  waits.forEach(wait => wait.resolve());
  const rows = await result;
  assert.equal(peak, 3); assert.equal(rows[1].status, 'rejected');
  assert.deepEqual(rows.filter(row => row.status === 'fulfilled').map(row => row.value), [0, 2, 3, 4, 5]);
  assert.deepEqual(await mapSettledLimit([], 3, async () => 1), []);
});

const source = readFileSync(new URL('../frontend/src/lib/api.ts', import.meta.url), 'utf8');
function kpiApi(results) {
  const from = source.indexOf('async getKPI()');
  const body = source.slice(from, source.indexOf('/**', from));
  const exports = {}, started = [], waits = results.map(deferred);
  let next = 0;
  const supabase = { from(table) {
    const index = next++;
    const query = new Proxy({}, { get: (_, key) => key === 'then' ? (yes, no) => {
      started.push(table); return waits[index].promise.then(() => results[index]).then(yes, no);
    } : () => query }); return query;
  } };
  runInNewContext(ts.transpileModule(`export const api={${body}}`, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports, supabase, Date });
  return { api: exports.api, started, finish: () => waits.forEach(wait => wait.resolve()) };
}
test('dashboard starts all independent reads together and retains revenue exclusions, unique stock count and exact customer count', async () => {
  const now = new Date().toISOString(), old = new Date(Date.now() - 40 * 86400000).toISOString();
  const h = kpiApi([
    { data: [
      { total: 200, payment_status: 'paid', status: 'completed', created_at: now },
      { total: 100, payment_status: 'paid', status: 'completed', created_at: old },
      { total: 99, payment_status: 'paid', status: 'cancelled', created_at: now },
      { total: 88, payment_status: 'unpaid', status: 'pending', created_at: now },
    ] },
    { data: [{ product_id: 'a', quantity: 0, reorder_level: 1 }, { product_id: 'a', quantity: 1, reorder_level: 1 }, { product_id: 'b', quantity: 5, reorder_level: 1 }] },
    { count: 42 },
  ]);
  const result = h.api.getKPI(); await tick();
  assert.deepEqual(h.started, ['orders', 'inventory', 'customers']); h.finish();
  assert.deepEqual(JSON.parse(JSON.stringify(await result)), { total_revenue: 300, active_orders: 1, low_stock_count: 1, new_customers_30d: 42, revenue_delta_pct: 100 });
});

test('dashboard never conceals a failed data source', async () => {
  for (let failed = 0; failed < 3; failed++) {
    const err = new Error(`source-${failed}`);
    const h = kpiApi(Array.from({ length: 3 }, (_, index) => ({ data: [], count: 0, error: index === failed ? err : null })));
    const result = h.api.getKPI(); h.finish(); await assert.rejects(result, err);
  }
});

test('CRM shared list remains complete and an explicit refresh supersedes stale in-flight data', async () => {
  clearListCache();
  const old = deferred(), rows = Array.from({ length: 3428 }, (_, id) => ({ id }));
  const first = swrList('customers', () => old.promise);
  const fresh = await swrList('customers', async () => rows, { force: true });
  old.resolve([]); await first;
  assert.equal(fresh.length, 3428);
  assert.strictEqual(await swrList('customers', async () => []), rows);
});

test('chat conversation list caches company notes for unchanged IDs and invalidates on new ID, bypass, TTL, or note write', async () => {
  const cacheStart = source.indexOf('const CHAT_COMPANY_NOTES_TTL_MS');
  const listEnd = source.indexOf('/** One cursor-paginated message page', cacheStart);
  const notesStart = source.indexOf('const notesTable = () =>');
  const notesEnd = source.indexOf('/** Staff list for the Packer dropdown', notesStart);
  const snippet = `${source.slice(cacheStart, listEnd)}\n};\n${source.slice(notesStart, notesEnd)}`;

  let now = 1_000_000;
  let convRows = [
    { id: 'c1', channel: 'line', status: 'open', display_name: 'A', created_at: '2026-10-01', last_message_at: '2026-10-02' },
    { id: 'c2', channel: 'line', status: 'open', display_name: 'B', created_at: '2026-10-01', last_message_at: '2026-10-01' },
  ];
  let noteRows = [{ conversation_id: 'c1', company: 'Acme Co.' }];
  let notesQueries = 0;

  const makeQuery = table => {
    let isSelect = false;
    const q = {
      select() { isSelect = true; return q; },
      order() { return q; },
      limit() { return q; },
      range() { return q; },
      eq() { return q; },
      in() { return q; },
      or() { return q; },
      insert() { return q; },
      update() { return q; },
      delete() { return q; },
      single() { return Promise.resolve({ data: { id: 'note-1' }, error: null }); },
      then(resolve, reject) {
        if (table === 'chat_contact_notes') {
          if (isSelect) notesQueries += 1;
          return Promise.resolve({ data: noteRows, error: null }).then(resolve, reject);
        }
        return Promise.resolve({ data: convRows, error: null }).then(resolve, reject);
      },
    };
    return q;
  };
  const supabase = {
    from: table => makeQuery(table),
    rpc: async () => ({ data: [] }),
    auth: { getUser: async () => ({ data: { user: { id: 'staff-1' } } }) },
  };
  const exports = {};
  const FakeDate = { now: () => now };
  runInNewContext(
    ts.transpileModule(snippet, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports, supabase, conversationCursorFilter, inboxSearchPattern, Date: FakeDate },
  );

  // 1) Initial fetch hits chat_contact_notes
  const first = await exports.chatInboxApi.listConversations({ cacheScope: 'staff-1' });
  assert.equal(notesQueries, 1);
  assert.equal(first.conversations[0].company, 'Acme Co.');

  // 2) Background heartbeat with unchanged IDs within TTL skips chat_contact_notes and keeps company
  now += 30_000;
  const second = await exports.chatInboxApi.listConversations({ cacheScope: 'staff-1' });
  assert.equal(notesQueries, 1, 'unchanged IDs within TTL must skip chat_contact_notes');
  assert.equal(second.conversations[0].company, 'Acme Co.');

  // 3) Manual / filter refresh with bypassNotesCache: true fetches immediately
  noteRows = [{ conversation_id: 'c1', company: 'Acme Updated' }];
  const forced = await exports.chatInboxApi.listConversations({ cacheScope: 'staff-1', bypassNotesCache: true });
  assert.equal(notesQueries, 2);
  assert.equal(forced.conversations[0].company, 'Acme Updated');

  // 4) Note mutation invalidates the cache so the next refresh fetches fresh notes
  await exports.chatNotesApi.update('note-1', { title: 'Updated' });
  const afterNoteEdit = await exports.chatInboxApi.listConversations({ cacheScope: 'staff-1' });
  assert.equal(notesQueries, 3);
  assert.equal(afterNoteEdit.conversations[0].company, 'Acme Updated');

  // 5) New conversation ID appearing in inbox triggers a fresh notes query
  convRows = [
    ...convRows,
    { id: 'c3', channel: 'line', status: 'open', display_name: 'C', created_at: '2026-10-01', last_message_at: '2026-10-03' },
  ];
  await exports.chatInboxApi.listConversations({ cacheScope: 'staff-1' });
  assert.equal(notesQueries, 4);

  // 6) TTL expiration (3 minutes) triggers a fresh notes query
  now += 3 * 60_000 + 1;
  await exports.chatInboxApi.listConversations({ cacheScope: 'staff-1' });
  assert.equal(notesQueries, 5);
});

test('Chat realtime reconnect uses 3s->6s->12s->30s exponential backoff and resets to 3s on SUBSCRIBED', async () => {
  const scheduled = [];
  let nextId = 0;
  const activeTimers = new Map();
  const fakeTimers = {
    setTimeout(cb, delay = 0) {
      const id = ++nextId;
      activeTimers.set(id, { cb, delay });
      scheduled.push({ id, cb, delay });
      return id;
    },
    clearTimeout(id) { activeTimers.delete(id); },
    setInterval() { return ++nextId; },
    clearInterval() {},
  };
  const subscriptions = [];
  const realtime = {
    channel(name) {
      const ch = {
        name,
        statusCb: null,
        on() { return this; },
        subscribe(cb) { this.statusCb = cb; subscriptions.push(this); return this; },
      };
      return ch;
    },
    removeChannel: async () => {},
  };
  const room = id => ({
    id, channel: 'line', display_name: `Room ${id}`, status: 'assigned', unread_count: 0,
    customer_id: null, last_customer_message_at: null, last_message_at: '2026-10-01',
    created_at: '2026-10-01', updated_at: '2026-10-01', tags: [], auto_tags: [], metadata: {},
  });
  const chatSource = readFileSync(new URL('../frontend/src/pages/Chat.tsx', import.meta.url), 'utf8');
  const wrappedSource = `import __timers from '__fake_timers';\nconst { setTimeout, clearTimeout, setInterval, clearInterval } = __timers;\n${chatSource}`;
  const h = mountComponent('frontend/src/pages/Chat.tsx', {}, {
    __fake_timers: { default: fakeTimers },
    '../lib/supabase': { supabase: realtime },
    '../lib/api': {
      chatProfileApi: {},
      chatInboxApi: {
        listConversations: async (_filters, onBase) => {
          const page = { conversations: [room('A')], hasMore: false, cursor: null };
          onBase?.(page);
          return page;
        },
        listMessages: async () => ({ messages: [], hasMore: false }),
        markRead: async () => false,
      },
    },
  }, wrappedSource);

  const fireReconnectTimer = () => {
    const entry = [...activeTimers.entries()].find(([, t]) => t.delay >= 3_000);
    assert.ok(entry, 'expected a scheduled reconnect timer >= 3000ms');
    const [id, timer] = entry;
    activeTimers.delete(id);
    timer.cb();
    h.render();
    return timer.delay;
  };

  try {
    await settle();
    h.render();

    // Conversations channel backoff: 3000 -> 6000 -> 12000 -> 30000 -> 30000 (cap)
    const convDelays = [];
    for (let i = 0; i < 5; i += 1) {
      const latestConvSub = subscriptions.findLast(ch => ch.name === 'chat:conversations');
      latestConvSub.statusCb?.('CHANNEL_ERROR');
      convDelays.push(fireReconnectTimer());
    }
    assert.deepEqual(convDelays, [3_000, 6_000, 12_000, 30_000, 30_000]);

    // SUBSCRIBED resets conversations backoff to 3000ms
    const recoveredConvSub = subscriptions.findLast(ch => ch.name === 'chat:conversations');
    recoveredConvSub.statusCb?.('SUBSCRIBED');
    recoveredConvSub.statusCb?.('TIMED_OUT');
    assert.equal(fireReconnectTimer(), 3_000);
    subscriptions.findLast(ch => ch.name === 'chat:conversations').statusCb?.('SUBSCRIBED');

    // Open room A and verify messages channel backoff: 3000 -> 6000 -> 12000 -> 30000 -> reset to 3000 on SUBSCRIBED
    const roomBtn = elements(h.tree, node => node.type === 'button' && text(node).includes('Room A'))[0];
    assert.ok(roomBtn);
    roomBtn.props.onClick();
    h.render();
    await settle();
    h.render();

    const msgDelays = [];
    for (let i = 0; i < 4; i += 1) {
      const latestMsgSub = subscriptions.findLast(ch => ch.name === 'chat:msgs:A');
      assert.ok(latestMsgSub);
      latestMsgSub.statusCb?.('CLOSED');
      msgDelays.push(fireReconnectTimer());
    }
    assert.deepEqual(msgDelays, [3_000, 6_000, 12_000, 30_000]);

    const recoveredMsgSub = subscriptions.findLast(ch => ch.name === 'chat:msgs:A');
    recoveredMsgSub.statusCb?.('SUBSCRIBED');
    recoveredMsgSub.statusCb?.('CHANNEL_ERROR');
    assert.equal(fireReconnectTimer(), 3_000);
  } finally {
    h.unmount();
  }
});
