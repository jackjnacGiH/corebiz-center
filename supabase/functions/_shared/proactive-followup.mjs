/**
 * Pure domain helpers for Proactive LINE Follow-up & Personalized Product Showcase.
 * Zero network I/O, zero prices in customer-facing outbound copy, 1 LINE bubble per push.
 */

const DAY_MS = 86_400_000;

const SHIPPED_OR_TRACKING_RE = /แจ้งเลขขนส่ง|tracking|iship\.cloud|เลขพัสดุ|จัดส่งให้(?:แล้ว|ค่ะ|ครับ)|ส่งของให้(?:แล้ว|ค่ะ|ครับ)|วัน(?:จันทร์|อังคาร|พุธ|พฤหัส|ศุกร์|เสาร์|อาทิตย์)จัดส่ง/iu;
const PAID_OR_ACCOUNTING_RE = /ส่งเรื่องให้ฝ่ายบัญชี|ตรวจสอบสลิป|ชำระเงินเรียบร้อย|โอนเงินเรียบร้อย|รับยอดโอน|ได้รับยอดแล้ว/iu;
const OPT_OUT_RE = /ไม่รับข่าวสาร|ไม่ต้องทัก|ยกเลิกแจ้งเตือน|ซื้อที่อื่นแล้ว|ไม่สนใจแล้ว|หยุดส่ง|\bstop\b|\bunsubscribe\b/iu;

const PRICE_LINE_RE = /ราคา|ลดเหลือ|บาท|฿|\bTHB\b|\bprice\b|\d[\d,.]*\s*\.-|\d[\d,.]*\s*\/\s*(?:ชิ้น|แผ่น|ม้วน|กล่อง|ใบ|ชุด|อัน|แพ็ค|แพ็ก|ลัง)/iu;
const PRICE_INLINE_RE = /(?:ราคา(?:\s*พิเศษ|\s*ปกติ|\s*ขาย|\s*สุทธิ|\s*ปลีก|\s*ส่ง)?\s*[:：]?\s*)?(?:฿\s*\d[\d,.]*|\d[\d,.]*\s*(?:บาท|฿|THB|\.-)(?:\s*\/\s*(?:ชิ้น|แผ่น|ม้วน|กล่อง|ใบ|ชุด|อัน|แพ็ค|แพ็ก|ลัง))?)/giu;

const URL_DOMAIN_PREFIX_RE = /^(?:https?:\/\/)?(?:www\.)?[a-z0-9.-]+\.[a-z]{2,}\//i;

export const DEFAULT_PRODUCT_VARIANTS = [
  "สวัสดีค่ะคุณ{ชื่อ} 😊 คุณลูกค้ายังสนใจ {สินค้า} ตัวนี้อยู่ไหมคะ มีข้อมูลสเปกหรือการใช้งานส่วนไหนให้เอยช่วยเพิ่มเติม แจ้งได้เลยนะคะ",
  "คุณ{ชื่อ}คะ 🙏 เอยขออนุญาตติดตามรายการ {สินค้า} ที่เคยสอบถามไว้นะคะ ถ้าต้องการเช็กสเปกหรือให้แนะนำการใช้งาน กดปุ่มด้านล่างได้เลยค่ะ",
  "สวัสดีค่ะคุณ{ชื่อ} หากยังกำลังพิจารณา {สินค้า} อยู่ เอยพร้อมช่วยดูรายละเอียดและเปรียบเทียบรุ่นให้เพิ่มเติมนะคะ ✨",
  "คุณ{ชื่อ}คะ 😊 มีคำถามเพิ่มเติมเกี่ยวกับ {สินค้า} หรืออยากให้เอยช่วยแนะนำเบอร์ที่เหมาะกับชิ้นงานไหมคะ ทักมาได้เลยค่ะ",
];

export const DEFAULT_SPOTLIGHT_VARIANTS = [
  "สวัสดีค่ะคุณ{ชื่อ} 😊 วันนี้เอยขอแนะนำสินค้าพร้อมส่งในสต็อกอย่าง {สินค้า} ค่ะ เผื่อเหมาะกับงานที่กำลังดูแลอยู่ สนใจดูรายละเอียดเพิ่มเติมกดได้เลยนะคะ",
  "คุณ{ชื่อ}คะ ✨ แวะมาแนะนำสินค้ากลุ่มที่เกี่ยวข้องพร้อมส่งค่ะ {สินค้า} งานคุณภาพพร้อมจัดส่งไว หากสนใจสอบถามสเปกทักเอยได้เลยนะคะ",
  "สวัสดีค่ะคุณ{ชื่อ} 🙏 ช่วงนี้ {สินค้า} มีของพร้อมส่งครบนะคะ หากต้องการข้อมูลการใช้งานหรือให้ช่วยคัดรุ่นที่เหมาะกับงาน กดปุ่มสอบถามได้เลยค่ะ",
];

export const DEFAULT_GENERIC_VARIANTS = [
  "สวัสดีค่ะคุณ{ชื่อ} มีอะไรให้เอยช่วยเพิ่มเติมไหมคะ 😊",
  "สวัสดีค่ะคุณ{ชื่อ} 🙏 หากต้องการสอบถามสินค้า งานขัด หรือขอคำแนะนำรุ่นที่เหมาะกับหน้างาน ทักเอยได้ตลอดเลยนะคะ",
  "คุณ{ชื่อ}คะ 😊 ช่วงนี้มีงานขัดหรืองานผลิตส่วนไหนให้เอยช่วยดูสินค้าให้เพิ่มเติมไหมคะ",
];

const STRATEGY_BADGES = {
  interested_product: "สินค้าที่คุณเคยสอบถาม",
  group_high_stock: "สินค้าใกล้เคียงพร้อมส่ง",
  high_stock_spotlight: "สินค้าแนะนำพร้อมส่ง",
  generic_checkin: "ทักทายติดตาม",
};

/**
 * Determine if a conversation must be skipped before sending a proactive follow-up.
 * @param {Record<string, any> | null} conv
 * @param {Array<Record<string, any>>} [recentMessages=[]]
 * @returns {{ skip: boolean, reason: string | null }}
 */
export function shouldSkipConversationForFollowup(conv, recentMessages = []) {
  if (!conv) return { skip: true, reason: "missing_conversation" };
  if (conv.channel !== "line") return { skip: true, reason: "not_line_channel" };
  if (!String(conv.external_id ?? "").trim()) return { skip: true, reason: "missing_line_user_id" };
  if (conv.bot_enabled !== true) return { skip: true, reason: "bot_disabled" };
  if (conv.proactive_followup_muted === true) return { skip: true, reason: "muted" };
  if (conv.status === "resolved") return { skip: true, reason: "resolved" };
  if (!conv.last_customer_message_at || Number.isNaN(Date.parse(conv.last_customer_message_at))) {
    return { skip: true, reason: "missing_last_customer_message_at" };
  }

  const samples = [
    String(conv.last_message_preview ?? ""),
    ...recentMessages.slice(0, 3).map((m) => String(m?.content ?? "")),
  ].filter(Boolean);

  for (const text of samples) {
    if (OPT_OUT_RE.test(text)) return { skip: true, reason: "opt_out" };
  }
  for (const text of samples) {
    if (SHIPPED_OR_TRACKING_RE.test(text)) return { skip: true, reason: "shipped_or_tracking" };
  }
  for (const text of samples) {
    if (PAID_OR_ACCOUNTING_RE.test(text)) return { skip: true, reason: "paid_or_accounting_review" };
  }
  return { skip: false, reason: null };
}

/**
 * Compute recurring 3-day follow-up eligibility for the current customer silence cycle.
 * @param {Record<string, any>} conv
 * @param {Record<string, any>} settings
 * @param {Array<Record<string, any>>} [priorAttemptsInCycle=[]]
 * @param {number} [nowMs=Date.now()]
 */
export function computeFollowupTiming(conv, settings, priorAttemptsInCycle = [], nowMs = Date.now()) {
  const intervalDays = Math.max(1, Number(settings?.interval_days) || 3);
  const maxQuietDays = Math.max(intervalDays, Number(settings?.max_quiet_days) || 30);
  const maxAttempts = Math.max(1, Number(settings?.max_attempts_per_cycle) || 3);

  const cycleAnchorMs = Date.parse(conv?.last_customer_message_at ?? "");
  if (!Number.isFinite(cycleAnchorMs)) {
    return { eligible: false, reason: "missing_last_customer_message_at", attemptNumber: 0, daysSinceCustomer: 0, daysSinceLastTouch: 0 };
  }

  const daysSinceCustomer = (nowMs - cycleAnchorMs) / DAY_MS;
  if (daysSinceCustomer < intervalDays) {
    return { eligible: false, reason: "too_recent", attemptNumber: 0, daysSinceCustomer, daysSinceLastTouch: daysSinceCustomer };
  }
  if (daysSinceCustomer > maxQuietDays) {
    return { eligible: false, reason: "too_old", attemptNumber: 0, daysSinceCustomer, daysSinceLastTouch: daysSinceCustomer };
  }

  const hasPending = priorAttemptsInCycle.some((a) => a?.status === "pending" || a?.status === "sending");
  if (hasPending) {
    return { eligible: false, reason: "already_pending", attemptNumber: 0, daysSinceCustomer, daysSinceLastTouch: 0 };
  }

  const sentAttempts = priorAttemptsInCycle.filter((a) => a?.status === "sent");
  const sentCount = sentAttempts.length;
  if (sentCount >= maxAttempts) {
    return { eligible: false, reason: "max_attempts_reached", attemptNumber: sentCount, daysSinceCustomer, daysSinceLastTouch: 0 };
  }

  let maxPriorSentAtMs = 0;
  for (const a of sentAttempts) {
    const t = Date.parse(a?.sent_at ?? "");
    if (Number.isFinite(t) && t > maxPriorSentAtMs) maxPriorSentAtMs = t;
  }
  const lastMsgMs = Date.parse(conv?.last_message_at ?? "");
  const lastActivityMs = Math.max(
    cycleAnchorMs,
    Number.isFinite(lastMsgMs) ? lastMsgMs : 0,
    maxPriorSentAtMs,
  );
  const daysSinceLastTouch = (nowMs - lastActivityMs) / DAY_MS;
  if (daysSinceLastTouch < intervalDays) {
    return { eligible: false, reason: "cooldown_active", attemptNumber: sentCount + 1, daysSinceCustomer, daysSinceLastTouch };
  }

  return {
    eligible: true,
    reason: null,
    attemptNumber: sentCount + 1,
    daysSinceCustomer,
    daysSinceLastTouch,
  };
}

function cleanCandidateSku(raw) {
  let token = String(raw ?? "").trim();
  if (!token) return "";
  token = token.replace(URL_DOMAIN_PREFIX_RE, "").trim();
  // Reject bare domains or long sentences
  if (!token || token.length < 2 || token.length > 48 || /\s{2,}/.test(token)) return "";
  if (/^https?:/i.test(token) || /^www\./i.test(token)) return "";
  return token;
}

/**
 * Extract ordered SKU and keyword signals from conversation memory, message metadata, and open quotes.
 * @param {Record<string, any> | null} memory
 * @param {Array<Record<string, any>>} [recentMessages=[]]
 * @param {string[]} [openQuoteSkus=[]]
 * @returns {{ skus: string[], keywords: string[] }}
 */
export function extractCandidateProductSignals(memory, recentMessages = [], openQuoteSkus = []) {
  const skus = [];
  const keywords = [];
  const seenSku = new Set();
  const seenKw = new Set();

  const pushSku = (raw) => {
    const clean = cleanCandidateSku(raw);
    if (!clean) return;
    const key = clean.toUpperCase();
    if (seenSku.has(key)) return;
    seenSku.add(key);
    skus.push(clean);
  };
  const pushKeyword = (raw) => {
    const clean = String(raw ?? "").replace(/\s+/g, " ").trim();
    if (!clean || clean.length < 2 || clean.length > 80) return;
    const key = clean.toLowerCase();
    if (seenKw.has(key)) return;
    seenKw.add(key);
    keywords.push(clean);
  };

  // 1. Open quotes (strongest buying intent)
  for (const qSku of openQuoteSkus) {
    pushSku(qSku);
  }

  // 2. Recent message metadata (most recent first)
  for (const msg of recentMessages) {
    const meta = msg?.metadata;
    if (!meta || typeof meta !== "object") continue;
    if (meta.verified_product?.sku) pushSku(meta.verified_product.sku);
    if (meta.active_item?.sku) pushSku(meta.active_item.sku);
    if (meta.product_sku) pushSku(meta.product_sku);
    if (Array.isArray(meta.tool_calls)) {
      for (const tc of meta.tool_calls) {
        if (!tc || typeof tc !== "object") continue;
        const args = tc.args ?? {};
        if (args.sku) pushSku(args.sku);
        if (tc.name === "find_products" && args.query) pushKeyword(args.query);
      }
    }
  }

  // 3. Structured conversation memory (most recent products at end of array -> reverse)
  const memProducts = Array.isArray(memory?.structured_state?.products)
    ? [...memory.structured_state.products].reverse()
    : [];
  for (const p of memProducts) {
    if (!p || typeof p !== "object") continue;
    if (p.sku) pushSku(p.sku);
    if (p.name) pushKeyword(p.name);
  }

  return { skus, keywords };
}

/**
 * Convert Supabase Storage public URLs (including .webp) into LINE-compatible JPEG render URLs.
 * @param {unknown} rawUrl
 * @returns {string | null}
 */
export function toLineCompatibleImageUrl(rawUrl) {
  const url = String(rawUrl ?? "").trim();
  if (!url || url.length > 2000) return null;
  if (!/^https:\/\//i.test(url)) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return null;
    if (parsed.pathname.includes("/storage/v1/object/public/")) {
      const renderPath = parsed.pathname.replace("/storage/v1/object/public/", "/storage/v1/render/image/public/");
      return `${parsed.origin}${renderPath}?width=800&quality=80`;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Strip any price, currency, or per-unit pricing mentions from text.
 * @param {unknown} text
 * @returns {string}
 */
export function stripPriceMentions(text) {
  const raw = String(text ?? "");
  if (!raw.trim()) return "";
  const cleanedLines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !PRICE_LINE_RE.test(line))
    .map((line) => line.replace(PRICE_INLINE_RE, "").replace(/\s{2,}/g, " ").trim())
    .filter(Boolean);
  return cleanedLines.join("\n").trim();
}

/**
 * Build a crisp 2-3 line product spec summary (max 160 chars) with ZERO price information.
 * @param {Record<string, any> | null} product
 * @returns {string}
 */
export function buildCleanSpecSummary(product) {
  if (!product || typeof product !== "object") return "";
  const lines = [];
  const seen = new Set();
  const pushLine = (value) => {
    const cleaned = stripPriceMentions(value)
      .replace(/^[-•*·\s]+/, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned || cleaned.length < 3) return;
    if (/ข้อมูลเฉพาะรุ่น|รหัสสินค้า\s*:|ราคา/iu.test(cleaned)) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    lines.push(cleaned);
  };

  if (product.brand) pushLine(`แบรนด์: ${String(product.brand).trim()}`);

  const desc = stripPriceMentions(product.description_th ?? "");
  if (desc) {
    for (const part of desc.split(/\r?\n/)) {
      if (lines.length >= 3) break;
      const trimmed = part.trim();
      if (!trimmed) continue;
      if (trimmed.length > 90) {
        pushLine(trimmed.slice(0, 87).trimEnd() + "…");
      } else {
        pushLine(trimmed);
      }
    }
  }

  if (lines.length < 3 && Array.isArray(product.feature_tags) && product.feature_tags.length > 0) {
    const tags = product.feature_tags
      .map((t) => stripPriceMentions(t).trim())
      .filter(Boolean)
      .slice(0, 4);
    if (tags.length > 0) pushLine(`เหมาะกับ: ${tags.join(", ")}`);
  }

  let summary = lines.slice(0, 3).join("\n");
  if (summary.length > 160) {
    summary = summary.slice(0, 157).trimEnd() + "…";
  }
  return summary;
}

function fnv1aHash(str) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function formatFriendlyCustomerName(rawName) {
  const cleaned = String(rawName ?? "")
    .replace(/["'“”‘’]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}\s._-]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^คุณ\s*/u, "")
    .trim();
  if (!cleaned || cleaned.length < 2) return "";
  return cleaned.length > 24 ? cleaned.slice(0, 24).trimEnd() : cleaned;
}

/**
 * Deterministically rotate copy variants across customers and follow-up attempts.
 * Never includes price values.
 * @param {string[]} variants
 * @param {string} seedKey
 * @param {number} attemptNumber
 * @param {{ customerName?: string, productName?: string }} [vars={}]
 * @returns {string}
 */
export function pickCopyVariant(variants, seedKey, attemptNumber = 1, vars = {}) {
  const list = Array.isArray(variants)
    ? variants.map((v) => String(v ?? "").trim()).filter(Boolean)
    : [];
  const pool = list.length > 0 ? list : DEFAULT_GENERIC_VARIANTS;
  const idx = (fnv1aHash(String(seedKey ?? "default")) + Math.max(0, (Number(attemptNumber) || 1) - 1)) % pool.length;
  const template = pool[idx];

  const friendlyName = formatFriendlyCustomerName(vars.customerName);
  const productLabel = stripPriceMentions(vars.productName ?? "").replace(/\s+/g, " ").trim();

  let rendered = template;
  if (friendlyName) {
    rendered = rendered.replaceAll("{ชื่อ}", friendlyName).replaceAll("{name}", friendlyName);
  } else {
    rendered = rendered
      .replaceAll("คุณ{ชื่อ}", "คุณลูกค้า")
      .replaceAll("คุณ{name}", "คุณลูกค้า")
      .replaceAll("{ชื่อ}", "ลูกค้า")
      .replaceAll("{name}", "ลูกค้า");
  }
  rendered = rendered
    .replaceAll("{สินค้า}", productLabel || "สินค้าที่สอบถาม")
    .replaceAll("{product}", productLabel || "สินค้าที่สอบถาม");
  return stripPriceMentions(rendered).trim() || "สวัสดีค่ะ มีอะไรให้เอยช่วยเพิ่มเติมไหมคะ 😊";
}

/**
 * Choose which product & strategy to showcase on a given follow-up attempt.
 * @param {{
 *   attemptNumber?: number,
 *   matchedProduct?: Record<string, any> | null,
 *   groupHighStockProducts?: Array<Record<string, any>>,
 *   globalHighStockProducts?: Array<Record<string, any>>,
 *   allowHighStockSpotlight?: boolean,
 *   previouslyShownProductIds?: string[],
 * }} params
 * @returns {{ strategy: "interested_product" | "group_high_stock" | "high_stock_spotlight" | "generic_checkin", product: Record<string, any> | null }}
 */
export function chooseProductStrategy({
  attemptNumber = 1,
  matchedProduct = null,
  groupHighStockProducts = [],
  globalHighStockProducts = [],
  allowHighStockSpotlight = true,
  previouslyShownProductIds = [],
}) {
  const shown = new Set((previouslyShownProductIds ?? []).filter(Boolean));
  const pickUnused = (list) => (list ?? []).find((p) => p?.id && !shown.has(p.id)) ?? null;

  if (attemptNumber <= 1) {
    if (matchedProduct) return { strategy: "interested_product", product: matchedProduct };
    if (allowHighStockSpotlight) {
      const spotlight = pickUnused(globalHighStockProducts) ?? globalHighStockProducts[0] ?? null;
      if (spotlight) return { strategy: "high_stock_spotlight", product: spotlight };
    }
    return { strategy: "generic_checkin", product: null };
  }

  // Attempt >= 2: rotate into same-group high-stock or global high-stock spotlight when enabled
  if (allowHighStockSpotlight) {
    const groupPick = pickUnused(groupHighStockProducts);
    if (groupPick) return { strategy: "group_high_stock", product: groupPick };
    if (matchedProduct && !shown.has(matchedProduct.id)) {
      return { strategy: "interested_product", product: matchedProduct };
    }
    const globalPick = pickUnused(globalHighStockProducts);
    if (globalPick) return { strategy: "high_stock_spotlight", product: globalPick };
  }

  if (matchedProduct) return { strategy: "interested_product", product: matchedProduct };
  return { strategy: "generic_checkin", product: null };
}

function truncateQuickReplyLabel(label) {
  const trimmed = String(label ?? "").trim();
  return trimmed.length <= 20 ? trimmed : trimmed.slice(0, 19) + "…";
}

/**
 * Build exactly ONE LINE Push message (Flex Card or Text) with attached Quick Replies.
 * Strictly zero price mentions; counts as 1 LINE OA Push quota per customer.
 * @param {{
 *   strategy?: string,
 *   product?: Record<string, any> | null,
 *   messageText?: string,
 *   specSummary?: string,
 *   imageUrl?: string | null,
 * }} params
 */
export function buildLineProactivePayload({
  strategy = "generic_checkin",
  product = null,
  messageText = "",
  specSummary = "",
  imageUrl = null,
}) {
  const safeMessage = stripPriceMentions(messageText) || "สวัสดีค่ะ มีอะไรให้เอยช่วยเพิ่มเติมไหมคะ 😊";

  if (!product || strategy === "generic_checkin") {
    const quickReplies = [
      { label: "สอบถามสินค้า", text: "สอบถามสินค้าค่ะ" },
      { label: "ขอใบเสนอราคา", text: "ขอใบเสนอราคาค่ะ" },
    ];
    const lineQuickReply = {
      items: quickReplies.map((qr) => ({
        type: "action",
        action: { type: "message", label: truncateQuickReplyLabel(qr.label), text: qr.text },
      })),
    };
    return {
      lineMessages: [{ type: "text", text: safeMessage, quickReply: lineQuickReply }],
      quickReplies,
      omniChatMarkdown: safeMessage,
      altText: safeMessage.slice(0, 390),
    };
  }

  const fullTitle = stripPriceMentions(product.name_th || product.name_en || product.sku || "สินค้าแนะนำ")
    .replace(/\s+/g, " ")
    .trim();
  const shortTitle = fullTitle.length > 60 ? fullTitle.slice(0, 57).trimEnd() + "…" : fullTitle;
  const safeSpec = stripPriceMentions(specSummary);
  const safeImageUrl = toLineCompatibleImageUrl(imageUrl);
  const badge = STRATEGY_BADGES[strategy] ?? STRATEGY_BADGES.interested_product;

  const quickReplies = [
    { label: truncateQuickReplyLabel("สนใจสอบถามราคา"), text: `สนใจสอบถามราคา ${shortTitle}` },
    { label: truncateQuickReplyLabel("สอบถามสเปกเพิ่ม"), text: `ขอรายละเอียดเพิ่มเติม ${shortTitle}` },
    { label: truncateQuickReplyLabel("แนะนำรุ่นใกล้เคียง"), text: `แนะนำสินค้าใกล้เคียง ${shortTitle}` },
  ];

  const lineQuickReply = {
    items: quickReplies.map((qr) => ({
      type: "action",
      action: { type: "message", label: truncateQuickReplyLabel(qr.label), text: qr.text },
    })),
  };

  const bodyContents = [
    {
      type: "text",
      text: badge,
      size: "xs",
      weight: "bold",
      color: "#4F46E5",
    },
    {
      type: "text",
      text: fullTitle,
      size: "md",
      weight: "bold",
      color: "#111827",
      wrap: true,
      maxLines: 3,
      margin: "xs",
    },
  ];

  if (safeSpec) {
    bodyContents.push({
      type: "text",
      text: safeSpec,
      size: "xs",
      color: "#4B5563",
      wrap: true,
      maxLines: 4,
      margin: "sm",
    });
  }

  bodyContents.push(
    { type: "separator", margin: "md" },
    {
      type: "text",
      text: safeMessage,
      size: "sm",
      color: "#1F2937",
      wrap: true,
      margin: "md",
    },
  );

  const bubble = {
    type: "bubble",
    size: "mega",
    ...(safeImageUrl
      ? {
          hero: {
            type: "image",
            url: safeImageUrl,
            size: "full",
            aspectRatio: "4:3",
            aspectMode: "cover",
          },
        }
      : {}),
    body: {
      type: "box",
      layout: "vertical",
      spacing: "xs",
      contents: bodyContents,
    },
    footer: {
      type: "box",
      layout: "vertical",
      spacing: "sm",
      contents: [
        {
          type: "button",
          style: "primary",
          color: "#4F46E5",
          height: "sm",
          action: {
            type: "message",
            label: "สนใจสอบถามราคา",
            text: `สนใจสอบถามราคา ${shortTitle}`,
          },
        },
        {
          type: "button",
          style: "secondary",
          height: "sm",
          action: {
            type: "message",
            label: "สอบถามสเปกเพิ่มเติม",
            text: `ขอรายละเอียดเพิ่มเติม ${shortTitle}`,
          },
        },
      ],
    },
  };

  const altText = `[${badge}] ${shortTitle} — ${safeMessage}`.slice(0, 390);
  const mdParts = [];
  if (safeImageUrl) mdParts.push(`![${shortTitle}](${safeImageUrl})`);
  mdParts.push(`**${shortTitle}**`);
  if (safeSpec) mdParts.push(safeSpec);
  mdParts.push(safeMessage);

  return {
    lineMessages: [{ type: "flex", altText, contents: bubble, quickReply: lineQuickReply }],
    quickReplies,
    omniChatMarkdown: mdParts.join("\n"),
    altText,
  };
}

/**
 * Check if current time is within Bangkok (UTC+7) business hours (Mon-Sat, [startHour, endHour)).
 */
export function isWithinBusinessHoursBangkok(nowDate = new Date(), startHour = 9, endHour = 18) {
  const bkkMs = nowDate.getTime() + 7 * 3600_000;
  const bkk = new Date(bkkMs);
  const day = bkk.getUTCDay(); // 0 = Sunday
  if (day === 0) return false;
  const hour = bkk.getUTCHours();
  return hour >= startHour && hour < endHour;
}
