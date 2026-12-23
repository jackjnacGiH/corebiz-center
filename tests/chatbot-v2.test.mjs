import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { embedDocumentsBatch, embedQueryWithFallback } from "../supabase/functions/_shared/embeddings.mjs";
import { buildCorsHeaders, timingSafeEqualStr } from "../supabase/functions/_shared/staff-auth.mjs";
import { buildCacheFriendlyPrompt, selectGeminiRoute, streamGeminiWithRoute } from "../supabase/functions/_shared/gemini-router.mjs";
import { computeTextSimilarity, detectRepetition, replacePureCustomerEcho, stripDuplicateGreeting, stripLeadingCustomerEcho } from "../supabase/functions/_shared/anti-repetition.mjs";
import { mergeFacetOnlyProductQuery, pendingProductQuestion } from "../supabase/functions/_shared/product-turn-context.mjs";
import { conversationStateSummary, deterministicConversationState, normalizeConversationState } from "../supabase/functions/_shared/conversation-memory.mjs";
import {
  buildQuickRepliesFromOptions,
  computeAvailableStock,
  createFactLedger,
  enforceNumberedProductList,
  recordExactPrice,
  recordProductRows,
  recordQuoteResult,
} from "../supabase/functions/_shared/fact-ledger.mjs";
import { verifyAnswerAgainstLedger } from "../supabase/functions/_shared/fact-verifier.mjs";
import { extractQuickReplies, resolveQuoteCode, textToLineMessages } from "../supabase/functions/_shared/line-quick-reply.mjs";
import { activeItemContext, catalogueQuantity } from "../supabase/functions/_shared/active-item-context.mjs";
import {
  criticalIntent,
  extractStandalonePhoneAndName,
  hasCriticalClaim,
  isPoliteFollowupClosing,
  isPureThankYouText,
  isStandaloneCustomerInfo,
  isStandaloneCustomerName,
  isStandalonePhoneOnly,
  isStandaloneUrgencyFollowup,
} from "../supabase/functions/_shared/critical-company-info.mjs";
import { routeLatestTurn } from "../supabase/functions/_shared/latest-turn-context.mjs";
import { guidedCatalogQuery, guidedExactProductAnswer, withVerifiedZeroStockLabel } from "../supabase/functions/_shared/guided-product-selection.mjs";
import { normalizeProductSearchQuery } from "../supabase/functions/_shared/product-selection.mjs";

const vec1536 = (val = 0.01) => Array.from({ length: 1536 }, () => val);

describe("1. _shared/embeddings.mjs (Gemini primary + OpenAI fallback + fail-open)", () => {
  it("uses Gemini gemini-embedding-001 (1536d) with 1 retry on 5xx", async () => {
    let calls = 0;
    const mockFetch = async (url, init) => {
      calls++;
      assert.match(url, /gemini-embedding-001:embedContent/);
      const body = JSON.parse(init.body);
      assert.equal(body.outputDimensionality, 1536);
      assert.equal(body.taskType, "RETRIEVAL_QUERY");
      if (calls === 1) return new Response("upstream 503", { status: 503 });
      return new Response(JSON.stringify({ embedding: { values: vec1536(0.25) } }), { status: 200 });
    };
    const res = await embedQueryWithFallback({
      geminiKey: "g-key",
      openaiKey: "o-key",
      text: "ค่าจัดส่งเท่าไร",
      fetchImpl: mockFetch,
    });
    assert.equal(calls, 2);
    assert.equal(res.provider, "gemini");
    assert.equal(res.model, "gemini-embedding-001");
    assert.equal(res.vector.length, 1536);
    assert.equal(res.errorCode, null);
  });

  it("falls back to OpenAI text-embedding-3-small on Gemini 429", async () => {
    const mockFetch = async (url) => {
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response("quota exceeded", { status: 429 });
      }
      assert.match(url, /api\.openai\.com\/v1\/embeddings/);
      return new Response(JSON.stringify({ data: [{ embedding: vec1536(0.5) }] }), { status: 200 });
    };
    const res = await embedQueryWithFallback({
      geminiKey: "g-key",
      openaiKey: "o-key",
      text: "นโยบายการคืนสินค้า",
      fetchImpl: mockFetch,
    });
    assert.equal(res.provider, "openai");
    assert.equal(res.model, "text-embedding-3-small");
    assert.equal(res.vector.length, 1536);
  });

  it("fails open (vector: null) on 429 or timeout when allowNull=true", async () => {
    const rateLimited = await embedQueryWithFallback({
      geminiKey: "g-key",
      openaiKey: "o-key",
      text: "query",
      allowNull: true,
      fetchImpl: async () => new Response("rate limit", { status: 429 }),
    });
    assert.equal(rateLimited.vector, null);
    assert.equal(rateLimited.errorCode, "rate_limited");

    const timedOut = await embedQueryWithFallback({
      geminiKey: "g-key",
      text: "query",
      allowNull: true,
      timeoutMs: 15,
      fetchImpl: async (_url, init) => new Promise((_, reject) => {
        init.signal.addEventListener("abort", () => reject(init.signal.reason));
      }),
    });
    assert.equal(timedOut.vector, null);
    assert.equal(timedOut.errorCode, "timeout");
  });

  it("embeds document batches via Gemini batchEmbedContents and falls back to OpenAI", async () => {
    const res = await embedDocumentsBatch({
      geminiKey: "g-key",
      texts: ["chunk 1", "chunk 2"],
      fetchImpl: async (url) => {
        assert.match(url, /batchEmbedContents/);
        return new Response(JSON.stringify({
          embeddings: [{ values: vec1536(0.1) }, { values: vec1536(0.2) }],
        }), { status: 200 });
      },
    });
    assert.equal(res.provider, "gemini");
    assert.equal(res.vectors.length, 2);
    assert.equal(res.vectors[0].length, 1536);
  });
});

describe("2. _shared/staff-auth.mjs (timingSafeEqualStr & buildCorsHeaders)", () => {
  it("compares strings in constant time", () => {
    assert.equal(timingSafeEqualStr("secret-abc-123", "secret-abc-123"), true);
    assert.equal(timingSafeEqualStr("secret-abc-123", "secret-abc-124"), false);
    assert.equal(timingSafeEqualStr("short", "much-longer"), false);
    assert.equal(timingSafeEqualStr("", ""), true);
    assert.equal(timingSafeEqualStr(null, "abc"), false);
  });

  it("restricts CORS origins and preserves Vary: Origin", () => {
    const allowedReq = new Request("https://example.com", { headers: { origin: "https://www.jnac.online" } });
    const h1 = buildCorsHeaders(allowedReq);
    assert.equal(h1["Access-Control-Allow-Origin"], "https://www.jnac.online");
    assert.equal(h1["Vary"], "Origin");

    const localReq = new Request("https://example.com", { headers: { origin: "http://localhost:5173" } });
    assert.equal(buildCorsHeaders(localReq)["Access-Control-Allow-Origin"], "http://localhost:5173");

    const evilReq = new Request("https://example.com", { headers: { origin: "https://evil.example" } });
    const hEvil = buildCorsHeaders(evilReq);
    assert.equal(hEvil["Access-Control-Allow-Origin"], undefined);
    assert.equal(hEvil["Vary"], "Origin");

    const noOriginReq = new Request("https://example.com");
    assert.equal(buildCorsHeaders(noOriginReq)["Access-Control-Allow-Origin"], undefined);
  });
});

describe("3. _shared/gemini-router.mjs (Smart Routing, Caching & Retries)", () => {
  it("routes simple greetings/FAQ to gemini-2.5-flash-lite with thinkingBudget: 0", () => {
    const route = selectGeminiRoute({ query: "สวัสดีค่ะ เปิดกี่โมงคะ", smartRoutingEnabled: true });
    assert.equal(route.tier, "simple");
    assert.equal(route.primaryModel, "gemini-2.5-flash-lite");
    assert.equal(route.models[0].thinkingBudget, 0);
    assert.equal(route.maxOutputTokens, 1024);
    assert.equal(route.temperature, 0.25);
  });

  it("routes complex/product/quote/image turns to gemini-3.5-flash-lite with thinkingLevel: low", () => {
    const route = selectGeminiRoute({
      query: "ขอราคาผ้าทรายสายพาน 20x520 เบอร์ 80 จำนวน 50 เส้น",
      hasProductHint: true,
      needsQuote: true,
      smartRoutingEnabled: true,
    });
    assert.equal(route.tier, "complex");
    assert.equal(route.primaryModel, "gemini-3.5-flash-lite");
    assert.equal(route.models[0].thinkingLevel, "low");
    assert.equal(route.models[1].model, "gemini-2.5-flash-lite");
    assert.equal(route.models[1].thinkingBudget, 0);
  });

  it("orders static prefix before dynamic context for implicit caching", () => {
    const ordered = buildCacheFriendlyPrompt({
      staticSystemPrompt: "SAFETY + PERSONA + TOOLING",
      dynamicBlocks: ["[knowledge base context]\nFAQ", "[active item]\nSKU 123"],
    });
    assert.equal(ordered.systemInstruction, "SAFETY + PERSONA + TOOLING");
    assert.match(ordered.userContextBlock, /\[knowledge base context\]/);
    assert.match(ordered.userContextBlock, /\[active item\]/);
  });

  it("retries transient 429 and falls back to secondary model", async () => {
    const visited = [];
    const route = selectGeminiRoute({ query: "เปรียบเทียบ SA331 กับ Mirka", hasProductHint: true });
    const mockFetch = async (url) => {
      const m = /models\/([^:]+):/.exec(url)?.[1];
      visited.push(m);
      if (m === "gemini-3.5-flash-lite") return new Response("rate limit", { status: 429 });
      const sse = [
        `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: "สวัสดีค่ะ" }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 } })}\n\n`,
        "data: [DONE]\n\n",
      ].join("");
      return new Response(sse, { status: 200 });
    };
    const res = await streamGeminiWithRoute({
      apiKey: "test-key",
      route,
      systemPrompt: "sys",
      contents: [{ role: "user", parts: [{ text: "hi" }] }],
      fetchImpl: mockFetch,
      delayFn: async () => {},
    });
    assert.deepEqual(visited, ["gemini-3.5-flash-lite", "gemini-3.5-flash-lite", "gemini-2.5-flash-lite"]);
    assert.equal(res.model, "gemini-2.5-flash-lite");
    assert.equal(res.fullText, "สวัสดีค่ะ");
  });
});

describe("4. _shared/anti-repetition.mjs", () => {
  it("computes high similarity for near-identical Thai replies and strips duplicate greetings", () => {
    const sim = computeTextSimilarity(
      "สวัสดีค่ะ รบกวนแจ้งขนาดและเบอร์ความละเอียดที่ต้องการนะคะ",
      "สวัสดีค่ะ รบกวนแจ้งขนาดและเบอร์ความละเอียดที่ต้องการค่ะ",
    );
    assert.ok(sim > 0.72, `expected similarity > 0.72, got ${sim}`);

    const stripped = stripDuplicateGreeting("สวัสดีค่ะ 🙏 รบกวนแจ้งขนาดที่ต้องการนะคะ", {
      greetingSentRecently: true,
      lang: "th",
    });
    assert.equal(stripped, "รบกวนแจ้งขนาดที่ต้องการนะคะ");
  });

  it("strips duplicate leading greeting with customer name without swallowing body text", () => {
    const stripped = stripDuplicateGreeting("สวัสดีค่ะ คุณอ้อย มีอะไรให้เอยดูแลเพิ่มเติมไหมคะ", {
      greetingSentRecently: true,
      lang: "th",
    });
    assert.equal(stripped, "มีอะไรให้เอยดูแลเพิ่มเติมไหมคะ");
  });

  it("triggers targeted regeneration on same-intent repeat, and escalates on unresolved_streak >= 2", () => {
    const rep = detectRepetition({
      draft: "รบกวนแจ้งขนาดและเบอร์ความละเอียดที่ต้องการนะคะ",
      recentBotReplies: ["รบกวนแจ้งขนาดและเบอร์ความละเอียดที่ต้องการค่ะ"],
      sameIntent: true,
      unresolvedStreak: 0,
    });
    assert.equal(rep.isDuplicate, true);
    assert.equal(rep.shouldRegenerate, true);
    assert.equal(rep.shouldEscalate, false);

    const esc = detectRepetition({
      draft: "รบกวนแจ้งขนาดที่ต้องการนะคะ",
      recentBotReplies: ["รบกวนแจ้งขนาดที่ต้องการค่ะ"],
      sameIntent: true,
      unresolvedStreak: 2,
    });
    assert.equal(esc.shouldEscalate, true);
    assert.match(esc.escalateMessage, /คุณเชอร์รี่/);
  });

  it("strips leading verbatim customer question/statement echoes without stripping direct answers", () => {
    assert.equal(
      stripLeadingCustomerEcho(
        "สั่งแบบเดียวกับ บริษัทนี้เลยค่ะ 😊 เอยส่งเรื่องให้คุณเชอร์รี่ตรวจสอบรายการสินค้าจากประวัติการสั่งซื้อเดิมให้นะคะ เดี๋ยวติดต่อกลับค่ะ!",
        "สั่งแบบเดียวกับ บริษัทนี้เลยค่ะ",
      ),
      "เอยส่งเรื่องให้คุณเชอร์รี่ตรวจสอบรายการสินค้าจากประวัติการสั่งซื้อเดิมให้นะคะ เดี๋ยวติดต่อกลับค่ะ!",
    );

    assert.equal(
      stripLeadingCustomerEcho(
        "ได้รับของแล้วค่ะ ขอบคุณมากนะคะ 😊",
        "ได้รับของแล้วค่ะ ขอบคุณค่ะ",
      ),
      "ขอบคุณมากนะคะ 😊",
    );

    assert.equal(
      stripLeadingCustomerEcho(
        "ของเสร็จยังคะ 😊 เอยขอเช็คกับฝ่ายผลิตก่อนนะคะ",
        "ของเสร็จยังคะ",
      ),
      "เอยขอเช็คกับฝ่ายผลิตก่อนนะคะ",
    );

    assert.equal(
      stripLeadingCustomerEcho(
        "ค่าส่งเท่าไหร่คะ ค่าส่งทั่วไทย 100 บาทค่ะ",
        "ค่าส่งเท่าไหร่ครับ",
      ),
      "ค่าส่งทั่วไทย 100 บาทค่ะ",
    );

    assert.equal(
      stripLeadingCustomerEcho(
        "Where is your factory? 😊 Our factory is in Samut Prakan.",
        "Where is your factory?",
      ),
      "Our factory is in Samut Prakan.",
    );

    // Negative guardrails: legitimate replies must remain untouched
    assert.equal(
      stripLeadingCustomerEcho(
        "กระดาษทรายกลม 5 นิ้ว ตอนนี้หมดสต็อกแต่สั่งผลิตได้ค่ะ",
        "กระดาษทรายกลม 5 นิ้ว",
      ),
      "กระดาษทรายกลม 5 นิ้ว ตอนนี้หมดสต็อกแต่สั่งผลิตได้ค่ะ",
    );

    assert.equal(
      stripLeadingCustomerEcho(
        "SA331 5 นิ้ว #80 ราคา 15 บาท/ชิ้นค่ะ",
        "SA331",
      ),
      "SA331 5 นิ้ว #80 ราคา 15 บาท/ชิ้นค่ะ",
    );

    assert.equal(
      stripLeadingCustomerEcho(
        "มีจำหน่ายค่ะ ต้องการรุ่นไหนแจ้งเอยได้เลยนะคะ",
        "มีจำหน่ายไหมครับ",
      ),
      "มีจำหน่ายค่ะ ต้องการรุ่นไหนแจ้งเอยได้เลยนะคะ",
    );

    assert.equal(
      stripLeadingCustomerEcho(
        "ขอบคุณค่ะ 😊 ยินดีให้บริการค่ะ",
        "ขอบคุณค่ะ",
      ),
      "ขอบคุณค่ะ 😊 ยินดีให้บริการค่ะ",
    );

    assert.equal(
      stripLeadingCustomerEcho(
        "สั่งแบบเดียวกับบริษัทนี้เลยค่ะ 😊",
        "สั่งแบบเดียวกับบริษัทนี้เลยค่ะ",
      ),
      "สั่งแบบเดียวกับบริษัทนี้เลยค่ะ 😊",
    );
  });
});

describe("5. _shared/product-turn-context.mjs & conversation-memory.mjs", () => {
  it("resolves 3-turn clarification loop across history and structured_state", () => {
    const history = [
      { role: "user", content: "สนใจกระดาษทรายกลมหลังกาว" },
      { role: "assistant", content: "สินค้านี้มีหลายขนาดและเบอร์ค่ะ ต้องการขนาดเท่าไรคะ" },
      { role: "user", content: "5 นิ้ว" },
      { role: "assistant", content: "สินค้านี้มีหลายเบอร์ความละเอียดค่ะ ต้องการเบอร์อะไรคะ" },
    ];
    const mergedFromHistory = mergeFacetOnlyProductQuery("เบอร์ 80", history);
    assert.match(mergedFromHistory, /กระดาษทรายกลมหลังกาว/);
    assert.match(mergedFromHistory, /5\s*นิ้ว/);
    assert.match(mergedFromHistory, /เบอร์ 80/);

    const state = deterministicConversationState({
      previousState: normalizeConversationState({
        active_intent: "product_inquiry",
        products: [{ sku: null, name: "กระดาษทรายกลมหลังกาว", size: "5 นิ้ว", grit: null, unit: null, quantity: null }],
        pending_questions: ["grit"],
        greeting_sent_at: "2026-12-08T10:00:00.000Z",
        unresolved_streak: 1,
        last_bot_act: "clarification",
      }),
      query: "เบอร์ 80",
    });
    assert.equal(state.products[0].grit, "80");
    assert.equal(state.unresolved_streak, 0);
    assert.ok(conversationStateSummary(state, 1200).length <= 1200);

    const mergedFromState = mergeFacetOnlyProductQuery("เบอร์ 80", history.slice(-2), state);
    assert.match(mergedFromState, /กระดาษทรายกลมหลังกาว/);
    assert.match(mergedFromState, /5 นิ้ว/);
  });

  it("formats available_values as clickable 1., 2., 3. options", () => {
    const q = pendingProductQuestion({
      selection_required: true,
      missing_fields: ["grit"],
      available_values: { grit: ["#60", "#80", "#120"] },
    }, "th");
    assert.match(q, /^1\. #60/m);
    assert.match(q, /^2\. #80/m);
    assert.match(q, /^3\. #120/m);
    assert.match(q, /^4\. ไม่มีสินค้าที่ต้องการในตัวเลือก/m);
  });
});

describe("6. _shared/fact-ledger.mjs & fact-verifier.mjs (Zero-Hallucination)", () => {
  it("computes true available stock as Math.max(0, quantity - reserved)", () => {
    assert.equal(computeAvailableStock({ inventory: [{ quantity: 10, reserved: 4 }, { quantity: 3, reserved: 5 }] }), 6);
    assert.equal(computeAvailableStock({ inventory: [] }), 0);
  });

  it("builds clean quick_replies and catches fabricated SKU/price/stock/MOQ/doc_code", () => {
    const ledger = createFactLedger();
    recordProductRows(ledger, [{
      sku: "2026080001",
      name_th: "ผ้าทรายสายพาน SA331 20x520mm #80",
      min_order_qty: 10,
      unit: "เส้น",
      inventory: [{ quantity: 50, reserved: 15 }],
    }]);
    recordExactPrice(ledger, { ok: true, sku: "2026080001", unit_price: 45, line_total: 450, quantity: 10 });
    recordQuoteResult(ledger, { quote_created: true, quote_code: "QT-202612-0001" });

    const okRes = verifyAnswerAgainstLedger({
      answer: "ผ้าทรายสายพาน SA331 (SKU 2026080001) ราคา 45 บาท/เส้น สต็อกคงเหลือ 35 เส้น ขั้นต่ำ 10 เส้น เลขที่ใบเสนอราคา QT-202612-0001 ค่ะ",
      ledger,
      lang: "th",
    });
    assert.equal(okRes.ok, true);

    const badRes = verifyAnswerAgainstLedger({
      answer: "แนะนำ SKU 2099999999 ราคา 999 บาท สต็อกคงเหลือ 200 เส้น ขั้นต่ำ 5 เส้น เอกสาร QT-999999 ค่ะ",
      ledger,
      lang: "th",
    });
    assert.equal(badRes.ok, false);
    assert.ok(badRes.violations.some((v) => v.type === "sku"));
    assert.ok(badRes.violations.some((v) => v.type === "price"));
    assert.ok(badRes.violations.some((v) => v.type === "stock"));
    assert.ok(badRes.violations.some((v) => v.type === "moq"));
    assert.ok(badRes.violations.some((v) => v.type === "doc_code"));
    assert.match(badRes.fallbackAnswer, /2026080001/);

    const qrs = buildQuickRepliesFromOptions([
      "1. ผ้าทรายสายพาน SA331 20x520mm #80 (SKU 2026080001) - 45 บาท",
      "2. จานทรายหลังอ่อน FA331 4 นิ้ว #60",
    ]);
    assert.equal(qrs[0].text, "ผ้าทรายสายพาน SA331 20x520mm #80");
    assert.ok(qrs[0].label.length <= 20);
    assert.equal(enforceNumberedProductList("✨ ตัวเลือก A\n• ตัวเลือก B"), "1. ตัวเลือก A\n2. ตัวเลือก B");
  });
});

describe("7. _shared/line-quick-reply.mjs (Quick Reply parsing & .slice(0,5) cap)", () => {
  it("ignores emoji bullets and long instructions, extracts clean product name", () => {
    assert.equal(extractQuickReplies("✨ ข้อ 1\n• ข้อ 2"), undefined);
    const parsed = extractQuickReplies("เลือกสินค้าที่ต้องการได้เลยค่ะ\n1. ผ้าทรายสายพาน SA331 20x520 #80 (SKU 2026080001) ราคา 45 บาท\n2. ผ้าทรายสายพาน SA331 20x520 #120");
    assert.equal(parsed.items.length, 2);
    assert.equal(parsed.items[0].action.text, "ผ้าทรายสายพาน SA331 20x520 #80");
    assert.ok(parsed.items[0].action.label.length <= 20);
  });

  it("caps product images at 4 so final text bubble with quickReply is never dropped by .slice(0,5)", () => {
    const manyImages = [1, 2, 3, 4, 5, 6].map((i) => `![img${i}](https://example.com/${i}.jpg)`).join("\n");
    const body = `${manyImages}\n\n1. รุ่น A #60\n2. รุ่น A #80`;
    const msgs = textToLineMessages(body);
    assert.equal(msgs.length, 5);
    assert.equal(msgs.filter((m) => m.type === "image").length, 4);
    const last = msgs.at(-1);
    assert.equal(last.type, "text");
    assert.equal(last.quickReply.items.length, 2);
  });

  it("reads structured quote_code cleanly without result_summary truncation risk", () => {
    assert.equal(resolveQuoteCode({ quote_code: "QT-202612-0088", tool_calls: [] }), "QT-202612-0088");
  });
});

describe("8. _shared/active-item-context.mjs & critical-company-info.mjs regressions", () => {
  it("treats ผ้าทรายสายพาน as a single product type rather than multiple items", () => {
    const ctx = activeItemContext("ขอราคาผ้าทรายสายพาน 20x30 เบอร์60", []);
    assert.equal(ctx.multiple, false);
  });

  it("detects Thai typo โลเคชั้น as company critical intent", () => {
    assert.equal(criticalIntent("ขอ โลเคชั้นด้วยครับ เมื่อกี้คุยกับเฮียแล้วครับผม"), "company");
  });

  it("keeps multi-turn Thai price, detail, and application follow-ups on the active topic", () => {
    const beltHistory = [
      { role: "user", content: "มีผ้าทรายสายพานไหมครับ" },
      { role: "assistant", content: "มีค่ะ ต้องการขนาดเท่าไหร่คะ" },
      { role: "user", content: "ขนาด 20x30 ครับ" },
      { role: "assistant", content: "ขนาด 20x30 มีหลายเบอร์ค่ะ" },
      { role: "user", content: "เบอร์ 80 มีสต็อกพร้อมส่งไหม" },
      { role: "assistant", content: "มีสต็อกพร้อมส่งค่ะ" },
    ];
    const beltPriceTurn = routeLatestTurn("ขอราคาต่อเส้นด้วยครับ", beltHistory);
    assert.equal(beltPriceTurn.kind, "follow_up");
    assert.ok(beltPriceTurn.history.length > 0);

    const nonwovenHistory = [
      { role: "user", content: "มีม้วนใยขัดสังเคราะห์ไหม" },
      { role: "assistant", content: "มีค่ะ ใช้ขัดงานอะไรคะ" },
    ];
    const appTurn = routeLatestTurn("ใช้ขัดเก็บงานสแตนเลสครับ", nonwovenHistory);
    assert.equal(appTurn.kind, "follow_up");
    assert.ok(appTurn.history.length > 0);

    const detailTurn = routeLatestTurn("ขอรายละเอียดและราคาหน่อยครับ", [
      ...nonwovenHistory,
      { role: "user", content: "ใช้ขัดเก็บงานสแตนเลสครับ" },
      { role: "assistant", content: "แนะนำรุ่นสำหรับสแตนเลสค่ะ" },
    ]);
    assert.equal(detailTurn.kind, "follow_up");
    assert.ok(detailTurn.history.length > 0);

    const switchTurn = routeLatestTurn("ขอเปลี่ยนสินค้าเป็นจานทรายซ้อน 4 นิ้ว", [
      { role: "user", content: "ดูผ้าทรายม้วนนิ่มครับ" },
      { role: "assistant", content: "มีขนาดหน้ากว้างหลายแบบค่ะ" },
    ]);
    assert.equal(switchTurn.kind, "new_product");
    assert.equal(switchTurn.history.length, 0);
  });
});

describe("9. _shared/guided-product-selection.mjs & Web Chat Quick Replies (Visitor #2f806a)", () => {
  const menuWithHeader = [
    "มีสินค้าในระบบให้เลือกค่ะ เลือกรุ่นที่สนใจได้เลย",
    "ตัวเลือกสินค้า",
    '1. แผ่นใยขัดสังเคราะห์ สก๊อตไบร์ท สีเขียว 6" x 9"',
    '2. แผ่นใยขัดสังเคราะห์ สก๊อตไบร์ท สีครีม 6" x 9"',
    "3. ไม่มีสินค้าที่ต้องการในตัวเลือก",
  ].join("\n");

  const menuWithoutHeader = [
    '1. แผ่นใยขัดสังเคราะห์ สก๊อตไบร์ท สีเขียว 6" x 9"',
    "2. ไม่มีสินค้าที่ต้องการในตัวเลือก",
  ].join("\n");

  it("resolves numeric choice, copy-pasted numbered line, and full Quick Reply click for nonwoven sheets with dimensions", () => {
    const history = [
      { role: "user", content: "แผ่นใยขัดสก๊อตไบร์ท ใยขัดสังเคราะห์ สีเขียว #240 ขัดกระจกได้ไหม" },
      { role: "assistant", content: menuWithHeader },
    ];
    assert.equal(guidedCatalogQuery("1", history), 'แผ่นใยขัดสังเคราะห์ สก๊อตไบร์ท สีเขียว 6" x 9"');
    assert.equal(
      guidedCatalogQuery('1. แผ่นใยขัดสังเคราะห์ สก๊อตไบร์ท สีเขียว 6" x 9"', history),
      'แผ่นใยขัดสังเคราะห์ สก๊อตไบร์ท สีเขียว 6" x 9"',
    );
    assert.equal(
      guidedCatalogQuery('แผ่นใยขัดสังเคราะห์ สก๊อตไบร์ท สีเขียว 6" x 9"', history),
      'แผ่นใยขัดสังเคราะห์ สก๊อตไบร์ท สีเขียว 6" x 9"',
    );
    assert.equal(
      guidedCatalogQuery("1", [
        { role: "user", content: "แผ่นใยขัดสก๊อตไบร์ท ใยขัดสังเคราะห์ สีเขียว #240" },
        { role: "assistant", content: menuWithoutHeader },
      ]),
      'แผ่นใยขัดสังเคราะห์ สก๊อตไบร์ท สีเขียว 6" x 9"',
    );
    assert.equal(guidedCatalogQuery("ไม่มีสินค้าที่ต้องการในตัวเลือก", history), null);
    assert.equal(
      guidedCatalogQuery("แผ่นใยขัดสก๊อตไบร์ท ใยขัดสังเคราะห์ สีเขียว #240 ใช้ขัดกระจกได้ไหมค่ะ", []),
      null,
    );
    assert.equal(
      normalizeProductSearchQuery("แผ่นใยขัดสก๊อตไบร์ท ใยขัดสังเคราะห์ สีเขียว #240"),
      "แผ่นใยขัดสังเคราะห์ สก๊อตไบร์ท สีเขียว #240",
    );
  });

  it("keeps facet-only menu selections merged with the prior product", () => {
    const gritHistory = [
      { role: "user", content: "มีกระดาษทรายกลมหลังกาว 5 นิ้วไหม" },
      {
        role: "assistant",
        content: [
          "ตัวเลือกสินค้า",
          "1. เบอร์ 80",
          "2. เบอร์ 120",
          "3. ไม่มีสินค้าที่ต้องการในตัวเลือก",
        ].join("\n"),
      },
    ];
    assert.equal(guidedCatalogQuery("1", gritHistory), "กระดาษทรายกลมหลังกาว #80");
  });

  it("wires quick_replies in api.ts and renders clickable Quick Reply buttons in CustomerChat.tsx", () => {
    const root = path.resolve(import.meta.dirname, "..");
    const apiSrc = fs.readFileSync(path.join(root, "frontend/src/lib/api.ts"), "utf8");
    const chatSrc = fs.readFileSync(path.join(root, "frontend/src/pages/CustomerChat.tsx"), "utf8");
    assert.match(apiSrc, /export interface RagQuickReply/);
    assert.match(apiSrc, /quick_replies:\s*evt\.quick_replies\s*\?\?\s*null/);
    assert.match(chatSrc, /case 'done':/);
    assert.match(chatSrc, /onClick=\{\(\) => void ask\(qr\.text\)\}/);
    assert.match(chatSrc, /extractQuickRepliesFromContent/);
  });
});

describe("10. Customer contact intake (bare phone/name) & anti-parrot (MyMay^_^)", () => {
  it("detects standalone Thai phone numbers and rejects SKUs or shop phone questions", () => {
    assert.equal(isStandalonePhoneOnly("0623604770"), true);
    assert.equal(isStandalonePhoneOnly("062-360-4770"), true);
    assert.equal(isStandalonePhoneOnly("เบอร์ 081-234-5678 ค่ะ"), true);
    assert.equal(isStandalonePhoneOnly("2020002873"), false);
    assert.equal(isStandalonePhoneOnly("ขอเบอร์โทรร้านหน่อย"), false);
  });

  it("detects standalone Thai customer names without false positives on negations, products, or questions", () => {
    assert.equal(isStandaloneCustomerName("ดารารัตน์ บัวแก้ว", []), true);
    assert.equal(isStandaloneCustomerName("คุณสมชาย ใจดี", []), true);
    assert.equal(isStandaloneCustomerName("ไม่ใช่ค่ะ", []), false);
    assert.equal(isStandaloneCustomerName("ผ้าทราย สายพาน", []), false);
    assert.equal(isStandaloneCustomerName("ได้รับของแล้วค่ะ ขอบคุณค่ะ", []), false);
    assert.equal(isStandaloneCustomerName("ขัดกระจก ได้ไหม", []), false);
  });

  it("allows echoing the customer's own phone number while still blocking bank account claims", () => {
    assert.equal(
      hasCriticalClaim("ได้รับเบอร์ 0623604770 เรียบร้อยค่ะ", { customerQuery: "0623604770" }),
      false,
    );
    assert.equal(
      hasCriticalClaim("โอนเข้าบัญชี 0623604770 ได้เลยค่ะ", { customerQuery: "0623604770" }),
      true,
    );
  });

  it("replaces pure verbatim parrot replies like 'ไม่ใช่ค่ะ' while preserving greetings/acks", () => {
    const replaced = replacePureCustomerEcho("ไม่ใช่ค่ะ", "ไม่ใช่ค่ะ", "th");
    assert.notEqual(replaced, "ไม่ใช่ค่ะ");
    assert.match(replaced, /สิ่งที่คุณลูกค้าต้องการ/);
    assert.equal(replacePureCustomerEcho("ขอบคุณค่ะ", "ขอบคุณค่ะ", "th"), "ขอบคุณค่ะ");
  });

  it("extracts phone + name on 1 or 2 lines and detects standalone urgency follow-ups (chongrak)", () => {
    assert.deepEqual(extractStandalonePhoneAndName("0859807826\nจงรักษ์"), {
      phone: "0859807826",
      name: "จงรักษ์",
      phoneOnly: false,
    });
    assert.deepEqual(extractStandalonePhoneAndName("จงรักษ์ 085-980-7826"), {
      phone: "085-980-7826",
      name: "จงรักษ์",
      phoneOnly: false,
    });
    assert.deepEqual(extractStandalonePhoneAndName("0623604770"), {
      phone: "0623604770",
      name: null,
      phoneOnly: true,
    });
    assert.equal(extractStandalonePhoneAndName("ขอเบอร์โทรร้านหน่อย"), null);
    assert.equal(extractStandalonePhoneAndName("SKU 2020002873"), null);
    assert.equal(isStandaloneCustomerInfo("0859807826\nจงรักษ์"), true);

    assert.equal(isStandaloneUrgencyFollowup("ด่วนค่ะ"), true);
    assert.equal(isStandaloneUrgencyFollowup("รบกวนเร่งให้หน่อยค่ะ"), true);
    assert.equal(isStandaloneUrgencyFollowup("ช่วยตามให้หน่อยครับ"), true);
    assert.equal(isStandaloneUrgencyFollowup("สั่งของด่วน กระดาษทราย 5 นิ้ว"), false);
    assert.equal(isStandaloneUrgencyFollowup("สินค้าส่งได้เมื่อไหร่คะ"), false);
  });

  it("handles pure thank-you, polite follow-up closings, and customer part codes without false review escalation", () => {
    for (const msg of ["ขอบคุณมากค่ะ", "ขอบคุณค่ะ", "ขอบคุณครับ", "ขอบพระคุณมากค่ะ 🙏", "ได้รับของแล้วค่ะ ขอบคุณค่ะ", "thank you"]) {
      assert.equal(isPureThankYouText(msg), true, msg);
    }
    for (const msg of ["ขอบคุณค่ะ ขอราคาเพิ่ม", "ขอบคุณค่ะ โอนแล้วนะ", "สวัสดีค่ะ"]) {
      assert.equal(isPureThankYouText(msg), false, msg);
    }
    for (const msg of ["รบกวนด้วยค่ะ", "ฝากด้วยครับ", "รบกวนหน่อยนะคะ"]) {
      assert.equal(isPoliteFollowupClosing(msg), true, msg);
    }
    assert.equal(isPoliteFollowupClosing("รบกวนขอราคาค่ะ"), false);

    assert.equal(
      hasCriticalClaim("เอยส่งเรื่องให้คุณเชอร์รี่เช็คหินขัด Boride Code 16 029519 ให้แล้วนะคะ", {
        customerQuery: "สอบถามราคา หินขัด Boride #80 Code 16 029519",
      }),
      false,
    );
    assert.equal(
      hasCriticalClaim("โอนเข้าบัญชี 16 029519 ได้เลยค่ะ", {
        customerQuery: "สอบถามราคา หินขัด Boride #80 Code 16 029519",
      }),
      true,
    );
  });
});

describe("11. Zero-stock status wording (Montree BKK-9-3553812-DR)", () => {
  it("reports factory check for supplier items and made-to-order for in-house items without saying 0 ชิ้น", () => {
    const supplierProduct = {
      sku: "BKK-9-3553812-DR",
      name_th: "14นิ้ว 355x38x127 เบอร์46-80 หินเจียรทรงราบ สีชมพู",
      unit: "ชิ้น",
      min_order_qty: 1,
      stock: 0,
      spec: { is_supplier_item: true, supplier_stock_mode: "inquire_only", supplier_code: "bkkgrinding" },
    };
    const inhouseProduct = {
      sku: "2020006681",
      name_th: 'กระดาษทรายกลมสักหลาด PS33 5" #180',
      unit: "ชิ้น",
      min_order_qty: 100,
      stock: 0,
    };
    const pricedSupplier = { ok: true, exact_match: true, sku: supplierProduct.sku, quantity: 1, unit_price: 1800, line_total: 1800 };
    const pricedInhouse = { ok: true, exact_match: true, sku: inhouseProduct.sku, quantity: 100, unit_price: 8.5, line_total: 850 };

    const sNoQty = guidedExactProductAnswer(supplierProduct, null, pricedSupplier, "th");
    assert.match(sNoQty, /\(สินค้าเช็คโรงงาน\)/);
    assert.doesNotMatch(sNoQty, /สต็อกที่ตรวจได้\s*0|(?<!\d)0\s*ชิ้น|สินค้าสั่งผลิต/);

    const sWithQty = guidedExactProductAnswer(supplierProduct, 1, pricedSupplier, "th");
    assert.match(sWithQty, /เป็นสินค้าเช็คโรงงานค่ะ/);
    assert.doesNotMatch(sWithQty, /สต็อกที่ตรวจได้\s*0|(?<!\d)0\s*ชิ้น|สินค้าสั่งผลิต/);

    const iNoQty = guidedExactProductAnswer(inhouseProduct, null, pricedInhouse, "th");
    assert.match(iNoQty, /\(สินค้าสั่งผลิต\)/);
    assert.doesNotMatch(iNoQty, /สต็อกที่ตรวจได้\s*0|(?<!\d)0\s*ชิ้น/);

    const iWithQty = guidedExactProductAnswer(inhouseProduct, 100, pricedInhouse, "th");
    assert.match(iWithQty, /เป็นสินค้าสั่งผลิตค่ะ/);
    assert.doesNotMatch(iWithQty, /สต็อกที่ตรวจได้\s*0|(?<!\d)0\s*ชิ้น/);

    const inStock = guidedExactProductAnswer({ ...inhouseProduct, stock: 800 }, 100, pricedInhouse, "th");
    assert.match(inStock, /สต็อกที่ตรวจได้ 800 ชิ้น/);

    const scrubbedSupplier = withVerifiedZeroStockLabel("พบสินค้าแล้วค่ะ สต็อกที่ตรวจได้ 0 ชิ้น (สินค้าสั่งผลิต)", supplierProduct, "th");
    assert.match(scrubbedSupplier, /\(สินค้าเช็คโรงงาน\)/);
    assert.doesNotMatch(scrubbedSupplier, /สต็อกที่ตรวจได้\s*0|(?<!\d)0\s*ชิ้น|สินค้าสั่งผลิต/);

    const scrubbedInhouse = withVerifiedZeroStockLabel("พบสินค้าแล้วค่ะ สต็อกคงเหลือ 0 ชิ้น", inhouseProduct, "th");
    assert.match(scrubbedInhouse, /\(สินค้าสั่งผลิต\)/);
    assert.doesNotMatch(scrubbedInhouse, /สต็อกคงเหลือ\s*0|(?<!\d)0\s*ชิ้น/);

    const supplierLedger = createFactLedger();
    recordProductRows(supplierLedger, [supplierProduct]);
    const supplierFallback = verifyAnswerAgainstLedger({ answer: "ราคา 999999 บาท", ledger: supplierLedger, lang: "th" }).fallbackAnswer;
    assert.match(supplierFallback, /สินค้าเช็คโรงงาน/);
    assert.doesNotMatch(supplierFallback, /สต็อกคงเหลือ\s*0|(?<!\d)0\s*ชิ้น/);

    const inhouseLedger = createFactLedger();
    recordProductRows(inhouseLedger, [inhouseProduct]);
    const inhouseFallback = verifyAnswerAgainstLedger({ answer: "ราคา 999999 บาท", ledger: inhouseLedger, lang: "th" }).fallbackAnswer;
    assert.match(inhouseFallback, /สินค้าสั่งผลิต/);
    assert.doesNotMatch(inhouseFallback, /สต็อกคงเหลือ\s*0|(?<!\d)0\s*ชิ้น/);
  });
});

describe("12. Montree quantity unit & bare grit context preservation", () => {
  it("keeps verified SKU on bare quantity and industrial classifiers, and keeps bare grit after variant prompt", () => {
    const sku = "BKK-9-3553812-DR-46";
    const cardHistory = [
      { role: "user", content: "[รูปภาพ]" },
      {
        role: "assistant",
        content: `พบ 14นิ้ว 355x38x127 หินเจียรทรงราบ สีชมพู เบอร์ 46 (SKU ${sku}) ค่ะ ราคา ณ จำนวนขั้นต่ำ 1 ชิ้น: 4,850.00 บาท/ชิ้น (สินค้าเช็คโรงงาน) ต้องการกี่ชิ้นคะ`,
        verified_product: { source: "catalogue", sku },
      },
    ];

    const bareState = activeItemContext("6", cardHistory);
    assert.equal(bareState.route, "follow_up");
    assert.equal(bareState.facts.requested_sku.value, sku);
    assert.equal(bareState.facts.quantity.value, 6);
    assert.deepEqual(catalogueQuantity(bareState, { unit: "ชิ้น" }), { quantity: 6, needs_review: false });

    for (const [reply, qty] of [["6ก้อน", 6], ["6 ก้อน", 6], ["10 แท่ง", 10], ["5 ลูก", 5]]) {
      const state = activeItemContext(reply, cardHistory);
      assert.equal(state.route, "follow_up", reply);
      assert.equal(state.facts.requested_sku.value, sku, reply);
      assert.equal(state.facts.quantity.value, qty, reply);
      assert.equal(state.facts.unit.value, "piece", reply);
      assert.deepEqual(catalogueQuantity(state, { unit: "ชิ้น" }), { quantity: qty, needs_review: false });
      assert.deepEqual(catalogueQuantity(state, { unit: "ม้วน" }), { quantity: null, needs_review: true });
    }

    const quoteOfferHistory = [
      ...cardHistory,
      { role: "user", content: "6ก้อน" },
      {
        role: "assistant",
        content: `ราคาปัจจุบันที่ตรวจสอบจากระบบแล้ว:\n14นิ้ว 355x38x127 หินเจียรทรงราบ สีชมพู เบอร์ 46 (SKU ${sku}): 4,850.00 บาท/ชิ้น สำหรับ 6 ชิ้น (รวม 29,100.00 บาท)\nเป็นสินค้าเช็คโรงงานค่ะ\nให้เอยทำใบเสนอราคาให้เลยไหมคะ\n1. ต้องการใบเสนอราคา\n2. ไม่ต้องการ`,
        verified_product: { source: "catalogue", sku },
      },
    ];
    assert.equal(activeItemContext("1", quoteOfferHistory).quote_pending, true);
    assert.equal(activeItemContext("เอาเลยครับ", quoteOfferHistory).quote_pending, true);

    const gritPromptHistory = [
      { role: "assistant", content: "จานทรายเรียงซ้อนมีขนาดหรือเบอร์ที่ต้องการเป็นพิเศษไหมคะ 😊" },
    ];
    const gritRoute = routeLatestTurn("46", gritPromptHistory);
    assert.equal(gritRoute.kind, "follow_up");
    assert.equal(gritRoute.history.length, 1);
    const mergedGrit = mergeFacetOnlyProductQuery("46", gritRoute.history);
    assert.match(mergedGrit, /จานทราย.*#46/u);
  });
});
