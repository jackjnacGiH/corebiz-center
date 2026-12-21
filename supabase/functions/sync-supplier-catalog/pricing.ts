export type PriceRoundingMode = "ceil" | "round" | "floor" | "none";
export type SupplierPriceBasis = "list_price" | "web_sale_price";

export interface SupplierPricingConfig {
  markup_percent?: number | string | null;
  discount_percent?: number | string | null;
  price_rounding_step?: number | string | null;
  price_rounding_mode?: PriceRoundingMode | string | null;
  net_price_rounding_step?: number | string | null;
  net_price_rounding_mode?: PriceRoundingMode | string | null;
  cost_discount_percent?: number | string | null;
  price_basis?: SupplierPriceBasis | string | null;
}

export interface ComputedSupplierPrice {
  price: number;
  discount_type: "percent" | "fixed";
  discount_value: number;
  net_price: number;
  cost: number;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  times: "\u00d7",
  ndash: "-",
  mdash: "-",
  deg: "\u00b0",
  plusmn: "\u00b1",
  bull: "\u2022",
};

const round2 = (n: number): number => Math.round(n * 100) / 100;
const round6 = (n: number): number => Math.round(n * 1_000_000) / 1_000_000;

export function decodeHtmlEntities(input: string | null | undefined): string {
  const s = String(input ?? "");
  if (!s) return "";
  return s
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : _m;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : _m;
    })
    .replace(/&([a-z0-9]+);/gi, (m, name) => NAMED_ENTITIES[name.toLowerCase()] ?? m);
}

export function stripHtmlToText(html: string | null | undefined): string {
  const raw = String(html ?? "");
  if (!raw) return "";
  const withBreaks = raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|tr|div|h[1-6])>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(withBreaks)
    .replace(/[ \t\r]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Scrub partner domain URLs and partner brand/company mentions so customer-facing
 * `products` rows never expose partner website links or names.
 */
export function sanitizeSupplierText(input: string | null | undefined): string {
  const text = String(input ?? "").trim();
  if (!text) return "";
  return text
    .replace(/https?:\/\/[^\s"'<>]*(?:sunrise\.co\.th|ctcthai\.com|lnwfile\.com|xn--12cmd3dk3a4acg0f1eo5a7if\.com|facebook\.com|fb\.com|line\.me|lin\.ee)[^\s"'<>]*/gi, "")
    .replace(/\b(?:www\.)?(?:sunrise\.co\.th|ctcthai\.com|lnwfile\.com|xn--12cmd3dk3a4acg0f1eo5a7if\.com)\b[^\s"'<>]*/gi, "")
    .replace(/^\s*สนใจ\s*ติดต่อ[-–—\s]*สอบถาม.*$/gim, "")
    .replace(/^\s*(?:ไอดีไลน์|id\s*line|line\s*id|line|ไลน์)\s*[:：@].*$/gim, "")
    .replace(/^\s*(?:facebook|fb|เพจ|เฟซบุ๊ก|เฟสบุ๊ค)\s*[:：].*$/gim, "")
    .replace(/^\s*(?:มือถือ|เบอร์โทร(?:ศัพท์)?|โทร(?:ศัพท์)?|เบอร์|tel)\s*[:：]?\s*0\d[\d\s-]{6,}.*$/gim, "")
    .replace(/นี่คือราคามาต(?:ร|รา)ฐาน/g, "")
    .replace(/กรุณา\s*เข้าสู่ระบบ\s*เพื่อดูราคาจริง/g, "")
    .replace(/กรุงเทพ\s*หินเจียร/g, "")
    .replace(/\bbkkgrinding\b/gi, "")
    .replace(/\bcoeternity\w*\b/gi, "")
    .replace(/โคเตอร์นิตี้|โคอีเทอร์นิตี้/g, "")
    .replace(/\bsunrise\b/gi, "")
    .replace(/\bctcthai\b/gi, "")
    .replace(/ซันไรส์/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/^[ \t]+|[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Normalize external partner SKUs into safe URL/storefront SKUs:
 * - Decodes HTML entities (`&#215;` / `&times;` -> `x`)
 * - Replaces `/` and `\` with `-`
 * - Replaces whitespace runs with `-`
 * - Prepends `prefix` without doubling
 */
export function sanitizeSupplierSku(rawSku: string, prefix = ""): string {
  const decoded = decodeHtmlEntities(rawSku).trim();
  if (!decoded) return "";
  const cleaned = decoded
    .replace(/[\u00d7×]/g, "x")
    .replace(/[/\\]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!cleaned) return "";
  const cleanPrefix = String(prefix ?? "").trim();
  if (!cleanPrefix) return cleaned;
  if (cleaned.toUpperCase().startsWith(cleanPrefix.toUpperCase())) {
    return cleanPrefix + cleaned.slice(cleanPrefix.length);
  }
  return `${cleanPrefix}${cleaned}`;
}

export function pickSupplierSourcePrice(
  listPrice: number,
  webSalePrice: number | null,
  priceBasis: SupplierPriceBasis | string | null | undefined,
): number {
  if (priceBasis === "web_sale_price" && webSalePrice !== null && Number.isFinite(webSalePrice) && webSalePrice > 0) {
    return webSalePrice;
  }
  return listPrice;
}

function applyStepRounding(value: number, step: number, mode: PriceRoundingMode): number {
  let rounded: number;
  if (mode === "ceil") {
    rounded = Math.ceil(value / step) * step;
  } else if (mode === "round") {
    rounded = Math.round(value / step) * step;
  } else if (mode === "floor") {
    rounded = Math.floor(value / step) * step;
  } else {
    rounded = round2(value);
  }
  return Math.max(0, round2(rounded));
}

export function computeSupplierPrice(
  sourcePrice: number,
  cfg: SupplierPricingConfig,
): ComputedSupplierPrice {
  const base = Number(sourcePrice);
  if (!Number.isFinite(base) || base <= 0) {
    return { price: 0, discount_type: "fixed", discount_value: 0, net_price: 0, cost: 0 };
  }

  const markupPct = Number(cfg.markup_percent ?? 0);
  const discountPct = Math.max(0, Math.min(100, Number(cfg.discount_percent ?? 0)));
  const step = Math.max(1, Math.round(Number(cfg.price_rounding_step ?? 10)));
  const mode = (cfg.price_rounding_mode ?? "ceil") as PriceRoundingMode;
  const netStepRaw = Number(cfg.net_price_rounding_step ?? 0);
  const netStep = Number.isFinite(netStepRaw) && netStepRaw > 0 ? Math.round(netStepRaw) : 0;
  const netMode = (cfg.net_price_rounding_mode ?? mode) as PriceRoundingMode;
  const costDiscPct = Math.max(0, Math.min(100, Number(cfg.cost_discount_percent ?? 0)));

  const markedUp = round6(base * (1 + markupPct / 100));
  const baseList = applyStepRounding(markedUp, step, mode);
  const cost = round2(Math.max(0, base * (1 - costDiscPct / 100)));

  if (netStep > 0 && discountPct > 0) {
    const rawNet = round6(baseList * (1 - discountPct / 100));
    const netPrice = applyStepRounding(rawNet, netStep, netMode);
    const keepRatio = 1 - discountPct / 100;
    const alignedList = keepRatio > 0
      ? Math.max(baseList, Math.round(round6(netPrice / keepRatio) / step) * step)
      : baseList;
    return {
      price: alignedList,
      discount_type: "fixed",
      discount_value: round2(Math.max(0, alignedList - netPrice)),
      net_price: netPrice,
      cost,
    };
  }

  const discountType: "percent" | "fixed" = discountPct > 0 ? "percent" : "fixed";
  const discountValue = discountPct > 0 ? round2(discountPct) : 0;
  const netPrice = round2(Math.max(0, baseList - (baseList * discountValue) / 100));

  return {
    price: baseList,
    discount_type: discountType,
    discount_value: discountValue,
    net_price: netPrice,
    cost,
  };
}

const THAI_CHAR_RE = /[\u0E00-\u0E7F]/;

/**
 * Ensure customer-facing `name_th` contains Thai category keywords for SEO/AEO/GEO
 * and Thai search while preserving the original English model title in `name_en`.
 */
export function buildBilingualTitles(
  rawTitle: string | null | undefined,
  categoryNameTh: string | null | undefined,
  existingNameEn?: string | null,
): { nameTh: string; nameEn: string | null } {
  const title = String(rawTitle ?? "").trim();
  const catTh = String(categoryNameTh ?? "").trim();
  const existingEn = String(existingNameEn ?? "").trim();

  if (!title) {
    return { nameTh: catTh, nameEn: existingEn || null };
  }
  if (THAI_CHAR_RE.test(title)) {
    return { nameTh: title, nameEn: existingEn || null };
  }
  const bilingualTh = catTh ? `${catTh} ${title}` : title;
  return {
    nameTh: bilingualTh,
    nameEn: existingEn || title,
  };
}
