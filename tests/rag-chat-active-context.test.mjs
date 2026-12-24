import assert from "node:assert/strict";
import test from "node:test";
import { database, conversationId } from "./helpers/critical-company-fixtures.mjs";
import { ragRuntime } from "./helpers/rag-critical-runtime.mjs";
import { guidedExactProductAnswer, quoteCreationBlockReason } from "../supabase/functions/_shared/guided-product-selection.mjs";
import { activeItemContext, requestedQuantity } from "../supabase/functions/_shared/active-item-context.mjs";
import { declinedProductOptions, formatProductOptions } from "../supabase/functions/_shared/product-turn-context.mjs";

const link = "https://www.jnac.online/p/2020004210";
const linkedProduct = { sku: "2020004210", name_th: "ล้อทรายทดสอบ 12x10x3 มม เบอร์ 120", name_en: "Synthetic mounted wheel", unit: "แพ็ค", min_order_qty: 1, stock: null, spec: {} };
const price = { response: { ok: true, exact_match: true, sku: linkedProduct.sku, quantity: 1, unit_price: 10, line_total: 10, currency: "THB" } };

const wheelRequest = "ล้อทรายพันม้วนแกน 6 มิล 25*19*6 #400 เม็ดทรายสีแดง";
const noProductOption = "ไม่มีสินค้าที่ต้องการในตัวเลือก";
const menuHistory = (answer) => [{ role: "user", content: wheelRequest }, { role: "assistant", content: answer }];

test("the handler offers matching flap discs and retains 100 sheets after selecting the model", async () => {
  const db = database();
  const product = {
    sku: "2020000005", name_th: 'จานทรายหลังอ่อน CS310X 48P 4" #120',
    unit: "ชิ้น", stock: 120, min_order_qty: 10,
  };
  const options = [product.name_th, 'จานทรายหลังอ่อน Eco 4" 46P #120',
    'จานทรายหลังอ่อน XA911 4" 48P #120', 'จานทรายหลังอ่อน XA945 4" 46P #120'];
  const lookups = [];
  const pricing = [];
  const runtime = await ragRuntime(db, [], {
    findProducts: async (_admin, query) => {
      lookups.push(query);
      if (query === "จานทรายหลังอ่อน 4นิ้ว #120") {
        return { selection_required: true, candidate_options: options, candidate_intro_th: "เลือกรุ่นที่ต้องการค่ะ" };
      }
      return { count: 1, products: [product] };
    },
    getExactPrice: async (_admin, args) => {
      pricing.push(args);
      return { response: { ok: true, exact_match: true, sku: product.sku, quantity: args.qty,
        unit_price: 10, line_total: args.qty * 10, currency: "THB" } };
    },
  });
  const query = 'กระดาษทรายซ้อนเบอร์ 120 (จานทรายซ้อนหลังอ่อน 4") จำนวน 100 แผ่นค่ะ';
  const body = { conversation_id: conversationId, channel: "line", stream: false };
  const first = await runtime.request({ ...body, query });
  assert.deepEqual(lookups, ["จานทรายหลังอ่อน 4นิ้ว #120"]);
  assert.equal(first.data.model, "catalog:guided_selection");
  assert.deepEqual(first.data.answer.split("\n").filter(line => /^\d+\./u.test(line)),
    [...options.map((name, index) => (index + 1) + ". " + name), "5. " + noProductOption]);
  const history = [{ role: "user", content: query }, { role: "assistant", content: first.data.answer }];
  for (const selection of [product.name_th, "1"]) {
    const second = await runtime.request({ ...body, query: selection, history });
    assert.equal(second.data.active_item?.sku, product.sku);
    assert.deepEqual(pricing.at(-1), { sku: product.sku, qty: 100 });
    assert.match(second.data.answer, /100 ชิ้น/);
  }
  assert.equal(pricing.length, 2);
  assert.equal(db.tasks.size, 0);
});

test("the real handler paginates >5 products with option 6 show-more and queues declined option 7 or last-page option 6", async () => {
  const db = database();
  let lookups = 0;
  const runtime = await ragRuntime(db, [], {
    findProducts: async () => {
      lookups++;
      return { selection_required: true, candidate_options: Array.from({ length: 9 }, (_, i) => `ล้อทรายสีแดง ${20 + i}x25x6mm. #400`), candidate_intro_th: "เลือกรายการที่ตรงค่ะ" };
    },
  });
  const body = { conversation_id: conversationId, channel: "line", stream: false };
  const first = await runtime.request({ ...body, query: wheelRequest });
  const options = first.data.answer.split("\n").filter(line => /^\d+\./u.test(line));
  assert.deepEqual(options.map(line => Number.parseInt(line, 10)), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(options[5], "6. แสดงเพิ่มเติม");
  assert.equal(options.at(-1), `7. ${noProductOption}`);
  assert.doesNotMatch(first.data.answer, /ล้อทรายสีแดง 25x25x6/);
  assert.equal(first.data.quick_replies?.length, 7);
  assert.equal(first.data.quick_replies?.[5]?.label, "6. แสดงเพิ่มเติม");
  assert.equal(first.data.quick_replies?.[5]?.text, "แสดงเพิ่มเติม");
  assert.equal(first.data.quick_replies?.[6]?.label, "7. ไม่มีในตัวเลือก");
  assert.equal(first.data.quick_replies?.[6]?.text, noProductOption);

  const page2 = await runtime.request({ ...body, query: "แสดงเพิ่มเติม", history: menuHistory(first.data.answer) });
  assert.match(page2.data.answer, /ตัวเลือกสินค้า หน้า 2\/2/u);
  const page2Options = page2.data.answer.split("\n").filter(line => /^\d+\./u.test(line));
  assert.deepEqual(page2Options.map(line => Number.parseInt(line, 10)), [1, 2, 3, 4, 5]);
  assert.match(page2Options[0], /ล้อทรายสีแดง 25x25x6/);
  assert.equal(page2Options.at(-1), `5. ${noProductOption}`);
  assert.doesNotMatch(page2.data.answer, /แสดงเพิ่มเติม/);

  for (const [declineQuery, menuAnswer] of [
    ["7", first.data.answer],
    [noProductOption, first.data.answer],
    ["5", page2.data.answer],
  ]) {
    const { data } = await runtime.request({ ...body, query: declineQuery, history: menuHistory(menuAnswer) });
    assert.equal(data.model, "guardrail:product_options_handoff");
    assert.match(data.answer, /ส่งเรื่องให้เจ้าหน้าที่/);
    assert.deepEqual(data.tool_calls, []);
  }
  assert.equal(lookups, 2);
  assert.equal(runtime.trace.modelCalls, 0);
  assert.equal(db.tasks.size, 1);
  assert.equal(db.calls[0].args.p_kind, "ops.chat_followup");
  assert.match(db.calls[0].args.p_summary, /25\*19\*6 #400 เม็ดทรายสีแดง/u);
});

test("sequential option is bound to the last bot menu and a verified staff queue receipt", async () => {
  const menu = formatProductOptions("เลือกรายการค่ะ\n1. ล้อทราย #400", "th");
  assert.match(menu, /^2\. ไม่มีสินค้าที่ต้องการในตัวเลือก$/mu);
  assert.equal(declinedProductOptions("2", menuHistory(menu)), true);
  assert.equal(declinedProductOptions("6", menuHistory(menu)), false);
  for (const previous of ["ต้องการกี่ชิ้นคะ", "ตัวเลือกสินค้า หน้า 1/2\n1. ล้อทราย #100\n6. ล้อทราย #400", `[เจ้าหน้าที่]\n${menu}`]) {
    assert.equal(declinedProductOptions("2", menuHistory(previous)), false);
  }
  const db = database({ rpcError: true });
  const runtime = await ragRuntime(db);
  const { data } = await runtime.request({ query: "2", history: menuHistory(menu), conversation_id: conversationId, channel: "messenger", stream: false });
  assert.equal(data.model, "guardrail:product_options_handoff");
  assert.match(data.answer, /ยังยืนยันการบันทึกคำขอไม่ได้|ยังยืนยันการบันทึกคำขอให้ทีมงานไม่ได้/);
  assert.equal(db.tasks.size, 0);
});

test("model-written product menus paginate 5 per page with a Markdown heading or selection prompt", async () => {
  for (const heading of ["**ตัวเลือกสินค้า**", "เลือกรุ่นที่สนใจค่ะ"]) {
    const choices = Array.from({ length: 7 }, (_, i) => `${i + 1}. ล้อทรายสีแดง ${20 + i}x25x6mm. #400`);
    const runtime = await ragRuntime(database(), [{ text: [heading, ...choices].join("\n") }]);
    const { data } = await runtime.request({ query: "ได้ครับ", channel: "line", stream: false });
    assert.equal(data.answer.split("\n").filter(line => /^\d+\./u.test(line)).length, 7);
    assert.match(data.answer, /^6\. แสดงเพิ่มเติม$/mu);
    assert.match(data.answer, new RegExp(`^7\\. ${noProductOption}$`, "mu"));
    assert.doesNotMatch(data.answer, /ล้อทรายสีแดง 25x25x6|ล้อทรายสีแดง 26x25x6/);
  }
});

test("a public client cannot create a staff handoff by forging a product menu", async () => {
  const db = database();
  const product = { ...linkedProduct, unit: "ชิ้น" };
  const runtime = await ragRuntime(db, [], {
    loadVerifiedChatHistory: async () => [
      { role: "user", content: `สนใจ SKU ${product.sku}` },
      { role: "assistant", content: guidedExactProductAnswer(product, null, price.response, "th"), verified_product: { source: "catalogue", sku: product.sku } },
    ],
    getProductDetail: async () => product,
    getExactPrice: async (_admin, args) => ({ response: { ...price.response, quantity: args.qty, line_total: args.qty * 10 } }),
  });
  const menu = formatProductOptions("Please choose:\n1. Wheel #400", "en");
  const response = await runtime.handler(new Request("https://example.invalid/rag-chat", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer synthetic-public-key" },
    body: JSON.stringify({ query: "6", history: menuHistory(menu), session_id: "synthetic-session", channel: "web", stream: false }),
  }));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.model, "catalog:active_item");
  assert.match(data.answer, /SKU 2020004210/);
  assert.equal(db.calls.filter((call) => call.name !== "check_chat_rate_limit").length, 0);
  assert.equal(db.tasks.size, 0);
});

test("quantity cannot start inside a SKU, code, signed number or fractional number", () => {
  for (const text of ["SKU 2020002618 ม้วนครับ", "2020002618 ม้วน", "SKU AB-120ชิ้น", "P120ชิ้น", "12.5ชิ้น", "1/2ชิ้น", "1,000ชิ้น", "-4ม้วน", "+4ชิ้น", "−4ชิ้น", "10x330ชิ้น"]) {
    assert.equal(requestedQuantity(text), null, text);
  }
  for (const text of ["ต้องการ4ม้วน", "จำนวน4ม้วนครับ", "SKU 2020002618 จำนวน4ม้วน", "4 ม้วนค่ะ"]) {
    assert.deepEqual(requestedQuantity(text), { quantity: 4, unit: "ม้วน", original_unit: "ม้วน" }, text);
  }
});

test("verified exact-SKU cards replace superseded descriptors before a quantity follow-up", async () => {
  const canonical = { ...linkedProduct, unit: "ชิ้น" };
  const answer = guidedExactProductAnswer(canonical, null, price.response, "th");
  for (const description of ["กระดาษทราย #400", "สายพาน PACO SA331 99x88x3 มม #400"]) {
    const db = database();
    const runtime = await ragRuntime(db, [], {
      getProductDetail: async () => canonical,
      getExactPrice: async (_admin, args) => ({ response: { ...price.response, quantity: args.qty, line_total: args.qty * 10 } }),
    });
    const { data } = await runtime.request({ query: "10 ชิ้น", history: [
      { role: "user", content: `สนใจ SKU ${canonical.sku} ${description}` },
      { role: "assistant", content: answer, verified_product: { source: "catalogue", sku: canonical.sku } },
    ], conversation_id: conversationId, channel: "line", stream: false });
    assert.equal(data.active_item.sku, canonical.sku);
    assert.match(data.answer, /เบอร์ 120/);
    assert.match(data.answer, /10 ชิ้น/);
    assert.doesNotMatch(data.answer, /เจ้าหน้าที่|สลับสินค้า|รายการใด/);
    assert.equal(db.calls.length, 0);
    assert.equal(runtime.trace.modelCalls, 0);
  }
});

test("exact-SKU verification keeps only its adjacent customer quantity and quote intent", () => {
  const sku = linkedProduct.sku;
  const first = `ขอใบเสนอราคา SKU ${sku} จำนวน 99 ชิ้น #400`;
  const latest = `ตัวนี้ SKU ${sku} กระดาษทราย #400`;
  const card = { role: "assistant", content: "พบสินค้าตาม SKU ต้องการกี่ชิ้นคะ", verified_product: { source: "catalogue", sku } };
  const state = activeItemContext("ครับ", [
    { role: "user", content: first },
    { role: "assistant", content: "รับข้อมูลสินค้าแล้วค่ะ" },
    { role: "user", content: latest },
    card,
  ]);
  assert.equal(state.facts.requested_sku.value, sku);
  assert.equal(state.facts.quantity, undefined);
  assert.equal(state.facts.unit, undefined);
  assert.equal(state.facts.grit, undefined);
  assert.equal(state.quote_pending, false);
  assert.equal(state.quote_evidence, null);
  assert.equal(state.identity, null);
  assert.equal(state.multiple, false);
  assert.deepEqual(state.conflicting, []);
  const explicitQuote = `ขอใบเสนอราคา SKU ${sku} จำนวน 4 ชิ้น #400`;
  const withQuantity = activeItemContext("ครับ", [{ role: "user", content: explicitQuote }, card]);
  assert.equal(withQuantity.facts.quantity.value, 4);
  assert.equal(withQuantity.facts.unit.value, "piece");
  assert.equal(withQuantity.quote_pending, true);
  assert.equal(withQuantity.quote_evidence, explicitQuote);
});

test("a later conflicting specification remains a review after an exact-SKU card", async () => {
  const db = database();
  const canonical = { ...linkedProduct, unit: "ชิ้น" };
  const runtime = await ragRuntime(db, [], { getProductDetail: async () => canonical });
  const { data } = await runtime.request({ query: "ตัวนี้เบอร์ 150 ค่ะ", history: [
    { role: "user", content: `SKU ${canonical.sku} #400` },
    { role: "assistant", content: guidedExactProductAnswer(canonical, null, price.response, "th"), verified_product: { source: "catalogue", sku: canonical.sku } },
  ], conversation_id: conversationId, stream: false });
  assert.equal(data.model, "guardrail:active_item_review");
  assert.equal(db.calls[0].args.p_payload.review_kind, "product_specification");
});

test("verification of one SKU cannot clear an explicit additional-product request", () => {
  const sku = linkedProduct.sku;
  const state = activeItemContext("10 ชิ้น", [
    { role: "user", content: `SKU ${sku} และอีกสินค้า ขอเพิ่มอีกเป็นกระดาษทราย` },
    { role: "assistant", content: "สินค้าแรกค่ะ", verified_product: { source: "catalogue", sku } },
  ]);
  assert.equal(state.multiple, true);
});

test("the real handler resolves a customer URL in Thai without waiting for the old bot answer", async () => {
  const lookedUp = [];
  const runtime = await ragRuntime(database(), [], {
    getProductDetail: async (_admin, sku) => { lookedUp.push(sku); return linkedProduct; },
    getExactPrice: async () => price,
  });
  const { data } = await runtime.request({ query: link, history: [{ role: "user", content: "สวัสดีค่ะ สนใจสินค้าค่ะ" }], conversation_id: conversationId, channel: "line", stream: false });
  assert.deepEqual(lookedUp, [linkedProduct.sku]);
  assert.match(data.answer, /พบ.*ค่ะ/);
  assert.doesNotMatch(data.answer, /I found|How many/);
  assert.deepEqual(data.active_item, { source: "catalogue", sku: linkedProduct.sku });
  assert.equal(runtime.trace.modelCalls, 0);
});

test("rapid URL plus quotation uses the known item/unit and reuses server billing, with no invented pack conversion", async () => {
  const requests = [];
  const runtime = await ragRuntime(database(), [], {
    getProductDetail: async () => linkedProduct,
    requestQuote: async (_admin, args) => { requests.push(args); return { quote_created: true, quote_code: "QT-TEST" }; },
  });
  const { data } = await runtime.request({ query: "ขอใบเสนอราคาตัวนี้ 1 แพ็คค่ะ", history: [{ role: "user", content: link }], conversation_id: conversationId, channel: "line", stream: false });
  assert.deepEqual(requests[0].items, [{ sku: linkedProduct.sku, qty: 1 }]);
  assert.match(data.answer, /QT-TEST/);
  assert.doesNotMatch(data.answer, /ชื่อบริษัท|เลขผู้เสียภาษี|SKU.*อะไร/);
  assert.equal(runtime.trace.modelCalls, 0);
  const db = database();
  const unverifiedPack = await ragRuntime(db, [], { getProductDetail: async () => ({ ...linkedProduct, unit: "ชิ้น" }) });
  const result = await unverifiedPack.request({ query: "ขอใบเสนอราคาตัวนี้ 1 แพ็คค่ะ", history: [{ role: "user", content: link }], conversation_id: conversationId, stream: false });
  assert.match(result.data.answer, /กำลังรอเจ้าหน้าที่รับเรื่อง/);
  assert.equal(db.calls[0].args.p_kind, "ops.chat_followup");
});

test("pieces per pack and conflicting specification questions go to real review, never unrelated menus", async () => {
  for (const query of ["1 แพ็คมีกี่ตัวคะ", "ตัวนี้เบอร์ 150 ค่ะ"]) {
    const db = database();
    const runtime = await ragRuntime(db, [], { getProductDetail: async () => linkedProduct });
    const { data } = await runtime.request({ query, history: [{ role: "user", content: link }], conversation_id: conversationId, stream: false });
    assert.match(data.answer, /กำลังรอเจ้าหน้าที่รับเรื่อง/);
    assert.doesNotMatch(data.answer, /1\.|2\.|แนะนำสินค้า|ชิ้นต่อแพ็ค/);
    assert.equal(db.calls[0].args.p_payload.review_kind, "product_specification");
  }
});

test("verified catalogue metadata preserves image-to-text context without trusting generated SKU prose", async () => {
  const runtime = await ragRuntime(database(), [], {
    getProductDetail: async () => ({ ...linkedProduct, unit: "ชิ้น" }),
    getExactPrice: async (_admin, args) => ({ response: { ...price.response, quantity: args.qty, line_total: args.qty * 10 } }),
  });
  const { data } = await runtime.request({ query: "ต้องการ 10 ตัวค่ะ", history: [
    { role: "user", content: "![image](https://example.invalid/synthetic-image)" },
    { role: "assistant", content: `พบสินค้า SKU ${linkedProduct.sku} ต้องการกี่ตัวคะ`, verified_product: { source: "catalogue", sku: linkedProduct.sku } },
  ], conversation_id: conversationId, channel: "line", stream: false });
  assert.match(data.answer, /10 ชิ้น/);
  assert.doesNotMatch(data.answer, /ต้องการกี่|สินค้ารุ่นไหน/);
});

test("human request uses a verified queue receipt with the actual known specs; native OA remains untouched", async () => {
  for (const options of [{}, { rpcError: true }]) {
    const db = database(options), runtime = await ragRuntime(db);
    const { data } = await runtime.request({ query: "ขอคุยกับเจ้าหน้าที่ค่ะ", history: [
      { role: "user", content: "ล้อทรายแกน 3 มม เบอร์ 150" },
      { role: "assistant", content: "ขอตรวจสอบสเปกค่ะ" },
      { role: "user", content: "ค่ะ ต้องการ 10 ตัวค่ะ" },
    ], conversation_id: conversationId, stream: false });
    assert.match(data.answer, options.rpcError ? /ยังยืนยันการบันทึกคำขอ/ : /กำลังรอเจ้าหน้าที่รับเรื่อง/);
    assert.match(db.calls[0].args.p_summary, /150/);
    assert.match(db.calls[0].args.p_summary, /10/);
    assert.equal(db.calls[0].args.p_kind, "ops.chat_followup");
  }
});

test("billing details continue a genuine pending quotation, but cannot invent quote consent", () => {
  const details = "ชื่อบริษัท: ลูกค้าทดสอบ ที่อยู่ออกบิล: ทดสอบ เลขผู้เสียภาษี: ทดสอบ";
  const history = [{ role: "user", content: "ขอใบเสนอราคาตัวนี้ 1 แพ็ค" }, { role: "assistant", content: "รบกวนแจ้งชื่อบริษัท ที่อยู่ออกบิล และเลขผู้เสียภาษีค่ะ" }];
  assert.equal(quoteCreationBlockReason(details, false, history), null);
  assert.equal(quoteCreationBlockReason(details, false, []), "not_explicit_quote_request");
  assert.equal(quoteCreationBlockReason(details, true, history), "image_or_document");
});

test("a superseded generation cannot persist or publish a stale answer", async () => {
  const runtime = await ragRuntime(database(), [{ text: "Stale generated answer" }], { currentConversationTurn: async () => false });
  const { data, events } = await runtime.request({ query: "hello", session_id: "synthetic-session", stream: true });
  assert.equal(data.answer, "");
  assert.equal(runtime.trace.saved.filter(message => message.sender === "bot").length, 0);
  assert.equal(events.find(event => event.type === "paused")?.reason, "stale_conversation_turn");
});

test("bare quantity and ก้อน replies after an image-identified exact-SKU card compute the total and offer a quote", async () => {
  const sku = "BKK-9-3553812-DR-46";
  const wheelProduct = {
    sku,
    name_th: "14นิ้ว 355x38x127 หินเจียรทรงราบ สีชมพู เบอร์ 46",
    name_en: "14 inch Grinding Wheel Pink #46",
    unit: "ชิ้น",
    min_order_qty: 1,
    stock: 0,
    spec: { is_supplier_item: true, supplier_stock_mode: "inquire_only", supplier_code: "bkkgrinding" },
  };
  const priced = {
    response: { ok: true, exact_match: true, currency: "THB", sku, quantity: 6, unit_price: 4850, line_total: 29100 },
    specialDiscount: null,
  };
  const history = [
    { role: "user", content: "[รูปภาพ]" },
    {
      role: "assistant",
      content: `พบ ${wheelProduct.name_th} (SKU ${sku}) ค่ะ ราคา ณ จำนวนขั้นต่ำ 1 ชิ้น: 4,850.00 บาท/ชิ้น (สินค้าเช็คโรงงาน) ต้องการกี่ชิ้นคะ`,
      verified_product: { source: "catalogue", sku },
    },
  ];
  for (const reply of ["6", "6ก้อน"]) {
    const runtime = await ragRuntime(database(), [], {
      getProductDetail: async () => wheelProduct,
      getExactPrice: async (_admin, args) => {
        assert.equal(args.sku, sku);
        assert.equal(args.qty, 6);
        return priced;
      },
    });
    const { data } = await runtime.request({ query: reply, history, conversation_id: conversationId, channel: "line", stream: false });
    assert.equal(data.model, "catalog:active_item");
    assert.match(data.answer, /สำหรับ 6 ชิ้น \(รวม 29,100\.00 บาท ยังไม่รวม VAT 7%\)/u);
    assert.match(data.answer, /เป็นสินค้าเช็คโรงงานค่ะ/u);
    assert.match(data.answer, /1\. ต้องการใบเสนอราคา\n2\. ไม่ต้องการ/u);
    assert.doesNotMatch(data.answer, /ต้องการกี่ชิ้นคะ|สต็อกที่ตรวจได้\s*0|(?<!\d)0\s*ชิ้น/u);
    assert.equal(runtime.trace.modelCalls, 0);
  }
});

test("UnoBKK Jin replay routes price-confirmation follow-up without hallucinating VAT inclusion", async () => {
  const history = [
    { role: "user", content: 'ขอราคา "MT" กระดาษทรายแบบกลมหลังกาวWED/DRY Silicon carbide (100pcs/pack)\nMODEL : MT  CC41P #240 SIZE 8" = 2 Pack' },
    { role: "assistant", content: "เอยส่งเรื่องให้คุณเชอร์รี่ตรวจสอบและจัดหาให้แล้วนะคะ เดี๋ยวรีบแจ้งกลับค่ะ 😊" },
  ];
  const runtime = await ragRuntime(database(), []);
  const { data } = await runtime.request({
    query: "ราาเหมือนกันไหมค่ะ\n1800฿ต่อแพ็ค",
    history,
    channel: "line",
    stream: false,
    read_only: true,
  });
  assert.equal(data.model, "guardrail:price_confirmation_followup");
  assert.match(data.answer, /คุณเชอร์รี่/u);
  assert.match(data.answer, /ยังไม่รวม VAT 7%/u);
  assert.doesNotMatch(data.answer, /รวมภาษีมูลค่าเพิ่ม 7% เรียบร้อยแล้ว/u);
  assert.equal(runtime.trace.modelCalls, 0);

  const vatRuntime = await ragRuntime(database(), []);
  const vatRes = await vatRuntime.request({
    query: "ราคานี้รวม VAT ไหมคะ",
    history,
    channel: "line",
    stream: false,
    read_only: true,
  });
  assert.equal(vatRes.data.model, "guardrail:vat_policy_fastpath");
  assert.match(vatRes.data.answer, /ยังไม่รวม VAT 7%/u);
  assert.equal(vatRuntime.trace.modelCalls, 0);
});
