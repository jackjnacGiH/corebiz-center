import { supabase } from './supabase';
import type { Category, Json } from './database.types';

export type SupplierAdapterType = 'woocommerce_store_api' | 'shopify_json' | 'custom_feed';
export type SupplierPriceBasis = 'list_price' | 'web_sale_price';
export type SupplierRoundingMode = 'ceil' | 'round' | 'floor' | 'none';
export type SupplierLinkSyncStatus = 'active' | 'missing' | 'archived' | 'error';
export type SupplierSyncTriggerSource = 'cron' | 'manual' | 'cli';
export type SupplierSyncMode = 'delta' | 'full';
export type SupplierSyncRunStatus = 'running' | 'partial' | 'success' | 'error' | 'skipped';

export interface SupplierSourceConfig {
  root_category_id?: number;
  active_category_ids?: number[];
  include_gallery?: boolean;
  concurrency?: number;
  per_page?: number;
  [key: string]: unknown;
}

export interface SupplierSource {
  id: string;
  code: string;
  name: string;
  adapter_type: SupplierAdapterType;
  base_url: string;
  sku_prefix: string;
  warehouse_id: string;
  price_basis: SupplierPriceBasis;
  markup_percent: number;
  discount_percent: number;
  price_rounding_step: number;
  price_rounding_mode: SupplierRoundingMode;
  cost_discount_percent: number;
  schedule_cron: string;
  is_active: boolean;
  config: SupplierSourceConfig;
  last_sync_at: string | null;
  last_modified_header: string | null;
  created_at: string;
  updated_at: string;
}

export type SupplierSourceInsert = {
  code: string;
  name: string;
  adapter_type: SupplierAdapterType;
  base_url: string;
  sku_prefix?: string;
  warehouse_id: string;
  price_basis?: SupplierPriceBasis;
  markup_percent?: number;
  discount_percent?: number;
  price_rounding_step?: number;
  price_rounding_mode?: SupplierRoundingMode;
  cost_discount_percent?: number;
  schedule_cron?: string;
  is_active?: boolean;
  config?: SupplierSourceConfig;
};

export type SupplierSourceUpdate = Partial<Omit<SupplierSourceInsert, 'code'>> & {
  code?: string;
};

export interface SupplierCategoryMap {
  id: string;
  supplier_id: string;
  external_category_id: string;
  external_category_slug: string | null;
  external_category_name: string | null;
  target_category_id: string;
  priority: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SupplierProductLink {
  id: string;
  supplier_id: string;
  product_id: string;
  external_id: string;
  external_sku: string;
  external_category_ids: string[];
  source_url: string | null;
  source_price: number | null;
  source_sale_price: number | null;
  source_cost: number | null;
  source_image_url: string | null;
  content_hash: string | null;
  manual_price_override: boolean;
  sync_status: SupplierLinkSyncStatus;
  last_seen_at: string;
  last_synced_at: string;
  created_at: string;
  updated_at: string;
  supplier?: {
    id: string;
    code: string;
    name: string;
    base_url: string;
  } | null;
}

export interface SupplierSyncRun {
  id: string;
  supplier_id: string;
  trigger_source: SupplierSyncTriggerSource;
  mode: SupplierSyncMode;
  status: SupplierSyncRunStatus;
  next_page: number;
  total_pages: number | null;
  fetched_count: number;
  created_count: number;
  updated_count: number;
  unchanged_count: number;
  archived_count: number;
  images_mirrored: number;
  error_message: string | null;
  details: Record<string, unknown>;
  started_at: string;
  finished_at: string | null;
  created_by: string | null;
}

export interface SyncTriggerRequest {
  supplier_id?: string;
  supplier_code?: string;
  mode?: SupplierSyncMode;
  resume_run_id?: string;
  max_pages_per_call?: number;
  category_ids?: number[];
  dry_run?: boolean;
}

export interface SyncTriggerResponse {
  ok: boolean;
  run_id: string;
  supplier_id: string;
  supplier_code: string;
  mode: SupplierSyncMode;
  status: 'partial' | 'success' | 'skipped' | 'error';
  skipped_reason?: string | null;
  next_page: number;
  total_pages: number | null;
  fetched_count: number;
  created_count: number;
  updated_count: number;
  unchanged_count: number;
  archived_count: number;
  images_mirrored: number;
  resume_run_id: string | null;
  error?: string | null;
}

export const SUNRISE_PILOT_CATEGORY_IDS = [115] as const;
export const SUNRISE_ALL_CATEGORY_IDS = [115, 116, 117, 118, 114, 119, 120, 121, 449, 123, 124] as const;

/** Check whether a product row came from a supplier sync via spec.is_supplier_item. */
export function isSupplierProduct(p: { spec?: Json | null }): boolean {
  if (!p.spec || typeof p.spec !== 'object' || Array.isArray(p.spec)) return false;
  return (p.spec as Record<string, unknown>).is_supplier_item === true;
}

/** Read non-sensitive supplier metadata stored in products.spec. */
export function readProductSupplierSpec(spec?: Json | null): {
  isSupplierItem: boolean;
  supplierCode: string | null;
  manufacturerSku: string | null;
  stockMode: string | null;
} {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return { isSupplierItem: false, supplierCode: null, manufacturerSku: null, stockMode: null };
  }
  const rec = spec as Record<string, unknown>;
  return {
    isSupplierItem: rec.is_supplier_item === true,
    supplierCode: typeof rec.supplier_code === 'string' ? rec.supplier_code : null,
    manufacturerSku: typeof rec.manufacturer_sku === 'string' ? rec.manufacturer_sku : null,
    stockMode: typeof rec.supplier_stock_mode === 'string' ? rec.supplier_stock_mode : null,
  };
}

/** Format categories with Parent -> Child hierarchy labels for selects & mapping tables. */
export function buildCategoryHierarchyOptions(
  categories: Category[],
): Array<{ id: string; label: string; slug: string; parentId: string | null }> {
  const byId = new Map(categories.map((c) => [c.id, c]));
  return categories
    .map((c) => {
      const parent = c.parent_id ? byId.get(c.parent_id) : null;
      const label = parent ? `${parent.name_th} → ${c.name_th}` : c.name_th;
      return {
        id: c.id,
        label,
        slug: c.slug,
        parentId: c.parent_id,
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label, 'th'));
}

export const supplierSourcesApi = {
  async list(): Promise<SupplierSource[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('supplier_sources')
      .select('*')
      .order('created_at', { ascending: true });
    if (error) throw error;
    return (data ?? []) as SupplierSource[];
  },

  async create(input: SupplierSourceInsert): Promise<SupplierSource> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('supplier_sources')
      .insert(input)
      .select('*')
      .single();
    if (error) throw error;
    return data as SupplierSource;
  },

  async update(id: string, patch: SupplierSourceUpdate): Promise<SupplierSource> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('supplier_sources')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw error;
    return data as SupplierSource;
  },
};

export const supplierCategoryMapsApi = {
  async listBySupplier(supplierId: string): Promise<SupplierCategoryMap[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('supplier_category_maps')
      .select('*')
      .eq('supplier_id', supplierId)
      .order('priority', { ascending: true })
      .order('external_category_id', { ascending: true });
    if (error) throw error;
    return (data ?? []) as SupplierCategoryMap[];
  },

  async upsert(input: {
    supplier_id: string;
    external_category_id: string;
    external_category_slug?: string | null;
    external_category_name?: string | null;
    target_category_id: string;
    priority?: number;
    is_active?: boolean;
  }): Promise<SupplierCategoryMap> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('supplier_category_maps')
      .upsert(input, { onConflict: 'supplier_id,external_category_id' })
      .select('*')
      .single();
    if (error) throw error;
    return data as SupplierCategoryMap;
  },

  async update(
    id: string,
    patch: Partial<Pick<SupplierCategoryMap, 'external_category_name' | 'external_category_slug' | 'target_category_id' | 'priority' | 'is_active'>>,
  ): Promise<SupplierCategoryMap> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('supplier_category_maps')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw error;
    return data as SupplierCategoryMap;
  },

  async remove(id: string): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { error } = await db
      .from('supplier_category_maps')
      .delete()
      .eq('id', id);
    if (error) throw error;
  },
};

export const supplierLinksApi = {
  async getByProductId(productId: string): Promise<SupplierProductLink | null> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('supplier_product_links')
      .select('*, supplier:supplier_sources(id,code,name,base_url)')
      .eq('product_id', productId)
      .maybeSingle();
    if (error) throw error;
    return (data ?? null) as SupplierProductLink | null;
  },

  async setManualPriceOverride(linkId: string, manualPriceOverride: boolean): Promise<SupplierProductLink> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('supplier_product_links')
      .update({ manual_price_override: manualPriceOverride })
      .eq('id', linkId)
      .select('*, supplier:supplier_sources(id,code,name,base_url)')
      .single();
    if (error) throw error;
    return data as SupplierProductLink;
  },
};

export const supplierSyncRunsApi = {
  async list(supplierId?: string, limit = 30): Promise<SupplierSyncRun[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    let q = db
      .from('supplier_sync_runs')
      .select('*')
      .order('started_at', { ascending: false })
      .limit(limit);
    if (supplierId) q = q.eq('supplier_id', supplierId);
    const { data, error } = await q;
    if (error) throw error;
    return (data ?? []) as SupplierSyncRun[];
  },

  async triggerSync(body: SyncTriggerRequest): Promise<SyncTriggerResponse> {
    const { data, error } = await supabase.functions.invoke('sync-supplier-catalog', { body });
    if (error) {
      let message = error.message;
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const payload = await (error as any).context?.json?.();
        if (payload?.error) message = String(payload.error);
      } catch {
        /* ignore */
      }
      throw new Error(message);
    }
    const result = (data ?? {}) as SyncTriggerResponse;
    if (result.ok === false || result.status === 'error') {
      throw new Error(result.error || 'ซิงค์สินค้าตัวแทนไม่สำเร็จ');
    }
    return result;
  },
};
