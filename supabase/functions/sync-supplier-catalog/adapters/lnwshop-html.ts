import {
  decodeHtmlEntities,
  sanitizeSupplierSku,
  sanitizeSupplierText,
  stripHtmlToText,
} from "../pricing.ts";
import type {
  NormalizedSupplierProduct,
  SupplierAdapter,
  SupplierFetchPageOptions,
  SupplierFetchPageResult,
  SupplierSourceConfig,
} from "./types.ts";

const REQUEST_TIMEOUT_MS = 25_000;
const MAX_CATEGORY_PAGES = 50;
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const CTC_CATEGORY_EN: Record<string, string> = {
  "111": "Power Tools",
  "9": "Air Sanders",
  "8": "Quick-Change Air Sanders",
  "10": "Straight & Angle Air Die Grinders",
  "11": "Air Polishers",
  "12": "Air Caulking Guns",
  "14": "Air Belt Sanders",
  "15": "Air Decal Eraser Tools",
  "16": "Air Drills",
  "17": "Air Hairline Sanders",
  "18": "Air Screwdrivers",
  "20": "Air Grinders",
  "21": "Other Air Tools",
  "2": "Air Tools",
};

const EXPLICIT_CTC_BRANDS = new Set(["LI", "TW", "G7"]);

interface JsonLdProduct {
  "@type"?: string | string[];
  name?: string;
  sku?: string;
  image?: string | string[];
  description?: string;
  url?: string;
  brand?: string | { name?: string };
  offers?:
    | { price?: string | number }
    | Array<{ price?: string | number }>;
}

function extractBalancedDivContent(html: string, markerRe: RegExp): string | null {
  const m = markerRe.exec(html);
  if (!m) return null;
  const start = m.index + m[0].length;
  let depth = 1;
  let i = start;
  const tagRe = /<\/?div\b[^>]*>/gi;
  tagRe.lastIndex = start;
  while (depth > 0) {
    const t = tagRe.exec(html);
    if (!t) break;
    if (t[0].startsWith("</")) depth--;
    else depth++;
    i = t.index;
    if (depth === 0) {
      return html.slice(start, i);
    }
  }
  return html.slice(start, Math.min(html.length, start + 12_000));
}

function findProductJsonLd(html: string): JsonLdProduct | null {
  const matches = html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  for (const m of matches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.["@graph"])
        ? parsed["@graph"]
        : [parsed];
      for (const node of list) {
        if (!node || typeof node !== "object") continue;
        const t = node["@type"];
        const isProduct = Array.isArray(t)
          ? t.some((v) => String(v).toLowerCase() === "product")
          : String(t ?? "").toLowerCase() === "product";
        if (isProduct) return node as JsonLdProduct;
      }
    } catch {
      // ignore malformed JSON-LD block
    }
  }
  return null;
}

function extractEmbeddedAttrs(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  const m = html.match(/"attrs"\s*:\s*(\[[\s\S]*?\])\s*,\s*"category"/);
  if (!m) return out;
  try {
    const attrs = JSON.parse(m[1]) as Array<{ name?: string; value?: string; unit?: string }>;
    if (!Array.isArray(attrs)) return out;
    for (const a of attrs) {
      const name = sanitizeSupplierText(decodeHtmlEntities(a.name ?? ""));
      const val = sanitizeSupplierText(decodeHtmlEntities(a.value ?? ""));
      const unit = sanitizeSupplierText(decodeHtmlEntities(a.unit ?? ""));
      if (!name || !val) continue;
      out[name] = unit ? `${val} ${unit}` : val;
    }
  } catch {
    // ignore unparseable attrs
  }
  return out;
}

function extractEmbeddedCategoryId(html: string): string | null {
  const m = html.match(/"category"\s*:\s*\{\s*"id"\s*:\s*(\d+)/);
  return m?.[1] ?? null;
}

function extractBrand(
  ld: JsonLdProduct | null,
  attrs: Record<string, string>,
): string {
  const rawLdBrand = typeof ld?.brand === "string"
    ? ld.brand
    : ld?.brand && typeof ld.brand === "object"
    ? ld.brand.name
    : "";
  const attrBrand = attrs["ยี่ห้อ"] || attrs["แบรนด์"] || attrs["Brand"] || attrs["brand"] || "";
  const candidate = sanitizeSupplierText(decodeHtmlEntities(rawLdBrand || attrBrand)).trim();
  if (candidate) {
    const upper = candidate.toUpperCase();
    if (EXPLICIT_CTC_BRANDS.has(upper)) return upper;
    if (!/ctcthai/i.test(candidate)) return candidate;
  }
  return "CTC";
}

function buildCtcBilingualTitles(
  rawTitle: string,
  externalSku: string,
  externalCategoryIds: string[],
): { nameTh: string; nameEn: string } {
  const cleanTitle = sanitizeSupplierText(decodeHtmlEntities(rawTitle))
    .replace(/\s+/g, " ")
    .trim();
  const hasRealSku = Boolean(externalSku) && !/^P\d+$/i.test(externalSku);
  const titleUpper = cleanTitle.toUpperCase();
  const skuUpper = externalSku.toUpperCase();

  let nameTh = cleanTitle || externalSku;
  if (hasRealSku && !titleUpper.includes(skuUpper)) {
    nameTh = `${nameTh} ${externalSku}`.trim();
  }

  const primaryCatId = externalCategoryIds.find((id) => id !== "2" && CTC_CATEGORY_EN[id]) ??
    externalCategoryIds.find((id) => Boolean(CTC_CATEGORY_EN[id])) ??
    "2";
  const catEn = CTC_CATEGORY_EN[primaryCatId] || "Air Tools";
  const nameEn = hasRealSku ? `${catEn} ${externalSku}` : catEn;

  return { nameTh, nameEn };
}

export function extractCategoryProductUrls(html: string, baseUrl: string): Array<{
  externalId: string;
  url: string;
}> {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const seen = new Map<string, string>();
  const re = /(?:https?:\/\/(?:www\.)?ctcthai\.com)?(\/product\/(\d+)(?:\/[^"'\s<>?#]*)?)/gi;
  for (const m of html.matchAll(re)) {
    const path = m[1];
    const id = m[2];
    if (!id || seen.has(id)) continue;
    seen.set(id, `${cleanBase}${path}`);
  }
  return [...seen.entries()].map(([externalId, url]) => ({ externalId, url }));
}

export function parseLnwshopProductHtml(
  html: string,
  opts: {
    externalId: string;
    sourceUrl: string;
    externalCategoryIds: string[];
    skuPrefix: string;
    includeGallery?: boolean;
  },
): NormalizedSupplierProduct | null {
  const ld = findProductJsonLd(html);
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const titleTagMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawName = ld?.name ||
    stripHtmlToText(h1Match?.[1] ?? "") ||
    stripHtmlToText(titleTagMatch?.[1] ?? "").replace(/\s*[-|].*$/, "");

  const offerObj = Array.isArray(ld?.offers) ? ld.offers[0] : ld?.offers;
  let webSalePrice = Number(offerObj?.price ?? 0);
  if (!Number.isFinite(webSalePrice) || webSalePrice <= 0) {
    const priceFallback = html.match(/itemprop=["']price["'][^>]*content=["']([\d,.]+)["']/i) ??
      html.match(/ราคา\s*[:：]?\s*([\d,]+(?:\.\d+)?)\s*บาท/i);
    if (priceFallback) {
      webSalePrice = Number.parseFloat(priceFallback[1].replace(/,/g, ""));
    }
  }
  if (!Number.isFinite(webSalePrice) || webSalePrice <= 0) {
    return null;
  }

  let listPrice = webSalePrice;
  const regPriceMatch = html.match(/ราคาปกติ\s*[:：]?\s*(?:<[^>]+>\s*)*([\d,]+(?:\.\d+)?)/i);
  if (regPriceMatch) {
    const parsedReg = Number.parseFloat(regPriceMatch[1].replace(/,/g, ""));
    if (Number.isFinite(parsedReg) && parsedReg > webSalePrice) {
      listPrice = parsedReg;
    }
  }

  let rawSku = decodeHtmlEntities(ld?.sku ?? "").trim();
  if (!rawSku) {
    const skuMatch = html.match(/รหัสสินค้า\s*[:：]?\s*(?:<[^>]+>\s*)*([A-Za-z0-9._/-]+)/i);
    if (skuMatch) rawSku = decodeHtmlEntities(skuMatch[1]).trim();
  }
  const externalSku = rawSku || `P${opts.externalId}`;
  const sku = sanitizeSupplierSku(externalSku, opts.skuPrefix);
  if (!sku) return null;

  const embeddedCatId = extractEmbeddedCategoryId(html);
  const combinedCats = [...opts.externalCategoryIds];
  if (embeddedCatId && !combinedCats.includes(embeddedCatId)) {
    combinedCats.push(embeddedCatId);
  }
  // Prefer specific child category IDs over parent category "2"
  combinedCats.sort((a, b) => (a === "2" ? 1 : 0) - (b === "2" ? 1 : 0));

  const attrs = extractEmbeddedAttrs(html);
  const brand = extractBrand(ld, attrs);
  const { nameTh, nameEn } = buildCtcBilingualTitles(rawName, externalSku, combinedCats);

  // Full product description from HTML detail table; fallback to JSON-LD description
  const detailInner = extractBalancedDivContent(
    html,
    /<td[^>]*class=["'][^"']*mceContentBody[^"']*["'][^>]*>\s*<div[^>]*class=["'][^"']*shrink_able_content[^"']*["'][^>]*>/i,
  );
  const cleanedDetailHtml = (detailInner ?? "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, " ");
  const fullTextDesc = sanitizeSupplierText(stripHtmlToText(cleanedDetailHtml));
  const ldDesc = sanitizeSupplierText(stripHtmlToText(ld?.description ?? ""));
  const descriptionTh = (fullTextDesc.length >= ldDesc.length ? fullTextDesc : ldDesc) || null;

  // Deduplicated high-res lnwfile.com gallery images (JSON-LD first, then product detail _raw only)
  const imageUrls: string[] = [];
  const addImage = (u: string) => {
    const clean = String(u ?? "").trim();
    if (!clean || !/^https?:\/\//i.test(clean)) return;
    if (!imageUrls.includes(clean)) imageUrls.push(clean);
  };
  if (Array.isArray(ld?.image)) {
    for (const img of ld.image) addImage(img);
  } else if (typeof ld?.image === "string") {
    addImage(ld.image);
  }
  if (cleanedDetailHtml) {
    for (const m of cleanedDetailHtml.matchAll(/https?:\/\/[a-z0-9-]+\.lnwfile\.com\/_\/[^"'\s<>]+\/_raw\/[^"'\s<>]+/gi)) {
      addImage(m[0]);
    }
  }

  const finalImages = opts.includeGallery === false ? imageUrls.slice(0, 1) : imageUrls;

  return {
    externalId: opts.externalId,
    externalSku,
    sku,
    nameTh,
    nameEn,
    descriptionTh,
    descriptionEn: null,
    brand,
    unit: "เครื่อง",
    listPrice,
    webSalePrice,
    sourceUrl: ld?.url ? String(ld.url).trim() : opts.sourceUrl,
    externalCategoryIds: combinedCats,
    imageUrls: finalImages,
    stockQty: 0,
    stockMode: "inquire_only",
    attributes: attrs,
    rawTags: [],
  };
}

export async function crawlLnwshopCategories(options: {
  source: SupplierSourceConfig;
  categoryIds: Array<number | string>;
  includeGallery?: boolean;
  concurrency?: number;
  fetchImpl?: typeof fetch;
}): Promise<{
  totalPages: number;
  items: NormalizedSupplierProduct[];
  skippedCount: number;
  categoryCounts: Record<string, number>;
}> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseUrl = String(options.source.base_url ?? "https://www.ctcthai.com").replace(/\/+$/, "");
  const concurrency = Math.max(1, Math.min(6, Number(options.concurrency ?? options.source.config?.concurrency ?? 4)));
  const includeGallery = options.includeGallery ?? options.source.config?.include_gallery !== false;

  // Order child categories before parent "2"
  const orderedCats = [...options.categoryIds.map(String)]
    .filter(Boolean)
    .sort((a, b) => (a === "2" ? 1 : 0) - (b === "2" ? 1 : 0));

  const productMap = new Map<string, { url: string; externalCategoryIds: string[] }>();
  const categoryCounts: Record<string, number> = {};
  let crawledPages = 0;

  for (const catId of orderedCats) {
    const catSeen = new Set<string>();
    for (let page = 1; page <= MAX_CATEGORY_PAGES; page++) {
      const catUrl = page === 1
        ? `${baseUrl}/category/${encodeURIComponent(catId)}`
        : `${baseUrl}/category/${encodeURIComponent(catId)}?tskp=${page}`;
      const res = await fetchImpl(catUrl, {
        method: "GET",
        headers: { "User-Agent": BROWSER_UA, Accept: "text/html,application/xhtml+xml" },
        redirect: "follow",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) {
        throw new Error(`LnwShop category HTTP ${res.status} (${catUrl})`);
      }
      crawledPages++;
      const html = await res.text();
      const links = extractCategoryProductUrls(html, baseUrl);
      let newOnPage = 0;
      for (const link of links) {
        if (catSeen.has(link.externalId)) continue;
        catSeen.add(link.externalId);
        newOnPage++;
        const existing = productMap.get(link.externalId);
        if (existing) {
          if (!existing.externalCategoryIds.includes(catId)) {
            existing.externalCategoryIds.push(catId);
          }
        } else {
          productMap.set(link.externalId, {
            url: link.url,
            externalCategoryIds: [catId],
          });
        }
      }
      if (newOnPage === 0) break;
    }
    categoryCounts[catId] = catSeen.size;
  }

  const entries = [...productMap.entries()];
  const items: NormalizedSupplierProduct[] = [];
  let skippedCount = 0;

  for (let i = 0; i < entries.length; i += concurrency) {
    const slice = entries.slice(i, i + concurrency);
    const parsed = await Promise.all(
      slice.map(async ([externalId, info]) => {
        const res = await fetchImpl(info.url, {
          method: "GET",
          headers: { "User-Agent": BROWSER_UA, Accept: "text/html,application/xhtml+xml" },
          redirect: "follow",
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!res.ok) {
          console.warn(`LnwShop product HTTP ${res.status}: ${info.url}`);
          return null;
        }
        const html = await res.text();
        return parseLnwshopProductHtml(html, {
          externalId,
          sourceUrl: info.url,
          externalCategoryIds: info.externalCategoryIds,
          skuPrefix: options.source.sku_prefix ?? "CTC-",
          includeGallery,
        });
      }),
    );

    for (const item of parsed) {
      if (!item) skippedCount++;
      else items.push(item);
    }
  }

  return {
    totalPages: Math.max(1, crawledPages),
    items,
    skippedCount,
    categoryCounts,
  };
}

export const lnwshopHtmlAdapter: SupplierAdapter = {
  type: "lnwshop_html",
  async fetchPage(options: SupplierFetchPageOptions): Promise<SupplierFetchPageResult> {
    if (options.page > 1) {
      return {
        notModified: false,
        lastModified: null,
        totalPages: 1,
        totalItems: 0,
        items: [],
        skippedCount: 0,
      };
    }

    const catIds = options.categoryId !== undefined && options.categoryId !== null
      ? [options.categoryId]
      : (options.source.config?.active_category_ids?.length
        ? options.source.config.active_category_ids
        : [111, 9, 8, 10, 11, 12, 14, 15, 16, 17, 18, 20, 21, 2]);

    const res = await crawlLnwshopCategories({
      source: options.source,
      categoryIds: catIds,
      includeGallery: options.includeGallery,
      concurrency: options.source.config?.concurrency,
      fetchImpl: options.fetchImpl,
    });

    return {
      notModified: false,
      lastModified: null,
      totalPages: 1,
      totalItems: res.items.length,
      items: res.items,
      skippedCount: res.skippedCount,
    };
  },
};
