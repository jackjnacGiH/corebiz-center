import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import {
  DEFAULT_GENERIC_VARIANTS,
  DEFAULT_PRODUCT_VARIANTS,
  DEFAULT_SPOTLIGHT_VARIANTS,
  buildCleanSpecSummary,
  buildLineProactivePayload,
  chooseProductStrategy,
  computeFollowupTiming,
  extractCandidateProductSignals,
  isWithinBusinessHoursBangkok,
  pickCopyVariant,
  shouldSkipConversationForFollowup,
  stripPriceMentions,
  toLineCompatibleImageUrl,
} from "../supabase/functions/_shared/proactive-followup.mjs";
import { buildCorsHeaders, requireStaff, timingSafeEqualStr } from "../supabase/functions/_shared/staff-auth.mjs";

const DAY_MS = 86_400_000;

function baseConv(overrides = {}) {
  return {
    id: "conv-1",
    channel: "line",
    external_id: "U1234567890",
    customer_id: null,
    display_name: "สมชาย",
    alias_name: null,
    status: "open",
    bot_enabled: true,
    proactive_followup_muted: false,
    last_customer_message_at: new Date(Date.now() - 4 * DAY_MS).toISOString(),
    last_message_at: new Date(Date.now() - 4 * DAY_MS).toISOString(),
    last_message_preview: "ขอรายละเอียดสินค้าตัวนี้หน่อยครับ",
    ...overrides,
  };
}

test("shouldSkipConversationForFollowup filters ineligible and closed-deal rooms", () => {
  assert.equal(shouldSkipConversationForFollowup(baseConv()).skip, false);
  assert.equal(shouldSkipConversationForFollowup(baseConv({ channel: "messenger" })).reason, "not_line_channel");
  assert.equal(shouldSkipConversationForFollowup(baseConv({ bot_enabled: false })).reason, "bot_disabled");
  assert.equal(shouldSkipConversationForFollowup(baseConv({ proactive_followup_muted: true })).reason, "muted");
  assert.equal(shouldSkipConversationForFollowup(baseConv({ status: "resolved" })).reason, "resolved");
  assert.equal(shouldSkipConversationForFollowup(baseConv({ last_message_preview: "แจ้งเลขขนส่งค่ะ..https://app.iship.cloud/tracking?track=TH123" })).reason, "shipped_or_tracking");
  assert.equal(shouldSkipConversationForFollowup(baseConv({ last_message_preview: "วันจันทร์จัดส่งให้ค่ะ" })).reason, "shipped_or_tracking");
  assert.equal(shouldSkipConversationForFollowup(baseConv({ last_message_preview: "เอยส่งเรื่องให้ฝ่ายบัญชีตรวจสอบเรียบร้อยแล้วนะคะ" })).reason, "paid_or_accounting_review");
  assert.equal(shouldSkipConversationForFollowup(baseConv({ last_message_preview: "ไม่ต้องทักมาแล้วค่ะ" })).reason, "opt_out");
  assert.equal(shouldSkipConversationForFollowup(baseConv(), [{ content: "ตรวจสอบสลิปเรียบร้อยค่ะ" }]).reason, "paid_or_accounting_review");
});

test("computeFollowupTiming enforces recurring 3-day cadence, cooldown, max attempts, and cycle reset", () => {
  const now = Date.parse("2026-12-23T03:00:00Z");
  const settings = { interval_days: 3, max_quiet_days: 30, max_attempts_per_cycle: 3 };

  const tooRecent = baseConv({ last_customer_message_at: new Date(now - 2 * DAY_MS).toISOString(), last_message_at: new Date(now - 2 * DAY_MS).toISOString() });
  assert.equal(computeFollowupTiming(tooRecent, settings, [], now).reason, "too_recent");

  const round1 = baseConv({ last_customer_message_at: new Date(now - 3.5 * DAY_MS).toISOString(), last_message_at: new Date(now - 3.5 * DAY_MS).toISOString() });
  assert.deepEqual(computeFollowupTiming(round1, settings, [], now).attemptNumber, 1);
  assert.equal(computeFollowupTiming(round1, settings, [], now).eligible, true);

  // Pending or in-flight sending item blocks duplicate
  assert.equal(computeFollowupTiming(round1, settings, [{ status: "pending", sent_at: null }], now).reason, "already_pending");
  assert.equal(computeFollowupTiming(round1, settings, [{ status: "sending", sent_at: null }], now).reason, "already_pending");

  // Staff replied 1 day ago -> cooldown active
  const recentStaffReply = baseConv({ last_customer_message_at: new Date(now - 4 * DAY_MS).toISOString(), last_message_at: new Date(now - 1 * DAY_MS).toISOString() });
  assert.equal(computeFollowupTiming(recentStaffReply, settings, [], now).reason, "cooldown_active");

  // Round 1 sent 3.2 days ago -> Round 2 eligible
  const round2 = baseConv({ last_customer_message_at: new Date(now - 7 * DAY_MS).toISOString(), last_message_at: new Date(now - 3.2 * DAY_MS).toISOString() });
  const r2Timing = computeFollowupTiming(round2, settings, [{ status: "sent", sent_at: new Date(now - 3.2 * DAY_MS).toISOString() }], now);
  assert.equal(r2Timing.eligible, true);
  assert.equal(r2Timing.attemptNumber, 2);

  // Max attempts reached
  const maxSent = [1, 2, 3].map((i) => ({ status: "sent", sent_at: new Date(now - i * 4 * DAY_MS).toISOString() }));
  const old = baseConv({ last_customer_message_at: new Date(now - 15 * DAY_MS).toISOString(), last_message_at: new Date(now - 4 * DAY_MS).toISOString() });
  assert.equal(computeFollowupTiming(old, settings, maxSent, now).reason, "max_attempts_reached");
});

test("extractCandidateProductSignals cleans domain-prefixed SKUs and prioritizes quotes and metadata", () => {
  const memory = {
    structured_state: {
      products: [
        { sku: "WWW.JNAC.CO.TH/16772951", name: "หินขัดแม่พิมพ์" },
        { sku: "X871K", name: "ผ้าทรายสายพาน" },
      ],
    },
  };
  const recentMessages = [
    { metadata: { active_item: { sku: "ACT-001" }, tool_calls: [{ name: "find_products", args: { query: "ล้อทราย 4 นิ้ว" } }] } },
  ];
  const signals = extractCandidateProductSignals(memory, recentMessages, ["QT-SKU-9"]);
  assert.deepEqual(signals.skus, ["QT-SKU-9", "ACT-001", "X871K", "16772951"]);
  assert.deepEqual(signals.keywords, ["ล้อทราย 4 นิ้ว", "ผ้าทรายสายพาน", "หินขัดแม่พิมพ์"]);
});

test("toLineCompatibleImageUrl converts Supabase Storage webp URLs to JPEG render URLs", () => {
  const raw = "https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/abc/item.webp";
  assert.equal(
    toLineCompatibleImageUrl(raw),
    "https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/render/image/public/products/abc/item.webp?width=800&quality=80",
  );
  assert.equal(toLineCompatibleImageUrl("http://insecure.example/a.jpg"), null);
  assert.equal(toLineCompatibleImageUrl("/relative/path.png"), null);
  assert.equal(toLineCompatibleImageUrl("https://cdn.example.com/photo.jpg"), "https://cdn.example.com/photo.jpg");
});

test("stripPriceMentions and buildCleanSpecSummary never leak prices", () => {
  assert.equal(stripPriceMentions("ราคาพิเศษ 250 บาท/ชิ้น\nขนาด 4 นิ้ว #120"), "ขนาด 4 นิ้ว #120");
  assert.equal(stripPriceMentions("฿1,200 ลดเหลือ 990.-"), "");
  const spec = buildCleanSpecSummary({
    brand: "BORIDE",
    price: 9999,
    description_th: "- ชนิดเม็ดทราย: Aluminum Oxide\n- ราคา: 350 บาท/ชิ้น\n- ขนาด: 2\"x50Y",
    feature_tags: ["Steel", "Stainless"],
  });
  assert.match(spec, /BORIDE/);
  assert.match(spec, /Aluminum Oxide/);
  assert.doesNotMatch(spec, /9999|350|ราคา|บาท|฿|THB/i);
});

test("chooseProductStrategy rotates from interested product to same-group high-stock and global spotlight", () => {
  const p1 = { id: "p1", group_id: "g1", sku: "SKU1" };
  const g2 = { id: "g2", group_id: "g1", sku: "SKU2" };
  const top = { id: "top1", group_id: "g9", sku: "TOP1" };

  assert.equal(chooseProductStrategy({ attemptNumber: 1, matchedProduct: p1, groupHighStockProducts: [g2], globalHighStockProducts: [top] }).strategy, "interested_product");
  assert.equal(chooseProductStrategy({ attemptNumber: 2, matchedProduct: p1, groupHighStockProducts: [g2], globalHighStockProducts: [top], previouslyShownProductIds: ["p1"] }).strategy, "group_high_stock");
  assert.equal(chooseProductStrategy({ attemptNumber: 2, matchedProduct: p1, groupHighStockProducts: [], globalHighStockProducts: [top], previouslyShownProductIds: ["p1"] }).strategy, "high_stock_spotlight");
  assert.equal(chooseProductStrategy({ attemptNumber: 1, matchedProduct: null, groupHighStockProducts: [], globalHighStockProducts: [top], allowHighStockSpotlight: false }).strategy, "generic_checkin");
});

test("buildLineProactivePayload emits exactly 1 LINE message with Quick Replies <= 20 chars and zero price", () => {
  const product = { id: "p1", sku: "JB5-40", name_th: "ผ้าทรายม้วนนิ่ม JB-5 2x50Y #40", price: 1250 };
  const msg = pickCopyVariant(DEFAULT_PRODUCT_VARIANTS, "conv-1:t1", 1, { customerName: "", productName: product.name_th });
  assert.match(msg, /คุณลูกค้า/);
  assert.doesNotMatch(msg, /1250|ราคา|บาท|฿/);

  const flexPayload = buildLineProactivePayload({
    strategy: "interested_product",
    product,
    messageText: msg,
    specSummary: "แบรนด์: JNAC\nเหมาะกับ: Steel, Wood",
    imageUrl: "https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/a/b.webp",
  });
  assert.equal(flexPayload.lineMessages.length, 1);
  assert.equal(flexPayload.lineMessages[0].type, "flex");
  assert.equal(flexPayload.lineMessages[0].contents.hero.url.includes("/render/image/public/"), true);
  assert.equal(flexPayload.quickReplies[0].label, "สนใจสอบถามราคา");
  assert.ok(flexPayload.lineMessages[0].quickReply.items.every((it) => it.action.label.length <= 20));
  assert.doesNotMatch(JSON.stringify(flexPayload), /1250|บาท|฿|THB/);

  const genericText = pickCopyVariant(DEFAULT_GENERIC_VARIANTS, "conv-2:t1", 1, { customerName: "วิชัย" });
  assert.match(genericText, /คุณวิชัย/);
  assert.match(pickCopyVariant(DEFAULT_GENERIC_VARIANTS, "conv-2:t1", 1, { customerName: "น้ำ" }), /คุณน้ำ/);
  assert.match(pickCopyVariant(DEFAULT_GENERIC_VARIANTS, "conv-2:t1", 1, { customerName: "ก้อย" }), /คุณก้อย/);
  assert.match(pickCopyVariant(DEFAULT_GENERIC_VARIANTS, "conv-2:t1", 1, { customerName: "คุณวิชัย" }), /คุณวิชัย/);
  assert.doesNotMatch(pickCopyVariant(DEFAULT_GENERIC_VARIANTS, "conv-2:t1", 1, { customerName: "คุณวิชัย" }), /คุณคุณ/);
  assert.match(pickCopyVariant(DEFAULT_GENERIC_VARIANTS, "conv-2:t1", 1, { customerName: "🔥🔥✨" }), /คุณลูกค้า/);
  const genericPayload = buildLineProactivePayload({ strategy: "generic_checkin", messageText: genericText });
  assert.equal(genericPayload.lineMessages.length, 1);
  assert.equal(genericPayload.lineMessages[0].type, "text");
  assert.ok(genericPayload.lineMessages[0].quickReply.items.length >= 2);
  assert.ok(DEFAULT_SPOTLIGHT_VARIANTS.length >= 3);
});

test("isWithinBusinessHoursBangkok checks Mon-Sat [start, end) in UTC+7", () => {
  // 2026-12-23 is Wednesday
  assert.equal(isWithinBusinessHoursBangkok(new Date("2026-12-23T02:00:00Z"), 9, 18), true); // 09:00 BKK
  assert.equal(isWithinBusinessHoursBangkok(new Date("2026-12-23T01:59:00Z"), 9, 18), false); // 08:59 BKK
  assert.equal(isWithinBusinessHoursBangkok(new Date("2026-12-23T11:00:00Z"), 9, 18), false); // 18:00 BKK
  // 2026-12-20 is Sunday
  assert.equal(isWithinBusinessHoursBangkok(new Date("2026-12-20T04:00:00Z"), 9, 18), false); // Sun 11:00 BKK
});

test("proactive-followup Edge Function rejects unauthorized callers before DB or LINE access", async () => {
  const source = readFileSync(new URL("../supabase/functions/proactive-followup/index.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  const makeDb = (role = "customer") => {
    const calls = [];
    return {
      calls,
      auth: { getUser: async () => ({ data: { user: { id: "u1", is_anonymous: false } }, error: null }) },
      rpc: async (name) => {
        calls.push(`rpc:${name}`);
        if (name === "get_api_secret_internal") return { data: "real-cron-secret", error: null };
        return { data: null, error: null };
      },
      from: (table) => {
        calls.push(`from:${table}`);
        return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => table === "profiles" ? { data: { id: "u1", role, is_active: true }, error: null } : { data: null, error: null },
        };
      },
    };
  };

  const runHandler = async (req, role = "customer") => {
    let handler;
    const db = makeDb(role);
    runInNewContext(compiled, {
      exports: {},
      module: { exports: {} },
      URL, Request, Response, Headers, AbortController, DOMException, setTimeout, clearTimeout,
      console: { info() {}, warn() {}, error() {} },
      Deno: {
        env: { get: (k) => ({ SUPABASE_URL: "https://example.invalid", SUPABASE_SERVICE_ROLE_KEY: "svc-key" }[k]) },
        serve: (fn) => { handler = fn; },
      },
      fetch: async () => { throw new Error("Network forbidden in auth test"); },
      require: (spec) => {
        if (spec.includes("supabase-js")) return { createClient: () => db };
        if (spec.endsWith("staff-auth.mjs")) return { buildCorsHeaders, requireStaff, timingSafeEqualStr };
        if (spec.endsWith("proactive-followup.mjs")) {
          return {
            DEFAULT_GENERIC_VARIANTS, DEFAULT_PRODUCT_VARIANTS, DEFAULT_SPOTLIGHT_VARIANTS,
            buildCleanSpecSummary, buildLineProactivePayload, chooseProductStrategy,
            computeFollowupTiming, extractCandidateProductSignals, isWithinBusinessHoursBangkok,
            pickCopyVariant, shouldSkipConversationForFollowup, toLineCompatibleImageUrl,
          };
        }
        return {};
      },
    });
    const res = await handler(req);
    return { status: res.status, calls: db.calls };
  };

  const rNoAuth = await runHandler(new Request("https://example.invalid", { method: "POST", body: '{"action":"scan"}' }));
  assert.equal(rNoAuth.status, 401);
  assert.deepEqual(rNoAuth.calls, []);

  const rWrongCron = await runHandler(new Request("https://example.invalid", { method: "POST", headers: { "x-followup-key": "wrong" }, body: '{"action":"cron_tick"}' }));
  assert.equal(rWrongCron.status, 403);
  assert.deepEqual(rWrongCron.calls, ["rpc:get_api_secret_internal"]);

  const rCustomer = await runHandler(new Request("https://example.invalid", { method: "POST", headers: { Authorization: "Bearer tok" }, body: '{"action":"scan"}' }), "customer");
  assert.equal(rCustomer.status, 403);
  assert.ok(!rCustomer.calls.includes("from:chat_conversations"));

  const rStaffCron = await runHandler(new Request("https://example.invalid", { method: "POST", headers: { Authorization: "Bearer tok" }, body: '{"action":"cron_tick"}' }), "staff");
  assert.equal(rStaffCron.status, 403);
});

test("proactive-followup send_item atomically claims pending rows and skips bot_disabled rooms", async () => {
  const source = readFileSync(new URL("../supabase/functions/proactive-followup/index.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  const makeStatefulDb = (queueRow, convRow) => {
    const queue = new Map([[queueRow.id, { ...queueRow }]]);
    let pushCalls = 0;
    const db = {
      getPushCalls: () => pushCalls,
      getQueueRow: (id) => queue.get(id),
      incPush: () => { pushCalls++; },
      auth: { getUser: async () => ({ data: { user: { id: "staff-1", is_anonymous: false } }, error: null }) },
      rpc: async () => ({ data: null, error: null }),
      from: (table) => {
        const filters = [];
        let mode = "select";
        let patch = null;
        let wantCount = false;
        const apply = () => {
          if (table === "proactive_followup_settings") return [{ id: true, enabled: true, mode: "queue", daily_cap: 30, send_hour_start: 9, send_hour_end: 18 }];
          if (table === "profiles") return [{ id: "staff-1", role: "admin", is_active: true }];
          if (table === "line_channels") return [{ channel_access_token: "line-tok", is_active: true }];
          if (table === "chat_conversations") return convRow ? [convRow] : [];
          if (table === "proactive_followup_queue") {
            let rows = [...queue.values()];
            for (const [k, v] of filters) rows = rows.filter((r) => r[k] === v);
            if (mode === "update" && patch) {
              return rows.map((r) => {
                Object.assign(r, patch);
                return { ...r };
              });
            }
            return rows.map((r) => ({ ...r }));
          }
          return [];
        };
        const builder = {
          select(_cols, opts) {
            if (opts?.count === "exact") wantCount = true;
            return builder;
          },
          update(obj) { mode = "update"; patch = obj; return builder; },
          insert: async () => ({ error: null }),
          eq(k, v) { filters.push([k, v]); return builder; },
          gte() { return builder; },
          limit() { return builder; },
          maybeSingle: async () => ({ data: apply()[0] ?? null, error: null }),
          then(resolve) {
            const rows = apply();
            resolve(wantCount ? { count: rows.length, data: null, error: null } : { data: rows, error: null });
          },
        };
        return builder;
      },
    };
    return db;
  };

  const makeHandler = (db, fetchFn) => {
    let handler;
    runInNewContext(compiled, {
      exports: {},
      module: { exports: {} },
      URL, Request, Response, Headers, AbortController, DOMException, setTimeout, clearTimeout,
      console: { info() {}, warn() {}, error() {} },
      Deno: {
        env: { get: (k) => ({ SUPABASE_URL: "https://example.invalid", SUPABASE_SERVICE_ROLE_KEY: "svc-key" }[k]) },
        serve: (fn) => { handler = fn; },
      },
      fetch: fetchFn,
      require: (spec) => {
        if (spec.includes("supabase-js")) return { createClient: () => db };
        if (spec.endsWith("staff-auth.mjs")) return { buildCorsHeaders, requireStaff, timingSafeEqualStr };
        if (spec.endsWith("proactive-followup.mjs")) {
          return {
            DEFAULT_GENERIC_VARIANTS, DEFAULT_PRODUCT_VARIANTS, DEFAULT_SPOTLIGHT_VARIANTS,
            buildCleanSpecSummary, buildLineProactivePayload, chooseProductStrategy,
            computeFollowupTiming, extractCandidateProductSignals, isWithinBusinessHoursBangkok,
            pickCopyVariant, shouldSkipConversationForFollowup, toLineCompatibleImageUrl,
          };
        }
        return {};
      },
    });
    return handler;
  };

  const anchor = new Date(Date.now() - 4 * DAY_MS).toISOString();
  const q1 = {
    id: "q-race-1",
    conversation_id: "c-1",
    cycle_anchor_at: anchor,
    attempt_number: 1,
    strategy: "generic_checkin",
    product_id: null,
    product_sku: null,
    product_name: null,
    product_image_url: null,
    product_spec_summary: null,
    message_text: "สวัสดีค่ะคุณวิชัย",
    quick_replies: [],
    status: "pending",
  };
  const dbRace = makeStatefulDb(q1, baseConv({ id: "c-1", last_customer_message_at: anchor, bot_enabled: true }));
  const handlerRace = makeHandler(dbRace, async () => {
    dbRace.incPush();
    await new Promise((r) => setTimeout(r, 25));
    return new Response("{}", { status: 200 });
  });
  const [r1, r2] = await Promise.all([
    handlerRace(new Request("https://example.invalid", { method: "POST", headers: { Authorization: "Bearer tok" }, body: '{"action":"send_item","queue_id":"q-race-1"}' })),
    handlerRace(new Request("https://example.invalid", { method: "POST", headers: { Authorization: "Bearer tok" }, body: '{"action":"send_item","queue_id":"q-race-1"}' })),
  ]);
  const statuses = [r1.status, r2.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [200, 409]);
  assert.equal(dbRace.getPushCalls(), 1);
  assert.equal(dbRace.getQueueRow("q-race-1").status, "sent");

  const q2 = { ...q1, id: "q-bot-off" };
  const dbOff = makeStatefulDb(q2, baseConv({ id: "c-1", last_customer_message_at: anchor, bot_enabled: false }));
  const handlerOff = makeHandler(dbOff, async () => {
    dbOff.incPush();
    return new Response("{}", { status: 200 });
  });
  const rOff = await handlerOff(new Request("https://example.invalid", { method: "POST", headers: { Authorization: "Bearer tok" }, body: '{"action":"send_item","queue_id":"q-bot-off"}' }));
  assert.equal(rOff.status, 409);
  assert.equal(dbOff.getPushCalls(), 0);
  assert.equal(dbOff.getQueueRow("q-bot-off").status, "skipped");
  assert.equal(dbOff.getQueueRow("q-bot-off").skip_reason, "bot_disabled");
});
