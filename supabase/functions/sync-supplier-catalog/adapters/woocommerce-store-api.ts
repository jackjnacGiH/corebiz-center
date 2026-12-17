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
  SupplierStockMode,
} from "./types.ts";

interface WcStoreTerm {
  id?: number;
  name?: string;
  slug?: string;
}

interface WcStoreAttribute {
  id?: number;
  name?: string;
  taxonomy?: string;
  terms?: WcStoreTerm[];
}

interface WcStoreImage {
  id?: number;
  src?: string;
  thumbnail?: string;
}

interface WcStoreProduct {
  id?: number;
  name?: string;
  type?: string;
  permalink?: string;
  sku?: string;
  short_description?: string;
  description?: string;
  price_html?: string;
  prices?: {
    price?: string | number;
    regular_price?: string | number;
    sale_price?: string | number;
    currency_minor_unit?: number;
  };
  is_in_stock?: boolean;
  is_on_backorder?: boolean;
  is_purchasable?: boolean;
  add_to_cart?: {
    maximum?: number;
  };
  categories?: WcStoreTerm[];
  tags?: WcStoreTerm[];
  images?: WcStoreImage[];
  attributes?: WcStoreAttribute[];
}

const REQUEST_TIMEOUT_MS = 25_000;
const INTERNAL_TAG_RE = /^(?:dg\d+[a-z]*|hide)$/i;
const BRAND_ATTR_RE = /^(?:pa_)?(?:brand|ยี่ห้อ|แบรนด์)$/i;

export function parseWebSalePriceFromHtml(priceHtml: string | null | undefined): number | null {
  const html = String(priceHtml ?? "");
  if (!html) return null;
  const insMatch = html.match(/<ins\b[^>]*>([\s\S]*?)<\/ins>/i);
  if (!insMatch) return null;
  const plain = stripHtmlToText(insMatch[1]);
  const numMatch = plain.match(/[\d,]+(?:\.\d+)?/);
  if (!numMatch) return null;
  const parsed = Number.parseFloat(numMatch[0].replace(/,/g, ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function normalizeWcStoreProduct(
  raw: WcStoreProduct,
  skuPrefix: string,
  includeGallery = true,
): NormalizedSupplierProduct | null {
  const externalSku = decodeHtmlEntities(raw.sku).trim();
  if (!externalSku) return null;

  const minorUnit = Number(raw.prices?.currency_minor_unit ?? 2);
  const divisor = 10 ** (Number.isFinite(minorUnit) && minorUnit >= 0 ? minorUnit : 2);
  const priceVal = Number(raw.prices?.price ?? 0) / divisor;
  const regularVal = Number(raw.prices?.regular_price ?? 0) / divisor;

  // Skip landing pages / PDFs / broken 0-price entries.
  if (!Number.isFinite(priceVal) || priceVal <= 0) return null;

  const listPrice = Number.isFinite(regularVal) && regularVal > priceVal ? regularVal : priceVal;
  if (listPrice <= 0) return null;

  const htmlInsPrice = parseWebSalePriceFromHtml(raw.price_html);
  const webSalePrice = htmlInsPrice ?? (priceVal < listPrice ? priceVal : null);

  const sku = sanitizeSupplierSku(externalSku, skuPrefix);
  if (!sku) return null;

  let stockQty = 0;
  let stockMode: SupplierStockMode = "out_of_stock";
  if (raw.is_in_stock && !raw.is_on_backorder) {
    const maxQty = Number(raw.add_to_cart?.maximum ?? 9999);
    if (Number.isFinite(maxQty) && maxQty > 0 && maxQty < 9999) {
      stockQty = Math.floor(maxQty);
      stockMode = "exact";
    } else {
      stockQty = 99;
      stockMode = "in_stock_unbounded";
    }
  } else {
    stockQty = 0;
    stockMode = raw.is_on_backorder ? "backorder" : "out_of_stock";
  }

  const attributes: Record<string, string> = {};
  let brand: string | null = null;
  for (const attr of raw.attributes ?? []) {
    const attrName = sanitizeSupplierText(decodeHtmlEntities(attr.name));
    const taxonomy = String(attr.taxonomy ?? "").trim();
    const values = (attr.terms ?? [])
      .map((t) => sanitizeSupplierText(decodeHtmlEntities(t.name)))
      .filter(Boolean);
    if (!attrName || values.length === 0) continue;
    const joined = values.join(", ");
    if (BRAND_ATTR_RE.test(attrName) || BRAND_ATTR_RE.test(taxonomy)) {
      if (!brand) brand = values[0];
    }
    attributes[attrName] = joined;
  }

  const rawTitle = sanitizeSupplierText(decodeHtmlEntities(raw.name));
  const shortDesc = sanitizeSupplierText(stripHtmlToText(raw.short_description));
  const fullDesc = sanitizeSupplierText(stripHtmlToText(raw.description));
  const descriptionTh = [shortDesc, fullDesc && fullDesc !== shortDesc ? fullDesc : ""]
    .filter(Boolean)
    .join("\n\n") || null;

  const rawImages = (raw.images ?? [])
    .map((img) => String(img.src ?? "").trim())
    .filter(Boolean);
  const imageUrls = includeGallery ? rawImages : rawImages.slice(0, 1);

  const externalCategoryIds = (raw.categories ?? [])
    .map((c) => (c.id !== undefined && c.id !== null ? String(c.id) : ""))
    .filter(Boolean);

  const rawTags = (raw.tags ?? [])
    .map((t) => decodeHtmlEntities(t.name || t.slug).trim())
    .filter((tag) => tag && !INTERNAL_TAG_RE.test(tag));

  return {
    externalId: String(raw.id ?? externalSku),
    externalSku,
    sku,
    nameTh: rawTitle || sku,
    nameEn: null,
    descriptionTh,
    descriptionEn: null,
    brand,
    unit: "ชิ้น",
    listPrice,
    webSalePrice,
    sourceUrl: raw.permalink ? String(raw.permalink).trim() : null,
    externalCategoryIds,
    imageUrls,
    stockQty,
    stockMode,
    attributes,
    rawTags,
  };
}

export const woocommerceStoreApiAdapter: SupplierAdapter = {
  type: "woocommerce_store_api",
  async fetchPage(options: SupplierFetchPageOptions): Promise<SupplierFetchPageResult> {
    const fetchImpl = options.fetchImpl ?? fetch;
    const baseUrl = String(options.source.base_url ?? "").replace(/\/+$/, "");
    const url = new URL(`${baseUrl}/wp-json/wc/store/v1/products`);
    url.searchParams.set("orderby", "id");
    url.searchParams.set("order", "asc");
    url.searchParams.set("per_page", String(Math.max(1, Math.min(100, options.perPage))));
    url.searchParams.set("page", String(Math.max(1, options.page)));
    if (options.categoryId !== undefined && options.categoryId !== null && String(options.categoryId).trim()) {
      url.searchParams.set("category", String(options.categoryId).trim());
    }

    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": "CoreBiz-Catalog-Sync/1.0",
    };
    if (options.ifModifiedSince) {
      headers["If-Modified-Since"] = options.ifModifiedSince;
    }

    const res = await fetchImpl(url.toString(), {
      method: "GET",
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const lastModified = res.headers.get("last-modified");
    if (res.status === 304) {
      return {
        notModified: true,
        lastModified,
        totalPages: null,
        totalItems: null,
        items: [],
        skippedCount: 0,
      };
    }

    if (!res.ok) {
      throw new Error(`WooCommerce Store API HTTP ${res.status} (${url.toString()})`);
    }

    const totalPagesHeader = Number.parseInt(res.headers.get("x-wp-totalpages") ?? "", 10);
    const totalItemsHeader = Number.parseInt(res.headers.get("x-wp-total") ?? "", 10);
    const payload = (await res.json()) as WcStoreProduct[];
    if (!Array.isArray(payload)) {
      throw new Error("WooCommerce Store API returned non-array payload");
    }

    const includeGallery = options.includeGallery ?? options.source.config?.include_gallery !== false;
    const items: NormalizedSupplierProduct[] = [];
    let skippedCount = 0;

    for (const raw of payload) {
      const normalized = normalizeWcStoreProduct(raw, options.source.sku_prefix ?? "", includeGallery);
      if (!normalized) {
        skippedCount++;
        continue;
      }
      items.push(normalized);
    }

    return {
      notModified: false,
      lastModified,
      totalPages: Number.isFinite(totalPagesHeader) && totalPagesHeader > 0 ? totalPagesHeader : null,
      totalItems: Number.isFinite(totalItemsHeader) && totalItemsHeader >= 0 ? totalItemsHeader : null,
      items,
      skippedCount,
    };
  },
};
