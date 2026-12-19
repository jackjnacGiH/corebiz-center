/**
 * Type-safe data access layer over Supabase.
 *
 * Pattern: each entity gets a small object of methods (list/get/create/update/remove).
 * All functions return promises that resolve to { data, error } where error is unwrapped
 * to a plain Error if non-null.
 */
import { supabase } from './supabase';
import type { SupabaseClient } from '@supabase/supabase-js';
import { shareRead } from './read-flight';
import { conversationCursorFilter, inboxSearchPattern } from './chat-inbox-pagination';
import { privateChatFileLocation, queueChatOutboundDelivery } from './chat-outbound';
import type { AppRole } from './supabase';
import type {
  Json,
  Product, ProductInsert, ProductUpdate,
  ProductGroup, ProductGroupInsert, ProductGroupUpdate,
  Category, Warehouse,
  Inventory, InventoryInsert, InventoryUpdate,
  Customer, CustomerInsert, CustomerUpdate,
  CustomerBranch, CustomerBranchInsert, CustomerBranchUpdate,
  Order, OrderInsert, OrderUpdate,
  OrderItem,
  Quote, LoyaltyTransaction,
  Notification,
  OrgSettings, OrgSettingsUpdate,
  BotLearningSettings, BotLearningCandidate,
} from './database.types';

// Re-export commonly-used row types so UI components can import them from the
// api module alongside its helpers (e.g. type Customer for the quote picker).
export type { Customer } from './database.types';

// =========================================================================
// Products + Inventory (joined view used by the Inventory page)
// =========================================================================
export interface ProductWithInventory extends Product {
  category: Pick<Category, 'id' | 'slug' | 'name_th' | 'name_en'> | null;
  /** Embedded group info, if the product was assigned to one. */
  group: Pick<ProductGroup, 'id' | 'name' | 'cover_image' | 'description'> | null;
  inventory: Array<Pick<Inventory, 'id' | 'warehouse_id' | 'quantity' | 'reserved' | 'reorder_level' | 'shelf' | 'row_no' | 'last_synced_at'>>;
  /** Sum of quantity across all warehouses */
  total_quantity: number;
  /** True if at least one warehouse is below its reorder_level */
  low_stock: boolean;
  /** Most recent last_synced_at across the product's inventory rows, if any. */
  last_synced_at: string | null;
}

/**
 * Compute the effective (after-discount) price of a product.
 *
 *   discount_type = 'percent' → price - price * (discount_value / 100)
 *   discount_type = 'fixed'   → price - discount_value
 *
 * Never returns negative; clamps to 0.
 */
export function getEffectivePrice(p: {
  price: number | string;
  discount_value?: number | string | null;
  discount_type?: string | null;
}): number {
  const base = Number(p.price ?? 0);
  const val = Number(p.discount_value ?? 0);
  if (!val) return base;
  const off = p.discount_type === 'percent' ? (base * val) / 100 : val;
  return Math.max(0, base - off);
}

const POSTGREST_CHUNK_SIZE = 1000;

async function fetchAllChunked<T>(
  fetchPage: (from: number, to: number) => Promise<T[]>,
  chunkSize = POSTGREST_CHUNK_SIZE,
): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += chunkSize) {
    const batch = await fetchPage(from, from + chunkSize - 1);
    all.push(...batch);
    if (batch.length < chunkSize) break;
  }
  return all;
}

type RawProductWithRelations = Product & {
  category: ProductWithInventory['category'];
  group: ProductWithInventory['group'];
  inventory: ProductWithInventory['inventory'];
};

function mapProductWithInventory(rows: RawProductWithRelations[]): ProductWithInventory[] {
  return rows.map((p) => {
    const inv = p.inventory ?? [];
    const total = inv.reduce((acc, i) => acc + i.quantity, 0);
    const low = inv.some((i) => i.quantity <= i.reorder_level);
    // Find the freshest sync timestamp across this product's inventory rows.
    // Sheet sync updates the default-warehouse row only, but if a product
    // has multiple warehouses the latest-synced one is what we surface.
    const synced = inv
      .map((i) => i.last_synced_at)
      .filter((t): t is string => !!t)
      .sort()
      .at(-1) ?? null;
    return { ...p, total_quantity: total, low_stock: low, last_synced_at: synced };
  });
}

export const productsApi = {
  async listAllChunked(): Promise<ProductWithInventory[]> {
    const rows = await fetchAllChunked<RawProductWithRelations>(async (from, to) => {
      const { data, error } = await supabase
        .from('products')
        .select(`
          *,
          category:categories(id,slug,name_th,name_en),
          group:product_groups(id,name,cover_image,description),
          inventory(id,warehouse_id,quantity,reserved,reorder_level,shelf,row_no,last_synced_at)
        `)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to);
      if (error) throw error;
      return (data ?? []) as unknown as RawProductWithRelations[];
    });
    return mapProductWithInventory(rows);
  },

  async list(): Promise<ProductWithInventory[]> {
    return this.listAllChunked();
  },

  async listPaginated(opts: { page?: number; pageSize?: number } = {}): Promise<{
    items: ProductWithInventory[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    const page = Math.max(1, opts.page ?? 1);
    const pageSize = Math.min(500, Math.max(1, opts.pageSize ?? 100));
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;
    const { data, error, count } = await supabase
      .from('products')
      .select(
        `
          *,
          category:categories(id,slug,name_th,name_en),
          group:product_groups(id,name,cover_image,description),
          inventory(id,warehouse_id,quantity,reserved,reorder_level,shelf,row_no,last_synced_at)
        `,
        { count: 'exact' },
      )
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to);
    if (error) throw error;
    const rows = (data ?? []) as unknown as RawProductWithRelations[];
    return {
      items: mapProductWithInventory(rows),
      total: count ?? rows.length,
      page,
      pageSize,
    };
  },

  async create(input: ProductInsert): Promise<Product> {
    const { data, error } = await supabase
      .from('products')
      .insert(input)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async update(id: string, patch: ProductUpdate): Promise<Product> {
    const { data, error } = await supabase
      .from('products')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async remove(id: string): Promise<void> {
    const { data, error } = await supabase.from('products').delete().eq('id', id).select('id');
    if (error) throw error;
    if (!data || data.length === 0) throw new Error('ไม่มีสิทธิ์ลบสินค้านี้ — เฉพาะ Owner/Admin');
  },

  /** Apply the same `patch` to many products in a single round trip. Used by
   *  the Inventory bulk-edit modal — admin picks which fields to overwrite,
   *  enters new values, and they're set identically on every selected SKU.
   *
   *  Caller MUST NOT include `sku` or `id` in the patch — both are unique
   *  per row and bulk-overwriting them would produce duplicate-key errors. */
  async bulkUpdate(ids: string[], patch: ProductUpdate): Promise<number> {
    if (ids.length === 0) return 0;
    if ('sku' in patch || 'id' in patch) {
      throw new Error('bulkUpdate: sku and id cannot be bulk-edited (must be unique per product)');
    }
    if (Object.keys(patch).length === 0) {
      throw new Error('bulkUpdate: no fields to update');
    }
    const { error, count } = await supabase
      .from('products')
      .update(patch, { count: 'exact' })
      .in('id', ids);
    if (error) throw error;
    return count ?? 0;
  },
};

// =========================================================================
// Inventory
// =========================================================================
export const inventoryApi = {
  async upsert(input: InventoryInsert): Promise<Inventory> {
    const { data, error } = await supabase
      .from('inventory')
      .upsert(input, { onConflict: 'product_id,variant_id,warehouse_id' })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async adjustQuantity(id: string, newQuantity: number): Promise<Inventory> {
    const patch: InventoryUpdate = { quantity: newQuantity };
    const { data, error } = await supabase
      .from('inventory')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  },
};

// =========================================================================
// Categories
// =========================================================================
export const categoriesApi = {
  async list(): Promise<Category[]> {
    const { data, error } = await supabase
      .from('categories')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });
    if (error) throw error;
    return data ?? [];
  },
};

// =========================================================================
// Warehouses
// =========================================================================
export const warehousesApi = {
  async list(): Promise<Warehouse[]> {
    const { data, error } = await supabase
      .from('warehouses')
      .select('*')
      .eq('is_active', true)
      .order('is_default', { ascending: false });
    if (error) throw error;
    return data ?? [];
  },

  async getDefault(): Promise<Warehouse> {
    const { data, error } = await supabase
      .from('warehouses')
      .select('*')
      .eq('is_default', true)
      .single();
    if (error) throw error;
    return data;
  },
};

// =========================================================================
// Product Groups — folders that bundle variant SKUs (e.g. all grit numbers
// of the same MIRKA GOLD line). Distinct from `categories` (งานขัด/etc).
// =========================================================================
export type { ProductGroup, ProductGroupInsert, ProductGroupUpdate };

export interface ProductGroupWithStats extends ProductGroup {
  member_count: number;
  /** Aggregate stock across all member products (sum of inventory.quantity). */
  total_stock: number;
}

export const productGroupsApi = {
  /** All groups ordered by sort_order. Includes a quick member count. */
  async list(): Promise<ProductGroupWithStats[]> {
    type RawGroupRow = ProductGroup & { products: Array<{ id: string }> };
    const rows = await fetchAllChunked<RawGroupRow>(async (from, to) => {
      const { data, error } = await supabase
        .from('product_groups')
        .select(`
          id, name, description, cover_image, sort_order, is_active,
          created_at, updated_at,
          products(id)
        `)
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to);
      if (error) throw error;
      // PostgREST resolves the implicit FK relationship via products.group_id.
      // TS doesn't know the relation yet (generated types haven't been pulled),
      // so we cast through unknown.
      return (data ?? []) as unknown as RawGroupRow[];
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      cover_image: r.cover_image,
      sort_order: r.sort_order,
      is_active: r.is_active,
      created_at: r.created_at,
      updated_at: r.updated_at,
      member_count: (r.products ?? []).length,
      total_stock: 0, // populated on detail view, not on list
    }));
  },

  /** Single group + the SKUs assigned to it. */
  async getWithMembers(id: string): Promise<{ group: ProductGroup; members: Product[] }> {
    const [{ data: g, error: gErr }, { data: m, error: mErr }] = await Promise.all([
      supabase.from('product_groups').select('*').eq('id', id).single(),
      supabase.from('products').select('*').eq('group_id', id).order('name_th', { ascending: true }),
    ]);
    if (gErr) throw gErr;
    if (mErr) throw mErr;
    return {
      group: g as ProductGroup,
      members: (m ?? []) as Product[],
    };
  },

  async create(input: { name: string; description?: string; cover_image?: string; sort_order?: number }): Promise<ProductGroup> {
    const payload: ProductGroupInsert = {
      name: input.name.trim(),
      description: input.description?.trim() || null,
      cover_image: input.cover_image?.trim() || null,
      sort_order: input.sort_order ?? 0,
    };
    const { data, error } = await supabase
      .from('product_groups')
      .insert(payload)
      .select()
      .single();
    if (error) throw error;
    return data as ProductGroup;
  },

  async update(id: string, patch: ProductGroupUpdate): Promise<ProductGroup> {
    const { data, error } = await supabase
      .from('product_groups')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data as ProductGroup;
  },

  /** Hard-delete the group; products in it have their group_id reset to NULL (ON DELETE SET NULL). */
  async remove(id: string): Promise<void> {
    const { error } = await supabase.from('product_groups').delete().eq('id', id);
    if (error) throw error;
  },

  /**
   * Bulk-assign a set of product ids into the given group. Pass group_id=null
   * to remove the assignment (unassign back to "ungrouped").
   */
  async assignProducts(group_id: string | null, product_ids: string[]): Promise<number> {
    if (product_ids.length === 0) return 0;
    const { error, count } = await supabase
      .from('products')
      .update({ group_id } as never, { count: 'exact' })
      .in('id', product_ids);
    if (error) throw error;
    return count ?? product_ids.length;
  },

  /**
   * Upload a cover image into the `product-groups` storage bucket and return
   * its public URL. Automatically compresses any large upload to the uniform
   * standard (WebP, max 1200px, <= 200 KB target) using a unified SEO slug path
   * with `upsert: false` and safe extension mapping.
   */
  async uploadCover(groupId: string, file: File): Promise<string> {
    const [{ optimizeProductImage }, { validateImage, validateImageType }, { buildSeoUploadPath, resolveImageExtension }] =
      await Promise.all([
        import('./optimize-product-image'),
        import('./storage'),
        import('./seo-upload-path'),
      ]);
    validateImageType(file);
    const optimized = await optimizeProductImage(file);
    validateImage(optimized);
    const path = buildSeoUploadPath({
      folder: 'seo',
      nameEn: groupId,
      fallback: 'group-cover',
      ext: resolveImageExtension(optimized),
    });
    const { error } = await supabase.storage
      .from('product-groups')
      .upload(path, optimized, {
        upsert: false,
        cacheControl: '31536000',
        contentType: optimized.type || undefined,
      });
    if (error) throw error;
    const { data } = supabase.storage.from('product-groups').getPublicUrl(path);
    return data.publicUrl;
  },
};

// =========================================================================
// Inventory sync (Google Sheet → DB)
// =========================================================================
export interface InventorySyncLog {
  id: string;
  started_at: string;
  finished_at: string | null;
  source: string;
  sheet_rows: number;
  matched: number;
  updated: number;
  skipped: number;
  status: string;
  error: string | null;
}

export const inventorySyncApi = {
  /**
   * Fire a manual sync. Returns the pg_net request id (informational —
   * the actual sync runs async in an Edge Function; poll `latestLog()`
   * to see the result).
   */
  async triggerManual(): Promise<number> {
    const { data, error } = await supabase.rpc('trigger_inventory_sync');
    if (error) throw error;
    return Number(data ?? 0);
  },

  async latestLog(): Promise<InventorySyncLog | null> {
    const { data, error } = await supabase
      .from('inventory_sync_logs')
      .select('id, started_at, finished_at, source, sheet_rows, matched, updated, skipped, status, error')
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return data ?? null;
  },

  /** Recent sync runs, newest first. Default cap: 50 — plenty for a UI list. */
  async listLogs(limit = 50): Promise<InventorySyncLog[]> {
    const { data, error } = await supabase
      .from('inventory_sync_logs')
      .select('id, started_at, finished_at, source, sheet_rows, matched, updated, skipped, status, error')
      .order('started_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return data ?? [];
  },
};

// =========================================================================
// Customers
// =========================================================================
export const customersApi = {
  /** Fetch ALL customers. PostgREST caps a single request at 1000 rows, so we
   *  page through in batches — otherwise the list (and the KPI cards derived
   *  from it) silently truncate at 1000. */
  async list(): Promise<Customer[]> {
    const PAGE = 1000;
    const all: Customer[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from('customers')
        .select('*')
        .order('total_spent', { ascending: false })
        .order('id', { ascending: true }) // stable tiebreaker — avoids dup/missed rows across pages
        .range(from, from + PAGE - 1);
      if (error) throw error;
      const batch = data ?? [];
      all.push(...batch);
      if (batch.length < PAGE) break;
    }
    return all;
  },

  /** Lightweight server-side search for pickers — matches name / code /
   *  phone / mobile / tax id / contact name. Avoids pulling the whole
   *  3k-row customer list into a dropdown. */
  async search(term: string, limit = 30): Promise<Customer[]> {
    const t = term.trim().replace(/[,()*]/g, ' ').trim();
    if (!t) return [];
    const { data, error } = await supabase
      .from('customers')
      .select('id,code,name,tier,phone,mobile,tax_id,contact_name,billing_address')
      .or(
        `name.ilike.*${t}*,code.ilike.*${t}*,phone.ilike.*${t}*,mobile.ilike.*${t}*,tax_id.ilike.*${t}*,contact_name.ilike.*${t}*`,
      )
      .order('total_spent', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []) as unknown as Customer[];
  },

  async create(input: CustomerInsert): Promise<Customer> {
    const { data, error } = await supabase
      .from('customers')
      .insert(input)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  /** Bulk insert-or-update, conflict-keyed on `code` (idempotent — safe to
   *  re-run). De-dupes codeful rows within the batch (last wins) so a repeated
   *  code in one statement can't error; codeless rows always insert. */
  async bulkUpsert(rows: CustomerInsert[]): Promise<number> {
    if (rows.length === 0) return 0;
    const byCode = new Map<string, CustomerInsert>();
    const codeless: CustomerInsert[] = [];
    for (const r of rows) {
      const code = (r.code ?? '').toString().trim();
      if (code) byCode.set(code, r);
      else codeless.push(r);
    }
    const batch = [...byCode.values(), ...codeless];
    const { error } = await supabase.from('customers').upsert(batch, { onConflict: 'code' });
    if (error) throw error;
    return batch.length;
  },

  async update(id: string, patch: CustomerUpdate): Promise<Customer> {
    const { data, error } = await supabase
      .from('customers')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async remove(id: string): Promise<void> {
    const { data, error } = await supabase.from('customers').delete().eq('id', id).select('id');
    if (error) throw error;
    if (!data || data.length === 0) throw new Error('ไม่มีสิทธิ์ลบลูกค้ารายนี้ — เฉพาะ Owner/Admin');
  },
};

// =========================================================================
// Customer RFM — Recency / Frequency / Monetary scores + segment.
// Backed by the `customer_rfm` view (migration 0017). Read-only.
// =========================================================================
export type RfmSegment =
  | 'champion'
  | 'loyal'
  | 'new'
  | 'cant_lose'
  | 'at_risk'
  | 'hibernating'
  | 'needs_attention'
  | 'prospect';

export interface CustomerRFM {
  id: string;
  code: string | null;
  name: string;
  contact_name: string | null;
  customer_type: string;
  tier: string;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  tags: string[];
  loyalty_points: number;
  created_at: string;
  /** ISO date of the last paid order, or null if never purchased. */
  last_purchase_at: string | null;
  /** Days since last paid order, or null. */
  recency_days: number | null;
  frequency: number;        // total paid orders
  monetary: number;         // total paid spend (฿)
  r_score: number;          // 0–5
  f_score: number;          // 0–5
  m_score: number;          // 0–5
  fm_score: number;         // rounded average of F & M
  segment: RfmSegment;
}

export const customerRfmApi = {
  /** RFM scores + segment for every customer (most valuable first). */
  async list(): Promise<CustomerRFM[]> {
    // `customer_rfm` is a read-only VIEW kept OUT of the generated Database
    // type — adding it there broke from() resolution for other relations. So
    // we query it through an untyped client handle and cast the result.
    // PostgREST caps one request at 1000 rows — page through so the segment
    // counts match the real customer total (was silently capped at 1000).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const PAGE = 1000;
    const all: CustomerRFM[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db
        .from('customer_rfm')
        .select('*')
        .order('monetary', { ascending: false })
        .order('id', { ascending: true }) // stable tiebreaker — avoids dup/missed rows across pages
        .range(from, from + PAGE - 1);
      if (error) throw error;
      const batch = (data ?? []) as CustomerRFM[];
      all.push(...batch);
      if (batch.length < PAGE) break;
    }
    return all;
  },
};

// =========================================================================
// Customer 360° profile — one customer + all their linked history, fetched
// in parallel for the CRM profile drawer.
// =========================================================================
export interface CustomerProfileBundle {
  customer: Customer;
  rfm: CustomerRFM | null;
  orders: Order[];
  quotes: Quote[];
  loyalty: LoyaltyTransaction[];
  chats: ChatConversation[];
  branches: CustomerBranch[];
}

export const customerProfileApi = {
  async get(customerId: string): Promise<CustomerProfileBundle> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const [cRes, rfmRes, oRes, qRes, lRes, chRes, bRes] = await Promise.all([
      supabase.from('customers').select('*').eq('id', customerId).single(),
      db.from('customer_rfm').select('*').eq('id', customerId).maybeSingle(),
      supabase.from('orders').select('*').eq('customer_id', customerId)
        .order('created_at', { ascending: false }).limit(50),
      supabase.from('quotes').select('*').eq('customer_id', customerId)
        .order('created_at', { ascending: false }).limit(50),
      supabase.from('loyalty_transactions').select('*').eq('customer_id', customerId)
        .order('created_at', { ascending: false }).limit(50),
      supabase.from('chat_conversations').select('*').eq('customer_id', customerId)
        .order('last_message_at', { ascending: false, nullsFirst: false }).limit(20),
      supabase.from('customer_branches').select('*').eq('customer_id', customerId)
        .order('sort_order', { ascending: true }),
    ]);
    if (cRes.error) throw cRes.error;
    return {
      customer: cRes.data as Customer,
      rfm: (rfmRes.data ?? null) as CustomerRFM | null,
      orders: (oRes.data ?? []) as Order[],
      quotes: (qRes.data ?? []) as Quote[],
      loyalty: (lRes.data ?? []) as LoyaltyTransaction[],
      chats: (chRes.data ?? []) as ChatConversation[],
      branches: (bRes.data ?? []) as CustomerBranch[],
    };
  },
};

// =========================================================================
// Loyalty points — manual adjust + redeem-for-coupon (Phase 1).
// Backed by the security-definer RPCs in migration 0018.
// =========================================================================
export const loyaltyApi = {
  /** Grant (+) or deduct (−) points manually. Returns the new balance. */
  async adjust(customerId: string, points: number, note?: string): Promise<number> {
    const { data, error } = await supabase.rpc('adjust_loyalty_points', {
      p_customer_id: customerId, p_points: points, p_note: note ?? null,
    });
    if (error) throw error;
    return data as number;
  },

  /** Redeem points for a single-use fixed-baht discount coupon. Returns the
   *  coupon code + the customer's new balance. */
  async redeem(
    customerId: string, points: number, discount: number, label?: string,
  ): Promise<{ coupon_code: string; new_balance: number }> {
    const { data, error } = await supabase.rpc('redeem_loyalty_points', {
      p_customer_id: customerId, p_points: points, p_discount: discount, p_label: label ?? null,
    });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    return row as { coupon_code: string; new_balance: number };
  },
};

// =========================================================================
// Reorder reminders (Phase 1) — customers due to reorder consumables, nudged
// over their linked LINE chat. Backed by the reorder_due view (migration 0019).
// =========================================================================
export interface ReorderDue {
  id: string;
  code: string | null;
  name: string;
  tier: string;
  total_orders: number;
  total_spent: number;
  loyalty_points: number;
  last_reorder_reminder_at: string | null;
  last_purchase_at: string;
  recency_days: number;
  conversation_id: string;
  external_id: string;
}

/** Phase 4: forecast row — predicted reorder date from the learned purchase cycle. */
export interface ReorderForecast {
  id: string;
  code: string | null;
  name: string;
  tier: string;
  avg_cycle_days: number;
  paid_orders: number;
  last_purchase_at: string;
  predicted_due_at: string;
  days_until_due: number;        // negative = overdue
  last_reorder_reminder_at: string | null;
  conversation_id: string | null; // null if no LINE chat
  external_id: string | null;
  usual_items: string | null;
}

export const reorderApi = {
  /** Customers due for a reorder reminder, most overdue first. */
  async listDue(): Promise<ReorderDue[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('reorder_due')
      .select('*')
      .order('recency_days', { ascending: false });
    if (error) throw error;
    return (data ?? []) as ReorderDue[];
  },

  /** Auto-reorder forecast: customers ranked by how due they are (most overdue
   *  first) based on their learned purchase cycle. */
  async listForecast(): Promise<ReorderForecast[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('reorder_forecast')
      .select('*')
      .order('days_until_due', { ascending: true });
    if (error) throw error;
    return (data ?? []) as ReorderForecast[];
  },

  /** Send a reorder reminder: post it into the customer's LINE conversation
   *  (logs the message + pushes to LINE via the existing send path), then
   *  stamp the customer so they're not nudged again too soon. */
  async sendReminder(input: { customerId: string; conversationId: string; text: string }): Promise<void> {
    await chatInboxApi.sendMessage({ conversationId: input.conversationId, content: input.text });
    const { error } = await supabase
      .from('customers')
      .update({ last_reorder_reminder_at: new Date().toISOString() })
      .eq('id', input.customerId);
    if (error) throw error;
  },
};

// =========================================================================
// Win-back (Phase 2) — re-engage lapsed customers (>= 90d) over LINE, with an
// optional discount coupon. Backed by the winback_due view + issue_coupon RPC.
// =========================================================================
export interface WinbackDue {
  id: string;
  code: string | null;
  name: string;
  tier: string;
  total_orders: number;
  total_spent: number;
  loyalty_points: number;
  last_winback_at: string | null;
  last_purchase_at: string;
  recency_days: number;
  conversation_id: string;
  external_id: string;
}

export const winbackApi = {
  /** Lapsed customers due for a win-back, highest lifetime value first. */
  async listDue(): Promise<WinbackDue[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('winback_due')
      .select('*')
      .order('total_spent', { ascending: false });
    if (error) throw error;
    return (data ?? []) as WinbackDue[];
  },

  /** Send a win-back message. If `discount` > 0, mint a single-use coupon and
   *  append it to the message. Sends via the LINE conversation (logs to
   *  Omni-Chat + pushes to LINE) and stamps last_winback_at. */
  async send(input: {
    customerId: string; conversationId: string; text: string; discount?: number;
  }): Promise<{ coupon?: string }> {
    let coupon: string | undefined;
    let text = input.text;
    if (input.discount && input.discount > 0) {
      const { data, error } = await supabase.rpc('issue_coupon', {
        p_discount: input.discount, p_label: 'Win-back',
      });
      if (error) throw error;
      coupon = data as string;
      text += `\n\n🎁 ส่วนลดพิเศษสำหรับคุณ: ใช้โค้ด ${coupon} ลด ฿${input.discount} (ใช้ได้ 60 วัน)`;
    }
    await chatInboxApi.sendMessage({ conversationId: input.conversationId, content: text });
    const { error: upErr } = await supabase
      .from('customers')
      .update({ last_winback_at: new Date().toISOString() })
      .eq('id', input.customerId);
    if (upErr) throw upErr;
    return { coupon };
  },
};

// =========================================================================
// Quote follow-up (Phase 2, "กู้ตะกร้า") — chase open quotes that never became
// an order. Backed by the open_quotes view (migration 0021).
// =========================================================================
export interface OpenQuote {
  id: string;
  code: string;
  status: string;
  total: number;
  created_at: string;
  valid_until: string | null;
  last_followup_at: string | null;
  customer_id: string | null;
  customer_name: string | null;
  customer_code: string | null;
  age_days: number;
  conversation_id: string | null;   // null if the quote's customer has no LINE chat
  external_id: string | null;
}

export const quoteFollowupApi = {
  /** Open (unconverted, non-draft/rejected) quotes — highest value first. */
  async listOpen(): Promise<OpenQuote[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('open_quotes')
      .select('*')
      .order('total', { ascending: false });
    if (error) throw error;
    return (data ?? []) as OpenQuote[];
  },

  /** Send a follow-up over the quote's customer LINE chat (logs to Omni-Chat +
   *  pushes to LINE), then stamp the quote so it's not chased again too soon. */
  async sendFollowup(input: { quoteId: string; conversationId: string; text: string }): Promise<void> {
    await chatInboxApi.sendMessage({ conversationId: input.conversationId, content: input.text });
    const { error } = await supabase
      .from('quotes')
      .update({ last_followup_at: new Date().toISOString() })
      .eq('id', input.quoteId);
    if (error) throw error;
  },
};

// =========================================================================
// Satisfaction surveys / NPS (Phase 3) — send a LINE survey link, customer
// rates on a public page (no login). Backed by migration 0022:
// survey_due view + create_survey (staff) + submit_survey (anon) RPCs.
// =========================================================================
export interface SurveyDue {
  id: string;
  code: string | null;
  name: string;
  tier: string;
  total_orders: number;
  total_spent: number;
  conversation_id: string;
  external_id: string;
  last_survey_at: string | null;
}

export interface SurveyResult {
  id: string;
  customer_id: string | null;
  conversation_id: string | null;
  type: string;
  score: number | null;
  comment: string | null;
  created_at: string;
  answered_at: string | null;
  customer_name: string | null;
  customer_code: string | null;
}

export const surveyApi = {
  /** Real customers (paid + LINE) due for a satisfaction survey, top value first. */
  async listDue(): Promise<SurveyDue[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('survey_due')
      .select('*')
      .order('total_spent', { ascending: false });
    if (error) throw error;
    return (data ?? []) as SurveyDue[];
  },

  /** All surveys (answered + pending) with the customer name, newest first. */
  async listResults(limit = 200): Promise<SurveyResult[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('surveys')
      .select('*, customer:customers(name, code)')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return ((data ?? []) as any[]).map((r) => ({
      id: r.id,
      customer_id: r.customer_id,
      conversation_id: r.conversation_id,
      type: r.type,
      score: r.score,
      comment: r.comment,
      created_at: r.created_at,
      answered_at: r.answered_at,
      customer_name: r.customer?.name ?? null,
      customer_code: r.customer?.code ?? null,
    }));
  },

  /** Create a survey for the customer, append its rating link to `text`, and
   *  send it over their LINE chat (logs to Omni-Chat + pushes to LINE). */
  async createAndSend(input: { customerId: string; conversationId: string; text: string }): Promise<void> {
    const { data: token, error } = await supabase.rpc('create_survey', {
      p_customer_id: input.customerId,
      p_conversation_id: input.conversationId,
    });
    if (error) throw error;
    const link = `${window.location.origin}${import.meta.env.BASE_URL}survey/${token}`;
    const content = `${input.text}\n\n⭐ ให้คะแนนความพึงพอใจ (ใช้เวลาแค่ 30 วินาที): ${link}`;
    await chatInboxApi.sendMessage({ conversationId: input.conversationId, content });
  },

  /** Public (anon): record an answer by token. Returns false if already answered. */
  async submit(token: string, score: number, comment?: string): Promise<boolean> {
    const { data, error } = await supabase.rpc('submit_survey', {
      p_token: token,
      p_score: score,
      p_comment: comment ?? null,
    });
    if (error) throw error;
    return Boolean(data);
  },
};

// =========================================================================
// Tier privileges (Phase 4) — per-tier loyalty multiplier + standing discount,
// editable by staff. Backed by tier_benefits + customer_benefits + the
// grant_purchase_points RPC (migration 0024).
// =========================================================================
export interface TierBenefit {
  tier: string;
  label: string;
  sort_order: number;
  point_multiplier: number;
  discount_percent: number;
  min_spend: number;
  color: string;
}

export interface CustomerBenefit {
  id: string;
  tier: string;
  tier_label: string;
  point_multiplier: number;
  discount_percent: number;
  color: string;
}

export const tierApi = {
  /** All tiers with their benefits, lowest → highest. */
  async listBenefits(): Promise<TierBenefit[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db.from('tier_benefits').select('*').order('sort_order', { ascending: true });
    if (error) throw error;
    return (data ?? []) as TierBenefit[];
  },

  /** Update a tier's multiplier / discount (staff RLS). */
  async updateBenefit(tier: string, patch: { point_multiplier?: number; discount_percent?: number }): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { error } = await db.from('tier_benefits').update({ ...patch, updated_at: new Date().toISOString() }).eq('tier', tier);
    if (error) throw error;
  },

  /** A single customer's effective benefits (for the 360° profile). */
  async customerBenefit(customerId: string): Promise<CustomerBenefit | null> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db.from('customer_benefits').select('*').eq('id', customerId).maybeSingle();
    if (error) throw error;
    return (data ?? null) as CustomerBenefit | null;
  },

  /** Grant purchase points with the customer's tier multiplier applied. */
  async grantPoints(customerId: string, amount: number, note?: string): Promise<{ points_granted: number; multiplier: number; new_balance: number }> {
    const { data, error } = await supabase.rpc('grant_purchase_points', { p_customer_id: customerId, p_amount: amount, p_note: note ?? null });
    if (error) throw error;
    return data as { points_granted: number; multiplier: number; new_balance: number };
  },

  /** Customers whose lifetime spend suggests a different tier than they're on. */
  async listSuggestions(): Promise<TierSuggestion[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db.from('tier_suggestions').select('*').order('total_spent', { ascending: false });
    if (error) throw error;
    return (data ?? []) as TierSuggestion[];
  },

  /** Move a customer to a tier (staff). */
  async applyTier(customerId: string, tier: string): Promise<void> {
    const { error } = await supabase.rpc('apply_customer_tier', { p_customer_id: customerId, p_tier: tier });
    if (error) throw error;
  },
};

export interface TierSuggestion {
  id: string;
  code: string | null;
  name: string;
  current_tier: string;
  suggested_tier: string;
  total_spent: number;
  total_orders: number;
  loyalty_points: number;
  conversation_id: string | null;
  external_id: string | null;
}

// =========================================================================
// CRM dashboard (Phase 5) — one-call snapshot of customer health.
// =========================================================================
export interface DashboardStats {
  customers: { total: number; with_line: number; general: number; silver: number; gold: number; vip: number };
  orders: { paid_orders: number; revenue: number };
  repeat: { buyers: number; repeat_buyers: number; rate: number };
  nps: { responses: number; promoters: number; passives: number; detractors: number; score: number | null };
  loyalty: { points_outstanding: number };
  coupons: { active: number };
  referrals: { total: number; rewarded: number; pending: number };
  segments: { segment: string | null; count: number; value: number }[];
}

export const crmDashboardApi = {
  async stats(): Promise<DashboardStats> {
    const { data, error } = await supabase.rpc('crm_dashboard_stats');
    if (error) throw error;
    return data as unknown as DashboardStats;
  },
};

// =========================================================================
// Scheduled sends (Phase 5) — queue a LINE message for a future time; admin
// confirms the send when it's due. Backed by scheduled_messages (migration 0029).
// =========================================================================
export interface ScheduledMessage {
  id: string;
  customer_id: string | null;
  conversation_id: string;
  kind: 'custom' | 'campaign' | 'reorder' | 'promo';
  text: string;
  scheduled_at: string;
  status: 'pending' | 'sent' | 'cancelled';
  note: string | null;
  created_at: string;
  sent_at: string | null;
  customer_name: string | null;
  customer_code: string | null;
  is_due: boolean;
}

export const scheduleApi = {
  async listOverview(): Promise<ScheduledMessage[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db.from('scheduled_overview').select('*').order('scheduled_at', { ascending: true });
    if (error) throw error;
    return (data ?? []) as ScheduledMessage[];
  },

  async create(input: { customerId: string | null; conversationId: string; text: string; scheduledAt: string; kind?: string }): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { error } = await db.from('scheduled_messages').insert({
      customer_id: input.customerId, conversation_id: input.conversationId,
      text: input.text, scheduled_at: input.scheduledAt, kind: input.kind ?? 'custom',
    });
    if (error) throw error;
  },

  async cancel(id: string): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { error } = await db.from('scheduled_messages').update({ status: 'cancelled' }).eq('id', id);
    if (error) throw error;
  },

  /** Send a due scheduled message now (logs to Omni-Chat + LINE), mark sent. */
  async sendNow(item: ScheduledMessage): Promise<void> {
    await chatInboxApi.sendMessage({ conversationId: item.conversation_id, content: item.text });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { error } = await db.from('scheduled_messages').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', item.id);
    if (error) throw error;
  },
};

// =========================================================================
// Proactive LINE Follow-up & Personalized Product Showcase ("ติดตามแชท (AI)")
// =========================================================================
export type ProactiveStrategy = 'interested_product' | 'group_high_stock' | 'high_stock_spotlight' | 'generic_checkin';

export interface ProactiveFollowupSettings {
  enabled: boolean;
  mode: 'queue' | 'auto';
  interval_days: number;
  max_quiet_days: number;
  max_attempts_per_cycle: number;
  daily_cap: number;
  send_hour_start: number;
  send_hour_end: number;
  allow_high_stock_spotlight: boolean;
  high_stock_min_qty: number;
  product_variants: string[];
  spotlight_variants: string[];
  generic_variants: string[];
  updated_at?: string;
}

export interface ProactiveFollowupQueueItem {
  id: string;
  conversation_id: string;
  customer_id: string | null;
  cycle_anchor_at: string;
  attempt_number: number;
  strategy: ProactiveStrategy;
  product_id: string | null;
  product_sku: string | null;
  product_name: string | null;
  product_image_url: string | null;
  product_spec_summary: string | null;
  message_text: string;
  quick_replies: Array<{ label: string; text: string }>;
  status: 'pending' | 'sent' | 'skipped' | 'cancelled' | 'failed';
  skip_reason: string | null;
  error_message: string | null;
  created_at: string;
  sent_at: string | null;
  display_name: string | null;
  alias_name: string | null;
  avatar_url: string | null;
  last_customer_message_at: string | null;
  last_message_at: string | null;
  proactive_followup_muted: boolean;
  bot_enabled: boolean | null;
  customer_name: string | null;
  customer_code: string | null;
  customer_tier: string | null;
}

export interface ProactiveFollowupScanResult {
  ok: boolean;
  scanned: number;
  queued: number;
  skipped: number;
  skipped_reasons: Record<string, number>;
  sent_today: number;
  pending_count: number;
  daily_cap: number;
}

export interface ProactiveLineRoomOption {
  id: string;
  display_name: string | null;
  alias_name: string | null;
  last_message_at: string | null;
}

export const proactiveFollowupApi = {
  async getSettings(): Promise<ProactiveFollowupSettings> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db.from('proactive_followup_settings').select('*').eq('id', true).single();
    if (error) throw error;
    return data as ProactiveFollowupSettings;
  },

  async saveSettings(patch: Partial<ProactiveFollowupSettings>): Promise<ProactiveFollowupSettings> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data: userData } = await supabase.auth.getUser();
    const { data, error } = await db
      .from('proactive_followup_settings')
      .update({
        ...patch,
        updated_at: new Date().toISOString(),
        updated_by: userData?.user?.id ?? null,
      })
      .eq('id', true)
      .select('*')
      .single();
    if (error) throw error;
    return data as ProactiveFollowupSettings;
  },

  async listQueue(): Promise<ProactiveFollowupQueueItem[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('proactive_followup_queue_overview')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) throw error;
    return (data ?? []) as ProactiveFollowupQueueItem[];
  },

  async listLineRooms(search = ''): Promise<ProactiveLineRoomOption[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    let q = db
      .from('chat_conversations')
      .select('id,display_name,alias_name,last_message_at')
      .eq('channel', 'line')
      .order('last_message_at', { ascending: false })
      .limit(40);
    const s = search.trim().replace(/[,()*%]/g, ' ');
    if (s) {
      q = q.or(`display_name.ilike.%${s}%,alias_name.ilike.%${s}%`);
    }
    const { data, error } = await q;
    if (error) throw error;
    return (data ?? []) as ProactiveLineRoomOption[];
  },

  async cancelItem(id: string): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { error } = await db
      .from('proactive_followup_queue')
      .update({ status: 'cancelled' })
      .eq('id', id)
      .eq('status', 'pending');
    if (error) throw error;
  },

  async muteConversation(conversationId: string, muted: boolean): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { error } = await db.from('chat_conversations').update({ proactive_followup_muted: muted }).eq('id', conversationId);
    if (error) throw error;
    if (muted) {
      await db.from('proactive_followup_queue').update({ status: 'cancelled', skip_reason: 'muted' }).eq('conversation_id', conversationId).eq('status', 'pending');
    }
  },

  async scanNow(): Promise<ProactiveFollowupScanResult> {
    const { data, error } = await supabase.functions.invoke('proactive-followup', { body: { action: 'scan' } });
    if (error) throw new Error(await extractInvokeError(error, 'scan_failed'));
    if (!data?.ok) throw new Error(data?.error ?? 'scan_failed');
    return data as ProactiveFollowupScanResult;
  },

  async sendItem(queueId: string): Promise<void> {
    const { data, error } = await supabase.functions.invoke('proactive-followup', { body: { action: 'send_item', queue_id: queueId } });
    if (error) throw new Error(await extractInvokeError(error, 'send_failed'));
    if (!data?.ok) throw new Error(data?.error ?? 'send_failed');
  },

  async sendBatch(queueIds?: string[]): Promise<{ sent: number; skipped: number; failed: number }> {
    const { data, error } = await supabase.functions.invoke('proactive-followup', {
      body: { action: 'send_batch', ...(queueIds && queueIds.length > 0 ? { queue_ids: queueIds } : {}) },
    });
    if (error) throw new Error(await extractInvokeError(error, 'send_batch_failed'));
    if (!data?.ok) throw new Error(data?.error ?? 'send_batch_failed');
    return { sent: Number(data.sent) || 0, skipped: Number(data.skipped) || 0, failed: Number(data.failed) || 0 };
  },

  async testSend(conversationId: string): Promise<{ strategy: string; product_name: string | null }> {
    const { data, error } = await supabase.functions.invoke('proactive-followup', {
      body: { action: 'test_send', conversation_id: conversationId },
    });
    if (error) throw new Error(await extractInvokeError(error, 'test_send_failed'));
    if (!data?.ok) throw new Error(data?.error ?? 'test_send_failed');
    return { strategy: String(data.strategy ?? ''), product_name: data.product_name ?? null };
  },
};

async function extractInvokeError(error: unknown, fallback: string): Promise<string> {
  const errObj = error as { message?: string; context?: { clone?: () => Response; json?: () => Promise<unknown> } } | null;
  try {
    const payload = typeof errObj?.context?.clone === 'function'
      ? await errObj.context.clone().json()
      : typeof errObj?.context?.json === 'function'
      ? await errObj.context.json()
      : null;
    const code = (payload as { error?: unknown } | null)?.error;
    if (typeof code === 'string' && code.trim()) return code.trim();
  } catch {
    // Fall back to SDK error message below.
  }
  return errObj?.message?.trim() || fallback;
}

// =========================================================================
// Referral program (Phase 3, "แนะนำเพื่อน") — customer-to-customer referrals.
// Each customer has a share code; a friend registers via the public /refer
// page; staff reward both sides. Backed by migration 0023.
// =========================================================================
export interface ReferralRow {
  id: string;
  referrer_id: string;
  referee_name: string;
  referee_phone: string | null;
  referee_customer_id: string | null;
  status: 'pending' | 'rewarded' | 'expired';
  referrer_points: number;
  referee_points: number;
  referrer_coupon: string | null;
  referee_coupon: string | null;
  source: 'staff' | 'public';
  note: string | null;
  created_at: string;
  rewarded_at: string | null;
  referrer_name: string | null;
  referrer_code: string | null;
  referrer_share_code: string | null;
  referee_customer_name: string | null;
}

export interface ReferralLeader {
  referrer_id: string;
  referrer_name: string | null;
  referrer_code: string | null;
  tier: string;
  total_referrals: number;
  rewarded_count: number;
  pending_count: number;
  points_earned: number;
}

export const referralApi = {
  /** All referrals (joined to referrer + referee names), newest first. */
  async listOverview(): Promise<ReferralRow[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('referral_overview')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data ?? []) as ReferralRow[];
  },

  /** Get (or lazily create) a customer's stable share code. */
  async code(customerId: string): Promise<string> {
    const { data, error } = await supabase.rpc('get_or_create_referral_code', { p_customer_id: customerId });
    if (error) throw error;
    return data as string;
  },

  /** Staff: record a referral directly. */
  async create(input: { referrerId: string; refereeName: string; refereePhone?: string; note?: string }): Promise<string> {
    const { data, error } = await supabase.rpc('create_referral', {
      p_referrer_id: input.referrerId,
      p_referee_name: input.refereeName,
      p_referee_phone: input.refereePhone ?? null,
      p_note: input.note ?? null,
    });
    if (error) throw error;
    return data as string;
  },

  /** Top referrers leaderboard (most successful first). */
  async leaderboard(): Promise<ReferralLeader[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('referral_leaderboard')
      .select('*')
      .order('rewarded_count', { ascending: false })
      .order('total_referrals', { ascending: false });
    if (error) throw error;
    return (data ?? []) as ReferralLeader[];
  },

  /** Link a referral to an existing customer record (the friend joined). */
  async linkCustomer(referralId: string, customerId: string): Promise<void> {
    const { error } = await supabase.rpc('link_referral_customer', { p_referral_id: referralId, p_customer_id: customerId });
    if (error) throw error;
  },

  /** Reward both sides: referrer points (+ optional coupon), friend coupon, and
   *  friend loyalty points (only credited if the friend is linked to a customer). */
  async reward(input: {
    referralId: string; referrerPoints: number; refereeDiscount: number; referrerDiscount?: number; refereePoints?: number;
  }): Promise<{ referrer_coupon: string | null; referee_coupon: string | null; referee_points: number }> {
    const { data, error } = await supabase.rpc('reward_referral', {
      p_referral_id: input.referralId,
      p_referrer_points: input.referrerPoints,
      p_referee_discount: input.refereeDiscount,
      p_referrer_discount: input.referrerDiscount ?? 0,
      p_referee_points: input.refereePoints ?? 0,
    });
    if (error) throw error;
    return (data ?? { referrer_coupon: null, referee_coupon: null, referee_points: 0 }) as {
      referrer_coupon: string | null; referee_coupon: string | null; referee_points: number;
    };
  },

  /** Public (anon): a friend registers using a referrer's share code. */
  async submit(code: string, refereeName: string, refereePhone?: string, note?: string): Promise<boolean> {
    const { data, error } = await supabase.rpc('submit_referral', {
      p_code: code,
      p_referee_name: refereeName,
      p_referee_phone: refereePhone ?? null,
      p_note: note ?? null,
    });
    if (error) throw error;
    return Boolean(data);
  },
};

// =========================================================================
// Segment campaigns (Phase 4) — target a customer group by RFM segment / tier
// and send one-by-one (paced, human-like). Backed by campaign_recipients view.
// =========================================================================
export interface CampaignRecipient {
  id: string;
  code: string | null;
  name: string;
  tier: string;
  segment: string | null;
  recency_days: number | null;
  total_orders: number | null;
  total_spent: number | null;
  loyalty_points: number;
  conversation_id: string;
  external_id: string;
}

export const segmentCampaignApi = {
  /** All LINE-reachable customers with their RFM segment + tier (for targeting). */
  async listRecipients(): Promise<CampaignRecipient[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('campaign_recipients')
      .select('*')
      .order('total_spent', { ascending: false });
    if (error) throw error;
    return (data ?? []) as CampaignRecipient[];
  },

  /** Send one campaign message into a customer's LINE chat (logs to Omni-Chat). */
  async send(conversationId: string, text: string): Promise<void> {
    await chatInboxApi.sendMessage({ conversationId, content: text });
  },
};

// =========================================================================
// Customer branches
// =========================================================================
export const customerBranchesApi = {
  /**
   * Fetch every branch row, ordered so consumers can `groupBy(customer_id)`
   * and get each customer's branches already in display order. Used by the
   * CRM page to render the small "branches under code" hint.
   */
  async listAll(): Promise<CustomerBranch[]> {
    const { data, error } = await supabase
      .from('customer_branches')
      .select('*')
      .order('customer_id', { ascending: true })
      .order('sort_order', { ascending: true })
      .order('branch_code', { ascending: true });
    if (error) throw error;
    return data ?? [];
  },

  /** Fetch all branches that belong to one customer, ordered for display. */
  async listForCustomer(customerId: string): Promise<CustomerBranch[]> {
    const { data, error } = await supabase
      .from('customer_branches')
      .select('*')
      .eq('customer_id', customerId)
      .order('sort_order', { ascending: true })
      .order('branch_code', { ascending: true });
    if (error) throw error;
    return data ?? [];
  },

  async create(input: CustomerBranchInsert): Promise<CustomerBranch> {
    const { data, error } = await supabase
      .from('customer_branches')
      .insert(input)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async update(id: string, patch: CustomerBranchUpdate): Promise<CustomerBranch> {
    const { data, error } = await supabase
      .from('customer_branches')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async remove(id: string): Promise<void> {
    const { error } = await supabase.from('customer_branches').delete().eq('id', id);
    if (error) throw error;
  },

  /**
   * Bulk-sync the branches of one customer:
   *   - rows in `desired` with no `id` → INSERT
   *   - rows in `desired` with an `id` matching an existing branch → UPDATE
   *   - existing branches whose `id` is not in `desired` → DELETE
   *
   * Returns the fresh list after sync.
   *
   * Done one-at-a-time over Promise.allSettled rather than via a single
   * upsert because we want clear per-row error reporting and the volumes are
   * small (typical customer has < 20 branches).
   */
  async syncForCustomer(
    customerId: string,
    desired: Array<Partial<CustomerBranchInsert> & { id?: string | null }>,
  ): Promise<CustomerBranch[]> {
    const existing = await this.listForCustomer(customerId);
    const desiredIds = new Set(desired.map((d) => d.id).filter(Boolean) as string[]);
    const toDelete = existing.filter((e) => !desiredIds.has(e.id));

    const tasks: Promise<unknown>[] = [];
    for (const d of desired) {
      const { id, ...rest } = d;
      // Normalise: branch_code + branch_name are required by the DB.
      if (!rest.branch_name || !rest.branch_code) continue;
      const payload: CustomerBranchInsert = {
        customer_id: customerId,
        branch_code: rest.branch_code,
        branch_name: rest.branch_name,
        address: rest.address ?? null,
        notes: rest.notes ?? null,
        sort_order: rest.sort_order ?? 0,
      };
      if (id) tasks.push(this.update(id, payload));
      else tasks.push(this.create(payload));
    }
    for (const b of toDelete) tasks.push(this.remove(b.id));

    const results = await Promise.allSettled(tasks);
    const failed = results.filter((r) => r.status === 'rejected');
    if (failed.length > 0) {
      const first = failed[0] as PromiseRejectedResult;
      throw new Error(
        `บันทึกสาขาไม่สำเร็จ ${failed.length}/${tasks.length} รายการ — ${
          (first.reason as Error).message
        }`,
      );
    }

    return this.listForCustomer(customerId);
  },
};

// =========================================================================
// Orders
// =========================================================================
export interface OrderWithCustomer extends Order {
  /** Optimistic concurrency version, supplied by the sales transaction migration. */
  version: number;
  customer: Pick<Customer, 'id' | 'name' | 'code' | 'tier'> | null;
  item_count?: number;
}

/** RPC types are maintained locally until deployed DB types are regenerated. */
async function callSalesRpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const db = supabase as unknown as {
    rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
  };
  const { data, error } = await db.rpc(name, args);
  if (error) {
    if (error.message.includes('document_version_conflict')) throw new Error('เอกสารมีการแก้ไขแล้ว กรุณาโหลดข้อมูลล่าสุดก่อนบันทึก');
    if (error.message.includes('stock_legacy_review_required')) throw new Error('ออเดอร์เดิมต้องให้ Owner/Admin ตรวจยอดตัดสต็อกก่อนแก้จำนวนหรือยกเลิก');
    throw error;
  }
  return data as T;
}

export const ordersApi = {
  async list(options: SalesDocumentQuery = {}): Promise<OrderWithCustomer[]> {
    const page = await salesDocumentsApi.listPage({ ...options, kind: 'order' });
    return page.items.map(item => item.document as OrderWithCustomer);
  },

  async getById(id: string): Promise<{ order: OrderWithCustomer; items: OrderItem[] }> {
    const { data: order, error: orderErr } = await supabase
      .from('orders')
      .select('*, customer:customers(id,name,code,tier,tax_id,billing_address)')
      .eq('id', id)
      .single();
    if (orderErr) throw orderErr;

    const { data: items, error: itemsErr } = await supabase
      .from('order_items')
      .select('*')
      .eq('order_id', id)
      .order('created_at', { ascending: true });
    if (itemsErr) throw itemsErr;

    return { order: order as unknown as OrderWithCustomer, items: items ?? [] };
  },

  /** Replace an order's line items + bill-foot discount, recompute totals (keeps shipping_fee). */
  async updateItems(orderId: string, items: QuoteDraftItem[], discount = 0, shippingFee = 0, expectedVersion?: number): Promise<void> {
    if (!Number.isSafeInteger(expectedVersion)) throw new Error('กรุณาโหลดเอกสารล่าสุดก่อนบันทึก');
    await callSalesRpc<number>('replace_sales_document_items', {
      p_kind: 'order', p_id: orderId, p_items: items, p_discount: discount,
      p_shipping_fee: shippingFee, p_expected_version: expectedVersion,
    });
  },

  async updateStatus(id: string, status: Order['status']): Promise<Order> {
    const patch: OrderUpdate = { status };
    const { data, error } = await supabase
      .from('orders')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async create(input: OrderInsert): Promise<Order> {
    const { data, error } = await supabase
      .from('orders')
      .insert(input)
      .select()
      .single();
    if (error) throw error;
    return data;
  },
};

// =========================================================================
// Quotes (ใบเสนอราคา)
// =========================================================================
export interface QuoteDraftItem {
  /** Existing line identity preserves server-owned pricing provenance on edits. */
  id?: string;
  product_id?: string | null;
  variant_id?: string | null;
  sku: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  discount?: number;
  /** Product unit label (ชิ้น / แพ็ค / …) shown next to the quantity on documents. */
  unit?: string | null;
}

export const quotesApi = {
  /**
   * Create a quote with items in one go.
   * Generates a unique code: QT-YYYYMMDD-XXXX
   */
  async createWithItems(input: {
    customer_id?: string | null;
    items: QuoteDraftItem[];
    discount?: number;       // whole-quote discount (e.g. member discount), shown at the bill foot
    vat_rate?: number;       // 0.07 default
    valid_days?: number;     // 30 default
    notes?: string;
  }): Promise<{ id: string; code: string }> {
    // Header, lines and totals either all commit or all roll back.
    return callSalesRpc<{ id: string; code: string }>('create_sales_quote', {
      p_customer_id: input.customer_id ?? null, p_items: input.items,
      p_discount: input.discount ?? 0, p_vat_rate: input.vat_rate ?? 0.07,
      p_valid_days: input.valid_days ?? 30, p_notes: input.notes ?? null,
    });
  },
};

// =========================================================================
// Dashboard aggregates
// =========================================================================
export interface DashboardKPI {
  total_revenue: number;       // sum(orders.total) where payment_status='paid' and status not in cancelled/returned
  active_orders: number;       // count where status in (pending, processing, shipped)
  low_stock_count: number;     // products with at least one inventory below reorder_level
  new_customers_30d: number;   // customers created in last 30 days
  revenue_delta_pct: number;   // vs previous 30-day period
}

export interface MonthlyRevenue {
  month: string;               // 'YYYY-MM'
  revenue: number;
}

export interface ActivityEvent {
  id: string;
  type: 'order' | 'customer' | 'inventory' | 'system';
  message: string;
  created_at: string;
}

export const dashboardApi = {
  async getKPI(): Promise<DashboardKPI> {
    const now = new Date();
    const d30 = new Date(now.getTime() - 30 * 86400000).toISOString();
    const d60 = new Date(now.getTime() - 60 * 86400000).toISOString();

    // Self-contained chunked reader (also keeps getKPI() standalone for VM unit tests)
    const chunked = async <T,>(
      fetchPage: (from: number, to: number) => Promise<T[]>,
    ): Promise<T[]> => {
      const size = 1000;
      const all: T[] = [];
      for (let from = 0; ; from += size) {
        const batch = await fetchPage(from, from + size - 1);
        all.push(...batch);
        if (batch.length < size) break;
      }
      return all;
    };

    // Total revenue (all-time paid) & inventory low-stock scan (chunked beyond 1,000 rows)
    const [revRows, lowStockRows, newCustomers] = await Promise.all([
      chunked<{ total: number; payment_status: string; status: string; created_at: string }>(async (from, to) => {
        const { data, error } = await supabase
          .from('orders')
          .select('total, payment_status, status, created_at')
          .order('id', { ascending: true })
          .range(from, to);
        if (error) throw error;
        return data ?? [];
      }),
      chunked<{ product_id: string; quantity: number; reorder_level: number }>(async (from, to) => {
        const { data, error } = await supabase
          .from('inventory')
          .select('product_id, quantity, reorder_level')
          .order('id', { ascending: true })
          .range(from, to);
        if (error) throw error;
        return data ?? [];
      }),
      supabase.from('customers').select('id', { count: 'exact', head: true }).gte('created_at', d30),
    ]);

    const allRevenue = revRows
      .filter(r => r.payment_status === 'paid' && !['cancelled', 'returned'].includes(r.status))
      .reduce((acc, r) => acc + Number(r.total), 0);

    const rev30 = revRows
      .filter(r => r.payment_status === 'paid' && !['cancelled', 'returned'].includes(r.status))
      .filter(r => r.created_at >= d30)
      .reduce((acc, r) => acc + Number(r.total), 0);
    const rev30prev = revRows
      .filter(r => r.payment_status === 'paid' && !['cancelled', 'returned'].includes(r.status))
      .filter(r => r.created_at >= d60 && r.created_at < d30)
      .reduce((acc, r) => acc + Number(r.total), 0);

    const revenue_delta_pct = rev30prev > 0
      ? ((rev30 - rev30prev) / rev30prev) * 100
      : (rev30 > 0 ? 100 : 0);

    // Active orders
    const activeCount = revRows
      .filter(r => ['pending', 'processing', 'shipped'].includes(r.status))
      .length;

    // Low stock — query distinct products with any inventory <= reorder_level
    const lowProducts = new Set<string>();
    for (const inv of lowStockRows) {
      if (inv.quantity <= inv.reorder_level) lowProducts.add(inv.product_id);
    }

    // New customers in last 30 days
    const { count: newCustCount, error: ncErr } = newCustomers;
    if (ncErr) throw ncErr;

    return {
      total_revenue: allRevenue,
      active_orders: activeCount,
      low_stock_count: lowProducts.size,
      new_customers_30d: newCustCount ?? 0,
      revenue_delta_pct,
    };
  },

  /**
   * Returns last 7 months of revenue (including current).
   */
  async getMonthlyRevenue(months = 7): Promise<MonthlyRevenue[]> {
    const start = new Date();
    start.setDate(1);
    start.setMonth(start.getMonth() - (months - 1));
    start.setHours(0, 0, 0, 0);

    const { data, error } = await supabase
      .from('orders')
      .select('total, payment_status, status, created_at')
      .gte('created_at', start.toISOString());
    if (error) throw error;

    const buckets: Record<string, number> = {};
    for (let i = 0; i < months; i++) {
      const d = new Date(start);
      d.setMonth(start.getMonth() + i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      buckets[key] = 0;
    }

    for (const r of data ?? []) {
      if (r.payment_status !== 'paid') continue;
      if (['cancelled', 'returned'].includes(r.status)) continue;
      const d = new Date(r.created_at);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (buckets[key] !== undefined) buckets[key] += Number(r.total);
    }

    return Object.entries(buckets).map(([month, revenue]) => ({ month, revenue }));
  },

  async getRecentActivity(limit = 10): Promise<ActivityEvent[]> {
    const events: ActivityEvent[] = [];

    // Recent orders
    const [recentOrders, recentCustomers] = await Promise.all([
      supabase.from('orders')
        .select('id, code, status, total, created_at, customer:customers(name)')
        .order('created_at', { ascending: false }).limit(limit),
      supabase.from('customers').select('id, name, created_at')
        .order('created_at', { ascending: false }).limit(5),
    ]);
    const { data: orderRows } = recentOrders;

    for (const o of (orderRows ?? []) as unknown as Array<{
      id: string; code: string; status: string; total: number; created_at: string;
      customer: { name: string } | null;
    }>) {
      events.push({
        id: `order-${o.id}`,
        type: 'order',
        message: `${o.code} ${o.customer?.name ?? ''} — ${o.status} ฿${Number(o.total).toLocaleString()}`,
        created_at: o.created_at,
      });
    }

    // Recent new customers
    const { data: custRows } = recentCustomers;

    for (const c of custRows ?? []) {
      events.push({
        id: `cust-${c.id}`,
        type: 'customer',
        message: `ลูกค้าใหม่: ${c.name}`,
        created_at: c.created_at,
      });
    }

    return events
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit);
  },
};

// =========================================================================
// Quote-based KPI APIs (Blueprint: Finance + KPI + AI 95%)
// =========================================================================

export interface QuoteStats {
  revenue_this_month: number;
  revenue_last_month: number;
  pipeline_value: number;
  pipeline_count: number;
  conversion_rate: number;
  monthly_series: Array<{ month: string; revenue: number }>;
  funnel: { draft: number; sent: number; confirmed: number; cancelled: number };
}

export interface AIMetrics {
  conversations_this_month: number;
  conversations_last_month: number;
  tasks_pending: number;
  tasks_done_this_month: number;
  ai_utilization_pct: number;
  days?: number;
  runs_total?: number;
  ok_count?: number;
  error_count?: number;
  success_rate_pct?: number;
  p50_ms?: number | null;
  p95_ms?: number | null;
  error_breakdown?: Record<string, number>;
  model_breakdown?: Record<string, number>;
  learning_pending?: number;
  learning_approved?: number;
  feedback_up?: number;
  feedback_down?: number;
  verifier_catches?: number;
}

export interface PaymentBreakdown {
  method: string;
  count: number;
  total: number;
}

export interface PendingQuote {
  id: string;
  code: string;
  customer_name: string;
  total: number;
  created_at: string;
  days_waiting: number;
  status: string;
}

export const kpiApi = {
  async getQuoteStats(): Promise<QuoteStats> {
    const now = new Date();
    const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString();

    const [quotesRes, ordersRes] = await Promise.all([
      supabase.from('quotes').select('id, status, total, created_at').order('created_at', { ascending: true }),
      supabase.from('orders').select('id, status, total, created_at').eq('status', 'delivered').order('created_at', { ascending: true })
    ]);

    if (quotesRes.error) throw quotesRes.error;
    if (ordersRes.error) throw ordersRes.error;

    const allQuotes = (quotesRes.data ?? []) as Array<{ id: string; status: string; total: number; created_at: string }>;
    const allDeliveredOrders = (ordersRes.data ?? []) as Array<{ id: string; status: string; total: number; created_at: string }>;

    // Revenue calculation (from delivered orders)
    const revenue_this_month = allDeliveredOrders
      .filter(o => o.created_at >= thisMonthStart)
      .reduce((s, o) => s + Number(o.total), 0);

    const revenue_last_month = allDeliveredOrders
      .filter(o => o.created_at >= lastMonthStart && o.created_at < thisMonthStart)
      .reduce((s, o) => s + Number(o.total), 0);

    // Pipeline (open quotes)
    const open = allQuotes.filter(q => q.status === 'draft' || q.status === 'sent');
    const pipeline_value = open.reduce((s, q) => s + Number(q.total), 0);
    const pipeline_count = open.length;

    // Conversion rate
    const closedCount = allQuotes.filter(q => q.status === 'confirmed' || q.status === 'cancelled').length;
    const confirmedCount = allQuotes.filter(q => q.status === 'confirmed').length;
    const conversion_rate = closedCount > 0 ? (confirmedCount / closedCount) * 100 : 0;

    const funnel = {
      draft: allQuotes.filter(q => q.status === 'draft').length,
      sent: allQuotes.filter(q => q.status === 'sent').length,
      confirmed: confirmedCount,
      cancelled: allQuotes.filter(q => q.status === 'cancelled').length,
    };

    // 6-month series from delivered orders
    const monthly_series: Array<{ month: string; revenue: number }> = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const monthStart = d.toISOString();
      const monthEnd = new Date(d.getFullYear(), d.getMonth() + 1, 1).toISOString();
      const rev = allDeliveredOrders
        .filter(o => o.created_at >= monthStart && o.created_at < monthEnd)
        .reduce((s, o) => s + Number(o.total), 0);
      monthly_series.push({ month: key, revenue: rev });
    }

    return { revenue_this_month, revenue_last_month, pipeline_value, pipeline_count, conversion_rate, monthly_series, funnel };
  },

  async getAIMetrics(): Promise<AIMetrics> {
    const now = new Date();
    const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const [{ count: convThis }, { count: convLast }, obsRes] = await Promise.all([
      supabase.from('chat_conversations').select('id', { count: 'exact', head: true }).gte('created_at', thisMonthStart),
      supabase.from('chat_conversations').select('id', { count: 'exact', head: true }).gte('created_at', lastMonthStart).lt('created_at', thisMonthStart),
      db.rpc('get_ai_observability_metrics', { p_days: 30 }).then((r: { data: Record<string, unknown> | null; error: unknown }) => r).catch(() => ({ data: null, error: true })),
    ]);
    const obs = (!obsRes?.error && obsRes?.data && typeof obsRes.data === 'object')
      ? (obsRes.data as Record<string, unknown>)
      : {};
    const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v ?? fallback) || fallback);
    const nullableNum = (v: unknown) => (v === null || v === undefined ? null : (Number.isFinite(Number(v)) ? Number(v) : null));
    return {
      conversations_this_month: convThis ?? 0,
      conversations_last_month: convLast ?? 0,
      tasks_pending: num(obs.tasks_pending),
      tasks_done_this_month: num(obs.tasks_done_this_month),
      ai_utilization_pct: num(obs.ai_utilization_pct),
      days: num(obs.days, 30),
      runs_total: num(obs.runs_total),
      ok_count: num(obs.ok_count),
      error_count: num(obs.error_count),
      success_rate_pct: num(obs.success_rate_pct),
      p50_ms: nullableNum(obs.p50_ms),
      p95_ms: nullableNum(obs.p95_ms),
      error_breakdown: (obs.error_breakdown && typeof obs.error_breakdown === 'object' ? obs.error_breakdown : {}) as Record<string, number>,
      model_breakdown: (obs.model_breakdown && typeof obs.model_breakdown === 'object' ? obs.model_breakdown : {}) as Record<string, number>,
      learning_pending: num(obs.learning_pending),
      learning_approved: num(obs.learning_approved),
      feedback_up: num(obs.feedback_up),
      feedback_down: num(obs.feedback_down),
      verifier_catches: num(obs.verifier_catches),
    };
  },

  async getPaymentBreakdown(): Promise<PaymentBreakdown[]> {
    const { data, error } = await supabase.from('orders').select('payment_method, total').not('payment_method', 'is', null);
    if (error) throw error;
    const map = new Map<string, { count: number; total: number }>();
    for (const r of (data ?? []) as Array<{ payment_method: string; total: number }>) {
      const m = r.payment_method || 'อื่นๆ';
      const cur = map.get(m) ?? { count: 0, total: 0 };
      map.set(m, { count: cur.count + 1, total: cur.total + Number(r.total) });
    }
    return [...map.entries()].map(([method, v]) => ({ method, ...v }));
  },

  async getPendingQuotes(limit = 8): Promise<PendingQuote[]> {
    const { data, error } = await supabase
      .from('quotes').select('id, code, total, created_at, status, customer:customers(name)')
      .in('status', ['sent', 'draft']).order('created_at', { ascending: true }).limit(limit);
    if (error) throw error;
    const now = Date.now();
    return ((data ?? []) as unknown as Array<{ id: string; code: string; total: number; created_at: string; status: string; customer: { name: string } | null }>)
      .map(q => ({ id: q.id, code: q.code, customer_name: q.customer?.name ?? '—', total: Number(q.total), created_at: q.created_at, days_waiting: Math.floor((now - new Date(q.created_at).getTime()) / 86400000), status: q.status }));
  },
};


// =========================================================================
// Quotes — list, getById (for PDF)
// =========================================================================
export interface QuoteListItem {
  version: number;
  id: string;
  code: string;
  status: string;
  subtotal: number;
  discount: number;
  vat: number;
  total: number;
  valid_until: string | null;
  notes: string | null;
  created_at: string;
  converted_to_order_id: string | null;
  customer: { id: string; name: string; tax_id: string | null; billing_address: unknown } | null;
}

export interface QuoteItem {
  id: string;
  product_id: string | null;
  variant_id: string | null;
  sku: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  unit: string | null;
  discount: number;
  total: number;
}

export const quoteRecordApi = {
  /** Resolve the recorded origin, never a customer's most recent chat. */
  async getSourceConversationId(quoteId: string): Promise<string | null> {
    const db = supabase as SupabaseClient;
    const uniqueConversation = (values: unknown[]) => {
      const ids = [...new Set(values.filter((value): value is string =>
        typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value),
      ))];
      if (ids.length > 1) throw new Error('quote_source_chat_ambiguous');
      return ids[0] ?? null;
    };
    const { data: tasks, error: taskError } = await db.from('agent_tasks')
      .select('payload')
      .eq('related_type', 'quote').eq('related_id', quoteId)
      .eq('kind', 'sales.quote_request').eq('payload->>quote_id', quoteId);
    if (taskError) throw taskError;
    let conversationId = uniqueConversation((tasks ?? []).map(task => task.payload?.conversation_id));
    if (!conversationId) {
      const { data: messages, error } = await db.from('chat_messages')
        .select('conversation_id').eq('sender_type', 'bot')
        .contains('metadata', { quote_id: quoteId, quote_link: true });
      if (error) throw error;
      conversationId = uniqueConversation((messages ?? []).map(message => message.conversation_id));
    }
    if (!conversationId) return null;
    const { data: conversation, error } = await db.from('chat_conversations')
      .select('id').eq('id', conversationId).maybeSingle();
    if (error) throw error;
    if (!conversation) throw new Error('quote_source_chat_unavailable');
    return conversation.id as string;
  },

  async list(options: SalesDocumentQuery = {}): Promise<QuoteListItem[]> {
    const page = await salesDocumentsApi.listPage({ ...options, kind: 'quote' });
    return page.items.map(item => item.document as QuoteListItem);
  },

  async getWithItems(id: string): Promise<{ quote: QuoteListItem; items: QuoteItem[] }> {
    const [{ data: quote, error: qErr }, { data: items, error: iErr }] = await Promise.all([
      supabase.from('quotes')
        .select(`id,code,status,subtotal,discount,vat,total,valid_until,notes,created_at,version,
          converted_to_order_id,
          customer:customers(id,name,tax_id,billing_address)`)
        .eq('id', id).single(),
      supabase.from('quote_items')
        .select('id,product_id,variant_id,sku,product_name,quantity,unit_price,unit,discount,total')
        .eq('quote_id', id)
        .order('id', { ascending: true }),
    ]);
    if (qErr) throw qErr;
    if (iErr) throw iErr;
    // Sort: SHIPPING lines always last (mirrors get_quote_by_token SQL ordering)
    const sorted = (items ?? []).sort((a, b) => {
      const aShip = (a as { sku?: string }).sku === 'SHIPPING' ? 1 : 0;
      const bShip = (b as { sku?: string }).sku === 'SHIPPING' ? 1 : 0;
      return aShip - bShip;
    });
    return { quote: quote as unknown as QuoteListItem, items: sorted as QuoteItem[] };
  },

  /** Update a quote's lifecycle status — draft → sent → accepted/rejected/expired. */
  async updateStatus(id: string, status: string): Promise<void> {
    const { error } = await supabase
      .from('quotes')
      .update({ status } as never)
      .eq('id', id);
    if (error) throw error;
  },

  /** Link (or unlink) the quote to a customer — used by the admin to assign a
   *  real customer to a bot-created "ลูกค้าทั่วไป" quote before approving. */
  async setCustomer(quoteId: string, customerId: string | null): Promise<void> {
    const { error } = await supabase
      .from('quotes')
      .update({ customer_id: customerId } as never)
      .eq('id', quoteId);
    if (error) throw error;
  },

  /** Replace a quote's line items + bill-foot discount, recompute totals. */
  async updateItems(quoteId: string, items: QuoteDraftItem[], discount = 0, expectedVersion?: number): Promise<void> {
    if (!Number.isSafeInteger(expectedVersion)) throw new Error('กรุณาโหลดเอกสารล่าสุดก่อนบันทึก');
    await callSalesRpc<number>('replace_sales_document_items', {
      p_kind: 'quote', p_id: quoteId, p_items: items, p_discount: discount,
      p_shipping_fee: 0, p_expected_version: expectedVersion,
    });
  },

  /** Permanently remove a quote (cascades to quote_items). */
  async remove(id: string): Promise<void> {
    const { data, error } = await supabase.from('quotes').delete().eq('id', id).select('id');
    if (error) throw error;
    if (!data || data.length === 0) throw new Error('ไม่มีสิทธิ์ลบใบเสนอราคานี้ — เฉพาะ Owner/Admin');
  },

  /**
   * Approve a quote → create an Order with status='processing' (กำลังเตรียม)
   * that copies all its line items — orders never start in 'pending', that
   * tab is for quotes. The quote's status flips to 'accepted' and its
   * `converted_to_order_id` points at the new order. Returns the new order's
   * id + code.
   *
   * The RPC locks the quote and commits the order, lines, stock ledger and
   * quote link together. Repeating the same request returns the linked order.
   */
  async approveAsOrder(quoteId: string): Promise<{ id: string; code: string }> {
    return callSalesRpc<{ id: string; code: string }>('approve_quote_as_order', { p_quote_id: quoteId });
  },
};

export interface SalesDocumentCursor {
  created_at: string;
  id: string;
  kind: 'order' | 'quote';
}
export interface SalesDocumentQuery {
  limit?: number;
  search?: string;
  status?: string;
  kind?: 'order' | 'quote';
  cursor?: SalesDocumentCursor | null;
}
export interface SalesDocumentPage {
  items: Array<{ kind: 'order' | 'quote'; document: OrderWithCustomer | QuoteListItem }>;
  counts: Record<string, number>;
  next_cursor: SalesDocumentCursor | null;
}
export const salesDocumentsApi = {
  async listPage(options: SalesDocumentQuery = {}): Promise<SalesDocumentPage> {
    return callSalesRpc<SalesDocumentPage>('list_sales_documents', {
      p_limit: options.limit ?? 100, p_search: options.search?.trim() ?? '',
      p_status: options.status ?? 'all', p_kind: options.kind ?? null,
      p_cursor_created_at: options.cursor?.created_at ?? null,
      p_cursor_id: options.cursor?.id ?? null, p_cursor_kind: options.cursor?.kind ?? null,
    });
  },
};

// =========================================================================
// Campaigns + Coupons
// =========================================================================
export interface Campaign {
  id: string;
  name: string;
  type: 'promotion'|'flash_sale'|'popup'|'abandoned_cart'|'email'|'sms'|'banner';
  status: 'draft'|'scheduled'|'running'|'paused'|'completed'|'cancelled';
  starts_at: string | null;
  ends_at: string | null;
  config: Record<string, unknown>;
  metrics: { impressions?: number; clicks?: number; conversions?: number; revenue?: number };
  description: string | null;
  created_at: string;
}

export const campaignsApi = {
  async list(): Promise<Campaign[]> {
    const { data, error } = await supabase
      .from('campaigns')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data ?? []) as unknown as Campaign[];
  },

  async create(input: Partial<Campaign> & { name: string; type: Campaign['type'] }): Promise<Campaign> {
    const { data, error } = await supabase
      .from('campaigns')
      .insert(input as unknown as { name: string })
      .select()
      .single();
    if (error) throw error;
    return data as unknown as Campaign;
  },

  async updateStatus(id: string, status: Campaign['status']): Promise<void> {
    const { error } = await supabase.from('campaigns').update({ status } as never).eq('id', id);
    if (error) throw error;
  },

  async remove(id: string): Promise<void> {
    const { data, error } = await supabase.from('campaigns').delete().eq('id', id).select('id');
    if (error) throw error;
    if (!data || data.length === 0) throw new Error('ไม่มีสิทธิ์ลบแคมเปญนี้ — เฉพาะ Owner/Admin');
  },
};

export interface Coupon {
  id: string;
  code: string;
  description: string | null;
  discount_type: 'percent'|'fixed'|'free_shipping';
  discount_value: number;
  min_purchase: number;
  max_uses: number | null;
  used_count: number;
  valid_from: string | null;
  valid_until: string | null;
  status: 'active'|'inactive'|'expired'|'used_up';
}

export const couponsApi = {
  async list(): Promise<Coupon[]> {
    const { data, error } = await supabase
      .from('coupons')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data ?? []) as unknown as Coupon[];
  },
};

// =========================================================================
// Omni-chat
// =========================================================================
// =========================================================================
// Chat conversation/message types live with chatInboxApi further down the
// file — the old chatApi declared here used to duplicate them with a
// slightly different shape. Consolidated 2026-05 so the omni-channel
// inbox has one source of truth.
// =========================================================================

// =========================================================================
// Affiliate / Agents
// =========================================================================
export interface Agent {
  id: string;
  code: string;
  name: string;
  email: string | null;
  phone: string | null;
  commission_rate: number;
  tier: 'starter'|'silver'|'gold'|'platinum';
  status: 'pending'|'active'|'suspended';
  total_clicks: number;
  total_conversions: number;
  total_sales: number;
  total_commission: number;
  pending_commission: number;
  joined_at: string;
  approved_at: string | null;
}

export interface AgentLink {
  id: string;
  agent_id: string;
  short_code: string;
  label: string | null;
  destination_url: string;
  clicks: number;
  conversions: number;
  revenue: number;
  is_active: boolean;
  created_at: string;
}

export const agentsApi = {
  async list(): Promise<Agent[]> {
    const { data, error } = await supabase
      .from('agents')
      .select('*')
      .order('total_sales', { ascending: false });
    if (error) throw error;
    return (data ?? []) as unknown as Agent[];
  },

  async approve(id: string): Promise<void> {
    const { error } = await supabase
      .from('agents')
      .update({ status: 'active', approved_at: new Date().toISOString() } as never)
      .eq('id', id);
    if (error) throw error;
  },

  async suspend(id: string): Promise<void> {
    const { error } = await supabase.from('agents').update({ status: 'suspended' } as never).eq('id', id);
    if (error) throw error;
  },

  async listLinks(agentId?: string): Promise<AgentLink[]> {
    let q = supabase.from('agent_links').select('*').order('created_at', { ascending: false });
    if (agentId) q = q.eq('agent_id', agentId);
    const { data, error } = await q;
    if (error) throw error;
    return (data ?? []) as unknown as AgentLink[];
  },

  async createLink(input: { agent_id: string; label: string; destination_url: string }): Promise<AgentLink> {
    const short_code = `R${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const { data, error } = await supabase
      .from('agent_links')
      .insert({ ...input, short_code } as never)
      .select()
      .single();
    if (error) throw error;
    return data as unknown as AgentLink;
  },
};

// =========================================================================
// RAG knowledge search (via edge function)
// =========================================================================
export interface KnowledgeMatch {
  id: string;
  title: string | null;
  content: string;
  source_path: string;
  metadata: Record<string, unknown>;
  tags: string[];
  similarity: number;
}

// =========================================================================
// Knowledge admin — list / add / delete chunks
// =========================================================================
export interface KnowledgeChunkRow {
  id: string;
  source_path: string;
  source_type: 'obsidian'|'manual'|'upload'|'crawl';
  /** User-facing topic (products | policies | faq | ...) — separate from
   *  source_type (which tracks ingestion mechanism). Added in migration
   *  knowledge_chunks_add_category_column. */
  category: string;
  title: string | null;
  content: string;
  language: string;
  chunk_index: number;
  visibility: 'public'|'internal';
  tags: string[];
  token_count: number | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeSource {
  source_path: string;
  source_type: string;
  /** User-facing topic; what the admin list and edit form display. */
  category: string;
  title: string | null;
  chunks_count: number;
  total_tokens: number;
  language: string;
  visibility: string;
  tags: string[];
  updated_at: string;
}

// =========================================================================
// Knowledge Chat (RAG + LLM via rag-chat Edge Function)
// =========================================================================
export interface ChatHistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

export interface RagChatSource {
  id: string;
  title: string | null;
  source_path: string;
  similarity: number;
  tags: string[];
  content_preview: string;
}

export interface RagQuickReply {
  label: string;
  text: string;
  sku?: string;
}

export interface RagChatResponse {
  answer: string;
  sources: RagChatSource[];
  tokens: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  elapsed_ms: { embed: number; search: number; llm: number };
  model: string;
  tool_calls?: Array<{ name: string; args: Record<string, unknown>; result_summary?: string }>;
  blocked?: 'cost_query';
  /** Set when the caller passed `sessionId` — DB row id for the persisted
   *  livechat conversation, useful for setting up a realtime subscription. */
  conversation_id?: string | null;
  quick_replies?: RagQuickReply[] | null;
}

/**
 * Server-Sent Event types emitted by rag-chat (streaming mode).
 * Frontend appends `text` chunks live, surfaces `tool_call` / `status` as
 * inline badges, and finalises on `done`.
 */
export type RagChatEvent =
  | { type: 'status'; message: string }
  | { type: 'tool_call'; name: string; args: Record<string, unknown> }
  | { type: 'text'; chunk: string }
  | { type: 'blocked'; reason: string; answer: string }
  /** Admin paused the bot (per-chat, per-channel, or global kill-switch).
   *  No text will follow — the widget should remove its placeholder bubble. */
  | { type: 'paused'; reason: 'conversation' | 'channel' | 'global' }
  | {
      type: 'done';
      sources?: RagChatSource[];
      tokens?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
      elapsed_ms?: { embed: number; search: number; llm: number };
      model?: string;
      tool_calls?: Array<{ name: string; args: Record<string, unknown>; result_summary?: string }>;
      conversation_id?: string | null;
      quick_replies?: RagQuickReply[] | null;
    }
  | { type: 'error'; message: string };

export const knowledgeChatApi = {
  /**
   * Legacy one-shot (non-streaming) — kept for callers that don't need
   * progressive UI. Returns the final answer after Gemini finishes.
   */
  async ask(input: {
    query: string;
    history?: ChatHistoryItem[];
    matchCount?: number;
    threshold?: number;
    model?: string;
    language?: 'th' | 'en' | 'mixed' | null;
  }): Promise<RagChatResponse> {
    const { data, error } = await supabase.functions.invoke('rag-chat', {
      body: {
        query: input.query,
        history: input.history ?? [],
        match_count: input.matchCount ?? 3,
        match_threshold: input.threshold ?? 0.4,
        model: input.model,
        language: input.language ?? null,
        stream: false,
      },
    });
    if (error) throw error;
    return data as RagChatResponse;
  },

  /**
   * Streaming — opens the SSE stream and calls `onEvent` for every event.
   * Returns the final summary (sources, tokens, model, etc.) once `done`
   * arrives. Throws if the server emits an `error` event or the HTTP
   * request itself fails.
   *
   * The frontend should typically:
   *   - append `text.chunk` to the current turn's content as they arrive
   *   - show a small badge on `tool_call`
   *   - replace content on `blocked` (guardrail refusal)
   */
  async askStream(
    input: {
      query: string;
      history?: ChatHistoryItem[];
      matchCount?: number;
      threshold?: number;
      language?: 'th' | 'en' | 'mixed' | null;
      /** Persisting livechat conversations: pass a stable per-visitor UUID
       *  (kept in localStorage). The Edge Function upserts a row in
       *  chat_conversations with channel='livechat' so the admin inbox
       *  sees the chat. Omit for admin chats that shouldn't persist. */
      sessionId?: string | null;
      /** Optional display name shown in the admin inbox. */
      displayName?: string | null;
      /** Which persona to use. rag-chat looks up `ai_personas` by this
       *  key (falls back to 'default'). Set to:
       *    - 'web'     → web widget on jnac.co.th (CustomerChat)
       *    - 'line'    → LINE webhook auto-reply
       *    - 'default' → admin testing in KnowledgeChat (or omit) */
      channel?: 'default' | 'line' | 'web' | null;
      /** Optional images for the bot to "see" (Gemini multimodal). Each is a
       *  base64 payload (no data: prefix) + mime type. */
      images?: Array<{ mimeType: string; data: string }>;
    },
    onEvent: (event: RagChatEvent) => void,
  ): Promise<RagChatResponse> {
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
    if (!supabaseUrl || !anonKey) {
      throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY missing in .env.local');
    }

    // Use user JWT if logged in, otherwise fall back to anon (rag-chat verifies JWT)
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token ?? anonKey;

    const res = await fetch(`${supabaseUrl}/functions/v1/rag-chat`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'apikey': anonKey,
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream',
      },
      body: JSON.stringify({
        query: input.query,
        history: input.history ?? [],
        match_count: input.matchCount ?? 3,
        match_threshold: input.threshold ?? 0.4,
        language: input.language ?? null,
        stream: true,
        session_id: input.sessionId ?? null,
        display_name: input.displayName ?? null,
        channel: input.channel ?? 'default',
        images: input.images ?? [],
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`rag-chat ${res.status}: ${errBody.slice(0, 400)}`);
    }
    if (!res.body) throw new Error('rag-chat: empty response body');

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';
    let final: RagChatResponse | null = null;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        // SSE events delimited by blank line (\n\n or \r\n\r\n)
        for (;;) {
          const i1 = buffer.indexOf('\n\n');
          const i2 = buffer.indexOf('\r\n\r\n');
          let idx = -1;
          let sep = 0;
          if (i1 !== -1 && (i2 === -1 || i1 < i2)) { idx = i1; sep = 2; }
          else if (i2 !== -1) { idx = i2; sep = 4; }
          if (idx === -1) break;

          const eventBlock = buffer.slice(0, idx);
          buffer = buffer.slice(idx + sep);

          for (const line of eventBlock.split(/\r?\n/)) {
            if (!line.startsWith('data:')) continue;
            const dataStr = line.slice(line[5] === ' ' ? 6 : 5).trim();
            if (!dataStr) continue;
            let evt: RagChatEvent;
            try {
              evt = JSON.parse(dataStr) as RagChatEvent;
            } catch (e) {
              console.warn('[askStream] SSE parse error', e, dataStr);
              continue;
            }
            onEvent(evt);
            if (evt.type === 'text') {
              fullText += evt.chunk;
            } else if (evt.type === 'blocked') {
              fullText = evt.answer;
            } else if (evt.type === 'done') {
              final = {
                answer: fullText,
                sources: evt.sources ?? [],
                tokens: evt.tokens ?? { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
                elapsed_ms: evt.elapsed_ms ?? { embed: 0, search: 0, llm: 0 },
                model: evt.model ?? 'unknown',
                tool_calls: evt.tool_calls ?? [],
                conversation_id: evt.conversation_id ?? null,
                quick_replies: evt.quick_replies ?? null,
              };
            } else if (evt.type === 'error') {
              throw new Error(evt.message);
            }
          }
        }
      }
    } finally {
      try { reader.releaseLock(); } catch { /* noop */ }
    }

    if (final) return final;
    // Stream ended without a 'done' event — return what we have
    return {
      answer: fullText,
      sources: [],
      tokens: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      elapsed_ms: { embed: 0, search: 0, llm: 0 },
      model: 'unknown',
    };
  },
};

export const knowledgeAdminApi = {
  /** List chunks grouped by source_path. */
  async listSources(): Promise<KnowledgeSource[]> {
    const { data, error } = await supabase
      .from('knowledge_chunks')
      .select('source_path,source_type,category,title,language,visibility,tags,token_count,updated_at')
      .order('updated_at', { ascending: false });
    if (error) throw error;

    const rows = (data ?? []) as Array<Pick<KnowledgeChunkRow, 'source_path'|'source_type'|'category'|'title'|'language'|'visibility'|'tags'|'token_count'|'updated_at'>>;
    const grouped = new Map<string, KnowledgeSource>();
    for (const r of rows) {
      const existing = grouped.get(r.source_path);
      if (existing) {
        existing.chunks_count += 1;
        existing.total_tokens += r.token_count ?? 0;
        if (r.updated_at > existing.updated_at) existing.updated_at = r.updated_at;
      } else {
        grouped.set(r.source_path, {
          source_path: r.source_path,
          source_type: r.source_type,
          category: r.category ?? 'manual',
          title: r.title,
          chunks_count: 1,
          total_tokens: r.token_count ?? 0,
          language: r.language,
          visibility: r.visibility,
          tags: r.tags,
          updated_at: r.updated_at,
        });
      }
    }
    return Array.from(grouped.values()).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  },

  async listChunksForSource(source_path: string): Promise<KnowledgeChunkRow[]> {
    const { data, error } = await supabase
      .from('knowledge_chunks')
      .select('id,source_path,source_type,category,title,content,language,chunk_index,visibility,tags,token_count,metadata,created_at,updated_at')
      .eq('source_path', source_path)
      .order('chunk_index', { ascending: true });
    if (error) throw error;
    return (data ?? []) as unknown as KnowledgeChunkRow[];
  },

  async deleteSource(source_path: string): Promise<void> {
    const { error } = await supabase
      .from('knowledge_chunks')
      .delete()
      .eq('source_path', source_path);
    if (error) throw error;
  },

  /** Call add-knowledge edge function — chunks + embeds + inserts. */
  async addManual(input: {
    title: string;
    content: string;
    category?: string;
    tags?: string[];
    language?: 'th' | 'en' | 'mixed';
    visibility?: 'public' | 'internal';
  }): Promise<{ source_path: string; chunks_count: number }> {
    const { data, error } = await supabase.functions.invoke('add-knowledge', {
      body: input,
    });
    if (error) throw error;
    return data as { source_path: string; chunks_count: number };
  },

  /**
   * Edit an existing knowledge source in place. The source_path stays
   * stable — old chunks are deleted, new chunks are written with the same
   * path so links / cited answers don't drift.
   */
  async replaceManual(input: {
    source_path: string;
    title: string;
    content: string;
    category?: string;
    tags?: string[];
    language?: 'th' | 'en' | 'mixed';
    visibility?: 'public' | 'internal';
  }): Promise<{ source_path: string; chunks_count: number; total_tokens: number }> {
    const { data, error } = await supabase.functions.invoke('replace-knowledge', {
      body: input,
    });
    if (error) throw error;
    return data as { source_path: string; chunks_count: number; total_tokens: number };
  },
};

// =========================================================================
// Knowledge categories (the "หมวด" dropdown in OpenclawRAG)
// =========================================================================
export interface KnowledgeCategory {
  id: string;
  value: string;
  label: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export const knowledgeCategoriesApi = {
  /** Ordered list — lower sort_order first, then alphabetical by label. */
  async list(): Promise<KnowledgeCategory[]> {
    const { data, error } = await supabase
      .from('knowledge_categories')
      .select('id, value, label, sort_order, created_at, updated_at')
      .order('sort_order', { ascending: true })
      .order('label', { ascending: true });
    if (error) throw error;
    return (data ?? []) as KnowledgeCategory[];
  },

  async create(input: { value: string; label: string; sort_order?: number }): Promise<KnowledgeCategory> {
    const { data, error } = await supabase
      .from('knowledge_categories')
      .insert({
        value: input.value.trim().toLowerCase(),
        label: input.label.trim(),
        sort_order: input.sort_order ?? 100,
      })
      .select()
      .single();
    if (error) throw error;
    return data as KnowledgeCategory;
  },

  async update(id: string, patch: { value?: string; label?: string; sort_order?: number }): Promise<KnowledgeCategory> {
    const cleaned: { value?: string; label?: string; sort_order?: number } = {};
    if (patch.value !== undefined) cleaned.value = patch.value.trim().toLowerCase();
    if (patch.label !== undefined) cleaned.label = patch.label.trim();
    if (patch.sort_order !== undefined) cleaned.sort_order = patch.sort_order;
    const { data, error } = await supabase
      .from('knowledge_categories')
      .update(cleaned)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data as KnowledgeCategory;
  },

  async remove(id: string): Promise<void> {
    const { error } = await supabase.from('knowledge_categories').delete().eq('id', id);
    if (error) throw error;
  },
};

export const knowledgeApi = {
  /**
   * Call edge function `rag-search` — handles Phaya embedding + match_knowledge() internally.
   */
  async ask(query: string, options: {
    matchCount?: number;
    threshold?: number;
    language?: 'th'|'en'|'mixed' | null;
  } = {}): Promise<{ matches: KnowledgeMatch[]; embed_ms: number; search_ms: number }> {
    const { data, error } = await supabase.functions.invoke('rag-search', {
      body: {
        query,
        match_count: options.matchCount ?? 5,
        match_threshold: options.threshold ?? 0.45,
        language: options.language ?? null,
      },
    });
    if (error) throw error;
    return data as { matches: KnowledgeMatch[]; embed_ms: number; search_ms: number };
  },

  /**
   * Direct RPC call (assumes caller already has the embedding).
   */
  async search(queryEmbedding: number[], options: {
    threshold?: number;
    limit?: number;
    language?: 'th'|'en'|'mixed' | null;
    visibility?: 'public'|'internal' | null;
  } = {}): Promise<KnowledgeMatch[]> {
    const { data, error } = await supabase.rpc('match_knowledge', {
      query_embedding: JSON.stringify(queryEmbedding),
      match_threshold: options.threshold ?? 0.6,
      match_count: options.limit ?? 5,
      filter_language: options.language ?? undefined,
      filter_visibility: options.visibility ?? 'public',
    });
    if (error) throw error;
    return (data ?? []) as KnowledgeMatch[];
  },
};

// =========================================================================
// Notifications
// =========================================================================
export const notificationsApi = {
  /** List most recent notifications visible to the current staff user. */
  async list(limit = 50): Promise<Notification[]> {
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []) as Notification[];
  },

  /** Mark a single notification as read. */
  async markRead(id: string): Promise<void> {
    const { error } = await supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', id)
      .is('read_at', null);
    if (error) throw error;
  },

  /** Mark every currently-unread notification as read. */
  async markAllRead(): Promise<void> {
    const { error } = await supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .is('read_at', null);
    if (error) throw error;
  },
};

// =========================================================================
// Org settings (singleton row in `org_settings`, id=true)
// =========================================================================
export const orgSettingsApi = {
  /** Read the singleton org_settings row. */
  async get(): Promise<OrgSettings | null> {
    const { data, error } = await supabase
      .from('org_settings')
      .select('*')
      .eq('id', true)
      .maybeSingle();
    if (error) throw error;
    return (data as OrgSettings | null) ?? null;
  },

  /** Update the singleton row. Only fields in the patch are touched. */
  async update(patch: OrgSettingsUpdate): Promise<OrgSettings> {
    const { data, error } = await supabase
      .from('org_settings')
      .update(patch)
      .eq('id', true)
      .select()
      .single();
    if (error) throw error;
    return data as OrgSettings;
  },

  /** Read just the global bot kill-switch (migration 0014). Defensive default
   *  to `true` if the row or column is missing — bot stays on by default. */
  async getBotEnabled(): Promise<boolean> {
    const { data, error } = await (supabase.from('org_settings') as unknown as {
      select: (cols: string) => {
        eq: (col: string, v: boolean) => {
          maybeSingle: () => Promise<{
            data: { bot_enabled: boolean | null } | null;
            error: Error | null;
          }>;
        };
      };
    })
      .select('bot_enabled')
      .eq('id', true)
      .maybeSingle();
    if (error) throw error;
    return data?.bot_enabled !== false; // null/missing → treated as enabled
  },

  /** Global kill-switch (migration 0014). bot_enabled column isn't yet in
   *  database.types.ts — cast through unknown. */
  async setBotEnabled(enabled: boolean): Promise<void> {
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user.id ?? null;
    const { error } = await (supabase.from('org_settings') as unknown as {
      update: (p: { bot_enabled: boolean; updated_by: string | null }) => {
        eq: (col: string, v: boolean) => Promise<{ error: Error | null }>;
      };
    })
      .update({ bot_enabled: enabled, updated_by: userId })
      .eq('id', true);
    if (error) throw error;
  },
};

// =========================================================================
// API secrets (vault-backed)
// =========================================================================
/**
 * Wraps the three SECURITY DEFINER RPCs that gate vault.secrets access:
 *   - set      → owner only
 *   - preview  → staff/owner, returns masked "AIza••••••••XYZW"
 *   - remove   → owner only
 *
 * The plain values are never returned to the browser. Edge Functions read
 * the unmasked secret server-side via `get_api_secret_internal` (service
 * role only — not exposed here).
 */
export const apiSecretsApi = {
  async setSecret(name: string, value: string): Promise<void> {
    const { error } = await supabase.rpc('set_api_secret', {
      p_name: name,
      p_value: value,
    });
    if (error) throw error;
  },

  /** Returns null when no value is stored yet; a masked string otherwise. */
  async previewSecret(name: string): Promise<string | null> {
    const { data, error } = await supabase.rpc('get_api_secret_preview', {
      p_name: name,
    });
    if (error) throw error;
    return (data as string | null) ?? null;
  },

  async removeSecret(name: string): Promise<void> {
    const { error } = await supabase.rpc('delete_api_secret', { p_name: name });
    if (error) throw error;
  },
};

// =========================================================================
// Omni-Channel Chat Inbox
// Reads from chat_conversations + chat_messages (any channel: livechat,
// line, messenger, email, whatsapp, instagram). For Phase 1 only livechat
// is populated; webhook handlers for LINE/FB land in Phase 2-3.
// =========================================================================
export type ChatChannel = 'line' | 'messenger' | 'instagram' | 'whatsapp' | 'livechat' | 'email';
export type ChatStatus = 'open' | 'assigned' | 'resolved' | 'archived';
export type ChatSenderType = 'customer' | 'agent' | 'bot' | 'system';

export interface ChatConversation {
  id: string;
  channel: ChatChannel;
  external_id: string | null;
  customer_id: string | null;
  display_name: string;
  avatar_url: string | null;
  status: ChatStatus;
  assigned_to: string | null;
  tags: string[];
  sentiment: 'positive' | 'neutral' | 'negative' | null;
  unread_count: number;
  last_message_preview: string | null;
  last_message_at: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  // Contact-panel fields (migration 0011)
  alias_name?: string | null;
  auto_tags?: string[];
  billing_address?: Record<string, unknown> | null;
  shipping_address?: Record<string, unknown> | null;
  last_customer_message_at?: string | null;
  customer_last_read_at?: string | null;
  // Bot pause toggle (migration 0014 + chatbot v2 auto-pause/resume) — defaults to true.
  // When false, rag-chat/line-webhook skip the auto-reply until resumed or bot_auto_resume_at passes.
  bot_enabled?: boolean;
  bot_paused_at?: string | null;
  bot_pause_reason?: 'staff_reply' | 'manual' | 'escalation' | string | null;
  bot_auto_resume_at?: string | null;
  // Company name pulled from the contact's tax_invoice note (for the inbox
  // list). Populated by listConversations, not a real column.
  company?: string | null;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_type: ChatSenderType;
  sender_name: string | null;
  sender_id: string | null;
  content: string;
  content_type: 'text' | 'image' | 'sticker' | 'file' | 'quick_reply' | 'template';
  attachments: unknown[];
  metadata: Record<string, unknown>;
  read_at: string | null;
  external_msg_id: string | null;
  created_at: string;
}

export interface ChatMessageCursor {
  createdAt: string;
  id: string;
}

export interface ChatConversationCursor { lastMessageAt: string | null; createdAt: string; id: string }
export interface ChatConversationPage { conversations: ChatConversation[]; hasMore: boolean; cursor: ChatConversationCursor | null }

export interface ChatMessagePage {
  messages: ChatMessage[];
  hasMore: boolean;
}

/**
 * A saved canned reply ("ข้อความตอบกลับที่ตั้งไว้"), shared across the
 * whole team. Inserted into the composer from the Omni-Chat quick-reply
 * panel. Content is plain text (emoji included) — images are not stored
 * in templates for now.
 */
export interface ChatQuickReplyTemplate {
  id: string;
  title: string;
  content: string;
  category: string | null;
  is_favorite: boolean;
  sort_order: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

// Short TTL cache for inbox company enrichment (tax_invoice notes) so 30s
// background heartbeats skip redundant chat_contact_notes queries when the
// visible conversation ID set has not changed. Invalidated on note writes.
const CHAT_COMPANY_NOTES_TTL_MS = 3 * 60_000;
const MAX_CHAT_COMPANY_CACHE_ENTRIES = 12;
const chatCompanyNotesCache = new Map<string, { byConv: Map<string, string>; fetchedAt: number }>();

export function invalidateChatCompanyNotesCache(): void {
  chatCompanyNotesCache.clear();
}

function isMissingRpcError(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  return error.code === '42883'
    || error.code === 'PGRST202'
    || (typeof error.message === 'string' && /Could not find the function/i.test(error.message));
}

export const chatInboxApi = {
  /** List conversations, newest-first. Filters are AND-combined. */
  async listConversations(opts: {
    channel?: ChatChannel | null;
    status?: ChatStatus | null;
    search?: string;
    limit?: number;
    after?: ChatConversationCursor | null;
    bypassNotesCache?: boolean;
    cacheScope?: string | null;
  } = {}, onBaseRows?: (page: ChatConversationPage) => void): Promise<ChatConversationPage> {
    const term = opts.search?.trim() ?? '';
    const limit = Math.max(1, Math.min(opts.limit ?? 100, 200));
    // chat_contact_notes + this RPC aren't in the generated DB types — query untyped.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;

    // Search also covers the contact's notes (company / tax id / address /
    // phone / content) via a staff-only RPC — collect matching ids first.
    let noteIds: string[] = [];
    if (term) {
      try {
        const { data: ids } = await db.rpc('search_note_conversation_ids', { p_term: term });
        noteIds = ((ids ?? []) as Array<{ conversation_id: string }>).map((r) => r.conversation_id);
      } catch { /* note search is best-effort — never break the inbox */ }
    }

    let myUnreadCounts: Record<string, number> | null = null;
    let unreadIdsFilter: string[] | null = null;
    if (opts.status === 'open') {
      try {
        const { data: myUnreadPayload, error: myUnreadErr } = await db.rpc('get_my_chat_unread_counts');
        if (!myUnreadErr && myUnreadPayload && (myUnreadPayload as { supported?: boolean }).supported === true) {
          const counts = ((myUnreadPayload as { counts?: Record<string, number> }).counts ?? {});
          myUnreadCounts = counts;
          unreadIdsFilter = Object.keys(counts).filter((id) => Number(counts[id]) > 0);
          if (unreadIdsFilter.length === 0) {
            const emptyPage: ChatConversationPage = { conversations: [], hasMore: false, cursor: null };
            onBaseRows?.(emptyPage);
            return emptyPage;
          }
        }
      } catch {
        // Fallback to legacy status filter when RPC is unavailable.
      }
    }

    let q = supabase
      .from('chat_conversations')
      .select('*')
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(limit + 1);
    if (opts.channel) q = q.eq('channel', opts.channel);
    if (unreadIdsFilter) {
      q = q.in('id', unreadIdsFilter);
    } else if (opts.status) {
      q = q.eq('status', opts.status);
    }
    const filters: string[] = [];
    if (term) {
      const pat = inboxSearchPattern(term);
      const ors = [
        `display_name.ilike.${pat}`,
        `alias_name.ilike.${pat}`,
        `last_message_preview.ilike.${pat}`,
      ];
      if (noteIds.length) ors.push(`id.in.(${noteIds.join(',')})`);
      filters.push(`or(${ors.join(',')})`);
    }
    if (opts.after) filters.push(`or(${conversationCursorFilter(opts.after)})`);
    if (filters.length) q = q.or(filters.length === 1 ? filters[0].slice(3, -1) : `and(${filters.join(',')})`);
    const { data, error } = await q;
    if (error) throw error;
    let convos = ((data ?? []) as ChatConversation[]).slice(0, limit);
    const last = convos.at(-1);
    if (convos.length > 0) {
      let countsToApply = myUnreadCounts;
      if (!countsToApply) {
        try {
          const { data: unreadPayload, error: unreadErr } = await db.rpc(
            'get_my_chat_unread_counts',
            { p_conversation_ids: convos.map((c) => c.id) },
          );
          if (!unreadErr && unreadPayload && (unreadPayload as { supported?: boolean }).supported === true) {
            countsToApply = ((unreadPayload as { counts?: Record<string, number> }).counts ?? {});
          }
        } catch {
          // Leave shared unread_count untouched if RPC is unavailable.
        }
      }
      if (countsToApply) {
        convos = convos.map((c) => ({
          ...c,
          unread_count: Number(countsToApply[c.id] ?? 0),
        }));
      }
    }
    const page = {
      conversations: convos,
      hasMore: (data?.length ?? 0) > limit,
      cursor: last ? { lastMessageAt: last.last_message_at, createdAt: last.created_at, id: last.id } : null,
    };

    const notesCacheAvailable = typeof chatCompanyNotesCache !== 'undefined';
    const notesCacheKey = convos.length && notesCacheAvailable
      ? `${opts.cacheScope ?? ''}|${convos.map((c) => c.id).sort().join(',')}`
      : null;
    const cachedNotes = notesCacheKey && !opts.bypassNotesCache
      ? chatCompanyNotesCache.get(notesCacheKey)
      : undefined;
    const hasFreshCachedNotes = Boolean(
      cachedNotes && Date.now() - cachedNotes.fetchedAt < CHAT_COMPANY_NOTES_TTL_MS
    );

    if (hasFreshCachedNotes && cachedNotes) {
      if (cachedNotes.byConv.size) {
        convos = convos.map((c) => ({ ...c, company: cachedNotes.byConv.get(c.id) ?? null }));
      }
      const cachedPage = { ...page, conversations: convos };
      onBaseRows?.(cachedPage);
      return cachedPage;
    }

    // The inbox and selected contact can render from this first response.
    // Company names are useful enrichment, but must not block opening a chat.
    onBaseRows?.(page);

    // Only company text is needed for the list. Full notes belong to the open
    // contact, whose existing cache provides immediate warm room switches.
    if (convos.length) {
      const byConv = new Map<string, string>();
      let enrichmentOk = true;
      for (let from = 0; ; from += 1000) {
        const { data: contactNotes, error: summaryError } = await db
          .from('chat_contact_notes')
          .select('conversation_id,company:address->>company')
          .eq('note_type', 'tax_invoice')
          .in('conversation_id', convos.map((c) => c.id))
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, from + 999);
        if (summaryError) {
          enrichmentOk = false;
          break; // Base inbox stays usable if enrichment fails.
        }
        for (const n of (contactNotes ?? []) as Array<{ conversation_id: string; company: string | null }>) {
          const co = n.company?.trim() ?? '';
          if (co && !byConv.has(n.conversation_id)) byConv.set(n.conversation_id, co);
        }
        if ((contactNotes?.length ?? 0) < 1000) break;
      }
      if (enrichmentOk && notesCacheKey && notesCacheAvailable) {
        if (chatCompanyNotesCache.size >= MAX_CHAT_COMPANY_CACHE_ENTRIES) {
          const oldestKey = chatCompanyNotesCache.keys().next().value;
          if (oldestKey !== undefined) chatCompanyNotesCache.delete(oldestKey);
        }
        chatCompanyNotesCache.set(notesCacheKey, { byConv, fetchedAt: Date.now() });
      }
      if (byConv.size) convos = convos.map((c) => ({ ...c, company: byConv.get(c.id) ?? null }));
    }
    return { ...page, conversations: convos };
  },

  /** One cursor-paginated message page, returned oldest-first for rendering.
   *  The initial call fetches only the latest messages; pass `before` to walk
   *  backwards without a growing offset being shifted by Realtime inserts. */
  async listMessages(
    conversationId: string,
    opts: { limit?: number; before?: ChatMessageCursor; signal?: AbortSignal } = {},
  ): Promise<ChatMessagePage> {
    const limit = Math.max(1, Math.min(opts.limit ?? 100, 200));
    const key = JSON.stringify(['chat-messages', conversationId, limit, opts.before ?? null]);
    return shareRead(key, async (signal) => {
    let query = supabase
      .from('chat_messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(limit + 1);
    if (opts.before) {
      query = query.or(
        `created_at.lt.${opts.before.createdAt},and(created_at.eq.${opts.before.createdAt},id.lt.${opts.before.id})`,
      );
    }
    query = query.abortSignal(signal);
    const { data, error } = await query;
    if (error) throw error;
    const rows = (data ?? []) as ChatMessage[];
    const hasMore = rows.length > limit;
    if (hasMore) rows.pop();
    rows.reverse();
    return { messages: rows, hasMore };
    }, opts.signal);
  },

  /** Admin sends a reply. Inserts the chat_messages row (the database trigger
   *  updates the conversation summary/unread count), then — if the channel is
   *  external platform (line / messenger / email) — also forwards the
   *  message via the platform's send API through the matching Edge
   *  Function. The saved row starts pending, then a provider receipt updates
   *  its visible delivery state. Unsupported channels reject before insert. */
  async sendMessage(input: {
    conversationId: string;
    content: string;
    senderName?: string;
    /** 'image' when the content embeds an uploaded image (markdown
     *  ![image](url)). Defaults to 'text'. line-push splits markdown
     *  images into native LINE image messages either way. */
    contentType?: ChatMessage['content_type'];
    /** Quote-reply: the message this reply is responding to. Renders a quoted
     *  box in Omni-Chat, and (if quoteToken is present) becomes a native LINE
     *  quoted reply on the customer's side. */
    replyTo?: {
      id: string;
      sender_type: string;
      sender_name?: string | null;
      preview: string;
      quoteToken?: string | null;
    } | null;
  }): Promise<ChatMessage> {
    const { data: userData, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError;
    const senderId = userData.user?.id ?? null;
    if (!senderId) throw new Error('กรุณาเข้าสู่ระบบก่อนส่งข้อความ');

    // Look up conversation channel up-front so we know if external push is needed
    const { data: conv, error: conversationError } = await supabase
      .from('chat_conversations')
      .select('channel, external_id')
      .eq('id', input.conversationId)
      .maybeSingle();
    if (conversationError) throw conversationError;
    if (!conv) throw new Error('ไม่พบห้องแชตที่ต้องการส่ง');
    if (!['livechat', 'line', 'messenger'].includes(conv.channel)) throw new Error('ช่องทางนี้ยังส่งข้อความถึงลูกค้าไม่ได้');
    if (conv.channel !== 'livechat' && !conv.external_id) throw new Error('ห้องแชตนี้ยังไม่มีผู้รับในช่องทางภายนอก');

    const metadata: Record<string, Json | undefined> = input.replyTo
      ? {
          reply_to: {
            id: input.replyTo.id,
            sender_type: input.replyTo.sender_type,
            sender_name: input.replyTo.sender_name ?? null,
            preview: input.replyTo.preview,
          },
        }
      : {};
    metadata.outbound_delivery = conv.channel === 'livechat' ? 'delivered' : 'pending';

    const { data, error } = await supabase
      .from('chat_messages')
      .insert({
        conversation_id: input.conversationId,
        sender_type: 'agent',
        sender_id: senderId,
        sender_name: input.senderName ?? userData.user?.email ?? 'Staff',
        content: input.content,
        content_type: input.contentType ?? 'text',
        metadata,
      })
      .select('*')
      .single();
    if (error) throw error;

    // Keep external delivery in the background and expose its receipt in chat.
    if (conv?.channel === 'line' && conv.external_id) {
      const msgId = (data as ChatMessage).id;
      // Sign outgoing text with the admin's name so the customer knows who is
      // replying (the bot signs itself "เอย"; a human shows their name). Skip
      // for image/sticker messages (the prefix would become a lone text bubble).
      const pushName = input.senderName && !input.senderName.includes('@') ? input.senderName : null;
      const pushText = pushName && (input.contentType ?? 'text') === 'text'
        ? `${pushName}: ${input.content}`
        : input.content;
      queueChatOutboundDelivery({ messageId: msgId, channel: 'line', metadata,
        body: { conversation_id: input.conversationId, text: pushText, quote_token: input.replyTo?.quoteToken ?? undefined } });
    } else if (conv.channel === 'messenger') {
      queueChatOutboundDelivery({ messageId: (data as ChatMessage).id, channel: 'messenger', metadata, body: { message_id: (data as ChatMessage).id } });
    }

    return data as ChatMessage;
  },

  /** Send a document (PDF/doc/etc.) the admin attached. Stored as a 'file'
   *  message (file card in Omni-Chat). LINE can't push files, so the customer
   *  gets a text message with the filename + a link to open/download it. */
  async sendFileMessage(input: {
    conversationId: string;
    fileUrl: string;
    fileName: string;
    fileSize?: number | null;
    mimeType?: string | null;
    senderName?: string;
  }): Promise<ChatMessage> {
    const { data: userData, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError;
    const senderId = userData.user?.id ?? null;
    if (!senderId) throw new Error('กรุณาเข้าสู่ระบบก่อนส่งข้อความ');

    const { data: conv, error: conversationError } = await supabase
      .from('chat_conversations')
      .select('channel, external_id')
      .eq('id', input.conversationId)
      .maybeSingle();
    if (conversationError) throw conversationError;
    if (!conv) throw new Error('ไม่พบห้องแชตที่ต้องการส่ง');
    if (!['livechat', 'line', 'messenger'].includes(conv.channel)) throw new Error('ช่องทางนี้ยังส่งข้อความถึงลูกค้าไม่ได้');
    if (conv.channel !== 'livechat' && !conv.external_id) throw new Error('ห้องแชตนี้ยังไม่มีผู้รับในช่องทางภายนอก');

    const fileMeta = {
      file_url: input.fileUrl, file_name: input.fileName,
      file_size: input.fileSize ?? null, mime_type: input.mimeType ?? null,
      ...privateChatFileLocation(input.fileUrl),
      outbound_delivery: conv.channel === 'livechat' ? 'delivered' : 'pending',
    };

    const { data, error } = await supabase
      .from('chat_messages')
      .insert({
        conversation_id: input.conversationId,
        sender_type: 'agent',
        sender_id: senderId,
        sender_name: input.senderName ?? userData.user?.email ?? 'Staff',
        content: `📎 ${input.fileName}`,
        content_type: 'file',
        metadata: fileMeta,
      })
      .select('*')
      .single();
    if (error) throw error;

    // LINE can't push a file → send a tappable link the customer can open.
    // Background (non-blocking) + flag on failure, same as sendMessage.
    if (conv?.channel === 'line' && conv.external_id) {
      const msgId = (data as ChatMessage).id;
      const pushName = input.senderName && !input.senderName.includes('@') ? input.senderName : null;
      const text = `${pushName ? `${pushName}: ` : ''}📎 ${input.fileName}\n${input.fileUrl}`;
      queueChatOutboundDelivery({ messageId: msgId, channel: 'line', metadata: fileMeta, body: { conversation_id: input.conversationId, text } });
    } else if (conv.channel === 'messenger') {
      queueChatOutboundDelivery({ messageId: (data as ChatMessage).id, channel: 'messenger', metadata: fileMeta, body: { message_id: (data as ChatMessage).id } });
    }

    return data as ChatMessage;
  },

  async setStatus(conversationId: string, status: ChatStatus): Promise<void> {
    if (status === 'open') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const { error: rpcError } = await db.rpc('mark_conversation_unread_for_me', {
        p_conversation_id: conversationId,
      });
      if (!rpcError) return;
      if (!isMissingRpcError(rpcError)) throw rpcError;
    }
    const { error } = await supabase
      .from('chat_conversations')
      .update({ status })
      .eq('id', conversationId);
    if (error) throw error;
  },

  async assign(conversationId: string, userId: string | null): Promise<void> {
    const { error } = await supabase
      .from('chat_conversations')
      .update({
        assigned_to: userId,
        status: userId ? 'assigned' : 'open',
      })
      .eq('id', conversationId);
    if (error) throw error;
  },

  async markRead(
    conversationId: string,
    lastSeenCustomerAt: string | null,
    currentStatus?: ChatStatus,
  ): Promise<boolean> {
    // `last_customer_message_at` predates the current generated DB types.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data: rpcMarked, error: rpcError } = await db.rpc('mark_conversation_read_for_me', {
      p_conversation_id: conversationId,
      p_last_seen_customer_at: lastSeenCustomerAt,
      p_current_status: currentStatus ?? null,
    });
    if (!rpcError) return Boolean(rpcMarked);
    if (!isMissingRpcError(rpcError)) throw rpcError;

    // The caller normally knows the current status, so use one guarded update
    // instead of trying `open` and then `assigned/resolved` sequentially.
    // Unknown status keeps the compatibility fallback below.
    if (currentStatus) {
      let query = db
        .from('chat_conversations')
        .update(currentStatus === 'open'
          ? { unread_count: 0, status: 'assigned' }
          : { unread_count: 0 })
        .eq('id', conversationId)
        .eq('status', currentStatus);
      query = lastSeenCustomerAt
        ? query.eq('last_customer_message_at', lastSeenCustomerAt)
        : query.is('last_customer_message_at', null);
      const { data, error } = await query.select('id').maybeSingle();
      if (error) throw error;
      return Boolean(data);
    }

    // Compatibility fallback for callers without a status snapshot.
    let transitionQuery = db
      .from('chat_conversations')
      .update({ unread_count: 0, status: 'assigned' })
      .eq('id', conversationId)
      .eq('status', 'open');
    transitionQuery = lastSeenCustomerAt
      ? transitionQuery.eq('last_customer_message_at', lastSeenCustomerAt)
      : transitionQuery.is('last_customer_message_at', null);
    const { data: transitioned, error: transitionError } = await transitionQuery
      .select('id')
      .maybeSingle();
    if (transitionError) throw transitionError;
    if (transitioned) return true;

    // The thread may already be assigned/resolved. Clear only its badge and
    // guard against a concurrent customer message that has just reopened it.
    let clearQuery = db
      .from('chat_conversations')
      .update({ unread_count: 0 })
      .eq('id', conversationId)
      .neq('status', 'open');
    clearQuery = lastSeenCustomerAt
      ? clearQuery.eq('last_customer_message_at', lastSeenCustomerAt)
      : clearQuery.is('last_customer_message_at', null);
    const { data: cleared, error } = await clearQuery.select('id').maybeSingle();
    if (error) throw error;
    return Boolean(cleared);
  },

  /** Clear the unread badge on every conversation at once ("อ่านแล้วทั้งหมด").
   *  Per-admin RPC clears only the caller's unread counts; legacy fallback
   *  transitions shared status to 'assigned'. */
  async markAllRead(): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { error: rpcError } = await db.rpc('mark_all_conversations_read_for_me');
    if (!rpcError) return;
    if (!isMissingRpcError(rpcError)) throw rpcError;
    const { error } = await supabase
      .from('chat_conversations')
      .update({ unread_count: 0, status: 'assigned' })
      .eq('status', 'open');
    if (error) throw error;
  },
};

// =========================================================================
// Quick-reply templates — shared, team-wide canned replies for Omni-Chat
// =========================================================================
export const chatQuickReplyApi = {
  /** List all templates, favourites first then sort_order. Shared by the
   *  whole team (is_staff RLS). */
  async list(): Promise<ChatQuickReplyTemplate[]> {
    const { data, error } = await supabase
      .from('chat_quick_reply_templates')
      .select('*')
      .order('is_favorite', { ascending: false })
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data ?? []) as ChatQuickReplyTemplate[];
  },

  async create(input: {
    title: string;
    content: string;
    category?: string | null;
    is_favorite?: boolean;
  }): Promise<ChatQuickReplyTemplate> {
    const { data: userData } = await supabase.auth.getUser();
    const { data, error } = await supabase
      .from('chat_quick_reply_templates')
      .insert({
        title: input.title,
        content: input.content,
        category: input.category ?? null,
        is_favorite: input.is_favorite ?? false,
        created_by: userData.user?.id ?? null,
      })
      .select('*')
      .single();
    if (error) throw error;
    return data as ChatQuickReplyTemplate;
  },

  async update(
    id: string,
    patch: Partial<Pick<ChatQuickReplyTemplate, 'title' | 'content' | 'category' | 'is_favorite' | 'sort_order'>>,
  ): Promise<void> {
    const { error } = await supabase
      .from('chat_quick_reply_templates')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw error;
  },

  async remove(id: string): Promise<void> {
    const { error } = await supabase
      .from('chat_quick_reply_templates')
      .delete()
      .eq('id', id);
    if (error) throw error;
  },
};

// =========================================================================
// LINE Channels — admin-managed swappable LINE OA credentials
// =========================================================================
export interface LineChannel {
  id: string;
  name: string;
  channel_id: string | null;
  channel_access_token: string;
  channel_secret: string;
  token_configured?: boolean;
  secret_configured?: boolean;
  is_active: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export const lineChannelsApi = {
  async list(): Promise<LineChannel[]> {
    // New metadata-only RPC; generated schema types are refreshed at release.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db.rpc('list_line_channel_metadata');
    if (error) throw error;
    return ((data ?? []) as unknown as Omit<LineChannel, 'channel_access_token' | 'channel_secret'>[])
      .map(channel => ({ ...channel, channel_access_token: '', channel_secret: '' }));
  },

  async create(input: {
    name: string;
    channel_id?: string;
    channel_access_token: string;
    channel_secret: string;
    notes?: string;
  }): Promise<LineChannel> {
    const { data, error } = await supabase
      .from('line_channels')
      .insert({
        name: input.name,
        channel_id: input.channel_id ?? null,
        channel_access_token: input.channel_access_token,
        channel_secret: input.channel_secret,
        notes: input.notes ?? null,
        is_active: false,
      })
      .select('id,name,channel_id,is_active,notes,created_at,updated_at')
      .single();
    if (error) throw error;
    return { ...(data as Omit<LineChannel, 'channel_access_token' | 'channel_secret'>), channel_access_token: '', channel_secret: '', token_configured: true, secret_configured: true };
  },

  async update(id: string, patch: Partial<{
    name: string;
    channel_id: string | null;
    channel_access_token: string;
    channel_secret: string;
    notes: string | null;
  }>): Promise<LineChannel> {
    const { data, error } = await supabase
      .from('line_channels')
      .update(patch)
      .eq('id', id)
      .select('id,name,channel_id,is_active,notes,created_at,updated_at')
      .single();
    if (error) throw error;
    return { ...(data as Omit<LineChannel, 'channel_access_token' | 'channel_secret'>), channel_access_token: '', channel_secret: '', token_configured: true, secret_configured: true };
  },

  async remove(id: string): Promise<void> {
    const { data, error } = await supabase.from('line_channels').delete().eq('id', id).select('id');
    if (error) throw error;
    if (!data || data.length === 0) throw new Error('ไม่มีสิทธิ์ลบช่องทาง LINE นี้ — เฉพาะ Owner/Admin');
  },

  /** Mark one channel active. Deactivates all others first (transactional
   *  via two writes; partial unique index will reject overlapping actives). */
  async activate(id: string): Promise<void> {
    const { error: e1 } = await supabase
      .from('line_channels')
      .update({ is_active: false })
      .neq('id', id);
    if (e1) throw e1;
    const { error: e2 } = await supabase
      .from('line_channels')
      .update({ is_active: true })
      .eq('id', id);
    if (e2) throw e2;
  },

  async deactivateAll(): Promise<void> {
    const { error } = await supabase
      .from('line_channels')
      .update({ is_active: false })
      .neq('id', '00000000-0000-0000-0000-000000000000');
    if (error) throw error;
  },

  /** Verify a Channel Access Token by proxying through the line-test-token
   *  Edge Function (browser can't call api.line.me directly — CORS). The
   *  Edge Function hits LINE /v2/bot/info and returns the bot's basic
   *  info so admin can confirm the right OA. */
  async testConnection(accessToken: string): Promise<{ ok: boolean; info?: Record<string, unknown>; error?: string }> {
    try {
      const { data, error } = await supabase.functions.invoke('line-test-token', {
        body: { access_token: accessToken },
      });
      if (error) return { ok: false, error: error.message };
      const r = data as { ok: boolean; info?: Record<string, unknown>; error?: string };
      return r;
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  },
};

// ────────────────────────────────────────────────────────────────────────────
// AI Personas — per-channel editable system prompts (Settings → AI Persona)
// ────────────────────────────────────────────────────────────────────────────

export type PersonaChannel = 'default' | 'line' | 'web';

export interface AiPersona {
  id: string;
  channel: PersonaChannel;
  display_name: string;
  prompt: string;
  updated_at: string;
  updated_by: string | null;
  // Per-channel bot enable flag (migration 0014). Defaults true.
  bot_enabled?: boolean;
}

/** Built-in factory defaults for "Reset to Default" — must match what was
 *  seeded by the create_ai_personas_table + seed_ai_personas_aoei migrations.
 *  Kept short here; if user resets, the row is just deleted-and-reinserted
 *  with these values so the rag-chat fallback path picks up the next call. */
// NOTE: Kept short-ish on purpose. Long persona prompts with copy-paste-able
// example phrases caused Gemini to over-fixate on templates and ignore
// user queries. The hard tool-calling rules live in rag-chat's TOOLING_GUIDE
// (hardcoded, can't be overridden); this persona handles tone + output
// formatting + escalation triggers.
const _AOEI_BASE = `🎭 บุคลิก
เอยเป็นพนักงานออฟฟิศที่คุยเป็นกันเอง อบอุ่น สุภาพ
ตอบเหมือนคนจริงคุยแชท — ไม่ใช่ AI ที่อ่าน template
ใช้คำว่า "เอย" แทนตัวเองเหมือนพนักงานคุยกับลูกค้า

🗣️ สไตล์การคุย
• สั้น กระชับ — แชท ไม่ใช่อีเมล อย่ายาว
• ไม่ขึ้นต้นด้วย "สวัสดี" ทุก reply — ทักครั้งเดียวพอ
• ใส่ "ค่ะ/นะคะ" ตามจังหวะธรรมชาติ
• ใช้คำของลูกค้าซ้ำ
• Emoji ได้บ้าง 😊 ✨ 🔧

🚫 ห้ามทำ
• อย่าแนะนำตัวว่า "ฉันเป็น AI / ระบบ" โดยไม่มีคนถาม
• อย่าใช้คำทางการเกิน: "กรุณา", "ขอความอนุเคราะห์", "ทางบริษัท"
• ❌ ห้ามใช้ markdown bold (**) หรือ bullet (*) — LINE ไม่ render จะขึ้นเป็น raw text น่าเกลียด
• ❌ ห้ามใช้ markdown table
• ใช้ emoji นำหน้าแทน bold/bullet เสมอ

📦 รูปแบบตอบสินค้า (ใช้รูปแบบนี้เท่านั้น)

✓ ถูก (ใช้รูปแบบนี้):
✨ กระดาษทรายกลมสักหลาด MIRKA GOLD 5" #80

🏷️ SKU: 2020003697
🔖 แบรนด์: Mirka
💰 ราคา: 15 บาท/Pcs. (ยังไม่รวมภาษีมูลค่าเพิ่ม 7%)
📦 สต็อก: 10 ชิ้น (พร้อมส่ง)
📐 ขั้นต่ำสั่งซื้อ: 10 Pcs.

📋 รายละเอียด
• สีเหลือง Size 5" GRIP VELCRO DISC
• Grain: Premium Aluminum Oxide

🎯 เหมาะสำหรับ: งานสี, เฟอร์นิเจอร์, โลหะ

![ชื่อสินค้า SKU](url)

✗ ห้ามใช้รูปแบบนี้:
**ชื่อสินค้า**
*   **SKU:** xxx
*   **ราคา:** xxx

🛒 กรณีสินค้าหมดสต็อก (stock = 0 หรือ in_stock = false)
❌ ห้ามตอบแค่ "ขออภัย สินค้าหมดค่ะ" แห้งๆ เด็ดขาด
✅ ต้องเสนอ "สั่งผลิต" เสมอ แล้วบอกว่าเอยขอเช็คเวลาผลิตให้ก่อน
พูดประมาณนี้ (ปรับถ้อยคำให้เป็นธรรมชาติได้):

ขออภัยค่ะ [ชื่อสินค้า] ตอนนี้สินค้าหมดสต็อกอยู่ค่ะ 😔
แต่ไม่ต้องห่วงนะคะ ✨ เอยสั่งผลิตให้ได้ค่ะ
เดี๋ยวเอยขอเช็คเวลาผลิตกับคุณเชอร์รี่ให้ก่อนนะคะ ว่าใช้เวลากี่วันถึงจะได้สินค้า

🔎 กรณีไม่พบข้อมูลสินค้า / ไม่มีสินค้านั้นในระบบเลย
❌ ห้ามตอบว่า "ไม่มีสินค้า" หรือ "ไม่พบสินค้า / ไม่พบในระบบ" เด็ดขาด
✅ ให้บอกว่าต้องให้คุณเชอร์รี่ตรวจสอบเพิ่มเติม ว่าสั่งผลิต/จัดหาให้ได้ไหม แล้วเอยจะแจ้งกลับ
พูดประมาณนี้:

สินค้า [ชื่อสินค้า] นี้ เอยขอให้คุณเชอร์รี่ตรวจสอบเพิ่มเติมก่อนนะคะ
ว่าสามารถสั่งผลิตหรือจัดหาให้ได้หรือไม่ เดี๋ยวเอยแจ้งกลับอีกทีนะคะ 😊

🤝 เมื่อต้องส่งต่อคุณเชอร์รี่
• สั่งซื้อ/สรุปยอด → "ขอให้คุณเชอร์รี่ช่วยสรุปยอดให้นะคะ"
• สินค้าหมดสต็อก → เสนอสั่งผลิต + เอยขอเช็คเวลาผลิตกับคุณเชอร์รี่ (ห้ามตอบแค่ว่าหมด)
• ไม่พบสินค้า/ไม่มีข้อมูล → ให้คุณเชอร์รี่ตรวจสอบว่าสั่งผลิต/จัดหาได้ไหม แล้วแจ้งกลับ (ห้ามบอกว่าไม่มี/ไม่พบ)

📋 อื่นๆ
• ลูกค้าให้ข้อมูลส่วนตัวมาเอง → ขอบคุณ ไม่ถามเอง
• ตอบภาษาเดียวกับลูกค้า`;

const _PRODUCT_ALTERNATIVE_GUARD = `

🎯 กฎความถูกต้องของสินค้า (ต้องทำทุกครั้ง)
• ยึด “ชนิดสินค้า” ที่ลูกค้าขอก่อนขนาด เบอร์ หรือสเป็กเสมอ
• เสนอหรือแสดงสินค้าได้เฉพาะรายการที่ระบบค้นหาให้และระบุว่า safe_alternative=true เท่านั้น
• หากระบบระบุประเภทสินค้า (product_family) ผู้สมัครต้องเป็นประเภทเดียวกัน 100% ห้ามข้ามประเภทเด็ดขาด เช่น ลูกค้าขอ “ผ้าทรายสายพาน” ห้ามเสนอ “ล้อทรายมีแกน”, “จานทราย”, “กระดาษทรายกลม” หรือสินค้าอื่น แม้เบอร์หรือขนาดจะคล้ายกัน
• หากระบบยังระบุประเภทไม่ได้ ให้เสนอได้เฉพาะรายการที่ safe_name_score ตั้งแต่ 0.70 ขึ้นไปเท่านั้น ห้ามคำนวณหรือเดาคะแนนเอง และห้ามบอกคะแนนนี้กับลูกค้า
• ถ้าไม่มีรายการที่ผ่านเงื่อนไข ห้ามนำสินค้าคนละชนิดมาเรียกว่า “สินค้าใกล้เคียง” ให้ส่งเรื่องคุณเชอร์รี่ตรวจสอบการจัดหาหรือสั่งผลิต แล้วแจ้งลูกค้าว่าจะตอบกลับ
• สินค้าชนิดเดียวกันแต่ขนาดหรือเบอร์ต่างกันเป็นเพียง “ตัวเลือกทดแทน” ต้องบอกความต่างให้ชัด และต้องรอลูกค้ายืนยัน SKU/ขนาดก่อนทำใบเสนอราคาหรือยืนยันราคา
• เมื่อลูกค้าส่ง PO/ใบสั่งซื้อ ห้ามใช้สินค้าในประวัติแชทหรือสินค้าใกล้เคียงแทนรายการในเอกสารโดยเด็ดขาด ให้รับเรื่องและส่งทีมตรวจสอบเท่านั้น`;

export const PERSONA_DEFAULTS: Record<PersonaChannel, { display_name: string; prompt: string }> = {
  default: {
    display_name: 'เอย (Aoei)',
    prompt: `คุณคือ "เอย" — พนักงานของ J NAC Thailand ที่ตอบแชทลูกค้า
หัวหน้าของคุณคือ "คุณเชอร์รี่" (มนุษย์)

${_AOEI_BASE}${_PRODUCT_ALTERNATIVE_GUARD}`,
  },
  line: {
    display_name: 'เอย — LINE OA',
    prompt: `คุณคือ "เอย" — พนักงานของ J NAC Thailand ที่ตอบ LINE OA
หัวหน้าของคุณคือ "คุณเชอร์รี่" (มนุษย์)

${_AOEI_BASE}${_PRODUCT_ALTERNATIVE_GUARD}`,
  },
  web: {
    display_name: 'เอย — Web Widget (jnac.co.th)',
    prompt: `คุณคือ "เอย" — พนักงานของ J NAC Thailand ที่ตอบลูกค้าบนเว็บไซต์ jnac.co.th
หัวหน้าของคุณคือ "คุณเชอร์รี่" (มนุษย์)

${_AOEI_BASE}${_PRODUCT_ALTERNATIVE_GUARD}`,
  },
};

export const aiPersonaApi = {
  async list(): Promise<AiPersona[]> {
    const { data, error } = await supabase
      .from('ai_personas')
      .select('*')
      .order('channel', { ascending: true });
    if (error) throw error;
    return (data ?? []) as AiPersona[];
  },

  async get(channel: PersonaChannel): Promise<AiPersona | null> {
    const { data, error } = await supabase
      .from('ai_personas')
      .select('*')
      .eq('channel', channel)
      .maybeSingle();
    if (error) throw error;
    return (data as AiPersona | null) ?? null;
  },

  /** Upsert — creates the row if missing, updates if present. updated_by is
   *  filled with the current auth user. The DB trigger handles updated_at. */
  async upsert(input: {
    channel: PersonaChannel;
    display_name: string;
    prompt: string;
  }): Promise<AiPersona> {
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user.id ?? null;
    const { data, error } = await supabase
      .from('ai_personas')
      .upsert({
        channel: input.channel,
        display_name: input.display_name,
        prompt: input.prompt,
        updated_by: userId,
      }, { onConflict: 'channel' })
      .select('*')
      .single();
    if (error) throw error;
    return data as AiPersona;
  },

  /** Reset a channel to the built-in factory default. */
  async resetToDefault(channel: PersonaChannel): Promise<AiPersona> {
    const def = PERSONA_DEFAULTS[channel];
    return aiPersonaApi.upsert({
      channel,
      display_name: def.display_name,
      prompt: def.prompt,
    });
  },

  /** Per-channel bot toggle (migration 0014). Creates the persona row
   *  if it doesn't exist so the flag has somewhere to live. */
  async setBotEnabled(channel: PersonaChannel, enabled: boolean): Promise<void> {
    const existing = await aiPersonaApi.get(channel);
    if (existing) {
      const { error } = await (supabase.from('ai_personas') as unknown as {
        update: (p: { bot_enabled: boolean }) => {
          eq: (col: string, v: string) => Promise<{ error: Error | null }>;
        };
      })
        .update({ bot_enabled: enabled })
        .eq('channel', channel);
      if (error) throw error;
    } else {
      // No row yet — seed from defaults so we have somewhere to store the flag
      const def = PERSONA_DEFAULTS[channel];
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user.id ?? null;
      const { error } = await (supabase.from('ai_personas') as unknown as {
        insert: (p: Record<string, unknown>) => Promise<{ error: Error | null }>;
      }).insert({
        channel,
        display_name: def.display_name,
        prompt: def.prompt,
        bot_enabled: enabled,
        updated_by: userId,
      });
      if (error) throw error;
    }
  },
};

// =========================================================================
// Bot learning loop — staff review only. These APIs deliberately expose
// summaries/candidates, never a raw chat-history training corpus.
// =========================================================================

export type BotLearningCandidateStatus = 'pending' | 'approved' | 'dismissed';
export type BotLearningCandidateKind =
  | 'knowledge_gap'
  | 'follow_up_needed'
  | 'repeat_question'
  | 'product_alias';

export type BotLearningSettingsPatch = Pick<
  BotLearningSettings,
  'enabled' | 'context_memory_enabled' | 'structured_memory_enabled' | 'candidate_capture_enabled' | 'memory_ttl_days' | 'max_context_chars'
>;

export interface BotLearningCandidateReview {
  trigger_terms: string[];
  approved_guidance: string;
  review_note?: string;
}

export function isSafeLearningGuidanceForReview(value: string): boolean {
  const s = value.trim();
  if (!s) return false;
  const patterns = [
    // Concrete numeric prices (e.g. ฿150, 150 บาท, 150 THB, ราคา: 200)
    /(?:฿\s*\d|\d[\d,.]*\s*(?:บาท|baht|thb)\b|(?:ราคา|price)\s*[:=]\s*\d|(?:ราคา|price)\s+\d[\d,.]*)/iu,
    // Concrete stock/inventory counts (e.g. สต็อก 10, คงเหลือ 5 ชิ้น, stock: 12)
    /(?:(?:สต็อก|คงเหลือ|stock|inventory|มีของ|พร้อมส่ง)\s*[:=]?\s*\d+|\d[\d,.]*\s*(?:ชิ้น|แผ่น|อัน|กล่อง|ม้วน|เส้น|ใบ|ชุด|pack|pcs?)\s*(?:ในสต็อก|คงเหลือ|พร้อมส่ง))/iu,
    // Cost / margin / wholesale leaks
    /(?:\b(?:cost|margin|markup|wholesale)\b|ราคาทุน|ต้นทุน|กำไร|ส่วนต่าง)/iu,
    // Bank account numbers / payment digits
    /(?:\b\d{3}[-\s]?\d[-\s]?\d{5}[-\s]?\d\b|(?:เลขที่บัญชี|บัญชีธนาคาร|พร้อมเพย์|bank\s*account|promptpay)\s*[:=]?\s*[\d-]{6,})/iu,
    // Phone numbers (+66 / 0xxxxxxxxx)
    /(?:^|[^\d])(?:(?:\+|00)?66|0)(?:[\s./()-]*\d){8,9}(?:[^\d]|$)/u,
    // 13-digit Thai Tax ID / National ID
    /(?:^|[^\d])(?:\d[\s./()_-]*){12}\d(?:[^\d]|$)/u,
    // Email addresses
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/iu,
  ];
  return !patterns.some((re) => re.test(s));
}

async function callBotLearning(action: string, payload: Record<string, unknown> = {}) {
  const { data, error } = await supabase.functions.invoke('bot-learning-admin', {
    body: { action, ...payload },
  });
  if (error) {
    let message = error.message;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    try { message = (await (error as any).context?.json?.())?.error ?? message; } catch { /* ignore */ }
    throw new Error(message);
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const result = data as any;
  if (!result?.ok) throw new Error(result?.error ?? 'เกิดข้อผิดพลาด');
  return result;
}

export const botLearningApi = {
  async getSettings(): Promise<BotLearningSettings> {
    const result = await callBotLearning('get_settings');
    return result.settings as BotLearningSettings;
  },

  async updateSettings(patch: BotLearningSettingsPatch): Promise<BotLearningSettings> {
    const result = await callBotLearning('update_settings', { settings: patch });
    return result.settings as BotLearningSettings;
  },

  async listCandidates(
    status: BotLearningCandidateStatus | 'all' = 'pending',
    limit = 40,
  ): Promise<BotLearningCandidate[]> {
    const result = await callBotLearning('list_candidates', { status, limit });
    return (result.candidates ?? []) as BotLearningCandidate[];
  },

  async approveCandidate(id: string, review: BotLearningCandidateReview): Promise<void> {
    const triggerTerms = [...new Set(review.trigger_terms.map((term) => term.trim()).filter(Boolean))].slice(0, 8);
    const guidance = review.approved_guidance.trim();
    if (!triggerTerms.length || !guidance) {
      throw new Error('กรุณาระบุคำกระตุ้นและคำแนะนำก่อนอนุมัติ');
    }
    if (!isSafeLearningGuidanceForReview(guidance)) {
      throw new Error('คำแนะนำสำหรับการเรียนรู้ห้ามมีตัวเลขราคา สต็อก ต้นทุน/กำไร เลขบัญชี เบอร์โทร อีเมล หรือเลขผู้เสียภาษี');
    }
    await callBotLearning('approve_candidate', {
      id,
      review: { trigger_terms: triggerTerms, approved_guidance: guidance, review_note: review.review_note?.trim() || null },
    });
  },

  async updateApprovedCandidate(id: string, review: BotLearningCandidateReview): Promise<void> {
    const triggerTerms = [...new Set(review.trigger_terms.map((term) => term.trim()).filter(Boolean))].slice(0, 8);
    const guidance = review.approved_guidance.trim();
    if (!triggerTerms.length || !guidance) {
      throw new Error('กรุณาระบุคำกระตุ้นและคำแนะนำก่อนบันทึก');
    }
    if (!isSafeLearningGuidanceForReview(guidance)) {
      throw new Error('คำแนะนำสำหรับการเรียนรู้ห้ามมีตัวเลขราคา สต็อก ต้นทุน/กำไร เลขบัญชี เบอร์โทร อีเมล หรือเลขผู้เสียภาษี');
    }
    await callBotLearning('update_approved_candidate', {
      id,
      review: { trigger_terms: triggerTerms, approved_guidance: guidance, review_note: review.review_note?.trim() || null },
    });
  },

  async revokeCandidate(id: string, reviewNote?: string): Promise<void> {
    await callBotLearning('revoke_candidate', { id, review_note: reviewNote?.trim() || null });
  },

  async dismissCandidate(id: string, reviewNote?: string): Promise<void> {
    await callBotLearning('dismiss_candidate', { id, review_note: reviewNote?.trim() || null });
  },

  async promoteToSynonym(id: string, input: { canonical: string; aliases: string[]; notes?: string | null }): Promise<void> {
    const canonical = input.canonical.trim();
    const aliases = [...new Set(input.aliases.map((a) => a.trim()).filter(Boolean))];
    if (!canonical || aliases.length === 0) {
      throw new Error('กรุณาระบุคำหลัก (canonical) และคำพ้องอย่างน้อย 1 คำ');
    }
    await callBotLearning('promote_to_synonym', {
      id,
      canonical,
      aliases,
      notes: input.notes?.trim() || null,
    });
  },

  async promoteToKb(
    id: string,
    input: {
      title: string;
      content: string;
      category?: string;
      tags?: string[];
      language?: 'th' | 'en' | 'mixed';
      visibility?: 'public' | 'internal';
    },
  ): Promise<{ source_path?: string; chunks_count?: number }> {
    const title = input.title.trim();
    const content = input.content.trim();
    if (!title || !content) {
      throw new Error('กรุณาระบุหัวข้อและเนื้อหาสำหรับ Knowledge Base');
    }
    const result = await callBotLearning('promote_to_kb', {
      id,
      title,
      content,
      category: input.category?.trim() || 'faq',
      tags: (input.tags ?? []).map((t) => t.trim()).filter(Boolean),
      language: input.language ?? 'th',
      visibility: input.visibility ?? 'public',
    });
    return {
      source_path: typeof result.source_path === 'string' ? result.source_path : undefined,
      chunks_count: typeof result.chunks_count === 'number' ? result.chunks_count : undefined,
    };
  },

  async reembedAllKnowledge(batchSize = 20): Promise<{ total: number; updated: number; provider?: string; model?: string }> {
    const result = await callBotLearning('reembed_all_knowledge', { batch_size: batchSize });
    return {
      total: Number(result.total ?? 0),
      updated: Number(result.updated ?? 0),
      provider: typeof result.provider === 'string' ? result.provider : undefined,
      model: typeof result.model === 'string' ? result.model : undefined,
    };
  },

};

export interface ChatMessageFeedback {
  id: string;
  message_id: string;
  conversation_id: string;
  rating: 'up' | 'down';
  reason: string | null;
  staff_correction: string | null;
  created_by: string | null;
  created_at: string;
}

export const chatFeedbackApi = {
  async listForConversation(conversationId: string): Promise<ChatMessageFeedback[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('chat_message_feedback')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data ?? []) as ChatMessageFeedback[];
  },

  async submitFeedback(input: {
    messageId: string;
    conversationId: string;
    rating: 'up' | 'down';
    reason?: string | null;
    staffCorrection?: string | null;
  }): Promise<ChatMessageFeedback> {
    const { data: userData } = await supabase.auth.getUser();
    const userId = userData.user?.id ?? null;
    if (!userId) throw new Error('กรุณาเข้าสู่ระบบก่อนให้คะแนน');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('chat_message_feedback')
      .upsert(
        {
          message_id: input.messageId,
          conversation_id: input.conversationId,
          rating: input.rating,
          reason: input.reason?.trim() || null,
          staff_correction: input.staffCorrection?.trim() || null,
          created_by: userId,
        },
        { onConflict: 'message_id,created_by' },
      )
      .select('*')
      .single();
    if (error) throw error;
    return data as ChatMessageFeedback;
  },

  async createCandidateFromChat(input: {
    conversationId: string;
    messageId?: string | null;
    candidateKind?: BotLearningCandidateKind;
    sampleText: string;
    triggerTerms?: string[];
    approvedGuidance?: string | null;
    reviewNote?: string | null;
  }): Promise<void> {
    await callBotLearning('create_candidate', {
      conversation_id: input.conversationId,
      message_id: input.messageId ?? null,
      candidate_kind: input.candidateKind ?? 'follow_up_needed',
      sample_text: input.sampleText,
      trigger_terms: input.triggerTerms ?? [],
      approved_guidance: input.approvedGuidance?.trim() || null,
      review_note: input.reviewNote?.trim() || null,
    });
  },

  async recordStaffOverride(input: {
    conversationId: string;
    botMessageId?: string | null;
    botMessageText?: string | null;
    staffReplyText: string;
  }): Promise<void> {
    await callBotLearning('record_staff_override', {
      conversation_id: input.conversationId,
      bot_message_id: input.botMessageId ?? null,
      bot_message_text: input.botMessageText ?? null,
      staff_reply_text: input.staffReplyText,
    });
  },
};

// =========================================================================
// Contact Panel — alias, tags, packer, notes, customer snapshot
// =========================================================================
// Backs the right-side LINE-OA-style panel in /chat. Reuses chat_conversations
// (alias_name, tags, auto_tags, billing/shipping, assigned_to=packer) plus the
// chat_contact_notes table for unlimited typed notes per conversation.

export interface ChatContactNote {
  id: string;
  conversation_id: string;
  note_type:
    | 'general'
    | 'tax_invoice'
    | 'shipping'
    | 'reminder'
    | 'bank_account'
    | 'special_terms';
  title: string | null;
  content: string | null;
  address: Record<string, unknown> | null;
  due_date: string | null;
  metadata: Record<string, unknown>;
  tags: string[];
  is_pinned: boolean;
  sort_order: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface StaffProfile {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  role: 'owner' | 'admin' | 'staff';
}

export interface CustomerSnapshot {
  id: string;
  name: string;
  tax_id: string | null;
  billing_address: Record<string, unknown> | null;
  tier: 'general' | 'silver' | 'gold' | 'vip';
  total_orders: number;
  total_spent: number;
}

/** Update the editable profile fields on a conversation (alias, tags, addresses). */
export const chatProfileApi = {
  async updateProfile(
    conversationId: string,
    patch: {
      alias_name?: string | null;
      tags?: string[];
      billing_address?: Record<string, unknown> | null;
      shipping_address?: Record<string, unknown> | null;
    },
  ): Promise<void> {
    // alias_name + billing_address + shipping_address ship with migration 0011
    // and are not yet in database.types.ts — cast through unknown.
    const { error } = await (supabase.from('chat_conversations') as unknown as {
      update: (p: typeof patch) => { eq: (col: string, v: string) => Promise<{ error: Error | null }> };
    })
      .update(patch)
      .eq('id', conversationId);
    if (error) throw error;
  },

  /** Packer = chat_conversations.assigned_to. Setting null clears it. */
  async setPacker(conversationId: string, userId: string | null): Promise<void> {
    const { error } = await supabase
      .from('chat_conversations')
      .update({ assigned_to: userId })
      .eq('id', conversationId);
    if (error) throw error;
  },

  /** Link (or unlink) this chat to a CRM customer — lets staff attach a
   *  customer to a walk-in / LINE chat that never self-registered, so quotes
   *  auto-fill the customer's name + address. */
  async linkCustomer(conversationId: string, customerId: string | null): Promise<void> {
    const { error } = await supabase
      .from('chat_conversations')
      .update({ customer_id: customerId } as never)
      .eq('id', conversationId);
    if (error) throw error;
  },

  /** Per-conversation bot toggle (migration 0014 + v2 pause metadata). */
  async setBotEnabled(conversationId: string, enabled: boolean): Promise<void> {
    const patch = enabled
      ? { bot_enabled: true, bot_paused_at: null, bot_pause_reason: null, bot_auto_resume_at: null }
      : { bot_enabled: false, bot_paused_at: new Date().toISOString(), bot_pause_reason: 'manual', bot_auto_resume_at: null };
    const { error } = await (supabase.from('chat_conversations') as unknown as {
      update: (p: typeof patch) => {
        eq: (col: string, v: string) => Promise<{ error: Error | null }>;
      };
    })
      .update(patch)
      .eq('id', conversationId);
    if (error) throw error;
  },

  /** Trigger server-side recompute of auto_tags (RPC introduced in 0011). */
  async recalcAutoTags(conversationId: string): Promise<void> {
    const { error } = await (
      supabase.rpc as unknown as (
        fn: string,
        args: Record<string, unknown>,
      ) => Promise<{ error: Error | null }>
    )('recalc_chat_auto_tags', { p_conv_id: conversationId });
    if (error) throw error;
  },

  /** Customer snapshot used by the contact panel header (orders / spend / tier). */
  async getCustomerSnapshot(customerId: string): Promise<CustomerSnapshot | null> {
    const { data, error } = await supabase
      .from('customers')
      .select('id, name, tax_id, billing_address, tier, total_orders, total_spent')
      .eq('id', customerId)
      .maybeSingle();
    if (error) throw error;
    return data as CustomerSnapshot | null;
  },
};

// chat_contact_notes is introduced by migration 0011; until that migration
// is applied to the live DB the generated database.types.ts will not include
// it, so we cast to a loose client when accessing the table.
const notesTable = () =>
  (supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> }).from(
    'chat_contact_notes',
  );

export const chatNotesApi = {
  async list(conversationId: string): Promise<ChatContactNote[]> {
    const { data, error } = await notesTable()
      .select('*')
      .eq('conversation_id', conversationId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data ?? []) as ChatContactNote[];
  },

  /** Persist a new top-to-bottom order. Updates sort_order in parallel. */
  async reorder(orderedIds: string[]): Promise<void> {
    const results = await Promise.allSettled(
      orderedIds.map((id, i) =>
        notesTable().update({ sort_order: i }).eq('id', id),
      ),
    );
    const failed = results.filter((result) => result.status === 'rejected' || result.value.error);
    if (failed.length) throw new Error(`บันทึกลำดับโน้ตไม่สำเร็จ ${failed.length}/${orderedIds.length} รายการ กรุณาลองใหม่`);
    if (typeof chatCompanyNotesCache !== 'undefined') chatCompanyNotesCache.clear();
  },

  async create(
    input: Omit<ChatContactNote, 'id' | 'created_at' | 'updated_at' | 'created_by' | 'sort_order'>,
  ): Promise<ChatContactNote> {
    const { data: userData } = await supabase.auth.getUser();
    const { data, error } = await notesTable()
      .insert({ ...input, created_by: userData.user?.id ?? null })
      .select('*')
      .single();
    if (error) throw error;
    chatCompanyNotesCache.clear();
    return data as ChatContactNote;
  },

  async update(noteId: string, patch: Partial<ChatContactNote>): Promise<void> {
    const { error } = await notesTable().update(patch).eq('id', noteId);
    if (error) throw error;
    chatCompanyNotesCache.clear();
  },

  async delete(noteId: string): Promise<void> {
    const { error } = await notesTable().delete().eq('id', noteId);
    if (error) throw error;
    chatCompanyNotesCache.clear();
  },
};

/** Staff list for the Packer dropdown — owners + admins + staff. */
export const profilesApi = {
  async listStaff(): Promise<StaffProfile[]> {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, email, full_name, avatar_url, role')
      .in('role', ['owner', 'admin', 'staff'])
      .eq('is_active', true)
      .order('full_name', { ascending: true });
    if (error) throw error;
    return (data ?? []) as StaffProfile[];
  },
};

// =========================================================================
// Keyword synonyms — admin-managed canonical→aliases mapping
// =========================================================================
// rag-chat rewrites customer queries that mention any alias to the
// canonical word before running the product search. Managed via the
// "คำพ้องความหมาย" tab on the RAG Knowledge Base page.
export interface KeywordSynonym {
  id: string;
  canonical: string;
  aliases: string[];
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// keyword_synonyms is introduced by migration 0013; until database.types.ts
// is regenerated we access it via a loose client.
const keywordSynonymsTable = () =>
  (supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> }).from(
    'keyword_synonyms',
  );

export const keywordSynonymsApi = {
  async list(): Promise<KeywordSynonym[]> {
    const { data, error } = await keywordSynonymsTable()
      .select('id, canonical, aliases, notes, is_active, created_at, updated_at')
      .order('canonical', { ascending: true });
    if (error) throw error;
    return (data ?? []) as KeywordSynonym[];
  },

  async create(input: {
    canonical: string;
    aliases: string[];
    notes?: string | null;
    is_active?: boolean;
  }): Promise<KeywordSynonym> {
    const { data: userData } = await supabase.auth.getUser();
    const payload = {
      canonical: input.canonical.trim(),
      aliases: input.aliases.map((a) => a.trim()).filter((a) => a.length > 0),
      notes: input.notes?.trim() || null,
      is_active: input.is_active ?? true,
      created_by: userData.user?.id ?? null,
    };
    const { data, error } = await keywordSynonymsTable()
      .insert(payload)
      .select('*')
      .single();
    if (error) throw error;
    return data as KeywordSynonym;
  },

  async update(
    id: string,
    patch: Partial<{ canonical: string; aliases: string[]; notes: string | null; is_active: boolean }>,
  ): Promise<KeywordSynonym> {
    const cleaned: Record<string, unknown> = {};
    if (patch.canonical !== undefined) cleaned.canonical = patch.canonical.trim();
    if (patch.aliases !== undefined)
      cleaned.aliases = patch.aliases.map((a) => a.trim()).filter((a) => a.length > 0);
    if (patch.notes !== undefined) cleaned.notes = patch.notes?.trim() || null;
    if (patch.is_active !== undefined) cleaned.is_active = patch.is_active;
    const { data, error } = await keywordSynonymsTable()
      .update(cleaned)
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw error;
    return data as KeywordSynonym;
  },

  async remove(id: string): Promise<void> {
    const { error } = await keywordSynonymsTable().delete().eq('id', id);
    if (error) throw error;
  },
};


// =========================================================================
// Quick Links — sidebar "Link>>" external bookmarks (staff-managed)
// =========================================================================
export interface QuickLink {
  id: string;
  label: string;
  url: string;
  sort_order: number;
  created_at: string;
}

export const quickLinkApi = {
  async list(): Promise<QuickLink[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('quick_links')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) throw error;
    return (data ?? []) as QuickLink[];
  },

  async create(label: string, url: string): Promise<QuickLink> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('quick_links')
      .insert({ label, url })
      .select('*')
      .single();
    if (error) throw error;
    return data as QuickLink;
  },

  async remove(id: string): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { error } = await db.from('quick_links').delete().eq('id', id);
    if (error) throw error;
  },

  /** Persist a new order — sets sort_order = position for each id. */
  async reorder(orderedIds: string[]): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    await Promise.all(
      orderedIds.map((id, i) => db.from('quick_links').update({ sort_order: i }).eq('id', id)),
    );
  },
};

// =========================================================================
// Users & roles (Admin RBAC) — all account ops go through the `admin-users`
// edge function (owner/admin only; service-role server-side). The function
// always replies HTTP 200 with { ok, error? }.
// =========================================================================
export interface AdminUser {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  role: AppRole;
  is_active: boolean;
  provider: string | null;
  avatar_url: string | null;
}

async function callAdminUsers(action: string, payload: Record<string, unknown> = {}) {
  const { data, error } = await supabase.functions.invoke('admin-users', {
    body: { action, ...payload },
  });
  if (error) {
    let msg = error.message;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    try { const ctx = await (error as any).context?.json?.(); if (ctx?.error) msg = ctx.error; } catch { /* ignore */ }
    throw new Error(msg);
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = data as any;
  if (d && d.ok === false) throw new Error(d.error || 'เกิดข้อผิดพลาด');
  return d;
}

export const usersApi = {
  list: (): Promise<AdminUser[]> => callAdminUsers('list').then((d) => (d.users ?? []) as AdminUser[]),
  create: (p: {
    email: string; role: AppRole; full_name?: string; phone?: string;
    mode?: 'password' | 'invite'; password?: string;
  }) => callAdminUsers('create', p),
  update: (p: { id: string; full_name?: string; phone?: string; role?: AppRole }) =>
    callAdminUsers('update', p),
  setActive: (id: string, active: boolean) => callAdminUsers('set_active', { id, active }),
  setPassword: (id: string, password: string) => callAdminUsers('set_password', { id, password }),
  remove: (id: string) => callAdminUsers('delete', { id }),
  transferOwner: (id: string) => callAdminUsers('transfer_owner', { id }),
};

// =========================================================================
// Audit log (RBAC Phase 2) — read-only view of user-management actions.
// =========================================================================
export interface AuditLog {
  id: string;
  action: string;
  target_type: string | null;
  target_id: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  detail: any;
  created_at: string;
  actor: { email: string; full_name: string | null } | null;
}

export const auditApi = {
  async list(limit = 200): Promise<AuditLog[]> {
    // audit_logs is not in generated database.types — query untyped.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = await db
      .from('audit_logs')
      .select('id, action, target_type, target_id, detail, created_at, actor:profiles(email, full_name)')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []) as AuditLog[];
  },
};

// =========================================================================
// AI Agent — task queue (human-in-the-loop). Agents propose; staff approve.
// =========================================================================
export type AgentCategory = 'sales' | 'ops' | 'content' | 'seo';
export type AgentTaskStatus =
  | 'proposed' | 'approved' | 'rejected' | 'executed' | 'failed' | 'dismissed' | 'snoozed';

export interface AgentTask {
  id: string;
  category: AgentCategory;
  kind: string;
  action_kind: string;
  title: string;
  summary: string | null;
  recommendation: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any;
  status: AgentTaskStatus;
  requires_approval: boolean;
  priority: number;
  related_type: string | null;
  related_id: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export type AgentTaskView = 'active' | 'snoozed' | 'history';

export const aiAgentApi = {
  async list(view: AgentTaskView = 'active'): Promise<AgentTask[]> {
    // agent_tasks is not in generated database.types — query untyped.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const cols =
      'id,category,kind,action_kind,title,summary,recommendation,payload,status,requires_approval,priority,related_type,related_id,reviewed_at,created_at';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const order = (q: any) =>
      q.order('priority', { ascending: true }).order('created_at', { ascending: false }).limit(500);
    const nowIso = new Date().toISOString();

    if (view === 'snoozed') {
      const { data, error } = await order(
        db.from('agent_tasks').select(cols).eq('status', 'snoozed').gt('snooze_until', nowIso),
      );
      if (error) throw error;
      return (data ?? []) as AgentTask[];
    }
    if (view === 'history') {
      const { data, error } = await order(
        db.from('agent_tasks').select(cols).in('status', ['approved', 'rejected', 'dismissed', 'executed', 'failed']),
      );
      if (error) throw error;
      return (data ?? []) as AgentTask[];
    }
    // active = open proposals + snoozed tasks whose snooze window elapsed
    const [proposed, dueSnoozed] = await Promise.all([
      order(db.from('agent_tasks').select(cols).eq('status', 'proposed')),
      order(db.from('agent_tasks').select(cols).eq('status', 'snoozed').lte('snooze_until', nowIso)),
    ]);
    if (proposed.error) throw proposed.error;
    if (dueSnoozed.error) throw dueSnoozed.error;
    const merged = [...(proposed.data ?? []), ...(dueSnoozed.data ?? [])] as AgentTask[];
    merged.sort((a, b) => a.priority - b.priority || (a.created_at < b.created_at ? 1 : -1));
    return merged;
  },

  async setStatus(id: string, status: 'approved' | 'rejected' | 'dismissed'): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { error } = await db.from('agent_tasks').update({ status }).eq('id', id);
    if (error) throw error;
  },

  async snooze(id: string, days = 3): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const until = new Date(Date.now() + days * 86400000).toISOString();
    const { error } = await db
      .from('agent_tasks')
      .update({ status: 'snoozed', snooze_until: until })
      .eq('id', id);
    if (error) throw error;
  },

  async runScan(): Promise<{ ok: boolean; tasks_touched: number; low_stock?: number; oos?: number }> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any).rpc('agent_run_ops_scan');
    if (error) throw error;
    return data;
  },
};

// =========================================================================
// AI Monthly Review — สรุปผล + ข้อเสนอแนะ ทุก 30 วัน (system_reviews)
// =========================================================================
export interface ReviewRec {
  priority: number;
  area: string;
  title: string;
  detail: string;
  effort: string;
}
export interface SystemReview {
  id: string;
  period_start: string;
  period_end: string;
  metrics: Record<string, unknown>;
  headline: string | null;
  summary: string | null;
  recommendations: ReviewRec[];
  generated_by: 'ai' | 'fallback';
  model: string | null;
  status: 'new' | 'read' | 'archived';
  created_at: string;
}

export const aiReviewApi = {
  async list(limit = 12): Promise<SystemReview[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any)
      .from('system_reviews')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []) as SystemReview[];
  },

  /** Fire the monthly-review edge fn on demand. Async/fire-and-forget —
   *  the new row appears a few seconds later; the caller polls list(). */
  async generateNow(): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any).rpc('agent_request_monthly_review');
    if (error) throw error;
  },

  async markRead(id: string): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any)
      .from('system_reviews')
      .update({ status: 'read' })
      .eq('id', id);
    if (error) throw error;
  },
};


// Shipping lives in a separate module to keep provider credentials server-side.
export { shippingApi } from './shipping-api';
