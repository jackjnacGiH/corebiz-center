/**
 * proactive-followup — Proactive LINE Follow-up & Personalized Product Showcase
 *
 * Scans eligible LINE conversations that have been silent for `interval_days` (default 3),
 * extracts the customer's recently interested product (or same-group / high-stock ready-to-ship
 * spotlight on subsequent rounds), generates 1 LINE Flex Card (image + spec + rotating copy +
 * Quick Replies — ZERO price shown), and either queues it for approval (`mode='queue'`) or
 * pushes automatically during Bangkok business hours (`mode='auto'`).
 *
 * Auth: verify_jwt is OFF because pg_cron calls it with `x-followup-key` (Vault secret
 * `PROACTIVE_FOLLOWUP_KEY`). All other callers must pass strict `requireStaff()` Bearer auth.
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildCorsHeaders, requireStaff, timingSafeEqualStr } from "../_shared/staff-auth.mjs";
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
  toLineCompatibleImageUrl,
} from "../_shared/proactive-followup.mjs";

const LINE_PUSH_TIMEOUT_MS = 8_000;
const BATCH_SPACING_MS = 350;
const DAY_MS = 86_400_000;

const PRODUCT_SAFE_COLS = "id,sku,name_th,name_en,description_th,brand,images,feature_tags,group_id,status";

interface FollowupSettings {
  enabled: boolean;
  mode: "queue" | "auto";
  interval_days: number;
  max_quiet_days: number;
  max_attempts_per_cycle: number;
  daily_cap: number;
  send_hour_start: number;
  send_hour_end: number;
  allow_high_stock_spotlight: boolean;
  high_stock_min_qty: number;
  product_variants: string[];
  spotlight_variants: string[];
  generic_variants: string[];
}

interface ProductRow {
  id: string;
  sku: string;
  name_th: string | null;
  name_en: string | null;
  description_th: string | null;
  brand: string | null;
  images: unknown;
  feature_tags: string[] | null;
  group_id: string | null;
  status: string;
}

interface ConversationRow {
  id: string;
  channel: string;
  external_id: string | null;
  customer_id: string | null;
  display_name: string | null;
  alias_name: string | null;
  status: string;
  bot_enabled: boolean | null;
  proactive_followup_muted: boolean;
  last_customer_message_at: string | null;
  last_message_at: string | null;
  last_message_preview: string | null;
}

interface QueueRow {
  id: string;
  conversation_id: string;
  customer_id: string | null;
  cycle_anchor_at: string;
  attempt_number: number;
  strategy: "interested_product" | "group_high_stock" | "high_stock_spotlight" | "generic_checkin";
  product_id: string | null;
  product_sku: string | null;
  product_name: string | null;
  product_image_url: string | null;
  product_spec_summary: string | null;
  message_text: string;
  quick_replies: unknown;
  status: string;
}

function jsonResp(body: unknown, status: number, cors: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...cors },
  });
}

function startOfTodayBangkokIso(nowDate = new Date()): string {
  const bkkMs = nowDate.getTime() + 7 * 3600_000;
  const bkk = new Date(bkkMs);
  bkk.setUTCHours(0, 0, 0, 0);
  return new Date(bkk.getTime() - 7 * 3600_000).toISOString();
}

function firstProductImage(images: unknown): string | null {
  if (!Array.isArray(images)) return null;
  for (const item of images) {
    if (typeof item === "string" && item.trim()) return item.trim();
    if (item && typeof item === "object" && typeof (item as { url?: unknown }).url === "string") {
      const u = String((item as { url: string }).url).trim();
      if (u) return u;
    }
  }
  return null;
}

function normalizeSettings(raw: Record<string, unknown> | null): FollowupSettings {
  const startRaw = Number(raw?.send_hour_start);
  const endRaw = Number(raw?.send_hour_end);
  return {
    enabled: raw?.enabled === true,
    mode: raw?.mode === "auto" ? "auto" : "queue",
    interval_days: Math.max(1, Math.min(60, Number(raw?.interval_days) || 3)),
    max_quiet_days: Math.max(3, Math.min(180, Number(raw?.max_quiet_days) || 30)),
    max_attempts_per_cycle: Math.max(1, Math.min(10, Number(raw?.max_attempts_per_cycle) || 3)),
    daily_cap: Math.max(1, Math.min(500, Number(raw?.daily_cap) || 30)),
    send_hour_start: Math.max(0, Math.min(23, Number.isFinite(startRaw) ? startRaw : 9)),
    send_hour_end: Math.max(1, Math.min(24, Number.isFinite(endRaw) ? endRaw : 18)),
    allow_high_stock_spotlight: raw?.allow_high_stock_spotlight !== false,
    high_stock_min_qty: Math.max(1, Number(raw?.high_stock_min_qty) || 20),
    product_variants: Array.isArray(raw?.product_variants) && raw.product_variants.length > 0
      ? raw.product_variants.map(String)
      : DEFAULT_PRODUCT_VARIANTS,
    spotlight_variants: Array.isArray(raw?.spotlight_variants) && raw.spotlight_variants.length > 0
      ? raw.spotlight_variants.map(String)
      : DEFAULT_SPOTLIGHT_VARIANTS,
    generic_variants: Array.isArray(raw?.generic_variants) && raw.generic_variants.length > 0
      ? raw.generic_variants.map(String)
      : DEFAULT_GENERIC_VARIANTS,
  };
}

async function loadSettings(admin: SupabaseClient): Promise<FollowupSettings> {
  const { data } = await admin.from("proactive_followup_settings").select("*").eq("id", true).maybeSingle();
  return normalizeSettings((data ?? null) as Record<string, unknown> | null);
}

async function countSentToday(admin: SupabaseClient): Promise<number> {
  const since = startOfTodayBangkokIso();
  const { count } = await admin
    .from("proactive_followup_queue")
    .select("id", { count: "exact", head: true })
    .eq("status", "sent")
    .gte("sent_at", since);
  return count ?? 0;
}

async function getActiveLineToken(admin: SupabaseClient): Promise<string | null> {
  const { data, error } = await admin
    .from("line_channels")
    .select("channel_access_token")
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();
  if (error || !data?.channel_access_token) return null;
  return String(data.channel_access_token);
}

async function pushLineMessages(accessToken: string, toUserId: string, messages: unknown[]): Promise<{ ok: boolean; status?: number; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new DOMException("LINE push timed out", "TimeoutError")),
    LINE_PUSH_TIMEOUT_MS,
  );
  try {
    const res = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ to: toUserId, messages }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({})) as { message?: string };
      return { ok: false, status: res.status, error: String(errBody?.message || `line_http_${res.status}`).slice(0, 200) };
    }
    return { ok: true, status: res.status };
  } catch (err) {
    const timedOut = (err as Error)?.name === "TimeoutError" || (err as Error)?.name === "AbortError";
    return { ok: false, error: timedOut ? "line_push_timeout" : "line_push_network_error" };
  } finally {
    clearTimeout(timer);
  }
}

async function loadHighStockProducts(admin: SupabaseClient, minQty: number): Promise<ProductRow[]> {
  const { data: stockRows } = await admin
    .from("storefront_stock_totals")
    .select("product_id,stock_qty")
    .gte("stock_qty", minQty)
    .order("stock_qty", { ascending: false })
    .limit(120);
  if (!stockRows || stockRows.length === 0) return [];
  const ids = stockRows.map((r: { product_id: string }) => r.product_id);
  const { data: products } = await admin
    .from("products")
    .select(PRODUCT_SAFE_COLS)
    .in("id", ids)
    .eq("status", "active");
  if (!products || products.length === 0) return [];
  const byId = new Map<string, ProductRow>();
  for (const p of products as ProductRow[]) {
    if (firstProductImage(p.images)) byId.set(p.id, p);
  }
  const ordered: ProductRow[] = [];
  for (const r of stockRows as Array<{ product_id: string }>) {
    const found = byId.get(r.product_id);
    if (found) ordered.push(found);
  }
  return ordered;
}

async function resolveMatchedProduct(
  admin: SupabaseClient,
  signals: { skus: string[]; keywords: string[] },
): Promise<ProductRow | null> {
  // 1. Exact SKU lookup (case-insensitive)
  for (const sku of signals.skus.slice(0, 6)) {
    const safeSku = sku.replace(/[,()*%]/g, "").trim();
    if (!safeSku) continue;
    const { data } = await admin
      .from("products")
      .select(PRODUCT_SAFE_COLS)
      .ilike("sku", safeSku)
      .eq("status", "active")
      .limit(1)
      .maybeSingle();
    if (data) return data as ProductRow;
  }

  // 2. Keyword fallback on name_th / sku
  for (const kw of signals.keywords.slice(0, 4)) {
    const safeKw = kw.replace(/[,()*%]/g, " ").trim().slice(0, 40);
    if (safeKw.length < 3) continue;
    const { data } = await admin
      .from("products")
      .select(PRODUCT_SAFE_COLS)
      .eq("status", "active")
      .or(`name_th.ilike.%${safeKw}%,sku.ilike.%${safeKw}%`)
      .limit(3);
    if (data && data.length > 0) {
      const withImg = (data as ProductRow[]).find((p) => Boolean(firstProductImage(p.images)));
      return withImg ?? (data[0] as ProductRow);
    }
  }
  return null;
}

async function loadOpenQuoteSkus(admin: SupabaseClient, customerId: string | null): Promise<string[]> {
  if (!customerId) return [];
  const { data: quotes } = await admin
    .from("quotes")
    .select("id")
    .eq("customer_id", customerId)
    .not("status", "in", "(draft,rejected,cancelled,converted)")
    .order("created_at", { ascending: false })
    .limit(3);
  if (!quotes || quotes.length === 0) return [];
  const quoteIds = quotes.map((q: { id: string }) => q.id);
  const { data: items } = await admin
    .from("quote_items")
    .select("sku")
    .in("quote_id", quoteIds)
    .not("sku", "is", null)
    .limit(10);
  return (items ?? []).map((i: { sku: string | null }) => String(i.sku ?? "")).filter(Boolean);
}

function buildCopyAndMetadata(
  conv: ConversationRow,
  settings: FollowupSettings,
  strategy: "interested_product" | "group_high_stock" | "high_stock_spotlight" | "generic_checkin",
  product: ProductRow | null,
  attemptNumber: number,
) {
  const customerName = conv.alias_name || conv.display_name || "";
  const productName = product ? (product.name_th || product.name_en || product.sku) : "";
  const variants = strategy === "generic_checkin"
    ? settings.generic_variants
    : strategy === "interested_product"
    ? settings.product_variants
    : settings.spotlight_variants;
  const messageText = pickCopyVariant(variants, `${conv.id}:${conv.last_customer_message_at ?? ""}`, attemptNumber, {
    customerName,
    productName,
  });
  const specSummary = product ? buildCleanSpecSummary(product) : "";
  const imageUrl = product ? toLineCompatibleImageUrl(firstProductImage(product.images)) : null;
  const payload = buildLineProactivePayload({
    strategy,
    product,
    messageText,
    specSummary,
    imageUrl,
  });
  return { productName, messageText, specSummary, imageUrl, payload };
}

async function runScan(admin: SupabaseClient, settings: FollowupSettings) {
  const nowMs = Date.now();
  const minTimeIso = new Date(nowMs - settings.max_quiet_days * DAY_MS).toISOString();
  const maxTimeIso = new Date(nowMs - settings.interval_days * DAY_MS).toISOString();

  const { data: convs, error: convErr } = await admin
    .from("chat_conversations")
    .select("id,channel,external_id,customer_id,display_name,alias_name,status,bot_enabled,proactive_followup_muted,last_customer_message_at,last_message_at,last_message_preview")
    .eq("channel", "line")
    .eq("bot_enabled", true)
    .eq("proactive_followup_muted", false)
    .neq("status", "resolved")
    .gte("last_customer_message_at", minTimeIso)
    .lte("last_customer_message_at", maxTimeIso)
    .order("last_customer_message_at", { ascending: false })
    .limit(200);
  if (convErr) throw convErr;

  const sentToday = await countSentToday(admin);
  const { count: existingPending } = await admin
    .from("proactive_followup_queue")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");

  const highStockPool = settings.allow_high_stock_spotlight
    ? await loadHighStockProducts(admin, settings.high_stock_min_qty)
    : [];

  const convList = (convs ?? []) as ConversationRow[];
  const convIds = convList.map((c) => c.id);

  // Batch load memory and prior queue attempts
  const memoryByConv = new Map<string, Record<string, unknown>>();
  const queueByConv = new Map<string, Array<{ cycle_anchor_at: string; attempt_number: number; status: string; sent_at: string | null; product_id: string | null }>>();
  if (convIds.length > 0) {
    const [{ data: memRows }, { data: qRows }] = await Promise.all([
      admin.from("bot_conversation_memory").select("conversation_id,structured_state").in("conversation_id", convIds),
      admin.from("proactive_followup_queue").select("conversation_id,cycle_anchor_at,attempt_number,status,sent_at,product_id").in("conversation_id", convIds),
    ]);
    for (const m of (memRows ?? []) as Array<{ conversation_id: string; structured_state: unknown }>) {
      memoryByConv.set(m.conversation_id, m as unknown as Record<string, unknown>);
    }
    for (const q of (qRows ?? []) as Array<{ conversation_id: string; cycle_anchor_at: string; attempt_number: number; status: string; sent_at: string | null; product_id: string | null }>) {
      const arr = queueByConv.get(q.conversation_id) ?? [];
      arr.push(q);
      queueByConv.set(q.conversation_id, arr);
    }
  }

  let queued = 0;
  let skipped = 0;
  const skippedReasons: Record<string, number> = {};
  const addSkip = (reason: string) => {
    skipped++;
    skippedReasons[reason] = (skippedReasons[reason] ?? 0) + 1;
  };

  const remainingBudget = Math.max(0, settings.daily_cap - sentToday - (existingPending ?? 0));
  const insertBudget = Math.max(0, Math.min(remainingBudget, 50));

  for (const conv of convList) {
    if (queued >= insertBudget) break;

    const allPrior = queueByConv.get(conv.id) ?? [];
    const anchorMs = Date.parse(conv.last_customer_message_at ?? "");
    const priorInCycle = allPrior.filter((q) => Math.abs(Date.parse(q.cycle_anchor_at) - anchorMs) < 1000);

    const timing = computeFollowupTiming(conv, settings, priorInCycle, nowMs);
    if (!timing.eligible) {
      addSkip(timing.reason ?? "ineligible_timing");
      continue;
    }

    const { data: recentMsgs } = await admin
      .from("chat_messages")
      .select("content,sender_type,metadata,created_at")
      .eq("conversation_id", conv.id)
      .order("created_at", { ascending: false })
      .limit(8);
    const recentList = (recentMsgs ?? []) as Array<{ content: string | null; sender_type: string; metadata: Record<string, unknown> | null }>;

    const skipCheck = shouldSkipConversationForFollowup(conv, recentList);
    if (skipCheck.skip) {
      addSkip(skipCheck.reason ?? "filtered");
      continue;
    }

    const openQuoteSkus = await loadOpenQuoteSkus(admin, conv.customer_id);
    const signals = extractCandidateProductSignals(memoryByConv.get(conv.id) ?? null, recentList, openQuoteSkus);
    const matchedProduct = await resolveMatchedProduct(admin, signals);
    const groupHighStockProducts = matchedProduct?.group_id
      ? highStockPool.filter((p) => p.group_id === matchedProduct.group_id && p.id !== matchedProduct.id)
      : [];
    const previouslyShownIds = allPrior.map((q) => q.product_id).filter(Boolean) as string[];

    const chosen = chooseProductStrategy({
      attemptNumber: timing.attemptNumber,
      matchedProduct,
      groupHighStockProducts,
      globalHighStockProducts: highStockPool,
      allowHighStockSpotlight: settings.allow_high_stock_spotlight,
      previouslyShownProductIds: previouslyShownIds,
    });

    const built = buildCopyAndMetadata(conv, settings, chosen.strategy, chosen.product as ProductRow | null, timing.attemptNumber);

    const { error: insErr } = await admin.from("proactive_followup_queue").upsert({
      conversation_id: conv.id,
      customer_id: conv.customer_id,
      cycle_anchor_at: conv.last_customer_message_at,
      attempt_number: timing.attemptNumber,
      strategy: chosen.strategy,
      product_id: chosen.product?.id ?? null,
      product_sku: chosen.product?.sku ?? null,
      product_name: built.productName || null,
      product_image_url: built.imageUrl,
      product_spec_summary: built.specSummary || null,
      message_text: built.messageText,
      quick_replies: built.payload.quickReplies,
      status: "pending",
    }, { onConflict: "conversation_id,cycle_anchor_at,attempt_number", ignoreDuplicates: true });

    if (!insErr) queued++;
    else addSkip("insert_error");
  }

  const { count: pendingAfter } = await admin
    .from("proactive_followup_queue")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");

  return {
    ok: true,
    scanned: convList.length,
    queued,
    skipped,
    skipped_reasons: skippedReasons,
    sent_today: sentToday,
    pending_count: pendingAfter ?? 0,
    daily_cap: settings.daily_cap,
  };
}

async function sendQueueItem(
  admin: SupabaseClient,
  queueId: string,
  actorId: string | null,
  lineToken: string,
): Promise<{ ok: boolean; status: string; error?: string }> {
  // Atomically claim the queue item so concurrent send_item / send_batch / cron_tick cannot double-push.
  const { data: claimed, error: claimErr } = await admin
    .from("proactive_followup_queue")
    .update({ status: "sending" })
    .eq("id", queueId)
    .eq("status", "pending")
    .select("*")
    .maybeSingle();
  if (claimErr) return { ok: false, status: "error", error: "queue_claim_failed" };
  if (!claimed) {
    const { data: existing } = await admin
      .from("proactive_followup_queue")
      .select("status")
      .eq("id", queueId)
      .maybeSingle();
    if (!existing) return { ok: false, status: "not_found", error: "queue_item_not_found" };
    return { ok: false, status: String(existing.status), error: `already_${existing.status}` };
  }
  const row = claimed as QueueRow;

  const { data: conv } = await admin
    .from("chat_conversations")
    .select("id,channel,external_id,status,bot_enabled,proactive_followup_muted,last_customer_message_at")
    .eq("id", row.conversation_id)
    .maybeSingle();
  if (!conv || conv.channel !== "line" || !conv.external_id) {
    await admin.from("proactive_followup_queue").update({ status: "skipped", skip_reason: "missing_line_room" }).eq("id", row.id).eq("status", "sending");
    return { ok: false, status: "skipped", error: "missing_line_room" };
  }
  if (conv.bot_enabled !== true) {
    await admin.from("proactive_followup_queue").update({ status: "skipped", skip_reason: "bot_disabled" }).eq("id", row.id).eq("status", "sending");
    return { ok: false, status: "skipped", error: "bot_disabled" };
  }
  if (conv.proactive_followup_muted || conv.status === "resolved") {
    await admin.from("proactive_followup_queue").update({ status: "skipped", skip_reason: conv.proactive_followup_muted ? "muted" : "resolved" }).eq("id", row.id).eq("status", "sending");
    return { ok: false, status: "skipped", error: "room_ineligible" };
  }
  const anchorMs = Date.parse(row.cycle_anchor_at);
  const currentCustMs = Date.parse(String(conv.last_customer_message_at ?? ""));
  if (Number.isFinite(anchorMs) && Number.isFinite(currentCustMs) && currentCustMs > anchorMs + 1000) {
    await admin.from("proactive_followup_queue").update({ status: "skipped", skip_reason: "customer_replied" }).eq("id", row.id).eq("status", "sending");
    return { ok: false, status: "skipped", error: "customer_replied" };
  }

  let product: ProductRow | null = null;
  if (row.product_id) {
    const { data: p } = await admin.from("products").select(PRODUCT_SAFE_COLS).eq("id", row.product_id).maybeSingle();
    if (p) product = p as ProductRow;
  }

  const payload = buildLineProactivePayload({
    strategy: row.strategy,
    product: product ?? (row.product_name ? { id: row.product_id, sku: row.product_sku, name_th: row.product_name } : null),
    messageText: row.message_text,
    specSummary: row.product_spec_summary ?? "",
    imageUrl: row.product_image_url,
  });

  const pushed = await pushLineMessages(lineToken, String(conv.external_id), payload.lineMessages);
  if (!pushed.ok) {
    await admin.from("proactive_followup_queue").update({
      status: "failed",
      error_message: pushed.error ?? "line_push_failed",
    }).eq("id", row.id).eq("status", "sending");
    return { ok: false, status: "failed", error: pushed.error ?? "line_push_failed" };
  }

  const nowIso = new Date().toISOString();
  await admin.from("chat_messages").insert({
    conversation_id: row.conversation_id,
    sender_type: "bot",
    sender_name: "AI (เอย)",
    content: payload.omniChatMarkdown,
    content_type: row.product_image_url ? "image" : "text",
    metadata: {
      model: "followup:proactive_showcase",
      followup_queue_id: row.id,
      strategy: row.strategy,
      attempt_number: row.attempt_number,
      product_id: row.product_id,
      product_sku: row.product_sku,
      product_name: row.product_name,
      quick_replies: payload.quickReplies,
    },
  });

  await admin.from("proactive_followup_queue").update({
    status: "sent",
    sent_at: nowIso,
    sent_by: actorId,
    error_message: null,
  }).eq("id", row.id).eq("status", "sending");

  await admin.from("audit_logs").insert({
    actor_id: actorId,
    action: "chat.proactive_followup.send",
    target_type: "conversation",
    target_id: row.conversation_id,
    detail: { queue_id: row.id, strategy: row.strategy, product_sku: row.product_sku, attempt_number: row.attempt_number },
  });

  return { ok: true, status: "sent" };
}

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req, "x-followup-key");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return jsonResp({ ok: false, error: "method_not_allowed" }, 405, cors);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // Strict fail-closed authentication BEFORE any privileged queries or LINE pushes
  const cronHeader = req.headers.get("x-followup-key");
  let actor: { id: string | null; role: string };
  if (cronHeader !== null) {
    const { data: expectedKey, error: keyErr } = await admin.rpc("get_api_secret_internal", {
      p_name: "PROACTIVE_FOLLOWUP_KEY",
    });
    if (keyErr || !expectedKey || !timingSafeEqualStr(cronHeader, String(expectedKey))) {
      return jsonResp({ ok: false, error: "forbidden" }, 403, cors);
    }
    actor = { id: null, role: "cron" };
  } else {
    const auth = await requireStaff(admin, req, ["owner", "admin", "staff"], serviceKey);
    if (auth.error) return jsonResp({ ok: false, error: auth.error }, auth.status, cors);
    actor = auth.actor;
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return jsonResp({ ok: false, error: "invalid_json" }, 400, cors);
  }
  const action = String(body.action ?? "").trim();

  try {
    const settings = await loadSettings(admin);

    if (action === "scan") {
      const result = await runScan(admin, settings);
      return jsonResp(result, 200, cors);
    }

    if (action === "send_item") {
      const queueId = String(body.queue_id ?? "").trim();
      if (!queueId) return jsonResp({ ok: false, error: "missing_queue_id" }, 400, cors);
      const sentToday = await countSentToday(admin);
      if (sentToday >= settings.daily_cap) {
        return jsonResp({ ok: false, error: "daily_cap_reached", sent_today: sentToday, daily_cap: settings.daily_cap }, 429, cors);
      }
      const token = await getActiveLineToken(admin);
      if (!token) return jsonResp({ ok: false, error: "no_active_line_channel" }, 503, cors);
      const result = await sendQueueItem(admin, queueId, actor.id, token);
      return jsonResp(result, result.ok ? 200 : 409, cors);
    }

    if (action === "send_batch") {
      const sentToday = await countSentToday(admin);
      const available = Math.max(0, settings.daily_cap - sentToday);
      if (available <= 0) {
        return jsonResp({ ok: true, sent: 0, skipped: 0, failed: 0, reason: "daily_cap_reached", sent_today: sentToday, daily_cap: settings.daily_cap }, 200, cors);
      }
      const reqLimit = Math.min(available, Math.max(1, Number(body.limit) || available));
      let query = admin
        .from("proactive_followup_queue")
        .select("id")
        .eq("status", "pending")
        .order("created_at", { ascending: true })
        .limit(reqLimit);
      if (Array.isArray(body.queue_ids) && body.queue_ids.length > 0) {
        query = query.in("id", body.queue_ids.map(String));
      }
      const { data: items } = await query;
      const token = await getActiveLineToken(admin);
      if (!token) return jsonResp({ ok: false, error: "no_active_line_channel" }, 503, cors);

      let sent = 0;
      let skipped = 0;
      let failed = 0;
      for (const item of (items ?? []) as Array<{ id: string }>) {
        if ((await countSentToday(admin)) >= settings.daily_cap) break;
        const res = await sendQueueItem(admin, item.id, actor.id, token);
        if (res.status === "sent") sent++;
        else if (res.status === "skipped") skipped++;
        else failed++;
        await new Promise((r) => setTimeout(r, BATCH_SPACING_MS));
      }
      return jsonResp({ ok: true, sent, skipped, failed, sent_today: sentToday + sent, daily_cap: settings.daily_cap }, 200, cors);
    }

    if (action === "test_send") {
      if (actor.role === "cron") return jsonResp({ ok: false, error: "forbidden" }, 403, cors);
      const conversationId = String(body.conversation_id ?? "").trim();
      if (!conversationId) return jsonResp({ ok: false, error: "missing_conversation_id" }, 400, cors);
      const { data: conv } = await admin
        .from("chat_conversations")
        .select("id,channel,external_id,customer_id,display_name,alias_name,status,bot_enabled,proactive_followup_muted,last_customer_message_at,last_message_at,last_message_preview")
        .eq("id", conversationId)
        .maybeSingle();
      if (!conv || conv.channel !== "line" || !conv.external_id) {
        return jsonResp({ ok: false, error: "line_conversation_not_found" }, 404, cors);
      }

      let product: ProductRow | null = null;
      let strategy: "interested_product" | "group_high_stock" | "high_stock_spotlight" | "generic_checkin" = "interested_product";
      if (body.product_id) {
        const { data: p } = await admin.from("products").select(PRODUCT_SAFE_COLS).eq("id", String(body.product_id)).maybeSingle();
        if (p) product = p as ProductRow;
      } else {
        const [{ data: mem }, { data: recentMsgs }] = await Promise.all([
          admin.from("bot_conversation_memory").select("structured_state").eq("conversation_id", conversationId).maybeSingle(),
          admin.from("chat_messages").select("content,sender_type,metadata,created_at").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(8),
        ]);
        const quoteSkus = await loadOpenQuoteSkus(admin, conv.customer_id);
        const signals = extractCandidateProductSignals((mem ?? null) as Record<string, unknown> | null, (recentMsgs ?? []) as Array<Record<string, unknown>>, quoteSkus);
        product = await resolveMatchedProduct(admin, signals);
        if (!product) {
          const pool = await loadHighStockProducts(admin, settings.high_stock_min_qty);
          if (pool.length > 0) {
            product = pool[0];
            strategy = "high_stock_spotlight";
          } else {
            strategy = "generic_checkin";
          }
        }
      }

      const token = await getActiveLineToken(admin);
      if (!token) return jsonResp({ ok: false, error: "no_active_line_channel" }, 503, cors);
      const built = buildCopyAndMetadata(conv as ConversationRow, settings, strategy, product, 1);
      const pushed = await pushLineMessages(token, String(conv.external_id), built.payload.lineMessages);
      if (!pushed.ok) return jsonResp({ ok: false, error: pushed.error ?? "line_push_failed" }, 502, cors);

      await admin.from("chat_messages").insert({
        conversation_id: conversationId,
        sender_type: "bot",
        sender_name: "AI (เอย)",
        content: built.payload.omniChatMarkdown,
        content_type: built.imageUrl ? "image" : "text",
        metadata: {
          model: "followup:proactive_showcase",
          test_preview: true,
          strategy,
          product_id: product?.id ?? null,
          product_sku: product?.sku ?? null,
          product_name: built.productName || null,
          quick_replies: built.payload.quickReplies,
        },
      });

      await admin.from("audit_logs").insert({
        actor_id: actor.id,
        action: "chat.proactive_followup.test",
        target_type: "conversation",
        target_id: conversationId,
        detail: { strategy, product_sku: product?.sku ?? null },
      });

      return jsonResp({ ok: true, strategy, product_name: built.productName || null, image_url: built.imageUrl }, 200, cors);
    }

    if (action === "cron_tick") {
      if (!["cron", "owner", "admin", "service_role"].includes(actor.role)) {
        return jsonResp({ ok: false, error: "forbidden" }, 403, cors);
      }
      if (!settings.enabled) return jsonResp({ ok: true, skipped: "disabled" }, 200, cors);
      if (!isWithinBusinessHoursBangkok(new Date(), settings.send_hour_start, settings.send_hour_end)) {
        return jsonResp({ ok: true, skipped: "outside_business_hours" }, 200, cors);
      }

      const scanResult = await runScan(admin, settings);
      if (settings.mode !== "auto") {
        return jsonResp({ ok: true, mode: "queue", scan: scanResult }, 200, cors);
      }

      const sentToday = scanResult.sent_today;
      const available = Math.max(0, settings.daily_cap - sentToday);
      if (available <= 0) {
        return jsonResp({ ok: true, mode: "auto", scan: scanResult, sent: 0, reason: "daily_cap_reached" }, 200, cors);
      }
      const token = await getActiveLineToken(admin);
      if (!token) return jsonResp({ ok: false, error: "no_active_line_channel" }, 503, cors);
      const { data: pending } = await admin
        .from("proactive_followup_queue")
        .select("id")
        .eq("status", "pending")
        .order("created_at", { ascending: true })
        .limit(available);

      let sent = 0;
      let skipped = 0;
      let failed = 0;
      for (const item of (pending ?? []) as Array<{ id: string }>) {
        if ((await countSentToday(admin)) >= settings.daily_cap) break;
        const res = await sendQueueItem(admin, item.id, null, token);
        if (res.status === "sent") sent++;
        else if (res.status === "skipped") skipped++;
        else failed++;
        await new Promise((r) => setTimeout(r, BATCH_SPACING_MS));
      }
      return jsonResp({ ok: true, mode: "auto", scan: scanResult, sent, skipped, failed }, 200, cors);
    }

    return jsonResp({ ok: false, error: "unknown_action" }, 400, cors);
  } catch (err) {
    console.error("proactive_followup_error", { action, error: (err as Error)?.message });
    return jsonResp({ ok: false, error: "internal_error" }, 500, cors);
  }
});
