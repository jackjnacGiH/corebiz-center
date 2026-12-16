import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import {
  hasCriticalClaim,
  inspectImageTurn,
  sanitizeImageProductQuery,
} from "../supabase/functions/_shared/critical-company-info.mjs";
import {
  createFactLedger,
  recordProductRows,
} from "../supabase/functions/_shared/fact-ledger.mjs";
import { routeLatestTurn } from "../supabase/functions/_shared/latest-turn-context.mjs";
import { conversationId, database } from "./helpers/critical-company-fixtures.mjs";
import { ragRuntime } from "./helpers/rag-critical-runtime.mjs";

const SCOTCH_IMG_URL =
  "https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/pending-ce5wbows/1780372394428-tilgx7.jpg";

test("hasCriticalClaim allows verified product image URLs with timestamps while still blocking unverified URLs/phones", () => {
  const ledger = createFactLedger();
  recordProductRows(ledger, [
    {
      sku: "2020002621",
      name_th: "ม้วนใยขัดสังเคราะห์ สก๊อตไบร์ท สีแดง 6นิ้วx10M. #400",
      unit: "ม้วน",
      image_thumb: SCOTCH_IMG_URL,
      images: [SCOTCH_IMG_URL],
    },
  ]);

  assert.ok(ledger.allowedImageUrls.has(SCOTCH_IMG_URL));
  const replyWithThumb = `![ม้วนใยขัดสังเคราะห์ สก๊อตไบร์ท สีแดง 6นิ้วx10M. #400](${SCOTCH_IMG_URL})\nพบ ม้วนใยขัดสังเคราะห์ สก๊อตไบร์ท สีแดง 6นิ้วx10M. #400 (SKU 2020002621) ค่ะ ราคา 1,800.00 บาท/ม้วน`;
  assert.equal(
    hasCriticalClaim(replyWithThumb, {
      allowedNumbers: ["2020002621"],
      allowedImageUrls: [...ledger.allowedImageUrls],
    }),
    false,
  );

  // Security invariant: unallowlisted URLs with long digit sequences, phones, and bank numbers stay blocked.
  assert.equal(
    hasCriticalClaim(
      "![unverified](https://evil.example/1780372394428-fake.jpg)",
      { allowedImageUrls: [...ledger.allowedImageUrls] },
    ),
    true,
  );
  assert.equal(
    hasCriticalClaim(
      `เลขที่บัญชี ${SCOTCH_IMG_URL} ติดต่อ 089-999-9999`,
      { allowedImageUrls: [...ledger.allowedImageUrls] },
    ),
    true,
  );
});

test("inspectImageTurn and sanitizeImageProductQuery classify product_with_text, product_no_text, payment_receipt, and salary_or_financial_doc cleanly", () => {
  assert.deepEqual(inspectImageTurn("", "product_with_text"), {
    answer: "",
    review: false,
    kind: "image_review",
  });
  assert.deepEqual(inspectImageTurn("[[IMAGE:product_no_text]] ม้วนใยขัดสีแดง ขอทราบขนาดและเบอร์", "product_no_text"), {
    answer: "ม้วนใยขัดสีแดง ขอทราบขนาดและเบอร์",
    review: false,
    kind: "image_review",
  });

  const slipCheck = inspectImageTurn("", "payment_receipt");
  assert.equal(slipCheck.review, true);
  assert.equal(slipCheck.kind, "payment_receipt");

  const salaryCheck = inspectImageTurn("", "salary_or_financial_doc");
  assert.equal(salaryCheck.review, true);
  assert.equal(salaryCheck.kind, "image_review");

  assert.equal(
    inspectImageTurn("[[IMAGE:product_with_text]] text", "salary_or_financial_doc").review,
    true,
  );

  assert.equal(
    sanitizeImageProductQuery("  ม้วนใยขัดสก๊อตไบร์ท ใยขัดสังเคราะห์ สีแดง #400 ราคา 1,800 บาท https://jnac.online/x  "),
    "ม้วนใยขัดสก๊อตไบร์ท ใยขัดสังเคราะห์ สีแดง #400",
  );
  assert.equal(sanitizeImageProductQuery("SKU 2020002621 ม้วนใยขัด สีแดง #400"), "SKU 2020002621 ม้วนใยขัด สีแดง #400");
  assert.equal(sanitizeImageProductQuery("โอนเงินสำเร็จ เลขบัญชี 123-4-56789-0"), "");
  assert.equal(sanitizeImageProductQuery("สลิปเงินเดือน ประจำเดือน ธ.ค."), "");
  assert.equal(sanitizeImageProductQuery("โทร 081-234-5678"), "");
});

test("ragRuntime resolves product_with_text image (15:29 Scotch-Brite roll) with exact price and image_thumb without false escalation", async () => {
  const dispatched = [];
  const productRow = {
    sku: "2020002621",
    name_th: "ม้วนใยขัดสังเคราะห์ สก๊อตไบร์ท สีแดง 6นิ้วx10M. #400",
    unit: "ม้วน",
    min_order_qty: 1,
    stock: 10,
    image_thumb: SCOTCH_IMG_URL,
  };
  const db = database();
  const runtime = await ragRuntime(
    db,
    [
      {
        tools: [
          {
            name: "classify_inbound_image",
            args: {
              kind: "product_with_text",
              product_search_query: "ม้วนใยขัดสก๊อตไบร์ท ใยขัดสังเคราะห์ สีแดง #400",
            },
          },
          {
            name: "find_products",
            args: { query: "ม้วนใยขัดสก๊อตไบร์ท ใยขัดสังเคราะห์ สีแดง #400" },
          },
        ],
      },
      {
        tools: [{ name: "get_exact_price", args: { sku: "2020002621", qty: 1 } }],
      },
      {
        text: `![${productRow.name_th}](${SCOTCH_IMG_URL})\nพบ ${productRow.name_th} (SKU 2020002621) ค่ะ ราคา 1,800.00 บาท/ม้วน`,
      },
    ],
    {
      dispatchTool: async (_admin, name, args) => {
        dispatched.push({ name, args });
        if (name === "find_products") {
          return {
            response: { ok: true, count: 1, products: [productRow], selection_required: false },
          };
        }
        if (name === "get_exact_price") {
          return {
            response: { ok: true, exact_match: true, currency: "THB", sku: "2020002621", quantity: 1, unit_price: 1800, line_total: 1800 },
          };
        }
        throw Error(`Unexpected tool ${name}`);
      },
    },
  );

  const { data } = await runtime.request({
    query: "",
    images: [{ mimeType: "image/jpeg", data: "dGVzdA==" }],
    conversation_id: conversationId,
    channel: "line",
    stream: false,
  });

  assert.equal(dispatched.length, 2);
  assert.equal(dispatched[0].name, "find_products");
  assert.equal(dispatched[1].name, "get_exact_price");
  assert.equal(data.verbatim, false);
  assert.deepEqual(data.active_item, { source: "catalogue", sku: "2020002621" });
  assert.match(data.answer, /2020002621/);
  assert.doesNotMatch(data.answer, /เจ้าหน้าที่ตรวจสอบ/);
  assert.equal(db.calls.length, 0);

  // Turn 2: customer immediately follows up with "มีจำหน่ายไหมครับ" after the image reply.
  // With active_item persisted as verified_product, ragRuntime resolves SKU 2020002621 deterministically.
  const followUpRuntime = await ragRuntime(database(), [], {
    getProductDetail: async (_admin, sku) => {
      assert.equal(sku, "2020002621");
      return { ...productRow, stock: 27, inventory: [{ quantity: 27, reserved: 0 }] };
    },
    getExactPrice: async (_admin, args) => {
      assert.equal(args.sku, "2020002621");
      return {
        response: { ok: true, exact_match: true, currency: "THB", sku: "2020002621", quantity: 1, unit_price: 1200, line_total: 1200 },
        specialDiscount: null,
      };
    },
  });
  const followUpRes = await followUpRuntime.request({
    query: "มีจำหน่ายไหมครับ",
    history: [
      { role: "user", content: "![image](https://example.invalid/scotch.jpg)" },
      { role: "assistant", content: data.answer, verified_product: data.active_item },
    ],
    conversation_id: conversationId,
    channel: "line",
    stream: false,
  });
  assert.equal(followUpRes.data.model, "catalog:active_item");
  assert.match(followUpRes.data.answer, /ม้วนใยขัดสังเคราะห์ สก๊อตไบร์ท สีแดง 6นิ้วx10M\. #400/);
  assert.match(followUpRes.data.answer, /2020002621/);
  assert.match(followUpRes.data.answer, /1,200\.00/);
});

test("ragRuntime deterministically triggers find_products when product_with_text provides product_search_query without calling find_products", async () => {
  const dispatched = [];
  const productRow = {
    sku: "2020002621",
    name_th: "ม้วนใยขัดสังเคราะห์ สก๊อตไบร์ท สีแดง 6นิ้วx10M. #400",
    unit: "ม้วน",
    min_order_qty: 1,
    stock: 10,
    image_thumb: SCOTCH_IMG_URL,
  };
  const db = database();
  const runtime = await ragRuntime(
    db,
    [
      {
        tools: [
          {
            name: "classify_inbound_image",
            args: {
              kind: "product_with_text",
              product_search_query: "ม้วนใยขัดสก๊อตไบร์ท สีแดง #400",
            },
          },
        ],
      },
      {
        text: "พบ ม้วนใยขัดสังเคราะห์ สก๊อตไบร์ท สีแดง 6นิ้วx10M. #400 (SKU 2020002621) ค่ะ ต้องการสอบถามราคาหรือจำนวนไหมคะ",
      },
    ],
    {
      dispatchTool: async (_admin, name, args) => {
        dispatched.push({ name, args });
        if (name === "find_products") {
          return {
            response: { ok: true, count: 1, products: [productRow], selection_required: false },
          };
        }
        throw Error(`Unexpected tool ${name}`);
      },
    },
  );

  const { data } = await runtime.request({
    query: "",
    images: [{ mimeType: "image/jpeg", data: "dGVzdA==" }],
    conversation_id: conversationId,
    channel: "line",
    stream: false,
  });

  assert.deepEqual(dispatched, [
    { name: "find_products", args: { query: "ม้วนใยขัดสก๊อตไบร์ท สีแดง #400" } },
  ]);
  assert.equal(data.verbatim, false);
  assert.match(data.answer, /2020002621/);
  assert.equal(db.calls.length, 0);
});

test("ragRuntime blocks tools and avoids product lookup for salary_or_financial_doc, and handles product_no_text politely", async () => {
  const salaryDb = database();
  const salaryRuntime = await ragRuntime(salaryDb, [
    {
      tools: [
        { name: "classify_inbound_image", args: { kind: "salary_or_financial_doc" } },
        { name: "find_products", args: { query: "should_not_run" } },
      ],
    },
  ]);
  const salaryRes = await salaryRuntime.request({
    query: "",
    images: [{ mimeType: "image/png", data: "dGVzdA==" }],
    conversation_id: conversationId,
    channel: "line",
    stream: false,
  });
  assert.deepEqual(salaryRuntime.trace.dispatched, []);
  assert.equal(salaryRes.data.verbatim, true);
  assert.equal(salaryDb.calls[0].args.p_payload.review_kind, "image_review");
  assert.doesNotMatch(salaryRes.data.answer, /ฝ่ายบัญชี.*เรียบร้อย/);

  const noTextDb = database();
  const noTextRuntime = await ragRuntime(noTextDb, [
    {
      tools: [{ name: "classify_inbound_image", args: { kind: "product_no_text" } }],
    },
    {
      text: "จากภาพเป็นม้วนใยขัดสีแดงค่ะ เนื่องจากไม่เห็นข้อความระบุรุ่น/ขนาด/เบอร์ รบกวนแจ้งขนาดและเบอร์ที่ต้องการเพิ่มเติมนะคะ",
    },
  ]);
  const noTextRes = await noTextRuntime.request({
    query: "",
    images: [{ mimeType: "image/jpeg", data: "dGVzdA==" }],
    conversation_id: conversationId,
    channel: "line",
    stream: false,
  });
  assert.equal(noTextRes.data.verbatim, false);
  assert.match(noTextRes.data.answer, /ขนาดและเบอร์/);
  assert.equal(noTextDb.calls.length, 0);
});

test("latest-turn-context keeps verified_product for 'มีจำหน่ายไหมครับ' follow-up without breaking cold starts", () => {
  const afterImageRoute = routeLatestTurn("มีจำหน่ายไหมครับ", [
    { role: "user", content: "![image](https://example.invalid/scotch.jpg)" },
    {
      role: "assistant",
      content: "พบ ม้วนใยขัดสังเคราะห์ สก๊อตไบร์ท สีแดง 6นิ้วx10M. #400 ค่ะ",
      verified_product: { source: "catalogue", sku: "2020002621" },
    },
  ]);
  assert.equal(afterImageRoute.kind, "follow_up");
  assert.equal(afterImageRoute.history.length, 1);
  assert.equal(afterImageRoute.history[0].verified_product?.sku, "2020002621");

  const coldStartRoute = routeLatestTurn("มีจำหน่ายไหมครับ", []);
  assert.equal(coldStartRoute.kind, "independent");
  assert.deepEqual(coldStartRoute.history, []);
});

test("line-webhook suppresses generic follow-up ONLY when prior image is still unreplied", async () => {
  const source = stripTypeScriptTypes(
    readFileSync(new URL("../supabase/functions/line-webhook/index.ts", import.meta.url), "utf8"),
  ).replace(/\r\n/g, "\n");
  const extract = (name) => {
    const asyncSig = `async function ${name}(`;
    const syncSig = `function ${name}(`;
    const start = source.indexOf(asyncSig) >= 0 ? source.indexOf(asyncSig) : source.indexOf(syncSig);
    const next = source.indexOf("\n}\n", start);
    assert.ok(start >= 0 && next > start, name);
    return source.slice(start, next + 2);
  };
  const code = `${extract("isGenericImageFollowUp")}\n${extract("hasUnrepliedRecentCustomerImage")}\nreturn { isGenericImageFollowUp, hasUnrepliedRecentCustomerImage };`;
  const { isGenericImageFollowUp, hasUnrepliedRecentCustomerImage } = new Function("IMAGE_FOLLOWUP_WINDOW_MS", "console", code)(
    12_000,
    console,
  );

  assert.equal(isGenericImageFollowUp("มีจำหน่ายไหมครับ"), true);
  assert.equal(isGenericImageFollowUp("ขอราคาหน่อยค่ะ"), true);
  assert.equal(isGenericImageFollowUp("SA331 5 นิ้ว #400"), false);

  const mockAdmin = (rows) => ({
    from: () => {
      const b = {
        select: () => b,
        eq: () => b,
        order: () => b,
        limit: async () => ({ data: rows, error: null }),
      };
      return b;
    },
  });

  const now = new Date().toISOString();
  assert.equal(
    await hasUnrepliedRecentCustomerImage(
      mockAdmin([
        { id: "2", sender_type: "customer", content_type: "text", external_msg_id: "cur", created_at: now },
        { id: "1", sender_type: "customer", content_type: "image", external_msg_id: "img1", created_at: now },
      ]),
      conversationId,
      "cur",
    ),
    true,
  );
  assert.equal(
    await hasUnrepliedRecentCustomerImage(
      mockAdmin([
        { id: "3", sender_type: "customer", content_type: "text", external_msg_id: "cur", created_at: now },
        { id: "2", sender_type: "bot", content_type: "text", external_msg_id: "bot1", created_at: now },
        { id: "1", sender_type: "customer", content_type: "image", external_msg_id: "img1", created_at: now },
      ]),
      conversationId,
      "cur",
    ),
    false,
  );
});
