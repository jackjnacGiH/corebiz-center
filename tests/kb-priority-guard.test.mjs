import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { selectGeminiRoute } from "../supabase/functions/_shared/gemini-router.mjs";
import { guardNumericSellingPriceAnswer, hasSellingPriceIntent } from "../supabase/functions/_shared/price-answer-guard.mjs";
import { productMatchFacets } from "../supabase/functions/_shared/product-selection.mjs";

const ragChatSrc = readFileSync(new URL("../supabase/functions/rag-chat/index.ts", import.meta.url), "utf8");
const lineWebhookSrc = readFileSync(new URL("../supabase/functions/line-webhook/index.ts", import.meta.url), "utf8");
const learningAdminSrc = readFileSync(new URL("../supabase/functions/bot-learning-admin/index.ts", import.meta.url), "utf8");

function loadIsSafeGuidance() {
  const start = learningAdminSrc.indexOf("export function isSafeGuidance");
  const end = learningAdminSrc.indexOf("\nfunction normalizeTerms", start);
  assert.ok(start >= 0 && end > start, "Expected isSafeGuidance definition in bot-learning-admin");
  const fnSource = learningAdminSrc
    .slice(start, end)
    .replace("export function isSafeGuidance(value: string): boolean", "return function isSafeGuidance(value)");
  return new Function(fnSource)();
}

test("rag-chat prioritizes KB retrieval for shipping, lead-time and general FAQ questions", () => {
  assert.match(ragChatSrc, /const SHIPPING_KB_RE\s*=.*ค่าส่ง.*ส่งฟรี/s);
  assert.match(ragChatSrc, /const LEAD_TIME_KB_RE\s*=.*รอผลิต.*สั่งผลิต/s);
  assert.match(ragChatSrc, /const FAQ_HINT_RE\s*=[\s\S]*\/ค่าส่ง\/[\s\S]*\/รอผลิต\/[\s\S]*\/ยืนราคา\//);
  assert.match(ragChatSrc, /const isFaqQuery = Boolean\(query && FAQ_HINT_RE\.some/);
  assert.match(ragChatSrc, /skipKnowledgeByRoute = TOKEN_OPTIMIZATION_ENABLED && !isFaqQuery && \(/);
  assert.match(ragChatSrc, /const shouldRetrieveKnowledge = Boolean\([\s\S]*\(isFaqQuery \|\| !shouldSkipRAG\(ragRoutingQuery\)\)/);
  assert.match(ragChatSrc, /if \(query && SHIPPING_KB_RE\.test\(query\)\)/);
  assert.match(ragChatSrc, /if \(query && LEAD_TIME_KB_RE\.test\(query\)\)/);
});

test("rag-chat never unconditionally appends raw maxIterations error when tool iterations finish", () => {
  const loopTailMatch = ragChatSrc.match(/appendDistinctAnswer\(iterText\);[\s\S]{0,1500}?\r?\n  \}/);
  assert.ok(loopTailMatch, "Expected generationLoop tail");
  assert.doesNotMatch(loopTailMatch[0], /appendAnswer\(msgText\)|MSG\[lang\]\.maxIterations/);
  assert.match(loopTailMatch[0], /iter === MAX_TOOL_ITERATIONS - 1 && !fullAnswer\.trim\(\)/);
});

test("bot-learning-admin isSafeGuidance allows shipping thresholds while blocking unit prices and secrets", () => {
  const isSafeGuidance = loadIsSafeGuidance();
  assert.equal(isSafeGuidance("- ฟรี! ค่าส่งในเขต จ.สมุทรปราการ เมื่อมียอดสั่งซื้อตั้งแต่ 1000 บาทขึ้นไป"), true);
  assert.equal(isSafeGuidance("ค่าส่งทั่วไทย 100 บาท/ครั้ง จัดส่งทาง FLASH"), true);
  assert.equal(isSafeGuidance("หากเป็นคำถามทั่วไป ให้ตรวจสอบใน Knowledge Base ก่อนเสมอ"), true);

  for (const unsafe of [
    "ขายชิ้นละ 25 บาท",
    "ราคาสินค้า 100 บาท",
    "ขาย 25 บาท ค่าส่งฟรี",
    "ต้นทุน 15 บาท",
    "สต็อกคงเหลือ 50 ชิ้น",
    "เลขบัญชี 123-4-56789-0",
    "โทร 0812345678",
    "เลขผู้เสียภาษี 0105555123456",
    "ติดต่อ sales@example.com",
  ]) {
    assert.equal(isSafeGuidance(unsafe), false, `Expected unsafe guidance rejection for: ${unsafe}`);
  }
});

test("KB-grounded turns route to gemini-3.5-flash-lite and restrict pure FAQ tools", () => {
  const kbRoute = selectGeminiRoute({
    query: "เปิดกี่โมงคะ",
    hasKnowledgeContext: true,
    smartRoutingEnabled: true,
  });
  assert.equal(kbRoute.primaryModel, "gemini-3.5-flash-lite");

  const greetingRoute = selectGeminiRoute({
    query: "สวัสดีค่ะ",
    hasKnowledgeContext: false,
    smartRoutingEnabled: true,
  });
  assert.equal(greetingRoute.primaryModel, "gemini-2.5-flash-lite");

  assert.match(ragChatSrc, /hasKnowledgeContext:\s*Boolean\(contextText\)/);
  assert.match(ragChatSrc, /function isPureFaqQuery\(/);
  assert.match(ragChatSrc, /const pureFaqTurn = images\.length === 0 && isPureFaqQuery\(ragRoutingQuery\);/);
  assert.match(ragChatSrc, /buildStaticSystemPrompt\(\s*persona,\s*lang,\s*pureFaqTurn,/);
  assert.match(ragChatSrc, /if \(!allowedToolNames\.has\(call\.name\)\)/);
  assert.match(ragChatSrc, /shippingSections\.length > 0 \? \{ \.\.\.row, content: shippingSections\.join/);
  assert.match(ragChatSrc, /!awaitingQuoteBilling && isStandaloneCustomerInfo\(query\)/);
  assert.match(ragChatSrc, /model:\s*"guardrail:customer_info_intake"/);
});

test("multi-item lookup, ack/keyboard/PO guards, image tag stripping, stock-first sorting, sticker filter, and non-clobbering reembed", () => {
  assert.deepEqual(productMatchFacets('Abrasive Paper KLINGSPOR PS33 5" No.40 / กระดาษทรายกลมหลังสักหลาด').grit, ["#40"]);
  assert.match(ragChatSrc, /guardrail:ack_fastpath/);
  assert.match(ragChatSrc, /guardrail:unswitched_keyboard/);
  assert.match(ragChatSrc, /guardrail:po_document_intake/);
  assert.match(ragChatSrc, /catalog:multi_item_lookup/);
  assert.match(ragChatSrc, /\.replace\(\/\\\[\\\[IMAGE:\[a-z_\]\+\\\]\\\]\\s\*\/giu,\s*""\)/);
  assert.match(ragChatSrc, /สินค้าสั่งผลิต/);
  assert.match(lineWebhookSrc, /\.eq\("content_type", "text"\)[\s\S]{0,120}\.not\("content", "ilike", "\[sticker\]%"\)/);

  const reembedBlock = learningAdminSrc.slice(learningAdminSrc.indexOf('action === "reembed_all_knowledge"'));
  assert.doesNotMatch(reembedBlock, /updated_at:\s*now/);
  assert.match(ragChatSrc, /guardrail:credit_term_intake/);
});

test("price guard allows quotation validity duration answers while blocking unverified selling prices", () => {
  assert.equal(hasSellingPriceIntent("ร้านยืนราคากี่วันคะ"), false);
  assert.equal(hasSellingPriceIntent("ราคานี้ ใช้ได้จนถึงเมื่อไหร่คะ"), false);

  const validDuration = guardNumericSellingPriceAnswer({
    query: "ร้านยืนราคากี่วันคะ",
    answer: "ทางร้านยืนราคา 30 วัน นับจากวันที่แจ้งราคาหรือออกใบเสนอราคาค่ะ",
    lang: "th",
  });
  assert.equal(validDuration.guarded, false);

  const blockedPrice = guardNumericSellingPriceAnswer({
    query: "ขอราคา SA331",
    answer: "ราคา 30 บาท ยืนราคา 30 วัน",
    lang: "th",
  });
  assert.equal(blockedPrice.guarded, true);
  assert.match(ragChatSrc, /const PRICE_VALIDITY_KB_RE\s*=/);
  assert.match(ragChatSrc, /if \(query && PRICE_VALIDITY_KB_RE\.test\(query\)\)/);
});
