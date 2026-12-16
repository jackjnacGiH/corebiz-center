import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { coalesceBurstQuery, isPureGreetingText } from '../supabase/functions/_shared/line-burst.mjs';
import { conversationId, database } from './helpers/critical-company-fixtures.mjs';
import { ragRuntime } from './helpers/rag-critical-runtime.mjs';

test('isPureGreetingText matches standalone greetings and rejects product or price queries', () => {
  assert.equal(isPureGreetingText('สวัสดีครับ'), true);
  assert.equal(isPureGreetingText('สวัสดีค่ะ 🙏😊'), true);
  assert.equal(isPureGreetingText('หวัดดีครับแอดมิน'), true);
  assert.equal(isPureGreetingText('hello'), true);
  assert.equal(isPureGreetingText('สวัสดีครับ สนใจ จานทรายซ้อนหลังอ่อน'), false);
  assert.equal(isPureGreetingText('สนใจ จานทรายซ้อนหลังอ่อน'), false);
  assert.equal(isPureGreetingText('ราคาเท่าไหร่'), false);
  assert.equal(isPureGreetingText('สวัสดีครับ ขอราคา SA331 #80'), false);
});

test('coalesceBurstQuery drops superseded greeting bubbles and merges substantive burst messages', () => {
  assert.equal(
    coalesceBurstQuery('สนใจ จานทรายซ้อนหลังอ่อน', ['สวัสดีครับ']),
    'สนใจ จานทรายซ้อนหลังอ่อน',
  );
  assert.equal(
    coalesceBurstQuery('เอา 100 ชิ้น', ['สวัสดีครับ', 'สนใจ จานทรายซ้อนหลังอ่อน เบอร์ 80']),
    'สนใจ จานทรายซ้อนหลังอ่อน เบอร์ 80\nเอา 100 ชิ้น',
  );
  assert.equal(
    coalesceBurstQuery('สวัสดีครับ', []),
    'สวัสดีครับ',
  );
});

test('line-webhook removes busy fallback spam, raises RAG timeout, and creates agent tasks on failure', () => {
  const source = readFileSync(new URL('../supabase/functions/line-webhook/index.ts', import.meta.url), 'utf8');
  assert.equal(source.includes('ผู้ใช้งานค่อนข้างเยอะ'), false);
  assert.equal(source.includes('ประมวลผลค่อนข้างหนาแน่น'), false);
  assert.match(source, /RAG_CHAT_TIMEOUT_MS\s*=\s*28_000/);
  assert.match(source, /bot_flags_verified:\s*true/);
  assert.match(source, /chat\.bot_timeout/);
  assert.match(source, /agent_propose/);
  assert.match(source, /hasNewerCustomerMessage/);
});

test('rag-chat implements greeting fast-path and internal bot_flags_verified skip', () => {
  const source = readFileSync(new URL('../supabase/functions/rag-chat/index.ts', import.meta.url), 'utf8');
  assert.match(source, /guardrail:greeting_fastpath/);
  assert.match(source, /isPureGreetingText\(query\)/);
  assert.match(source, /botFlagsVerified\s*=\s*internalServiceCall\s*&&\s*body\.bot_flags_verified\s*===\s*true\s*&&\s*!readOnly/);
});

test('rag-chat prompts instruct concise 1-2 sentence general/non-product replies and KB distillation while preserving full product details', () => {
  const source = readFileSync(new URL('../supabase/functions/rag-chat/index.ts', import.meta.url), 'utf8');
  assert.match(source, /สำหรับคำทักทายและคำถามทั่วไปที่ไม่ใช่ข้อมูลสินค้า ให้ตอบสั้น กระชับ ตรงประเด็นเพียง 1-2 ประโยค/);
  assert.match(source, /ห้ามทวนคำถามลูกค้าซ้ำ/);
  assert.match(source, /ห้ามคัดลอกมาทั้งย่อหน้า ให้สรุปเฉพาะใจความที่ตรงคำถามให้สั้นเข้าใจง่าย/);
  assert.match(source, /รายละเอียดครบถ้วนสำหรับสเปกสินค้า ราคา สต็อก และตัวเลือกสินค้าแบบเลข 1\., 2\., 3\./);
  assert.match(source, /keep replies concise in 1-2 short, direct sentences with no long intros or full service lists/);
  assert.match(source, /Treat \[knowledge base context\] and system copy as reference information only: distill long KB passages/);
  assert.match(source, /full details for product specs, pricing, stock, and numbered 1\., 2\., 3\. catalog options/);
  assert.match(source, /ตอบสั้น กระชับ ตรงประเด็นเพียง 1-2 ประโยค เป็นธรรมชาติ ไม่เกริ่นนำยาวหรือไล่รายการบริการทั้งหมด \(ยกเว้นเมื่อนำเสนอรายละเอียดสินค้า\)/);
  assert.match(source, /Reply concisely and naturally in 1-2 direct sentences without long intros or full service lists unless presenting product details/);
  assert.match(source, /const answer = lang === "th"\s*\?\s*"ยินดีค่ะ 😊"\s*:\s*"You're welcome! 😊";[\s\S]{0,300}guardrail:ack_fastpath/);
});

test('CustomerChat pauses livechat reply polling when closed or hidden and backs off on errors', () => {
  const source = readFileSync(new URL('../frontend/src/pages/CustomerChat.tsx', import.meta.url), 'utf8');
  assert.match(source, /if\s*\(!conversationId\s*\|\|\s*!open\)\s*return/);
  assert.match(source, /document\.hidden/);
  assert.match(source, /BASE_POLL_MS\s*=\s*6_000/);
  assert.match(source, /MAX_ERROR_POLL_MS\s*=\s*30_000/);
});

test('rag-chat answers standalone greetings via fast-path with zero LLM calls and skips redundant bot flags when bot_flags_verified=true', async () => {
  const db = database();
  const runtime = await ragRuntime(db, []);
  const thRes = await runtime.request({
    query: 'สวัสดีครับ',
    conversation_id: conversationId,
    channel: 'line',
    bot_flags_verified: true,
    stream: false,
  });
  assert.equal(thRes.status, 200);
  assert.equal(thRes.data.model, 'guardrail:greeting_fastpath');
  assert.equal(thRes.data.answer, 'สวัสดีค่ะ วันนี้มีอะไรให้เอยช่วยไหมคะ 😊');
  assert.equal(runtime.trace.modelCalls, 0);
  assert.equal(db.reads.length, 0);

  const enRes = await runtime.request({
    query: 'hello',
    conversation_id: conversationId,
    channel: 'line',
    bot_flags_verified: true,
    stream: false,
  });
  assert.equal(enRes.status, 200);
  assert.equal(enRes.data.model, 'guardrail:greeting_fastpath');
  assert.equal(enRes.data.answer, 'Hello! How can I help you today? 😊');
  assert.equal(runtime.trace.modelCalls, 0);
});

test('staff reply auto-resume is configured to 5 minutes across migration, Chat UI, and uncached room flags', () => {
  const migration5m = readFileSync(new URL('../supabase/migrations/20261216181500_bot_auto_resume_5m.sql', import.meta.url), 'utf8');
  assert.match(migration5m, /now\(\)\s*\+\s*interval\s*'5 minutes'/);
  assert.match(migration5m, /chat_conversation_reads/);

  const cronMigration = readFileSync(new URL('../supabase/migrations/20261216162000_bot_auto_resume_10m_cron.sql', import.meta.url), 'utf8');
  assert.match(cronMigration, /resume_expired_bot_pauses/);
  assert.match(cronMigration, /bot-auto-resume-1m/);

  const botPauseLib = readFileSync(new URL('../frontend/src/lib/botPause.ts', import.meta.url), 'utf8');
  assert.match(botPauseLib, /STAFF_REPLY_AUTO_RESUME_MS\s*=\s*5\s*\*\s*60\s*\*\s*1000/);

  const chatPage = readFileSync(new URL('../frontend/src/pages/Chat.tsx', import.meta.url), 'utf8');
  assert.match(chatPage, /STAFF_REPLY_AUTO_RESUME_MS/);

  const lineWebhook = readFileSync(new URL('../supabase/functions/line-webhook/index.ts', import.meta.url), 'utf8');
  assert.equal(lineWebhook.includes('conversationBotFlagCache'), false);

  const ragChat = readFileSync(new URL('../supabase/functions/rag-chat/index.ts', import.meta.url), 'utf8');
  assert.equal(ragChat.includes('convBotCache'), false);
  assert.match(ragChat, /globalBotCache\s*=\s*\{\s*enabled,\s*expires:/);
});
