import { sanitizeSupplierSku, sanitizeSupplierText } from "./pricing.ts";
import type { NormalizedSupplierProduct, SupplierStockMode } from "./adapters/types.ts";

export interface IngestBatchItemInput extends Partial<NormalizedSupplierProduct> {
  mirroredImageUrls?: unknown;
  primaryImageHash?: unknown;
}

export interface NormalizedIngestBatchItem {
  item: NormalizedSupplierProduct;
  mirroredImageUrls: string[];
  primaryImageHash: string | null;
}

const ALLOWED_STOCK_MODES = new Set<SupplierStockMode>([
  "exact",
  "in_stock_unbounded",
  "backorder",
  "out_of_stock",
  "inquire_only",
]);

export function normalizeIngestBatchItem(
  raw: IngestBatchItemInput,
  skuPrefix: string,
  allowedStorageOriginPrefix?: string,
): NormalizedIngestBatchItem | null {
  if (!raw || typeof raw !== "object") return null;
  const externalSku = sanitizeSupplierText(String(raw.externalSku ?? "")).trim();
  const rawSku = String(raw.sku ?? externalSku).trim();
  const sku = sanitizeSupplierSku(rawSku, skuPrefix);
  if (!sku || !externalSku) return null;

  const listPrice = Number(raw.listPrice ?? 0);
  if (!Number.isFinite(listPrice) || listPrice <= 0) return null;
  const rawSale = raw.webSalePrice !== null && raw.webSalePrice !== undefined ? Number(raw.webSalePrice) : null;
  const webSalePrice = rawSale !== null && Number.isFinite(rawSale) && rawSale > 0 ? rawSale : null;

  const stockModeRaw = String(raw.stockMode ?? "out_of_stock") as SupplierStockMode;
  const stockMode: SupplierStockMode = ALLOWED_STOCK_MODES.has(stockModeRaw)
    ? stockModeRaw
    : "out_of_stock";
  const rawQty = Number(raw.stockQty ?? 0);
  const stockQty = Number.isFinite(rawQty) && rawQty > 0 ? Math.floor(rawQty) : 0;

  const mirroredImageUrls: string[] = [];
  if (Array.isArray(raw.mirroredImageUrls)) {
    for (const u of raw.mirroredImageUrls) {
      const urlStr = String(u ?? "").trim();
      if (!urlStr) continue;
      if (/(?:sunrise\.co\.th|ctcthai\.com|lnwfile\.com|xn--12cmd3dk3a4acg0f1eo5a7if\.com)/i.test(urlStr)) continue;
      if (allowedStorageOriginPrefix && !urlStr.startsWith(allowedStorageOriginPrefix)) continue;
      if (!mirroredImageUrls.includes(urlStr)) mirroredImageUrls.push(urlStr);
    }
  }

  const rawPrimaryHash = typeof raw.primaryImageHash === "string" ? raw.primaryImageHash.trim() : "";
  const primaryImageHash = /^[a-z0-9][a-z0-9-]{0,120}$/i.test(rawPrimaryHash)
    ? rawPrimaryHash.toLowerCase()
    : null;

  const attributes: Record<string, string> = {};
  if (raw.attributes && typeof raw.attributes === "object" && !Array.isArray(raw.attributes)) {
    for (const [k, v] of Object.entries(raw.attributes)) {
      const ck = sanitizeSupplierText(k);
      const cv = sanitizeSupplierText(String(v ?? ""));
      if (ck && cv) attributes[ck] = cv;
    }
  }

  const externalCategoryIds = Array.isArray(raw.externalCategoryIds)
    ? raw.externalCategoryIds.map((c) => String(c ?? "").trim()).filter(Boolean)
    : [];

  const rawTags = Array.isArray(raw.rawTags)
    ? raw.rawTags.map((t) => sanitizeSupplierText(String(t ?? ""))).filter(Boolean)
    : [];

  const imageUrls = Array.isArray(raw.imageUrls)
    ? raw.imageUrls.map((u) => String(u ?? "").trim()).filter(Boolean)
    : [];

  const brandClean = raw.brand ? sanitizeSupplierText(String(raw.brand)) : "";
  const nameTh = sanitizeSupplierText(String(raw.nameTh ?? "")) || sku;
  const nameEn = raw.nameEn ? sanitizeSupplierText(String(raw.nameEn)) || null : null;
  const descriptionTh = raw.descriptionTh ? sanitizeSupplierText(String(raw.descriptionTh)) || null : null;
  const descriptionEn = raw.descriptionEn ? sanitizeSupplierText(String(raw.descriptionEn)) || null : null;

  return {
    item: {
      externalId: String(raw.externalId ?? externalSku).trim(),
      externalSku,
      sku,
      nameTh,
      nameEn,
      descriptionTh,
      descriptionEn,
      brand: brandClean || null,
      unit: String(raw.unit ?? "ชิ้น").trim() || "ชิ้น",
      listPrice,
      webSalePrice,
      sourceUrl: raw.sourceUrl ? String(raw.sourceUrl).trim() : null,
      externalCategoryIds,
      imageUrls,
      stockQty,
      stockMode,
      attributes,
      rawTags,
    },
    mirroredImageUrls,
    primaryImageHash,
  };
}
