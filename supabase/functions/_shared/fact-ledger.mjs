const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

/**
 * Compute true available stock from product row or inventory array:
 * Math.max(0, quantity - reserved). Returns null if inventory is absent/unverified.
 */
export function computeAvailableStock(product) {
  if (!product || typeof product !== "object") return null;
  if (Array.isArray(product.inventory)) {
    if (product.inventory.length === 0) return 0;
    const total = product.inventory.reduce((acc, row) => {
      const qty = Number(row?.quantity ?? 0);
      const reserved = Number(row?.reserved ?? 0);
      return acc + Math.max(0, (Number.isFinite(qty) ? qty : 0) - (Number.isFinite(reserved) ? reserved : 0));
    }, 0);
    return Math.max(0, total);
  }
  if (product.available_stock != null && Number.isFinite(Number(product.available_stock))) {
    return Math.max(0, Number(product.available_stock));
  }
  if (product.stock != null && Number.isFinite(Number(product.stock))) {
    return Math.max(0, Number(product.stock));
  }
  return null;
}

/**
 * Identify supplier/partner-factory items whose zero stock means "สินค้าเช็คโรงงาน"
 * rather than JNAC in-house "สินค้าสั่งผลิต".
 */
export function isFactoryCheckProduct(product) {
  if (!product || typeof product !== "object") return false;
  if (product.is_supplier_item === true || product.is_supplier_item === "true") return true;
  if (product.supplier_stock_mode || product.supplier_code) return true;
  const spec = product.spec;
  if (spec && typeof spec === "object" && !Array.isArray(spec)) {
    if (spec.is_supplier_item === true || spec.is_supplier_item === "true") return true;
    if (spec.supplier_stock_mode || spec.supplier_code) return true;
  }
  return /^(?:BKK|SR|CTC)-/iu.test(clean(product.sku));
}

/** Return the customer-facing zero-stock label without mentioning "0 ชิ้น". */
export function zeroStockStatusLabel(product, lang = "th") {
  if (isFactoryCheckProduct(product)) {
    return lang === "th" ? "สินค้าเช็คโรงงาน" : "factory stock check (สินค้าเช็คโรงงาน)";
  }
  return lang === "th" ? "สินค้าสั่งผลิต" : "made to order (สินค้าสั่งผลิต)";
}

/** Strip numbering prefixes, SKU tags, price/stock notes, and markdown clutter to yield a clean product name. */
export function extractCleanProductName(raw) {
  let text = clean(raw);
  if (!text) return "";
  text = text
    .replace(/^\d{1,2}[.)]\s+/u, "")
    .replace(/^[✨•·\-*🔸🔹✅👉]+\s*/u, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\(?\bSKU\s*[:：]?\s*[A-Z0-9._/-]+\)?/giu, "")
    .replace(/\s*(?:[-–—|•:]\s*)?(?:ราคา(?:ขาย|ต่อหน่วย|ปลีก)?\s*[:：]?\s*)?(?:฿|THB\s*)?\d[\d,]*(?:\.\d{1,2})?\s*(?:บาท|THB|฿)(?:\/[^\s,;)]+)?(?:\s*\([^)]*\))?.*$/iu, "")
    .replace(/\s*(?:[-–—|•·:]\s*)?(?:สต็อก(?:คงเหลือ|ที่ตรวจได้)?|stock|สินค้าสั่งผลิต|สินค้าเช็คโรงงาน|made to order|factory stock check)\b.*$/iu, "")
    .replace(/\s*[(\[]\s*[)\]]\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text;
}

/** Ensure product option lists strictly use `1.`, `2.`, `3.` without bullet emojis. */
export function enforceNumberedProductList(text) {
  const lines = String(text ?? "").split(/\r?\n/);
  let idx = 1;
  const out = [];
  for (const line of lines) {
    const bullet = /^\s*(?:✨|•|·|🔸|🔹|✅|👉)\s+(.+)$/u.exec(line);
    if (bullet) {
      out.push(`${idx}. ${bullet[1].trim()}`);
      idx++;
    } else {
      const num = /^\s*(\d{1,2})[.)]\s+(.+)$/u.exec(line);
      if (num) {
        idx = Math.max(idx, Number(num[1]) + 1);
        out.push(`${num[1]}. ${num[2].trim()}`);
      } else {
        out.push(line);
      }
    }
  }
  return out.join("\n");
}

function buildShortOptionLabel(indexPrefix, text) {
  const maxLen = 20 - indexPrefix.length;
  if (text === "แสดงเพิ่มเติม") return `${indexPrefix}แสดงเพิ่มเติม`.slice(0, 20);
  if (text === "Show more") return `${indexPrefix}Show more`.slice(0, 20);
  if (text === "ไม่มีสินค้าที่ต้องการในตัวเลือก") return `${indexPrefix}ไม่มีในตัวเลือก`.slice(0, 20);
  if (text === "None of these products match") return `${indexPrefix}None of these`.slice(0, 20);
  if (text === "ต้องการใบเสนอราคา") return `${indexPrefix}ขอใบเสนอราคา`.slice(0, 20);
  if (text === "ไม่ต้องการ") return `${indexPrefix}ไม่ต้องการ`.slice(0, 20);
  if (text === "Request a quotation") return `${indexPrefix}Request quote`.slice(0, 20);
  if (text === "No quotation") return `${indexPrefix}No quote`.slice(0, 20);

  const model = /\b(?:[A-Z]{1,6}\d+[A-Z0-9-]*|MIRKA\s+GOLD|Eco)\b/iu.exec(text)?.[0] ?? "";
  const size = /\b\d+(?:\.\d+)?(?:\s*[x×*]\s*\d+(?:\.\d+)?)?\s*(?:"|นิ้ว|มม|mm)/iu.exec(text)?.[0]?.replace(/\s+/g, "") ?? "";
  const grit = /(?:#|เบอร์)\s*(\d{1,5}[A-Z]?)\b/iu.exec(text)?.[1] ? `#${/(?:#|เบอร์)\s*(\d{1,5}[A-Z]?)\b/iu.exec(text)[1]}` : "";
  const backing = /หลัง(?:อ่อน|แข็ง|กาว)|สักหลาด/u.exec(text)?.[0] ?? "";

  let short = [model, size, grit].filter(Boolean).join(" ") || backing || extractCleanProductName(text) || text;
  if (short.length > maxLen) {
    short = [model, grit].filter(Boolean).join(" ") || short;
  }
  if (short.length > maxLen) {
    short = short.slice(0, Math.max(1, maxLen - 1)) + "…";
  }
  return `${indexPrefix}${short}`;
}

/**
 * Build LINE-ready quick_replies from structured product options or numbered text lines.
 * Returns Array<{ label: string, text: string, sku?: string }>
 */
export function buildQuickRepliesFromOptions(options = [], maxItems = 13) {
  const seen = new Set();
  const out = [];
  let seq = 1;
  for (const entry of Array.isArray(options) ? options : []) {
    if (out.length >= maxItems) break;
    const isObj = entry && typeof entry === "object";
    const rawText = isObj
      ? (entry.text || entry.name_th || entry.name_en || entry.name || "")
      : String(entry ?? "");
    const parsedNum = !isObj && /^\s*(\d{1,2})[.)]\s+/.exec(rawText)?.[1];
    const cleanText = extractCleanProductName(rawText);
    if (!cleanText || cleanText.length < 2) continue;
    if (seen.has(cleanText)) continue;
    seen.add(cleanText);
    const num = parsedNum ? Number(parsedNum) : seq;
    const label = buildShortOptionLabel(`${num}. `, cleanText);
    const item = {
      label,
      text: cleanText,
      ...(isObj && entry.sku ? { sku: String(entry.sku).trim() } : {}),
    };
    out.push(item);
    seq++;
  }
  return out;
}

export function createFactLedger() {
  return {
    allowedSkus: new Set(),
    skuMap: new Map(),
    allowedPrices: new Set(),
    allowedMoqs: new Set(),
    allowedStocks: new Set(),
    allowedDocCodes: new Set(),
    allowedBanks: new Set(),
    allowedPhones: new Set(),
    allowedImageUrls: new Set(),
  };
}

function addPriceNumber(ledger, num) {
  const n = Number(num);
  if (Number.isFinite(n) && n >= 0) {
    ledger.allowedPrices.add(Number(n.toFixed(2)));
    ledger.allowedPrices.add(Math.round(n * 100) / 100);
  }
}

export function recordProductRows(ledger, rows) {
  if (!ledger.allowedImageUrls) ledger.allowedImageUrls = new Set();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row !== "object") continue;
    for (const rawUrl of [row.image_thumb, ...(Array.isArray(row.images) ? row.images : [])]) {
      if (typeof rawUrl !== "string") continue;
      const trimmed = rawUrl.trim();
      if (/^https:\/\/[^\s<>()]+$/u.test(trimmed)) ledger.allowedImageUrls.add(trimmed);
    }
    const sku = clean(row.sku).toUpperCase();
    if (!sku) continue;
    const exactName = clean(row.name_th || row.name_en || row.name || sku);
    const moq = row.min_order_qty != null ? Math.max(1, Math.ceil(Number(row.min_order_qty) || 1)) : null;
    const availableStock = computeAvailableStock(row);
    ledger.allowedSkus.add(sku);
    if (moq != null) ledger.allowedMoqs.add(moq);
    if (availableStock != null) ledger.allowedStocks.add(availableStock);
    const prev = ledger.skuMap.get(sku) ?? {};
    ledger.skuMap.set(sku, {
      sku,
      exactName: exactName || prev.exactName || sku,
      unitPriceExVat: prev.unitPriceExVat ?? null,
      moq: moq ?? prev.moq ?? 1,
      unit: clean(row.unit) || prev.unit || "ชิ้น",
      availableStock: availableStock ?? prev.availableStock ?? null,
      isFactoryCheck: isFactoryCheckProduct(row) || prev.isFactoryCheck || false,
    });
  }
}

export function recordExactPrice(ledger, priceResult) {
  if (!priceResult || typeof priceResult !== "object" || priceResult.ok !== true) return;
  const sku = clean(priceResult.sku).toUpperCase();
  const unitPrice = Number(priceResult.unit_price);
  const lineTotal = Number(priceResult.line_total);
  if (Number.isFinite(unitPrice) && unitPrice > 0) addPriceNumber(ledger, unitPrice);
  if (Number.isFinite(lineTotal) && lineTotal > 0) addPriceNumber(ledger, lineTotal);
  if (sku) {
    ledger.allowedSkus.add(sku);
    const prev = ledger.skuMap.get(sku) ?? { sku, exactName: sku, moq: 1, unit: "ชิ้น", availableStock: null };
    ledger.skuMap.set(sku, {
      ...prev,
      unitPriceExVat: Number.isFinite(unitPrice) ? unitPrice : prev.unitPriceExVat,
    });
  }
}

export function recordQuoteResult(ledger, quoteResult) {
  if (!quoteResult || typeof quoteResult !== "object") return;
  for (const codeField of ["quote_code", "existing_quote_code"]) {
    const code = clean(quoteResult[codeField]).toUpperCase();
    if (/^(?:QT|SO|DN)-[A-Z0-9-]+$/i.test(code)) ledger.allowedDocCodes.add(code);
  }
  for (const priceField of ["total_amount", "subtotal", "vat_amount", "shipping_fee"]) {
    if (quoteResult[priceField] != null) addPriceNumber(ledger, quoteResult[priceField]);
  }
}

export function recordContextFacts(ledger, text) {
  const src = String(text ?? "");
  if (!src) return;
  for (const m of src.matchAll(/\b(?:QT|SO|DN)-[A-Z0-9-]+\b/giu)) {
    ledger.allowedDocCodes.add(m[0].toUpperCase());
  }
  for (const m of src.matchAll(/(?:฿|\bTHB\b)\s*(\d[\d,]*(?:\.\d{1,2})?)|(\d[\d,]*(?:\.\d{1,2})?)\s*(?:บาท|THB)/giu)) {
    const num = Number((m[1] ?? m[2]).replace(/,/g, ""));
    if (Number.isFinite(num)) addPriceNumber(ledger, num);
  }
  for (const m of src.matchAll(/(?:\+?66|0)(?:[\s-]?\d){8,9}/g)) {
    ledger.allowedPhones.add(m[0].replace(/[\s-]/g, ""));
  }
  for (const m of src.matchAll(/\b\d{3}-?\d-?\d{5}-?\d\b/g)) {
    ledger.allowedBanks.add(m[0].replace(/-/g, ""));
  }
}
