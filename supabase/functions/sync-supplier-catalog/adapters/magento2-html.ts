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
const MAX_CATEGORY_PAGES = 40;
const MAX_FETCH_RETRIES = 3;
const FULL_RES_CACHE_HASH = "0211b20bc7cc3f8dcf3ba58303db7e4c";
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const BKK_CATEGORY_INFO: Record<
  string,
  { targetSlug: string; nameTh: string; nameEn: string; priority: number }
> = {
  "grinding-stone": {
    targetSlug: "grinding-wheels",
    nameTh: "หินเจียร",
    nameEn: "Grinding Wheels",
    priority: 20,
  },
  "cup-wheel": {
    targetSlug: "cup-wheels",
    nameTh: "หินถ้วย",
    nameEn: "Cup Grinding Wheels",
    priority: 10,
  },
  "inside-grinding-wheel": {
    targetSlug: "internal-grinding-wheels",
    nameTh: "หินเจียรรูใน",
    nameEn: "Internal Grinding Wheels",
    priority: 10,
  },
  "stick-gringding": {
    targetSlug: "stick-grinding-stones",
    nameTh: "หินแท่ง",
    nameEn: "Dressing & Honing Sticks",
    priority: 10,
  },
  "resin-bond-diamond-wheel": {
    targetSlug: "resin-bond-diamond-wheels",
    nameTh: "หินเพชรเรซินบอนด์",
    nameEn: "Resin Bond Diamond Wheels",
    priority: 10,
  },
  "diamond-dresser": {
    targetSlug: "grinding-wheel-dressers",
    nameTh: "อุปกรณ์แต่งหินเจียร",
    nameEn: "Grinding Wheel Dressers",
    priority: 10,
  },
  "diamond-file": {
    targetSlug: "diamond-files",
    nameTh: "ตะไบเพชร",
    nameEn: "Diamond Files",
    priority: 10,
  },
  "polishing-brush": {
    targetSlug: "polishing-brushes",
    nameTh: "แปรงขัดเงา",
    nameEn: "Polishing Brushes",
    priority: 10,
  },
  "diamond-stone": {
    targetSlug: "diamond-stones",
    nameTh: "หินเพชร",
    nameEn: "Diamond Grinding Wheels & Stones",
    priority: 10,
  },
  "carbide-grinding": {
    targetSlug: "grinding-wheels",
    nameTh: "หินเจียรคาร์ไบด์",
    nameEn: "Carbide Grinding Wheel",
    priority: 30,
  },
  "diamond-needle": {
    targetSlug: "diamond-needles",
    nameTh: "เข็มเพชร",
    nameEn: "Diamond Grinding Pins & Needles",
    priority: 10,
  },
  "technician-file": {
    targetSlug: "technician-files",
    nameTh: "ตะไบช่าง",
    nameEn: "Precision Engineer Files",
    priority: 10,
  },
  "diamond-polishing-cream-diamond-powder": {
    targetSlug: "abrasive-compounds",
    nameTh: "อุปกรณ์ขัดแบบครีม",
    nameEn: "Abrasive Compounds",
    priority: 10,
  },
  "polished-rubber-ball": {
    targetSlug: "rubber-polishing-points",
    nameTh: "ลูกยางขัดเงา",
    nameEn: "Rubber Polishing Points & Wheels",
    priority: 10,
  },
};

interface MagentoConfigOption {
  id?: string;
  label?: string;
  products?: string[];
}

interface MagentoConfigAttribute {
  id?: string;
  code?: string;
  label?: string;
  options?: MagentoConfigOption[];
}

interface MagentoOptionPrice {
  oldPrice?: { amount?: number | string };
  basePrice?: { amount?: number | string };
  finalPrice?: { amount?: number | string };
}

interface MagentoSpConfig {
  productId?: string | number;
  attributes?: Record<string, MagentoConfigAttribute>;
  optionPrices?: Record<string, MagentoOptionPrice>;
  index?: Record<string, Record<string, string>>;
  magictoolbox?: {
    galleryData?: Record<string, string>;
  };
}

export function encodeMagentoUrl(rawUrl: string): string {
  const trimmed = decodeHtmlEntities(String(rawUrl ?? "")).trim();
  if (!trimmed) throw new Error("empty_url");
  // Handle unencoded spaces or Thai UTF-8 chars in pathnames without double-encoding %XX.
  const idx = trimmed.indexOf("://");
  if (idx === -1) return trimmed;
  const schemeEnd = idx + 3;
  const pathStart = trimmed.indexOf("/", schemeEnd);
  if (pathStart === -1) return trimmed;
  const origin = trimmed.slice(0, pathStart);
  const rest = trimmed.slice(pathStart);
  const qIdx = rest.indexOf("?");
  const pathname = qIdx === -1 ? rest : rest.slice(0, qIdx);
  const query = qIdx === -1 ? "" : rest.slice(qIdx);
  const encodedPath = pathname
    .split("/")
    .map((seg) => {
      try {
        return encodeURIComponent(decodeURIComponent(seg));
      } catch {
        return encodeURIComponent(seg);
      }
    })
    .join("/");
  return `${origin}${encodedPath}${query}`;
}

async function fetchTextWithRetry(
  url: string,
  fetchImpl: typeof fetch,
): Promise<{ ok: boolean; status: number; text: string }> {
  const safeUrl = encodeMagentoUrl(url);
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= MAX_FETCH_RETRIES; attempt++) {
    try {
      const res = await fetchImpl(safeUrl, {
        method: "GET",
        headers: {
          "User-Agent": BROWSER_UA,
          Accept: "text/html,application/xhtml+xml",
        },
        redirect: "follow",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.status === 429 || res.status >= 500) {
        if (attempt < MAX_FETCH_RETRIES) {
          await new Promise((r) => setTimeout(r, 400 * attempt));
          continue;
        }
      }
      const text = await res.text();
      return { ok: res.ok, status: res.status, text };
    } catch (err) {
      lastError = err;
      if (attempt < MAX_FETCH_RETRIES) {
        await new Promise((r) => setTimeout(r, 400 * attempt));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export function extractMagentoCategoryLinks(html: string, baseUrl: string): {
  productUrls: string[];
  hasNextPage: boolean;
} {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const urls: string[] = [];
  const seen = new Set<string>();

  // Match up to `.html"` / `.html'` because Magento 2 URL keys occasionally contain
  // unescaped inch marks (`4"` / `4'`) inside the `href="..."` attribute.
  const anchorRe = /<a\b[^>]*\bclass=["'][^"']*\bproduct-item-link\b[^"']*["'][^>]*\bhref=(["'])([\s\S]*?\.html)\1/gi;
  for (const m of html.matchAll(anchorRe)) {
    const rawHref = decodeHtmlEntities(m[2]).trim();
    if (!rawHref) continue;
    const abs = rawHref.startsWith("http")
      ? rawHref
      : `${cleanBase}${rawHref.startsWith("/") ? "" : "/"}${rawHref}`;
    const canonical = encodeMagentoUrl(abs);
    if (!seen.has(canonical)) {
      seen.add(canonical);
      urls.push(canonical);
    }
  }

  // Fallback when href appears before class
  if (urls.length === 0) {
    const revRe = /<a\b[^>]*\bhref=(["'])([\s\S]*?\.html)\1[^>]*\bclass=["'][^"']*\bproduct-item-link\b[^"']*["']/gi;
    for (const m of html.matchAll(revRe)) {
      const rawHref = decodeHtmlEntities(m[2]).trim();
      if (!rawHref) continue;
      const abs = rawHref.startsWith("http")
        ? rawHref
        : `${cleanBase}${rawHref.startsWith("/") ? "" : "/"}${rawHref}`;
      const canonical = encodeMagentoUrl(abs);
      if (!seen.has(canonical)) {
        seen.add(canonical);
        urls.push(canonical);
      }
    }
  }

  const hasNextPage = /class=["'][^"']*\baction\s+next\b[^"']*["']/i.test(html);
  return { productUrls: urls, hasNextPage };
}

function findMagentoConfigurableConfig(html: string): MagentoSpConfig | null {
  const matches = html.matchAll(
    /<script[^>]*type=["']text\/x-magento-init["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  const findConfigInObj = (node: unknown): MagentoSpConfig | null => {
    if (!node || typeof node !== "object") return null;
    if (Array.isArray(node)) {
      for (const item of node) {
        const hit = findConfigInObj(item);
        if (hit) return hit;
      }
      return null;
    }
    const obj = node as Record<string, unknown>;
    if (obj.spConfig && typeof obj.spConfig === "object") {
      return obj.spConfig as MagentoSpConfig;
    }
    if (obj.jsonConfig && typeof obj.jsonConfig === "object") {
      return obj.jsonConfig as MagentoSpConfig;
    }
    for (const val of Object.values(obj)) {
      const hit = findConfigInObj(val);
      if (hit) return hit;
    }
    return null;
  };

  for (const m of matches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const found = findConfigInObj(parsed);
      if (found && found.attributes && found.index) {
        return found;
      }
    } catch {
      // ignore non-JSON or unrelated blocks
    }
  }
  return null;
}

function extractMainGalleryImages(
  html: string,
  spConfig: MagentoSpConfig | null,
): string[] {
  // Collect HTML sources that belong ONLY to the main product gallery (excluding related/upsell carousels)
  const sources: string[] = [];

  const mtStart = html.indexOf('id="mtImageContainer"');
  if (mtStart >= 0) {
    const sliceEnd = html.indexOf('<div class="product info detailed', mtStart);
    sources.push(
      html.slice(Math.max(0, mtStart - 400), sliceEnd > mtStart ? sliceEnd : mtStart + 18_000),
    );
  }

  if (spConfig?.magictoolbox?.galleryData) {
    for (const v of Object.values(spConfig.magictoolbox.galleryData)) {
      if (typeof v === "string") sources.push(v);
    }
  }

  // Fallback: strip related/upsell blocks and scan product.media section
  if (sources.length === 0) {
    const mediaStart = html.indexOf('class="product media');
    const mediaChunk = mediaStart >= 0 ? html.slice(mediaStart, mediaStart + 25_000) : html;
    const stripped = mediaChunk
      .replace(/<div[^>]*class=["'][^"']*block\s+(?:related|upsell)[\s\S]*$/i, "");
    sources.push(stripped);
  }

  // Also include jsonConfig/mageGallery "full" strings if present
  for (const m of html.matchAll(/"full"\s*:\s*"([^"]+)"/gi)) {
    sources.push(m[1]);
  }

  const byRelPath = new Map<string, { url: string; rank: number }>();
  const mediaRe =
    /https?:\/\/xn--12cmd3dk3a4acg0f1eo5a7if\.com\/pub\/media\/catalog\/product\/(?:cache\/([a-f0-9]{32})\/)?([^\s"'<>\\?]+\.(?:jpg|jpeg|png|webp|gif))/gi;

  for (const rawSource of sources) {
    const unescaped = rawSource.replace(/\\\//g, "/");
    for (const m of unescaped.matchAll(mediaRe)) {
      const hash = m[1] ? m[1].toLowerCase() : null;
      const relPath = m[2];
      if (!relPath || relPath.toLowerCase().includes("placeholder/")) continue;
      const url = encodeMagentoUrl(m[0]);
      // Priority: 3 = exact full-res cache hash 0211b20b..., 2 = direct uncached path, 1 = other hash
      const rank = hash === FULL_RES_CACHE_HASH ? 3 : hash === null ? 2 : 1;
      const prev = byRelPath.get(relPath);
      if (!prev || rank > prev.rank) {
        byRelPath.set(relPath, { url, rank });
      }
    }
  }

  return [...byRelPath.values()].map((v) => v.url);
}

function extractBalancedTagText(html: string, markerRe: RegExp): string {
  const m = markerRe.exec(html);
  if (!m) return "";
  const start = m.index + m[0].length;
  let depth = 1;
  const divRe = /<\/?div\b[^>]*>/gi;
  divRe.lastIndex = start;
  while (depth > 0) {
    const t = divRe.exec(html);
    if (!t) break;
    if (t[0].startsWith("</")) depth--;
    else depth++;
    if (depth === 0) {
      return html.slice(start, t.index);
    }
  }
  return html.slice(start, Math.min(html.length, start + 12_000));
}

function extractAttributesTable(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  const rowRe =
    /<th\b[^>]*class=["'][^"']*col\s+label[^"']*["'][^>]*>([\s\S]*?)<\/th>\s*<td\b[^>]*class=["'][^"']*col\s+data[^"']*["'][^>]*>([\s\S]*?)<\/td>/gi;
  for (const m of html.matchAll(rowRe)) {
    const key = sanitizeSupplierText(stripHtmlToText(m[1]));
    const val = sanitizeSupplierText(stripHtmlToText(m[2]));
    if (!key || !val || /^(?:ไม่มี|none|-)$/i.test(val)) continue;
    out[key] = val;
  }
  return out;
}

function buildBkkBilingualContent(params: {
  baseTitle: string;
  baseSku: string;
  categoryIds: string[];
  attributes: Record<string, string>;
  brand: string | null;
  variantParts: Array<{ label: string; value: string }>;
  descriptionTh: string | null;
}): { nameTh: string; nameEn: string; descriptionTh: string | null; descriptionEn: string | null; tags: string[] } {
  // Prefer lowest priority category (specific child cats prio 10 beat grinding-stone 20 and carbide-grinding 30).
  const sortedCatIds = [...params.categoryIds].sort(
    (a, b) => (BKK_CATEGORY_INFO[a]?.priority ?? 50) - (BKK_CATEGORY_INFO[b]?.priority ?? 50),
  );
  const primaryCatId =
    sortedCatIds.find((id) => Boolean(BKK_CATEGORY_INFO[id])) ??
    "grinding-stone";
  const catInfo = BKK_CATEGORY_INFO[primaryCatId] ?? {
    targetSlug: "grinding-wheels",
    nameTh: "หินเจียร",
    nameEn: "Grinding Wheels",
    priority: 20,
  };

  let nameTh = params.baseTitle;
  for (const vp of params.variantParts) {
    const isGrit = /เบอร์|grit/i.test(vp.label);
    const marker = isGrit ? `เบอร์ ${vp.value}` : vp.value;
    if (!nameTh.toLowerCase().includes(vp.value.toLowerCase())) {
      nameTh = `${nameTh} ${marker}`;
    }
  }
  nameTh = nameTh.replace(/\s+/g, " ").trim();

  // Extract size/dimension & grit tokens from title or attributes for crisp English AI SEO
  const sizeFromAttr = params.attributes["ขนาด"] ?? "";
  const sizeMatch =
    (params.baseTitle + " " + sizeFromAttr).match(/\b\d+(?:\.\d+)?\s*[x×*]\s*\d+(?:\.\d+)?(?:\s*[x×*]\s*\d+(?:\.\d+)?)?/i)?.[0]
      ?.replace(/[×*]/g, "x")
      .replace(/\s+/g, "") ?? "";
  const gritFromVariant = params.variantParts.find((v) => /เบอร์|grit/i.test(v.label))?.value ?? "";
  const gritVal = gritFromVariant || (params.attributes["ความละเอียด(เบอร์)"] ?? "");

  const enParts: string[] = [catInfo.nameEn];
  if (params.brand && !enParts.join(" ").toUpperCase().includes(params.brand.toUpperCase())) {
    enParts.push(params.brand);
  }
  if (sizeMatch) enParts.push(sizeMatch);
  if (gritVal) enParts.push(`#${gritVal}`);
  if (params.baseSku && !enParts.join(" ").toUpperCase().includes(params.baseSku.toUpperCase())) {
    enParts.push(params.baseSku);
  }
  const nameEn = enParts.join(" ").replace(/\s+/g, " ").trim();

  const enDescLines: string[] = [`${catInfo.nameEn} (${catInfo.nameTh})`];
  if (params.brand) enDescLines.push(`Brand: ${params.brand}`);
  if (sizeMatch) enDescLines.push(`Dimensions: ${sizeMatch} mm`);
  if (gritVal) enDescLines.push(`Grit: #${gritVal}`);
  if (params.attributes["สี"]) enDescLines.push(`Color: ${params.attributes["สี"]}`);
  if (params.attributes["ประเทศผู้ผลิต"]) enDescLines.push(`Origin: ${params.attributes["ประเทศผู้ผลิต"]}`);
  if (params.attributes["การใช้งาน"]) enDescLines.push(`Application: ${params.attributes["การใช้งาน"]}`);
  const descriptionEn = enDescLines.join("\n").trim() || null;

  const tags: string[] = [];
  for (const t of [catInfo.nameTh, catInfo.nameEn, params.brand, gritVal ? `#${gritVal}` : ""]) {
    const clean = String(t ?? "").trim();
    if (clean && !tags.includes(clean)) tags.push(clean);
  }

  return {
    nameTh,
    nameEn,
    descriptionTh: params.descriptionTh,
    descriptionEn,
    tags,
  };
}

export function parseMagento2ProductHtml(
  html: string,
  opts: {
    sourceUrl: string;
    externalCategoryIds: string[];
    skuPrefix: string;
    includeGallery?: boolean;
  },
): { items: NormalizedSupplierProduct[]; skippedCount: number } {
  const spConfig = findMagentoConfigurableConfig(html);

  const productIdMatch =
    html.match(/data-price-box=["']product-id-(\d+)["']/i) ??
    html.match(/data-product-id=["'](\d+)["']/i);
  const productId = String(spConfig?.productId ?? productIdMatch?.[1] ?? "").trim();

  const titleMatch =
    html.match(/data-ui-id=["']page-title-wrapper["'][^>]*>([\s\S]*?)<\/span>/i) ??
    html.match(/<h1[^>]*class=["'][^"']*page-title[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i) ??
    html.match(/<h2[^>]*class=["'][^"']*page-title[^"']*["'][^>]*>([\s\S]*?)<\/h2>/i) ??
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const baseTitle = sanitizeSupplierText(stripHtmlToText(titleMatch?.[1] ?? "")).trim();

  const skuMatch = html.match(/itemprop=["']sku["'][^>]*>([\s\S]*?)<\//i);
  if (!skuMatch && !spConfig?.index) {
    return { items: [], skippedCount: 1 };
  }
  const baseSku = decodeHtmlEntities(skuMatch?.[1] ?? "").trim() || (productId ? `P${productId}` : "");
  if (!baseSku) return { items: [], skippedCount: 1 };

  // Extract main product price inside product-info-price (NOT related/upsell cards!)
  const priceBoxIdx = html.indexOf('class="product-info-price');
  const priceScope = priceBoxIdx >= 0 ? html.slice(priceBoxIdx, priceBoxIdx + 3500) : html;
  const priceMatch =
    (productId
      ? priceScope.match(
          new RegExp(`id=["']product-price-${productId}["'][^>]*data-price-amount=["']([\\d,.]+)["']`, "i"),
        )
      : null) ??
    priceScope.match(/data-price-amount=["']([\d,.]+)["']/i) ??
    html.match(/<meta[^>]*itemprop=["']price["'][^>]*content=["']([\d,.]+)["']/i);
  const baseListPrice = priceMatch
    ? Number.parseFloat(priceMatch[1].replace(/,/g, ""))
    : 0;

  const attributes = extractAttributesTable(html);
  const rawBrand = attributes["แบรนด์"] || attributes["Brand"] || attributes["brand"] || "";
  const brand = sanitizeSupplierText(rawBrand).trim() || null;

  const descInner = extractBalancedTagText(
    html,
    /<div[^>]*class=["'][^"']*product\s+attribute\s+description[^"']*["'][^>]*>\s*<div[^>]*class=["'][^"']*value[^"']*["'][^>]*>/i,
  );
  const rawDesc = descInner
    ? stripHtmlToText(
        descInner
          .replace(/<script[\s\S]*?<\/script>/gi, " ")
          .replace(/<style[\s\S]*?<\/style>/gi, " "),
      )
    : "";
  const descriptionTh = sanitizeSupplierText(rawDesc) || null;

  const sortedCats = [...opts.externalCategoryIds].sort((a, b) => {
    const pa = BKK_CATEGORY_INFO[a]?.priority ?? 50;
    const pb = BKK_CATEGORY_INFO[b]?.priority ?? 50;
    return pa - pb;
  });

  const allImages = extractMainGalleryImages(html, spConfig);
  const imageUrls = opts.includeGallery === false ? allImages.slice(0, 1) : allImages;

  // Configurable product expansion
  if (spConfig?.index && spConfig?.attributes && Object.keys(spConfig.index).length > 0) {
    const items: NormalizedSupplierProduct[] = [];
    let skippedCount = 0;

    // Build attribute option lookup: attrId -> { label, options: Map<optId, label> }
    const attrLookup = new Map<
      string,
      { label: string; options: Map<string, string> }
    >();
    for (const [attrId, attrObj] of Object.entries(spConfig.attributes)) {
      const optMap = new Map<string, string>();
      for (const opt of attrObj.options ?? []) {
        if (opt.id !== undefined && opt.label !== undefined) {
          optMap.set(String(opt.id), decodeHtmlEntities(opt.label).trim());
        }
      }
      attrLookup.set(String(attrId), {
        label: sanitizeSupplierText(decodeHtmlEntities(attrObj.label ?? attrObj.code ?? "")),
        options: optMap,
      });
    }

    for (const [childId, attrChoiceMap] of Object.entries(spConfig.index)) {
      const optPrices = spConfig.optionPrices?.[childId];
      const childPriceRaw = Number(
        optPrices?.finalPrice?.amount ?? optPrices?.basePrice?.amount ?? baseListPrice,
      );
      if (!Number.isFinite(childPriceRaw) || childPriceRaw <= 0) {
        skippedCount++;
        continue;
      }

      const variantParts: Array<{ label: string; value: string }> = [];
      const childAttrs = { ...attributes };
      for (const [attrId, optId] of Object.entries(attrChoiceMap)) {
        const attrMeta = attrLookup.get(String(attrId));
        const valLabel = attrMeta?.options.get(String(optId)) ?? String(optId);
        const attrLabel = attrMeta?.label || `Option ${attrId}`;
        if (valLabel) {
          variantParts.push({ label: attrLabel, value: valLabel });
          childAttrs[attrLabel] = valLabel;
        }
      }

      const optSuffix = variantParts.map((v) => v.value).join("-");
      const externalId = productId ? `${productId}-${childId}` : childId;
      const externalSku = optSuffix ? `${baseSku}-${optSuffix}` : `${baseSku}-${childId}`;
      const sku = sanitizeSupplierSku(externalSku, opts.skuPrefix);
      if (!sku) {
        skippedCount++;
        continue;
      }

      const bilingual = buildBkkBilingualContent({
        baseTitle: baseTitle || sku,
        baseSku: externalSku,
        categoryIds: sortedCats,
        attributes: childAttrs,
        brand,
        variantParts,
        descriptionTh,
      });

      items.push({
        externalId,
        externalSku,
        sku,
        nameTh: bilingual.nameTh,
        nameEn: bilingual.nameEn,
        descriptionTh: bilingual.descriptionTh,
        descriptionEn: bilingual.descriptionEn,
        brand,
        unit: "ชิ้น",
        listPrice: childPriceRaw,
        webSalePrice: childPriceRaw,
        sourceUrl: opts.sourceUrl,
        externalCategoryIds: sortedCats,
        imageUrls,
        stockQty: 0,
        stockMode: "inquire_only",
        attributes: childAttrs,
        rawTags: bilingual.tags,
      });
    }

    return { items, skippedCount };
  }

  // Simple product
  if (!Number.isFinite(baseListPrice) || baseListPrice <= 0) {
    return { items: [], skippedCount: 1 };
  }

  const sku = sanitizeSupplierSku(baseSku, opts.skuPrefix);
  if (!sku) return { items: [], skippedCount: 1 };

  const bilingual = buildBkkBilingualContent({
    baseTitle: baseTitle || sku,
    baseSku,
    categoryIds: sortedCats,
    attributes,
    brand,
    variantParts: [],
    descriptionTh,
  });

  return {
    items: [
      {
        externalId: productId || baseSku,
        externalSku: baseSku,
        sku,
        nameTh: bilingual.nameTh,
        nameEn: bilingual.nameEn,
        descriptionTh: bilingual.descriptionTh,
        descriptionEn: bilingual.descriptionEn,
        brand,
        unit: "ชิ้น",
        listPrice: baseListPrice,
        webSalePrice: baseListPrice,
        sourceUrl: opts.sourceUrl,
        externalCategoryIds: sortedCats,
        imageUrls,
        stockQty: 0,
        stockMode: "inquire_only",
        attributes,
        rawTags: bilingual.tags,
      },
    ],
    skippedCount: 0,
  };
}

export async function crawlMagento2Categories(options: {
  source: SupplierSourceConfig;
  categorySlugs: string[];
  includeGallery?: boolean;
  concurrency?: number;
  fetchImpl?: typeof fetch;
}): Promise<{
  totalPages: number;
  items: NormalizedSupplierProduct[];
  skippedCount: number;
  categoryCounts: Record<string, number>;
  uniqueUrlCount: number;
}> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseUrl = String(options.source.base_url ?? "https://xn--12cmd3dk3a4acg0f1eo5a7if.com").replace(/\/+$/, "");
  const concurrency = Math.max(1, Math.min(6, Number(options.concurrency ?? options.source.config?.concurrency ?? 5)));
  const includeGallery = options.includeGallery ?? options.source.config?.include_gallery !== false;

  const urlMap = new Map<string, string[]>();
  const categoryCounts: Record<string, number> = {};
  let crawledPages = 0;

  for (const slug of options.categorySlugs) {
    const catSeen = new Set<string>();
    for (let page = 1; page <= MAX_CATEGORY_PAGES; page++) {
      const catUrl = page === 1
        ? `${baseUrl}/index.php/our-products/${slug}.html`
        : `${baseUrl}/index.php/our-products/${slug}.html?p=${page}`;
      const res = await fetchTextWithRetry(catUrl, fetchImpl);
      if (!res.ok) {
        throw new Error(`Magento2 category HTTP ${res.status} (${catUrl})`);
      }
      crawledPages++;
      const { productUrls, hasNextPage } = extractMagentoCategoryLinks(res.text, baseUrl);
      let newOnPage = 0;
      for (const pUrl of productUrls) {
        if (catSeen.has(pUrl)) continue;
        catSeen.add(pUrl);
        newOnPage++;
        const existing = urlMap.get(pUrl);
        if (existing) {
          if (!existing.includes(slug)) existing.push(slug);
        } else {
          urlMap.set(pUrl, [slug]);
        }
      }
      if (newOnPage === 0 || !hasNextPage) break;
    }
    categoryCounts[slug] = catSeen.size;
  }

  const entries = [...urlMap.entries()];
  const items: NormalizedSupplierProduct[] = [];
  let skippedCount = 0;

  for (let i = 0; i < entries.length; i += concurrency) {
    const slice = entries.slice(i, i + concurrency);
    const results = await Promise.all(
      slice.map(async ([url, externalCategoryIds]) => {
        const res = await fetchTextWithRetry(url, fetchImpl);
        if (!res.ok) {
          console.warn(`Magento2 product HTTP ${res.status}: ${url}`);
          return { items: [], skippedCount: 1 };
        }
        return parseMagento2ProductHtml(res.text, {
          sourceUrl: url,
          externalCategoryIds,
          skuPrefix: options.source.sku_prefix ?? "BKK-",
          includeGallery,
        });
      }),
    );

    for (const r of results) {
      items.push(...r.items);
      skippedCount += r.skippedCount;
    }
  }

  return {
    totalPages: Math.max(1, crawledPages),
    items,
    skippedCount,
    categoryCounts,
    uniqueUrlCount: entries.length,
  };
}

export const magento2HtmlAdapter: SupplierAdapter = {
  type: "magento2_html",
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

    const slugs = options.categoryId !== undefined && options.categoryId !== null
      ? [String(options.categoryId)]
      : Array.isArray(options.source.config?.active_category_ids) &&
          options.source.config.active_category_ids.length > 0
      ? options.source.config.active_category_ids.map(String)
      : Object.keys(BKK_CATEGORY_INFO);

    const res = await crawlMagento2Categories({
      source: options.source,
      categorySlugs: slugs,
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
