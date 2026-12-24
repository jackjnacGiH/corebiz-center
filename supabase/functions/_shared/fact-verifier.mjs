const EXPLICIT_SKU_RE = /(?:^|[^\p{L}\p{N}])(?:SKU|รหัสสินค้า)\s*[:：#]?\s*([A-Z0-9][A-Z0-9._/-]{2,63})/giu;
const NUMERIC_SKU_RE = /\b20\d{8}\b/gu;
const PRICE_VALUE_RE = /(?:(?:฿|\bTHB\b)\s*(\d[\d,]*(?:\.\d{1,2})?)|(\d[\d,]*(?:\.\d{1,2})?)\s*(?:บาท|บ\.|THB|฿))/giu;
const STOCK_VALUE_RE = /(?:สต็อก(?:ที่ตรวจได้|คงเหลือ|ปัจจุบัน)?|คงเหลือ|available\s+stock|current\s+stock)\s*[:：]?\s*(\d[\d,]*)/giu;
const MOQ_VALUE_RE = /(?:ขั้นต่ำ(?:ในการ)?สั่งซื้อ|ขั้นต่ำ|\bMOQ\b|minimum(?:\s+order)?)\s*[:：]?\s*(\d[\d,]*)/giu;
const DOC_CODE_RE = /\b((?:QT|SO|DN)-[A-Z0-9-]{2,32})\b/giu;

function readVerifierEnabled(explicit) {
  if (typeof explicit === "boolean") return explicit;
  try {
    const val = globalThis?.Deno?.env?.get?.("CHAT_FACT_VERIFIER_ENABLED");
    return val !== "false";
  } catch {
    return true;
  }
}

function numMatchesSet(raw, allowedSet) {
  const n = Number(String(raw).replace(/,/g, ""));
  if (!Number.isFinite(n)) return false;
  if (allowedSet.has(n)) return true;
  const rounded = Number(n.toFixed(2));
  return allowedSet.has(rounded);
}

/**
 * Audit generated answer against the request-scoped GroundedFactLedger.
 * Catches fabricated SKUs, prices, stock counts, MOQs, or QT/SO/DN doc codes.
 * @param {{ answer?: string, query?: string, ledger?: any, lang?: string, enabled?: boolean }} [opts]
 */
export function verifyAnswerAgainstLedger({
  answer,
  query = "",
  ledger,
  lang = "th",
  enabled = undefined,
} = {}) {
  const isEnabled = readVerifierEnabled(enabled);
  const text = String(answer ?? "");
  if (!isEnabled || !text.trim() || !ledger) {
    return { ok: true, violations: [], repairInstruction: "", fallbackAnswer: text };
  }

  const queryText = String(query ?? "");
  const queryUpper = queryText.toUpperCase();
  const violations = [];

  // 1. Check explicit SKU references
  for (const m of text.matchAll(EXPLICIT_SKU_RE)) {
    const sku = String(m[1] ?? "").replace(/[.,;!?)\]]+$/g, "").toUpperCase();
    if (!sku) continue;
    if (!ledger.allowedSkus.has(sku) && !queryUpper.includes(sku)) {
      violations.push({ type: "sku", value: sku });
    }
  }
  for (const m of text.matchAll(NUMERIC_SKU_RE)) {
    const sku = m[0];
    if (!ledger.allowedSkus.has(sku) && !queryUpper.includes(sku)) {
      violations.push({ type: "sku", value: sku });
    }
  }

  // 2. Check prices (บาท / ฿ / THB)
  for (const m of text.matchAll(PRICE_VALUE_RE)) {
    const rawNum = m[1] ?? m[2];
    if (!rawNum) continue;
    // Allow 7% VAT mention or 100 THB only if explicitly in allowedPrices or VAT phrase
    const around = text.slice(Math.max(0, (m.index ?? 0) - 24), (m.index ?? 0) + m[0].length + 24);
    if (/ภาษี|VAT/i.test(around) && rawNum === "7") continue;
    if (!numMatchesSet(rawNum, ledger.allowedPrices)) {
      violations.push({ type: "price", value: rawNum });
    }
  }

  // 3. Check stock counts
  for (const m of text.matchAll(STOCK_VALUE_RE)) {
    const rawNum = m[1];
    if (rawNum && !numMatchesSet(rawNum, ledger.allowedStocks)) {
      violations.push({ type: "stock", value: rawNum });
    }
  }

  // 4. Check MOQ counts
  for (const m of text.matchAll(MOQ_VALUE_RE)) {
    const rawNum = m[1];
    if (rawNum && !numMatchesSet(rawNum, ledger.allowedMoqs)) {
      violations.push({ type: "moq", value: rawNum });
    }
  }

  // 5. Check QT-/SO-/DN- document codes
  for (const m of text.matchAll(DOC_CODE_RE)) {
    const code = m[1].toUpperCase();
    if (!ledger.allowedDocCodes.has(code) && !queryUpper.includes(code)) {
      violations.push({ type: "doc_code", value: code });
    }
  }

  if (violations.length === 0) {
    return { ok: true, violations: [], repairInstruction: "", fallbackAnswer: text };
  }

  const allowedSummary = [...ledger.skuMap.values()].map((item) => {
    const parts = [`${item.exactName} (SKU ${item.sku})`];
    if (item.unitPriceExVat != null) parts.push(`unitPriceExVat=${item.unitPriceExVat}`);
    if (item.availableStock != null) parts.push(`stock=${item.availableStock} ${item.unit}`);
    if (item.moq != null) parts.push(`MOQ=${item.moq}`);
    return parts.join(", ");
  }).join(" | ");

  const repairInstruction = `FACT VERIFICATION FAILED. You cited unverified values: ${violations.map((v) => `${v.type}=${v.value}`).join(", ")}. Rewrite using ONLY verified facts (${allowedSummary || "no numeric price/stock/SKU verified — omit unverified numbers and hand off to คุณเชอร์รี่"}).`;

  // Fail closed fallback
  const fallbackAnswer = buildFailClosedFallback(ledger, lang);

  return {
    ok: false,
    violations,
    repairInstruction,
    fallbackAnswer,
  };
}

function buildFailClosedFallback(ledger, lang) {
  const items = [...ledger.skuMap.values()];
  if (items.length === 1) {
    const item = items[0];
    const stockText = item.availableStock != null
      ? (item.availableStock === 0
        ? (lang === "th"
          ? (item.isFactoryCheck ? "สินค้าเช็คโรงงาน" : "สินค้าสั่งผลิต")
          : (item.isFactoryCheck ? "Factory stock check (สินค้าเช็คโรงงาน)" : "Made to order (สินค้าสั่งผลิต)"))
        : (lang === "th"
          ? `สต็อกคงเหลือ ${item.availableStock} ${item.unit}`
          : `Available stock: ${item.availableStock} ${item.unit}`))
      : "";
    if (item.unitPriceExVat != null) {
      const priceFmt = Number(item.unitPriceExVat).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return lang === "th"
        ? `ข้อมูลสินค้าที่ตรวจสอบจากระบบ:\n${item.exactName} (SKU ${item.sku})\nราคาขาย ${priceFmt} บาท/${item.unit} (ยังไม่รวม VAT 7%)${stockText ? `\n${stockText}` : ""}${item.moq > 1 ? `\nขั้นต่ำ ${item.moq} ${item.unit}` : ""}`
        : `Verified catalog item:\n${item.exactName} (SKU ${item.sku})\nUnit price THB ${priceFmt}/${item.unit} (excl. 7% VAT)${stockText ? `\n${stockText}` : ""}${item.moq > 1 ? `\nMinimum order: ${item.moq} ${item.unit}` : ""}`;
    }
    return lang === "th"
      ? `พบสินค้า ${item.exactName} (SKU ${item.sku}) ในระบบค่ะ${stockText ? ` ${stockText}` : ""} สำหรับรายละเอียดราคาเพิ่มเติม เอยขอให้คุณเชอร์รี่ตรวจสอบและแจ้งกลับนะคะ 😊`
      : `Found ${item.exactName} (SKU ${item.sku}) in our catalog.${stockText ? ` ${stockText}.` : ""} Let me have Khun Cherry verify pricing details and follow up with you 😊`;
  }

  return lang === "th"
    ? "ขออภัยนะคะ ข้อมูลบางส่วนยังต้องให้ทีมงานยืนยันความถูกต้องก่อน เดี๋ยวเอยส่งเรื่องให้คุณเชอร์รี่ช่วยตรวจสอบและแจ้งกลับโดยเร็วค่ะ 😊"
    : "Let me have Khun Cherry verify those exact details with our team first so we give you 100% accurate information. We will follow up shortly! 😊";
}
