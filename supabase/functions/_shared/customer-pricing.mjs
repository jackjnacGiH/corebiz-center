const PRICE_SOURCES = new Set([
  "base",
  "tier",
  "customer_net",
  "flowaccount_quote",
]);

const CONTEXT_REASONS = new Set([
  "conversation_not_found",
  "customer_not_linked",
  "tax_customer_required",
  "no_verified_customer_context",
  "manual_or_preexisting_link",
  "price_history_verified",
  "verified_customer_contact",
  "tax_link_pending_verification",
]);

const MAX_QUOTE_ITEMS = 100;
const MAX_ITEM_QUANTITY = 1_000_000;

export function normalizeExactPriceRequest(rawSku, rawQuantity) {
  const sku = String(rawSku ?? "").trim().toUpperCase();
  if (!sku) return { ok: false, reason: "sku_required" };

  const quantity = Number(rawQuantity);
  if (
    !Number.isSafeInteger(quantity) ||
    quantity <= 0 ||
    quantity > MAX_ITEM_QUANTITY
  ) {
    return { ok: false, reason: "positive_integer_quantity_required" };
  }
  return { ok: true, sku, quantity };
}

export function normalizeQuoteItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, reason: "items_required" };
  }
  if (rawItems.length > MAX_QUOTE_ITEMS) {
    return { ok: false, reason: "too_many_items" };
  }

  const items = [];
  for (let index = 0; index < rawItems.length; index++) {
    const rawItem = rawItems[index];
    const normalized = normalizeExactPriceRequest(rawItem?.sku, rawItem?.qty);
    if (!normalized.ok) {
      return {
        ok: false,
        reason: "invalid_quote_item",
        item_index: index,
        item_reason: normalized.reason,
      };
    }
    items.push({ sku: normalized.sku, qty: normalized.quantity });
  }

  return { ok: true, items };
}

/**
 * Split a pricing-RPC row into customer-safe facts for Gemini and private
 * provenance for CoreBiz telemetry. The LLM never receives the price source,
 * customer verification state, rule identity, fingerprints, or sync details.
 */
export function customerSafePriceResult(row, expectedSku, expectedQuantity) {
  if (!row || typeof row !== "object") {
    return {
      response: { ok: false, exact_match: false, reason: "price_not_resolved" },
      meta: { reason: "resolver_returned_no_row" },
    };
  }

  const sku = String(row.sku ?? "").trim().toUpperCase();
  const quantity = Number(row.quantity);
  const unitPrice = Number(row.final_price);
  if (
    sku !== expectedSku ||
    quantity !== expectedQuantity ||
    !Number.isFinite(unitPrice) ||
    unitPrice <= 0
  ) {
    return {
      response: { ok: false, exact_match: false, reason: "price_not_resolved" },
      meta: { reason: "resolver_result_mismatch" },
    };
  }

  const rawSource = String(row.price_source ?? "");
  const rawContextReason = String(row.pricing_context_reason ?? "");
  return {
    response: {
      ok: true,
      exact_match: true,
      sku,
      product_name: String(row.product_name ?? ""),
      unit: String(row.unit ?? ""),
      quantity,
      unit_price: unitPrice,
      line_total: Math.round(unitPrice * quantity * 100) / 100,
      currency: "THB",
    },
    meta: {
      price_source: PRICE_SOURCES.has(rawSource) ? rawSource : "unknown",
      personalized_allowed: row.personalized_allowed === true,
      reason: CONTEXT_REASONS.has(rawContextReason)
        ? rawContextReason
        : "resolver_context_unknown",
    },
  };
}

export function extractSpecialDiscountInfo(row) {
  if (!row || typeof row !== "object") return null;
  if (row.personalized_allowed !== true) return null;
  const tier = String(row.tier ?? "").trim().toLowerCase();
  const source = String(row.price_source ?? "").trim();
  const tierPct = Number(row.tier_percent);
  const basePrice = Number(row.base_price);
  const finalPrice = Number(row.final_price);
  if (source === "tier" && tier && tier !== "general" && Number.isFinite(tierPct) && tierPct > 0) {
    return { percent: tierPct, hasSpecialPrice: true };
  }
  if ((source === "customer_net" || source === "flowaccount_quote")
    && tier && tier !== "general"
    && Number.isFinite(basePrice) && Number.isFinite(finalPrice) && finalPrice > 0 && finalPrice < basePrice) {
    return { percent: null, hasSpecialPrice: true };
  }
  return null;
}

export function extractQuoteSpecialDiscount(quoteItems) {
  if (!Array.isArray(quoteItems) || quoteItems.length === 0) return null;
  let bestPercent = 0;
  let hasSpecialNet = false;
  for (const item of quoteItems) {
    if (!item || typeof item !== "object") continue;
    const source = String(item.price_source ?? "").trim();
    if (!source || source === "unspecified" || source === "base") continue;
    const snap = item.pricing_snapshot && typeof item.pricing_snapshot === "object"
      ? item.pricing_snapshot
      : null;
    const tier = String(snap?.tier ?? "").trim().toLowerCase();
    if (tier === "general") continue;
    const tierPct = Number(item.tier_percent ?? snap?.tier_percent);
    if (source === "tier" && Number.isFinite(tierPct) && tierPct > bestPercent) {
      bestPercent = tierPct;
      continue;
    }
    const basePrice = Number(item.base_unit_price ?? snap?.base_price);
    const unitPrice = Number(item.unit_price ?? snap?.final_price);
    if ((source === "customer_net" || source === "flowaccount_quote")
      && tier
      && Number.isFinite(basePrice) && Number.isFinite(unitPrice) && unitPrice > 0 && unitPrice < basePrice) {
      hasSpecialNet = true;
    }
  }
  if (bestPercent > 0) return { percent: bestPercent, hasSpecialPrice: true };
  if (hasSpecialNet) return { percent: null, hasSpecialPrice: true };
  return null;
}

export function formatSpecialDiscountNote(discount, lang = "th", context = "price") {
  if (!discount?.hasSpecialPrice) return "";
  const pct = Number(discount.percent);
  const hasPct = Number.isFinite(pct) && pct > 0;
  const pctStr = hasPct ? (Number.isInteger(pct) ? String(pct) : String(Number(pct.toFixed(2)))) : "";
  if (context === "quote") {
    if (lang === "en") {
      return hasPct
        ? `🎁 This quotation includes an additional ${pctStr}% special discount for you ✨`
        : "🎁 This quotation includes your special customer pricing ✨";
    }
    return hasPct
      ? `🎁 ใบเสนอราคานี้รวมส่วนลดพิเศษเพิ่มเติมสำหรับท่าน ${pctStr}% เรียบร้อยแล้วค่ะ ✨`
      : "🎁 ใบเสนอราคานี้คำนวณราคาส่วนลดพิเศษสำหรับท่านเรียบร้อยแล้วค่ะ ✨";
  }
  if (lang === "en") {
    return hasPct
      ? `🎁 Special for you! This price includes an additional ${pctStr}% special discount ✨`
      : "🎁 Special for you! This includes your special customer pricing ✨";
  }
  return hasPct
    ? `🎁 พิเศษสำหรับท่าน! ราคานี้รวมส่วนลดพิเศษเพิ่มเติม ${pctStr}% แล้วนะคะ ✨`
    : "🎁 พิเศษสำหรับท่าน! ราคานี้เป็นราคาส่วนลดพิเศษสำหรับท่านแล้วนะคะ ✨";
}

export function appendSpecialDiscountToReply(answer, discount, lang = "th", context = "price") {
  const text = String(answer ?? "");
  const note = formatSpecialDiscountNote(discount, lang, context);
  if (!note || text.includes(note)) return text;
  const quotePromptIdx = text.search(/\n(?:ให้เอยทำใบเสนอราคา|Would you like a quotation)/u);
  if (quotePromptIdx >= 0) {
    return `${text.slice(0, quotePromptIdx)}\n${note}${text.slice(quotePromptIdx)}`;
  }
  return `${text}\n${note}`;
}
