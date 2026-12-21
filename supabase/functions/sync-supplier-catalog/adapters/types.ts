import type { PriceRoundingMode, SupplierPriceBasis } from "../pricing.ts";

export interface SupplierSourceConfig {
  id: string;
  code: string;
  name: string;
  adapter_type: "woocommerce_store_api" | "shopify_json" | "custom_feed" | string;
  base_url: string;
  sku_prefix: string;
  warehouse_id: string;
  price_basis: SupplierPriceBasis | string;
  markup_percent: number;
  discount_percent: number;
  price_rounding_step: number;
  price_rounding_mode: PriceRoundingMode | string;
  cost_discount_percent: number;
  schedule_cron: string;
  is_active: boolean;
  config: {
    root_category_id?: number;
    active_category_ids?: Array<number | string>;
    include_gallery?: boolean;
    concurrency?: number;
    per_page?: number;
    provider?: "lnwshop_html" | "magento2_html" | string;
    sync_stock?: boolean;
    stock_mode?: SupplierStockMode | string;
    group_products?: boolean;
    net_price_rounding_step?: number;
    net_price_rounding_mode?: PriceRoundingMode | string;
    [key: string]: unknown;
  };
  last_sync_at?: string | null;
  last_modified_header?: string | null;
}

export interface SupplierCategoryMapRow {
  id: string;
  supplier_id: string;
  external_category_id: string;
  external_category_slug: string | null;
  external_category_name: string | null;
  target_category_id: string;
  priority: number;
  is_active: boolean;
}

export type SupplierStockMode =
  | "exact"
  | "in_stock_unbounded"
  | "backorder"
  | "out_of_stock"
  | "inquire_only";

export interface NormalizedSupplierProduct {
  externalId: string;
  externalSku: string;
  sku: string;
  nameTh: string;
  nameEn: string | null;
  descriptionTh: string | null;
  descriptionEn: string | null;
  brand: string | null;
  unit: string;
  listPrice: number;
  webSalePrice: number | null;
  sourceUrl: string | null;
  externalCategoryIds: string[];
  imageUrls: string[];
  stockQty: number;
  stockMode: SupplierStockMode;
  attributes: Record<string, string>;
  rawTags: string[];
}

export interface SupplierFetchPageOptions {
  source: SupplierSourceConfig;
  page: number;
  perPage: number;
  categoryId?: number | string | null;
  ifModifiedSince?: string | null;
  includeGallery?: boolean;
  fetchImpl?: typeof fetch;
}

export interface SupplierFetchPageResult {
  notModified: boolean;
  lastModified: string | null;
  totalPages: number | null;
  totalItems: number | null;
  items: NormalizedSupplierProduct[];
  skippedCount: number;
}

export interface SupplierAdapter {
  readonly type: string;
  fetchPage(options: SupplierFetchPageOptions): Promise<SupplierFetchPageResult>;
}
