import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { pageReadEvents } from '../supabase/functions/_shared/facebook-channel.mjs';

const migrationSql = readFileSync(
  new URL('../supabase/migrations/20261218182500_customer_read_receipts.sql', import.meta.url),
  'utf8',
);

const receiptLibCode = stripTypeScriptTypes(
  readFileSync(new URL('../frontend/src/lib/chat-read-status.ts', import.meta.url), 'utf8'),
);
const { getOutboundReceiptStatus } = runInNewContext(
  receiptLibCode.replace(/export\s+/g, '') + '\n;({ getOutboundReceiptStatus })',
  { Date, Number, Set },
);

const LIVECHAT_SESSION = 'livechat-session-1234567890abcdef';
const MESSENGER_PSID = '9876543210987654';
const LINE_UID = 'Udeadbeef1234567890abcdef';

async function setupDb() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;

    CREATE TABLE public.chat_conversations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      channel text NOT NULL,
      external_id text NOT NULL
    );

    INSERT INTO public.chat_conversations (channel, external_id) VALUES
      ('livechat', '${LIVECHAT_SESSION}'),
      ('messenger', '${MESSENGER_PSID}'),
      ('line', '${LINE_UID}');
  `);
  await db.exec(migrationSql);
  return db;
}

test('customer_read_receipts migration monotonically tracks livechat & messenger read watermarks and rejects LINE / anon watermark calls', async () => {
  const db = await setupDb();
  try {
    // Short/invalid session IDs safely return null
    await db.exec('SET ROLE anon');
    const shortRes = (await db.query(`SELECT public.mark_livechat_customer_read('too-short') AS ts`)).rows[0].ts;
    assert.equal(shortRes, null);

    // Future timestamps clamp to now(), valid session updates customer_last_read_at
    const firstRead = (
      await db.query(
        `SELECT public.mark_livechat_customer_read($1, now() + interval '1 day') AS ts`,
        [LIVECHAT_SESSION],
      )
    ).rows[0].ts;
    assert.ok(firstRead instanceof Date);

    // Earlier timestamp cannot regress existing customer_last_read_at
    const regressed = (
      await db.query(
        `SELECT public.mark_livechat_customer_read($1, $2::timestamptz) AS ts`,
        [LIVECHAT_SESSION, '2026-01-01T00:00:00Z'],
      )
    ).rows[0].ts;
    assert.equal(regressed.getTime(), firstRead.getTime());

    // anon cannot execute service_role watermark RPC
    await assert.rejects(
      db.query(`SELECT public.record_customer_read_watermark('messenger', $1, now())`, [MESSENGER_PSID]),
      /permission denied/,
    );
    await db.exec('RESET ROLE; SET ROLE authenticated');
    await assert.rejects(
      db.query(`SELECT public.record_customer_read_watermark('messenger', $1, now())`, [MESSENGER_PSID]),
      /permission denied/,
    );
    await db.exec('RESET ROLE');

    // service_role updates Messenger watermark monotonically and ignores LINE
    const wm1 = '2026-12-18T11:00:00.000Z';
    const wmOlder = '2026-12-18T10:55:00.000Z';
    assert.equal(
      (await db.query(`SELECT public.record_customer_read_watermark('messenger', $1, $2::timestamptz) AS ok`, [MESSENGER_PSID, wm1])).rows[0].ok,
      true,
    );
    assert.equal(
      (await db.query(`SELECT public.record_customer_read_watermark('messenger', $1, $2::timestamptz) AS ok`, [MESSENGER_PSID, wmOlder])).rows[0].ok,
      false,
    );
    assert.equal(
      (await db.query(`SELECT public.record_customer_read_watermark('line', $1, $2::timestamptz) AS ok`, [LINE_UID, wm1])).rows[0].ok,
      false,
    );
  } finally {
    await db.close();
  }
});

test('pageReadEvents extracts max Messenger watermark per customer and ignores page echoes/other pages', () => {
  const PAGE_ID = '103826764792590';
  const readEvents = pageReadEvents(
    {
      object: 'page',
      entry: [
        {
          id: PAGE_ID,
          messaging: [
            { sender: { id: 'cust-1' }, read: { watermark: 1797590000000 } },
            { sender: { id: 'cust-1' }, read: { watermark: 1797590123000 } },
            { sender: { id: PAGE_ID }, read: { watermark: 1797590999000 } },
            { sender: { id: 'cust-2' }, message: { mid: 'm1', text: 'hi' } },
          ],
        },
        {
          id: 'other-page',
          messaging: [{ sender: { id: 'cust-3' }, read: { watermark: 1797590999000 } }],
        },
      ],
    },
    PAGE_ID,
  );
  assert.equal(readEvents.length, 1);
  assert.equal(readEvents[0].senderId, 'cust-1');
  assert.equal(readEvents[0].watermarkMs, 1797590123000);
  assert.equal(readEvents[0].readAt, new Date(1797590123000).toISOString());
});

test('getOutboundReceiptStatus resolves ✓ sent for LINE, ✓/✓✓ for Messenger & Web Chat, and preserves pending/failed states', () => {
  const readAt = '2026-12-18T11:10:00.000Z';

  assert.equal(getOutboundReceiptStatus({ channel: 'line', senderType: 'customer', createdAt: '2026-12-18T11:00:00.000Z', customerLastReadAt: readAt }), null);
  assert.equal(getOutboundReceiptStatus({ channel: 'line', senderType: 'bot', createdAt: '2026-12-18T11:00:00.000Z', customerLastReadAt: readAt }), 'sent');

  assert.equal(getOutboundReceiptStatus({ channel: 'messenger', senderType: 'agent', createdAt: '2026-12-18T11:05:00.000Z', customerLastReadAt: null }), 'sent');
  assert.equal(getOutboundReceiptStatus({ channel: 'messenger', senderType: 'agent', createdAt: '2026-12-18T11:10:00.000Z', customerLastReadAt: readAt }), 'read');
  assert.equal(getOutboundReceiptStatus({ channel: 'messenger', senderType: 'bot', createdAt: '2026-12-18T11:11:00.000Z', customerLastReadAt: readAt }), 'sent');
  assert.equal(getOutboundReceiptStatus({ channel: 'livechat', senderType: 'agent', createdAt: '2026-12-18T11:09:00.000Z', customerLastReadAt: readAt }), 'read');

  assert.equal(getOutboundReceiptStatus({ channel: 'livechat', senderType: 'agent', createdAt: '2026-12-18T11:00:00.000Z', customerLastReadAt: readAt, metadata: { outbound_delivery: 'pending' } }), 'pending');
  assert.equal(getOutboundReceiptStatus({ channel: 'line', senderType: 'agent', createdAt: '2026-12-18T11:00:00.000Z', metadata: { line_push_failed: true } }), 'failed');
});

test('Chat.tsx and CustomerChat.tsx wire ✓/✓✓ receipt badges and Web Chat read pings', () => {
  const chatSrc = readFileSync(new URL('../frontend/src/pages/Chat.tsx', import.meta.url), 'utf8');
  assert.match(chatSrc, /getOutboundReceiptStatus\(/);
  assert.match(chatSrc, /<CheckCheck size=\{12\} \/> อ่านแล้ว/);
  assert.match(chatSrc, /<Check size=\{12\} \/> ส่งแล้ว/);

  const widgetSrc = readFileSync(new URL('../frontend/src/pages/CustomerChat.tsx', import.meta.url), 'utf8');
  assert.match(widgetSrc, /mark_livechat_customer_read/);
});
