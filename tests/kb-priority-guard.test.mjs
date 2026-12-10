import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  extractQuoteSpecialDiscount,
  extractSpecialDiscountInfo,
  formatSpecialDiscountNote,
} from "../supabase/functions/_shared/customer-pricing.mjs";
import { guidedExactProductAnswer } from "../supabase/functions/_shared/guided-product-selection.mjs";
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

test("special tier discount callout celebrates verified non-general tiers without naming tiers or alerting general customers", () => {
  assert.equal(extractSpecialDiscountInfo({ personalized_allowed: true, tier: "general", price_source: "base", tier_percent: 0 }), null);
  assert.equal(extractSpecialDiscountInfo({ personalized_allowed: false, tier: "vip", price_source: "tier", tier_percent: 5 }), null);
  assert.equal(extractSpecialDiscountInfo({ personalized_allowed: true, tier: "vip", price_source: "base", tier_percent: 0 }), null);

  assert.deepEqual(extractSpecialDiscountInfo({ personalized_allowed: true, tier: "silver", price_source: "tier", tier_percent: 2 }), { percent: 2, hasSpecialPrice: true });
  assert.deepEqual(extractSpecialDiscountInfo({ personalized_allowed: true, tier: "gold", price_source: "tier", tier_percent: 3 }), { percent: 3, hasSpecialPrice: true });
  assert.deepEqual(extractSpecialDiscountInfo({ personalized_allowed: true, tier: "vip", price_source: "tier", tier_percent: 5 }), { percent: 5, hasSpecialPrice: true });
  assert.deepEqual(extractSpecialDiscountInfo({ personalized_allowed: true, tier: "vip", price_source: "customer_net", base_price: 100, final_price: 88 }), { percent: null, hasSpecialPrice: true });

  assert.deepEqual(extractQuoteSpecialDiscount([
    { price_source: "tier", tier_percent: 5, pricing_snapshot: { tier: "vip", tier_percent: 5 } },
    { price_source: "unspecified", tier_percent: null, pricing_snapshot: null },
  ]), { percent: 5, hasSpecialPrice: true });
  assert.equal(extractQuoteSpecialDiscount([{ price_source: "base", tier_percent: 0, pricing_snapshot: { tier: "general" } }]), null);

  const product = { sku: "2020000993", name_th: 'กระดาษทรายกลมสักหลาด SA331 5" #2000', unit: "ชิ้น", min_order_qty: 100, inventory: [{ quantity: 100, reserved: 0 }] };
  const verifiedPrice = { ok: true, exact_match: true, sku: "2020000993", product_name: product.name_th, unit: "ชิ้น", quantity: 1000, unit_price: 8.08, line_total: 8080, currency: "THB" };

  const tierReply = guidedExactProductAnswer(product, 1000, verifiedPrice, "th", false, { percent: 5, hasSpecialPrice: true });
  assert.match(tierReply, /🎁.*5%.*✨/);
  assert.match(tierReply, /1\. ต้องการใบเสนอราคา\n2\. ไม่ต้องการ$/);
  assert.doesNotMatch(tierReply, /Silver|Gold|VIP|Platinum|เงิน|ทอง|วีไอพี|แพลตตินัม|Tier/i);

  const generalReply = guidedExactProductAnswer(product, 1000, verifiedPrice, "th", false, null);
  assert.doesNotMatch(generalReply, /ส่วนลดพิเศษ|🎁/);

  const guardedPrice = guardNumericSellingPriceAnswer({
    query: "ขอราคา 2020000993 จำนวน 1000 ชิ้น",
    answer: "999",
    lang: "th",
    exactPriceResults: [verifiedPrice],
    exactPriceAttemptCount: 1,
    expectedExactProductCount: 1,
    specialDiscount: { percent: 3, hasSpecialPrice: true },
  });
  assert.match(guardedPrice.answer, /🎁.*3%.*✨/);
  assert.doesNotMatch(guardedPrice.answer, /Silver|Gold|VIP|Platinum|Tier/i);

  const guardedQuote = guardNumericSellingPriceAnswer({
    query: "ทำใบเสนอราคาให้หน่อย",
    answer: "done",
    lang: "th",
    trustedQuoteResult: { ok: true, saved: true, quote_created: true, quote_reused: false, quote_code: "QT-01000999", estimated_total_incl_vat: 8752.6 },
    quoteSpecialDiscount: { percent: 5, hasSpecialPrice: true },
  });
  assert.match(guardedQuote.answer, /🎁.*5%.*✨/);
  assert.equal(formatSpecialDiscountNote(null, "th", "price"), "");
});

test("contact and phone inquiries never falsely match grit PRODUCT_TOOL_RE and force-load public KB contact channels", () => {
  const productReMatch = ragChatSrc.match(/const PRODUCT_TOOL_RE = (\/.*?\/i);/);
  assert.ok(productReMatch, "Expected PRODUCT_TOOL_RE definition");
  const productToolRe = eval(productReMatch[1]);

  for (const contactQuery of [
    "ขอเบอร์โทรศัพท์ติดต่อครับ",
    "ขอชื่อผู้ติดต่อและเบอร์โทรครับ",
    "ขอเบอร์ติดต่อหน่อยค่ะ",
  ]) {
    assert.equal(productToolRe.test(contactQuery), false, `Expected PRODUCT_TOOL_RE not to match: ${contactQuery}`);
  }
  for (const gritQuery of ["กระดาษทรายเบอร์ 80", "เบอร์ 2000", "SA331 เบอร์ 400"]) {
    assert.equal(productToolRe.test(gritQuery), true, `Expected PRODUCT_TOOL_RE to match: ${gritQuery}`);
  }

  assert.match(ragChatSrc, /const CONTACT_KB_RE\s*=/);
  assert.match(ragChatSrc, /if \(query && CONTACT_KB_RE\.test\(query\)\)/);

  const phoneExtractMatch = ragChatSrc.match(/metaText\.matchAll\((\/\(\?:.*?\/gu)\)/);
  assert.ok(phoneExtractMatch, "Expected kbPublicPhones matchAll regex");
  const phoneExtractRe = eval(phoneExtractMatch[1]);
  const sampleKb = "เบอร์โทรติดต่อ:\n- 0 201 5587\n- 08 0016 1700\n- 08 7869 0252";
  const extracted = [...sampleKb.matchAll(phoneExtractRe)].map((m) => m[1]?.trim());
  assert.deepEqual(extracted, ["0 201 5587", "08 0016 1700", "08 7869 0252"]);

  assert.match(
    ragChatSrc,
    /const isPureContactOnly = Boolean\(query\) && CONTACT_KB_RE\.test\(query\) && !SHIPPING_KB_RE\.test\(query\) && !LEAD_TIME_KB_RE\.test\(query\) && !PRICE_VALIDITY_KB_RE\.test\(query\) && !LOCATION_RE\.test\(query\) && isPureFaqQuery\(query\);\s*if \(shouldRetrieveKnowledge\) \{\s*if \(!isPureContactOnly\) \{\s*const embedRes = await embedQueryWithFallback\(/,
  );
});

test("line-webhook sanitizeReply preserves both option 6 and option 7 no-match lines", () => {
  assert.match(lineWebhookSrc, /\/\^\\s\*\[67\]\\\.\\s\+ไม่มีสินค้าที่ต้องการในตัวเลือก\\s\*\$\/u\.test\(line\)/);
  assert.doesNotMatch(ragChatSrc, /หากไม่พบ กดข้อ/);
});

test("carbide burr and shank queries classify as product lookups without pulling unrelated CNC/FAQ KB chunks", () => {
  const hintMatch = ragChatSrc.match(/const PRODUCT_HINT_RE = \[([\s\S]*?)\];/);
  assert.ok(hintMatch, "Expected PRODUCT_HINT_RE array");
  const productReMatch = ragChatSrc.match(/const PRODUCT_TOOL_RE = (\/.*?\/i);/);
  assert.ok(productReMatch, "Expected PRODUCT_TOOL_RE");
  const productToolRe = eval(productReMatch[1]);
  assert.match(hintMatch[1], /หัวเจียร\|คาร์ไบด์/);
  assert.equal(productToolRe.test("หัวเจียรคาร์ไบด์  แกน 6 มิล"), true);
});
