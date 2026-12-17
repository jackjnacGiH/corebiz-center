import { lazy, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Package, Plus, Search, Edit2, Trash2, Copy, AlertTriangle, RefreshCw,
  ArrowUpDown, ArrowUp, ArrowDown, MapPin, Box, Tag, ChevronDown,
  ChevronRight, Upload, FileDown, Filter, History, Boxes, Sparkles,
} from 'lucide-react';
import type { ProductFormData } from '../components/ProductModal';
import DeferredContent from '../components/DeferredContent';
import {
  productsApi,
  inventoryApi,
  categoriesApi,
  warehousesApi,
  inventorySyncApi,
  getEffectivePrice,
  type ProductWithInventory,
  type InventorySyncLog,
} from '../lib/api';
import type { Category, Json, ProductUpdate, Warehouse } from '../lib/database.types';
import {
  mergeStorefrontOptionsIntoSpec,
  summarizeStorefrontOptions,
  type StorefrontOptionsDraft,
} from '../lib/storefrontOptions';
import { useRealtimeRefresh, useRealtimeTable } from '../lib/useRealtimeTable';
import { swrList, CK, hasCache } from '../lib/cache';
import { useLanguage } from '../i18n';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import ProductImagePreview from '../components/ProductImagePreview';
import ProductListImage from '../components/ProductListImage';
import SupplierLinkCard from '../components/SupplierLinkCard';
import { buildInventoryCsv, downloadCsv } from '../lib/inventoryCsv';
import { useAuth } from '../lib/AuthProvider';
import { canWrite } from '../lib/permissions';
import { buildCategoryHierarchyOptions, isSupplierProduct } from '../lib/supplier-sync-api';

const ProductModal = lazy(() => import('../components/ProductModal'));
const BulkEditProductsModal = lazy(() => import('../components/BulkEditProductsModal'));
const ImportInventoryModal = lazy(() => import('../components/ImportInventoryModal'));
const SyncLogDrawer = lazy(() => import('../components/SyncLogDrawer'));
const ProductGroupManagerModal = lazy(() => import('../components/ProductGroupManagerModal'));

// ─── types & helpers ─────────────────────────────────────────────────────
type StockStatus = 'out' | 'low' | 'watch' | 'normal';
type SortKey = 'updated' | 'name' | 'sku' | 'stock' | 'price' | 'value';
type StockFilter = 'all' | 'in_stock' | 'low' | 'out';
type SourceFilter = 'all' | 'jnac' | 'supplier';
type ViewDensity = 'comfortable' | 'compact';

function storefrontShowcaseUrl(p: ProductWithInventory): string {
  const gid = p.group_id ?? p.group?.id;
  if (gid) return `https://www.jnac.online/g/${encodeURIComponent(gid)}`;
  return `https://www.jnac.online/p/${encodeURIComponent(p.sku.trim())}`;
}

function deriveStatus(p: ProductWithInventory): StockStatus {
  if (p.total_quantity === 0) return 'out';
  if (p.low_stock) return 'low';
  if (p.total_quantity < 50) return 'watch';
  return 'normal';
}

// Visual styling only — labels come from t.inventory.stockStatus.* so they
// follow the global TH/EN toggle.
const STATUS_META: Record<StockStatus, { text: string; bg: string; dot: string; bar: string }> = {
  out:    { text: 'text-red-600',     bg: 'bg-red-50',     dot: 'bg-red-500',     bar: 'bg-red-500' },
  low:    { text: 'text-amber-700',   bg: 'bg-amber-50',   dot: 'bg-amber-500',   bar: 'bg-amber-500' },
  watch:  { text: 'text-orange-700',  bg: 'bg-orange-50',  dot: 'bg-orange-500',  bar: 'bg-orange-500' },
  normal: { text: 'text-emerald-700', bg: 'bg-emerald-50', dot: 'bg-emerald-500', bar: 'bg-emerald-500' },
};

const PRODUCT_STATUS_META: Record<string, { label: string; dot: string; text: string }> = {
  active:   { label: 'Active',   dot: 'bg-emerald-500', text: 'text-emerald-700' },
  draft:    { label: 'Draft',    dot: 'bg-slate-400',   text: 'text-slate-600'   },
  archived: { label: 'Archived', dot: 'bg-slate-300',   text: 'text-slate-500'   },
};

const currencyFormatter = new Intl.NumberFormat('th-TH', {
  style: 'currency',
  currency: 'THB',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const numberFormatter = new Intl.NumberFormat('th-TH');

function formatTHB(value: number, options: { compact?: boolean } = {}): string {
  if (options.compact && value >= 1_000_000) return `฿${(value / 1_000_000).toFixed(2)}M`;
  if (options.compact && value >= 1_000)     return `฿${(value / 1_000).toFixed(1)}K`;
  // 0 decimals for round numbers, up to 2 for fractional (e.g. 15 - 3%)
  return currencyFormatter.format(value);
}

function formatNumber(value: number): string {
  return numberFormatter.format(value);
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('th-TH', { month: 'short', day: 'numeric' });
}

function calcMargin(price: number, cost: number | null | undefined): number | null {
  if (!cost || cost <= 0) return null;
  return ((price - cost) / price) * 100;
}

// ─── component ──────────────────────────────────────────────────────────
export default function Inventory() {
  const { t } = useLanguage();
  const { profile } = useAuth();
  const canEditSupplier = canWrite(profile?.role);
  const [products, setProducts]     = useState<ProductWithInventory[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading]       = useState(true);
  const [err, setErr]               = useState<string | null>(null);

  // UI state
  const [search, setSearch]                         = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<'all' | string>('all');
  const [stockFilter, setStockFilter]               = useState<StockFilter>('all');
  const [sourceFilter, setSourceFilter]             = useState<SourceFilter>('all');
  const [sortKey, setSortKey]                       = useState<SortKey>('updated');
  const [sortDir, setSortDir]                       = useState<'asc' | 'desc'>('desc');
  const [density, setDensity]                       = useState<ViewDensity>('comfortable');
  const [page, setPage]                             = useState(1);
  const [pageSize, setPageSize]                     = useState<number>(100);
  const [expandedId, setExpandedId]                 = useState<string | null>(null);
  const [selected, setSelected]                     = useState<Set<string>>(new Set());

  const [isModalOpen, setIsModalOpen]       = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductWithInventory | null>(null);
  const [copyFromProduct, setCopyFromProduct] = useState<ProductWithInventory | null>(null);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<InventorySyncLog | null>(null);
  const [isSyncLogOpen, setIsSyncLogOpen] = useState(false);
  const [isGroupManagerOpen, setIsGroupManagerOpen] = useState(false);

  // force=true skips the cache (Reload / realtime / after a write). Plain
  // navigation serves cached lists instantly + revalidates in background.
  const loadVersion = useRef<symbol | null>(null);
  const load = useCallback(async (force = false) => {
    const version = Symbol();
    loadVersion.current = version;
    const isCurrent = () => version === loadVersion.current;
    const refreshed = { products: false, categories: false, warehouses: false };
    if (!force && !hasCache(CK.products)) setLoading(true);
    setErr(null);
    try {
      const [p, c, w, sl] = await Promise.all([
        swrList(CK.products, () => productsApi.list(), { force, onFresh: d => {
          if (isCurrent()) { refreshed.products = true; setProducts(d); }
        } }),
        swrList(CK.categories, () => categoriesApi.list(), { force, onFresh: d => {
          if (isCurrent()) { refreshed.categories = true; setCategories(d); }
        } }),
        swrList(CK.warehouses, () => warehousesApi.list(), { force, onFresh: d => {
          if (isCurrent()) { refreshed.warehouses = true; setWarehouses(d); }
        } }),
        inventorySyncApi.latestLog().catch(() => null),
      ]);
      if (!isCurrent()) return;
      // Revalidation may finish before the independent sync-log request.
      if (!refreshed.products) setProducts(p);
      if (!refreshed.categories) setCategories(c);
      if (!refreshed.warehouses) setWarehouses(w);
      setLastSync(sl);
    } catch (e) {
      if (isCurrent()) setErr((e as Error).message);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []);

  /**
   * Fire the manual sync RPC, then poll the latest sync log every second
   * until it transitions out of "pending" (or we hit the timeout). The
   * pg_net delivery is async so the RPC itself returns immediately.
   */
  async function handleSheetSync() {
    setSyncing(true);
    setErr(null);
    try {
      await inventorySyncApi.triggerManual();
      // Poll for up to ~20s for the new log row to appear in "success" state
      const startedBefore = lastSync?.id;
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const fresh = await inventorySyncApi.latestLog().catch(() => null);
        if (fresh && fresh.id !== startedBefore && fresh.status !== 'pending') {
          setLastSync(fresh);
          // Pull fresh inventory rows now that the sync wrote them
          await load(true);
          if (fresh.status === 'error') {
            setErr(`Sync ผิดพลาด: ${fresh.error ?? 'unknown'}`);
          }
          return;
        }
      }
      setErr('Sync รันนานเกินคาด — เช็คใน DB ทีหลังได้');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSyncing(false);
    }
  }

  useEffect(() => {
    void load();
    return () => { loadVersion.current = null; };
  }, [load]);
  const refreshRealtime = useRealtimeRefresh(() => load(true), { pauseWhenHidden: true });
  useRealtimeTable('products', refreshRealtime);
  useRealtimeTable('inventory', refreshRealtime);
  useRealtimeTable('product_groups', refreshRealtime);

  // Keep typing responsive while the full matching list is rendered.
  const deferredSearch = useDeferredValue(search);
  // Filter + sort
  const searchTokens = useMemo(
    () => deferredSearch.toLowerCase().split(/\s+/).filter(Boolean),
    [deferredSearch],
  );
  const categoryOptions = useMemo(
    () => buildCategoryHierarchyOptions(categories),
    [categories],
  );

  const sourceCounts = useMemo(() => {
    let supplier = 0;
    for (const p of products) {
      if (isSupplierProduct(p)) supplier += 1;
    }
    return { all: products.length, jnac: products.length - supplier, supplier };
  }, [products]);

  const filtered = useMemo(() => {
    let rows = products.filter(p => {
      if (sourceFilter === 'jnac' && isSupplierProduct(p)) return false;
      if (sourceFilter === 'supplier' && !isSupplierProduct(p)) return false;
      if (selectedCategoryId !== 'all' && p.category_id !== selectedCategoryId) return false;
      if (stockFilter === 'in_stock' && p.total_quantity <= 0) return false;
      if (stockFilter === 'low' && !(p.low_stock || p.total_quantity === 0)) return false;
      if (stockFilter === 'out' && p.total_quantity !== 0) return false;

      // Tokenized AND search — every query word must appear in the product's
      // combined searchable text. Robust to irregular spacing in stored names
      // (some SKUs have a double space), word order, and punctuation spacing.
      if (searchTokens.length === 0) return true;
      const hay = `${p.name_th} ${p.name_en ?? ''} ${p.sku} ${p.brand ?? ''} ${p.barcode ?? ''}`.toLowerCase();
      return searchTokens.every(tok => hay.includes(tok));
    });

    const dir = sortDir === 'asc' ? 1 : -1;
    rows = [...rows].sort((a, b) => {
      switch (sortKey) {
        case 'name':    return a.name_th.localeCompare(b.name_th) * dir;
        case 'sku':     return a.sku.localeCompare(b.sku) * dir;
        case 'stock':   return (a.total_quantity - b.total_quantity) * dir;
        case 'price':   return (Number(a.price) - Number(b.price)) * dir;
        case 'value':   return (a.total_quantity * Number(a.price) - b.total_quantity * Number(b.price)) * dir;
        case 'updated':
        default:        return a.updated_at.localeCompare(b.updated_at) * dir;
      }
    });
    return rows;
  }, [products, searchTokens, selectedCategoryId, stockFilter, sourceFilter, sortKey, sortDir]);

  useEffect(() => {
    setPage(1);
  }, [deferredSearch, selectedCategoryId, stockFilter, sourceFilter, sortKey, sortDir, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedFiltered = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, safePage, pageSize]);

  // KPI stats
  const stats = useMemo(() => {
    const value = products.reduce((acc, p) => acc + p.total_quantity * getEffectivePrice(p), 0);
    const cost  = products.reduce((acc, p) => acc + p.total_quantity * Number(p.cost ?? 0), 0);
    const totalUnits = products.reduce((acc, p) => acc + p.total_quantity, 0);
    const lowCount = products.filter(p => p.low_stock && p.total_quantity > 0).length;
    const outCount = products.filter(p => p.total_quantity === 0).length;
    return {
      count: products.length,
      value, cost, totalUnits,
      lowCount, outCount,
      potentialMargin: value - cost,
    };
  }, [products]);

  const defaultWarehouseId = warehouses.find(w => w.is_default)?.id;

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir(key === 'name' || key === 'sku' ? 'asc' : 'desc'); }
  }

  async function handleSave(form: ProductFormData) {
    // Shared payload — sku is editable now (UUID id remains the FK target).
    const productPayload = {
      sku: form.sku,
      name_th: form.name_th,
      name_en: form.name_en || null,
      description_th: form.description_th || null,
      description_en: form.description_en || null,
      images: form.images,
      category_id: form.category_id,
      brand: form.brand || null,
      unit: form.unit,
      price: form.price,
      cost: form.cost,
      weight_kg: form.weight_kg,
      discount_value: form.discount_value,
      discount_type: form.discount_type,
      feature_tags: form.feature_tags,
      // Keep boolean flag in sync (back-compat for any reader of is_featured)
      is_featured: form.feature_tags.length > 0,
      status: form.status,
      min_order_qty: Math.max(1, Number(form.min_order_qty || 1)),
      spec: mergeStorefrontOptionsIntoSpec(
        editingProduct?.spec,
        form.storefront_options,
      ) as Json,
    };

    if (editingProduct) {
      await productsApi.update(editingProduct.id, productPayload);
      const inv = editingProduct.inventory[0];
      if (inv) {
        await inventoryApi.adjustQuantity(inv.id, form.initial_quantity);
      } else if (defaultWarehouseId) {
        await inventoryApi.upsert({
          product_id: editingProduct.id,
          warehouse_id: defaultWarehouseId,
          quantity: form.initial_quantity,
          reorder_level: form.reorder_level,
        });
      }
    } else {
      if (!defaultWarehouseId) throw new Error('ไม่พบ default warehouse');
      const newProd = await productsApi.create(productPayload);
      await inventoryApi.upsert({
        product_id: newProd.id,
        warehouse_id: defaultWarehouseId,
        quantity: form.initial_quantity,
        reorder_level: form.reorder_level,
      });
    }
    await load(true);
  }

  const handleDelete = useCallback(async (p: ProductWithInventory) => {
    if (!window.confirm(`ลบ ${p.sku} — ${p.name_th}?`)) return;
    try { await productsApi.remove(p.id); await load(true); }
    catch (e) { setErr((e as Error).message); }
  }, [load]);

  const [bulkDeleting, setBulkDeleting] = useState(false);
  async function handleBulkDelete() {
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    const items = products.filter(p => selected.has(p.id));
    const preview = items.slice(0, 3).map(p => p.sku).join(', ');
    const more = items.length > 3 ? ` และอีก ${items.length - 3} รายการ` : '';
    if (!window.confirm(
      `ต้องการลบ ${ids.length} รายการที่เลือกใช่ไหม?\n\n${preview}${more}\n\n` +
        `⚠️ จะลบ stock + variant + การเคลื่อนไหวสต็อก + line items ของใบเสนอราคา ` +
        `ของสินค้าเหล่านี้ด้วย\nสินค้าที่เคยอยู่ในออเดอร์จริงจะลบไม่ได้ (กันลบประวัติยอดขาย)\n\n` +
        `การลบนี้ไม่สามารถยกเลิกได้`,
    )) return;

    setBulkDeleting(true);
    setErr(null);
    // Run in parallel — Supabase handles concurrent DELETEs fine
    const results = await Promise.allSettled(ids.map(id => productsApi.remove(id)));
    const failed = results.filter(r => r.status === 'rejected').length;
    setSelected(new Set());
    await load(true);
    setBulkDeleting(false);
    if (failed > 0) {
      const firstErr = results.find(r => r.status === 'rejected') as
        | PromiseRejectedResult
        | undefined;
      setErr(
        `ลบไม่สำเร็จ ${failed}/${ids.length} รายการ` +
        (firstErr ? ` — ${(firstErr.reason as Error).message}` : ''),
      );
    }
  }

  // ─── Bulk edit ─────────────────────────────────────────────────────────
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const selectedProducts = useMemo(
    () => products.filter((p) => selected.has(p.id)),
    [products, selected],
  );
  async function handleBulkEditSave(
    patch: ProductUpdate,
    options?: { storefrontOptionsDraft?: StorefrontOptionsDraft },
  ) {
    const ids = Array.from(selected);
    if (ids.length === 0) return 0;

    let count = 0;
    if (options?.storefrontOptionsDraft) {
      const targets = products.filter((p) => selected.has(p.id));
      const draft = options.storefrontOptionsDraft;
      const chunkSize = 10;
      for (let i = 0; i < targets.length; i += chunkSize) {
        const batch = targets.slice(i, i + chunkSize);
        await Promise.all(
          batch.map((p) => {
            const mergedSpec = mergeStorefrontOptionsIntoSpec(p.spec, draft) as Json;
            return productsApi.update(p.id, { ...patch, spec: mergedSpec });
          }),
        );
        count += batch.length;
      }
    } else {
      count = await productsApi.bulkUpdate(ids, patch);
    }

    setSelected(new Set());
    await load(true);
    return count;
  }

  const rowPad = density === 'compact' ? 'py-2.5' : 'py-4';
  const productRows = useMemo(() => pagedFiltered.map(p => {
                const status   = deriveStatus(p);
                const statusM  = STATUS_META[status];
                const prodM    = PRODUCT_STATUS_META[p.status] ?? PRODUCT_STATUS_META.active;
                const inv0     = p.inventory[0];
                const reorder  = inv0?.reorder_level ?? 10;
                const listPrice = Number(p.price);
                const effective = getEffectivePrice(p);
                const hasDisc   = effective < listPrice;
                const discPct   = hasDisc ? Math.round(((listPrice - effective) / listPrice) * 100) : 0;
                const margin   = calcMargin(effective, Number(p.cost ?? 0));
                const value    = p.total_quantity * effective;
                const expanded = expandedId === p.id;
                const isSelected = selected.has(p.id);
                const supplierItem = isSupplierProduct(p);

                return (
                  <>
                    <tr
                      key={p.id}
                      className={`group transition ${
                        isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50/70'
                      } cursor-pointer`}
                      onClick={() => setExpandedId(expanded ? null : p.id)}
                    >
                      <td className={`${rowPad} px-4`} onClick={e => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={e => {
                            const next = new Set(selected);
                            if (e.target.checked) next.add(p.id); else next.delete(p.id);
                            setSelected(next);
                          }}
                          className="w-3.5 h-3.5 rounded border-slate-300 accent-blue-600"
                        />
                      </td>

                      <td className={`${rowPad} px-4`}>
                        <code className="text-xs font-mono text-blue-600 font-medium">{p.sku}</code>
                        {p.barcode && (
                          <div className="text-[10px] font-mono text-slate-400 mt-0.5">{p.barcode}</div>
                        )}
                      </td>

                      <td
                        className={`${rowPad} px-3 w-14`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {(() => {
                          const imgs = Array.isArray(p.images)
                            ? (p.images as unknown[]).filter((x): x is string => typeof x === 'string')
                            : [];
                          const hero = imgs[0];
                          if (hero) {
                            return (
                              <HoverCard openDelay={150} closeDelay={150}>
                                <HoverCardTrigger asChild>
                                  <ProductListImage
                                    src={hero}
                                    alt={p.name_th}
                                    className="w-10 h-10 rounded-md object-cover border border-slate-200 bg-white cursor-zoom-in"
                                    loading="lazy"
                                  />
                                </HoverCardTrigger>
                                <HoverCardContent
                                  side="right"
                                  align="start"
                                  sideOffset={8}
                                  className="w-auto p-0 border-slate-200 shadow-xl rounded-lg overflow-hidden"
                                >
                                  <ProductImagePreview images={imgs} alt={p.name_th} />
                                </HoverCardContent>
                              </HoverCard>
                            );
                          }
                          return (
                            <div className="w-10 h-10 rounded-md border border-dashed border-slate-200 bg-slate-50 grid place-items-center text-slate-300">
                              <Box size={16} />
                            </div>
                          );
                        })()}
                      </td>

                      <td className={`${rowPad} px-4 max-w-md`}>
                        <div className="text-sm text-slate-900 font-medium truncate">{p.name_th}</div>
                        <div className="text-xs text-slate-500 mt-0.5 truncate">
                          {p.brand && <span>{p.brand}</span>}
                          {p.brand && p.name_en && <span className="mx-1.5 text-slate-300">·</span>}
                          {p.name_en && <span className="italic">{p.name_en}</span>}
                        </div>
                        {(supplierItem || p.group || summarizeStorefrontOptions(p.spec).badgeText) && (() => {
                          const sfOpt = summarizeStorefrontOptions(p.spec);
                          return (
                            <div className="flex flex-wrap items-center gap-1 mt-1">
                              {supplierItem && (
                                <span className="inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-violet-50 text-violet-700 border border-violet-200">
                                  สินค้าตัวแทน
                                </span>
                              )}
                              {p.group && (
                                <div
                                  className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 max-w-full"
                                  title={`อยู่ในกลุ่ม: ${p.group.name}`}
                                >
                                  <Boxes size={9} className="flex-shrink-0" />
                                  <span className="truncate">{p.group.name}</span>
                                </div>
                              )}
                              {sfOpt.badgeText && (
                                <span
                                  className={`inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded-md border ${
                                    sfOpt.kind === 'hidden'
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : 'bg-sky-50 text-sky-700 border-sky-200'
                                  }`}
                                  title={
                                    sfOpt.kind === 'hidden'
                                      ? 'ปิดการแสดงตัวเลือกพิเศษ (ข้อ 3) บนหน้าเว็บ jnac.online'
                                      : `ตัวเลือกพิเศษบนหน้าเว็บ (${sfOpt.heading}): ${sfOpt.labels.join(', ')}`
                                  }
                                >
                                  {sfOpt.badgeText}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>

                      <td className={`${rowPad} px-4 text-slate-700 text-sm`}>
                        {p.category?.name_th ?? <span className="text-slate-300">—</span>}
                      </td>

                      <td className={`${rowPad} px-4 text-center`}>
                        <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${prodM.text}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${prodM.dot}`} />
                          {prodM.label}
                        </span>
                      </td>

                      <td className={`${rowPad} px-4 text-right`}>
                        {hasDisc ? (
                          <>
                            <div className="flex items-baseline justify-end gap-1.5">
                              <span className="text-xs line-through text-slate-400 tabular-nums">
                                {formatTHB(listPrice)}
                              </span>
                              <span className="text-base font-bold text-rose-600 tabular-nums">
                                {formatTHB(effective)}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-500 mt-0.5 flex items-center justify-end gap-1.5">
                              <span className="text-rose-600 font-semibold">-{discPct}%</span>
                              {margin !== null && <span>margin {margin.toFixed(0)}%</span>}
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="text-sm font-semibold text-slate-900">
                              {formatTHB(listPrice)}
                            </div>
                            {margin !== null && (
                              <div className="text-[10px] text-slate-500 mt-0.5">
                                margin {margin.toFixed(0)}%
                              </div>
                            )}
                          </>
                        )}
                      </td>

                      <td className={`${rowPad} px-4`}>
                        <StockCell
                          qty={p.total_quantity}
                          reorder={reorder}
                          unit={p.unit}
                          statusMeta={statusM}
                          statusLabel={t.inventory.stockStatus[status]}
                          reserved={inv0?.reserved ?? 0}
                          lastSyncedAt={p.last_synced_at}
                        />
                      </td>

                      <td className={`${rowPad} px-4 text-slate-500 text-xs`}>
                        {inv0?.shelf ? (
                          <span className="inline-flex items-center gap-1">
                            <MapPin size={11} className="text-slate-400" />
                            {inv0.shelf}{inv0.row_no ? `-${inv0.row_no}` : ''}
                          </span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>

                      <td className={`${rowPad} px-4 text-right`}>
                        <div className="text-sm font-semibold text-slate-900">
                          {formatTHB(value, { compact: true })}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          {relativeTime(p.updated_at)}
                        </div>
                      </td>

                      <td className={`${rowPad} px-4`}>
                        <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition">
                          <a
                            href={storefrontShowcaseUrl(p)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={e => e.stopPropagation()}
                            className="px-1.5 py-1 rounded text-[11px] font-medium text-sky-700 hover:bg-sky-50 whitespace-nowrap transition"
                            title="เปิดหน้าสินค้าบนเว็บ jnac.online"
                          >
                            ดูหน้าเว็บ ↗
                          </a>
                          <button
                            onClick={e => { e.stopPropagation(); setEditingProduct(p); setCopyFromProduct(null); setIsModalOpen(true); }}
                            className="p-1.5 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition"
                            title="แก้ไข"
                          >
                            <Edit2 size={13} />
                          </button>
                          <button
                            onClick={e => { e.stopPropagation(); setEditingProduct(null); setCopyFromProduct(p); setIsModalOpen(true); }}
                            className="p-1.5 rounded text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition"
                            title="คัดลอกสินค้า"
                          >
                            <Copy size={13} />
                          </button>
                          <button
                            onClick={e => { e.stopPropagation(); handleDelete(p); }}
                            className="p-1.5 rounded text-slate-500 hover:text-red-600 hover:bg-red-50 transition"
                            title="ลบ"
                          >
                            <Trash2 size={13} />
                          </button>
                          <ChevronRight size={14} className={`text-slate-400 transition ${expanded ? 'rotate-90' : ''}`} />
                        </div>
                      </td>
                    </tr>

                    {expanded && (
                      <tr className="bg-slate-50/50">
                        <td colSpan={11} className="px-6 py-5">
                          <ExpandedRow p={p} warehouses={warehouses} canEditSupplier={canEditSupplier} />
                        </td>
                      </tr>
                    )}
                  </>
                );
              }), [pagedFiltered, rowPad, selected, expandedId, warehouses, canEditSupplier, handleDelete, t.inventory.stockStatus]);


  return (
    <div className="animate-fade-in space-y-6">
      {/* ─── Header ─────────────────────────────────────────────────── */}
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600">
            <Package size={20} strokeWidth={2.2} />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{t.inventory.title}</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              {stats.count} SKUs · {formatTHB(stats.value, { compact: true })} {t.inventory.kpi.stockValue}
              {stats.lowCount + stats.outCount > 0 && (
                <> · <span className="text-amber-600 font-medium">{stats.lowCount + stats.outCount} alerts</span></>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <IconBtn onClick={() => load(true)} disabled={loading} title="Reload">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </IconBtn>
          <button
            onClick={() => void handleSheetSync()}
            disabled={syncing}
            title={
              lastSync?.finished_at
                ? `Last sync: ${new Date(lastSync.finished_at).toLocaleString('th-TH')} — ${lastSync.matched} matched / ${lastSync.updated} updated`
                : 'ดึงสต็อกจาก Google Sheet ทันที (cron วิ่งทุก 15 นาทีอยู่แล้ว)'
            }
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} />
            <span className="hidden sm:inline">
              {syncing ? t.inventory.syncing : t.inventory.syncSheet}
            </span>
          </button>
          <IconBtn
            onClick={() => setIsSyncLogOpen(true)}
            title={t.inventory.syncHistory}
          >
            <History size={15} />
          </IconBtn>
          <button
            onClick={() => setIsGroupManagerOpen(true)}
            title={t.inventory.groupTooltip}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold transition"
          >
            <Boxes size={14} />
            <span className="hidden sm:inline">{t.inventory.groupProducts}</span>
          </button>
          <IconBtn
            onClick={() => setIsImportOpen(true)}
            title={t.inventory.importCsv}
          >
            <Upload size={15} />
          </IconBtn>
          <IconBtn
            onClick={() => {
              const list = filtered.length > 0 ? filtered : products;
              const stamp = new Date().toISOString().slice(0, 10);
              downloadCsv(`inventory-${stamp}.csv`, buildInventoryCsv(list));
            }}
            disabled={products.length === 0}
            title={
              filtered.length !== products.length
                ? `Export ${filtered.length} รายการที่กรองอยู่เป็น CSV`
                : `Export ทั้งหมด ${products.length} รายการเป็น CSV`
            }
          >
            <FileDown size={15} />
          </IconBtn>
          <button
            onClick={() => { setEditingProduct(null); setCopyFromProduct(null); setIsModalOpen(true); }}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2.5 rounded-lg shadow-sm transition"
          >
            <Plus size={15} />
            <span>{t.inventory.addProduct}</span>
          </button>
        </div>
      </header>

      {/* ─── KPI Strip ──────────────────────────────────────────────── */}
      <section className="grid grid-cols-2 md:grid-cols-4 rounded-xl border border-slate-200 bg-white overflow-hidden">
        <KpiCell label={t.inventory.kpi.totalSkus} value={String(stats.count)} hint={`${formatNumber(stats.totalUnits)} ${t.inventory.kpi.units}`} />
        <KpiCell label={t.inventory.kpi.stockValue} value={formatTHB(stats.value, { compact: true })} hint={`${t.inventory.kpi.margin} ${formatTHB(stats.potentialMargin, { compact: true })}`} accent="emerald" />
        <KpiCell label={t.inventory.kpi.lowStock} value={String(stats.lowCount)} hint={stats.lowCount > 0 ? t.inventory.kpi.mustOrder : t.inventory.kpi.allNormal} accent={stats.lowCount > 0 ? 'amber' : undefined} />
        <KpiCell label={t.inventory.kpi.outOfStock} value={String(stats.outCount)} hint={stats.outCount > 0 ? t.inventory.kpi.refill : '—'} accent={stats.outCount > 0 ? 'red' : undefined} last />
      </section>

      {/* ─── Filter Toolbar ─────────────────────────────────────────── */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[280px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder={t.inventory.searchPlaceholder}
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-lg pl-9 pr-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 transition"
            />
          </div>

          <SelectField icon={<Tag size={13} />} label={t.inventory.filters.category} value={selectedCategoryId}
            options={[{ value: 'all', label: t.inventory.filters.all }, ...categoryOptions.map(c => ({ value: c.id, label: c.label }))]}
            onChange={setSelectedCategoryId} />
          <SelectField icon={<Filter size={13} />} label={t.inventory.filters.stock} value={stockFilter}
            options={[
              { value: 'all',      label: t.inventory.filters.all },
              { value: 'in_stock', label: t.inventory.filters.inStock },
              { value: 'low',      label: t.inventory.filters.low },
              { value: 'out',      label: t.inventory.filters.out },
            ]}
            onChange={v => setStockFilter(v as StockFilter)} />
          <SelectField icon={<ArrowUpDown size={13} />} label={t.inventory.filters.sort} value={sortKey}
            options={[
              { value: 'updated', label: t.inventory.sort.updated },
              { value: 'name',    label: t.inventory.sort.name },
              { value: 'sku',     label: t.inventory.sort.sku },
              { value: 'stock',   label: t.inventory.sort.quantity },
              { value: 'price',   label: t.inventory.sort.price },
              { value: 'value',   label: t.inventory.sort.stockValue },
            ]}
            onChange={v => setSortKey(v as SortKey)} />

          <button
            onClick={() => setDensity(d => d === 'comfortable' ? 'compact' : 'comfortable')}
            className="px-3 py-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition"
            title="Density"
          >
            {density === 'comfortable' ? 'Comfortable' : 'Compact'}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1"
            role="group"
            aria-label="แหล่งที่มาสินค้า"
          >
            {(
              [
                { id: 'all', label: 'ทั้งหมด', count: sourceCounts.all },
                { id: 'jnac', label: 'คลัง JNAC', count: sourceCounts.jnac },
                { id: 'supplier', label: 'สินค้าตัวแทน', count: sourceCounts.supplier },
              ] as const
            ).map((opt) => {
              const active = sourceFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSourceFilter(opt.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition ${
                    active
                      ? opt.id === 'supplier'
                        ? 'bg-violet-600 text-white shadow-sm'
                        : 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className={`tabular-nums text-[10px] px-1.5 py-0.5 rounded-full ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                  }`}>
                    {formatNumber(opt.count)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>แสดงหน้าละ</span>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="bg-white border border-slate-200 rounded-md px-2 py-1 text-xs font-medium text-slate-700 outline-none focus:border-blue-500"
              aria-label="จำนวนรายการต่อหน้า"
            >
              {[50, 100, 200, 500].map((sz) => (
                <option key={sz} value={sz}>{sz}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>
            {t.inventory.list.showing} <span className="text-slate-900 font-medium">{filtered.length}</span> {t.inventory.list.of} {products.length} {t.inventory.list.items}
          </span>
          {selected.size > 0 && (
            <div className="flex items-center gap-3">
              <span className="font-medium text-slate-700">
                {t.inventory.bulk.selected} <span className="text-blue-700">{selected.size}</span> {t.inventory.bulk.items}
              </span>
              <button
                type="button"
                onClick={() => setBulkEditOpen(true)}
                disabled={bulkDeleting}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-violet-200 bg-violet-50 text-violet-700 text-xs font-semibold hover:bg-violet-100 hover:border-violet-300 transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Sparkles size={12} />
                {t.inventory.bulk.edit} ({selected.size})
              </button>
              <button
                type="button"
                onClick={() => void handleBulkDelete()}
                disabled={bulkDeleting}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 hover:border-red-300 transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {bulkDeleting ? (
                  <RefreshCw size={12} className="animate-spin" />
                ) : (
                  <Trash2 size={12} />
                )}
                {bulkDeleting ? t.inventory.bulk.deleting : `${t.inventory.bulk.delete} (${selected.size})`}
              </button>
              <button
                type="button"
                onClick={() => setSelected(new Set())}
                disabled={bulkDeleting}
                className="text-blue-600 hover:text-blue-700 font-medium disabled:opacity-50"
              >
                {t.inventory.bulk.cancel}
              </button>
            </div>
          )}
        </div>
      </section>

      {err && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 flex items-center gap-2">
          <AlertTriangle size={14} />
          {err}
        </div>
      )}

      {/* ─── Table ──────────────────────────────────────────────────── */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur border-b border-slate-200">
              <tr className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="w-10 px-4 py-3 text-left">
                  <input
                    type="checkbox"
                    checked={filtered.length > 0 && selected.size === filtered.length}
                    onChange={e => setSelected(e.target.checked ? new Set(filtered.map(p => p.id)) : new Set())}
                    className="w-3.5 h-3.5 rounded border-slate-300 accent-blue-600"
                  />
                </th>
                <SortableTh label="SKU"    sortKey="sku"    active={sortKey} dir={sortDir} onClick={toggleSort} />
                <th className="w-14 px-3 py-3"></th>
                <SortableTh label={t.inventory.table.product} sortKey="name"   active={sortKey} dir={sortDir} onClick={toggleSort} />
                <th className="px-4 py-3 text-left">{t.inventory.table.category}</th>
                <th className="px-4 py-3 text-center">{t.inventory.table.status}</th>
                <SortableTh label={t.inventory.table.price}   sortKey="price"  active={sortKey} dir={sortDir} onClick={toggleSort} align="right" />
                <SortableTh label={t.inventory.table.stock}   sortKey="stock"  active={sortKey} dir={sortDir} onClick={toggleSort} align="left" />
                <th className="px-4 py-3 text-left">{t.inventory.table.position}</th>
                <SortableTh label={t.inventory.table.value}   sortKey="value"  active={sortKey} dir={sortDir} onClick={toggleSort} align="right" />
                <th className="w-24 px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && Array.from({ length: 5 }).map((_, i) => (
                <tr key={`s-${i}`} className="animate-pulse">
                  <td colSpan={11} className="px-4 py-4">
                    <div className="h-8 bg-slate-100 rounded" />
                  </td>
                </tr>
              ))}

              {!loading && filtered.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-4 py-16 text-center">
                    <Box size={32} className="mx-auto mb-3 text-slate-300" />
                    <p className="text-sm text-slate-500">
                      {search || selectedCategoryId !== 'all' || stockFilter !== 'all' || sourceFilter !== 'all'
                        ? t.inventory.list.empty
                        : t.inventory.list.emptyAll}
                    </p>
                    {(search || selectedCategoryId !== 'all' || stockFilter !== 'all' || sourceFilter !== 'all') && (
                      <button
                        onClick={() => { setSearch(''); setSelectedCategoryId('all'); setStockFilter('all'); setSourceFilter('all'); }}
                        className="mt-2 text-xs text-blue-600 hover:text-blue-700 font-medium"
                      >
                        {t.inventory.list.clearFilter}
                      </button>
                    )}
                  </td>
                </tr>
              )}

              {!loading && productRows}
            </tbody>
          </table>
        </div>

        {!loading && filtered.length > pageSize && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-slate-200 bg-slate-50/70 text-xs text-slate-600">
            <span>
              แสดง {formatNumber((safePage - 1) * pageSize + 1)}–{formatNumber(Math.min(safePage * pageSize, filtered.length))} จาก {formatNumber(filtered.length)} รายการ
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1.5 rounded-md border border-slate-200 bg-white font-medium hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                {t.common.previous}
              </button>
              <span className="px-2 font-medium tabular-nums">
                {t.common.page} {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1.5 rounded-md border border-slate-200 bg-white font-medium hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                {t.common.next}
              </button>
            </div>
          </div>
        )}
      </section>

      <DeferredContent active={isModalOpen}><ProductModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          // Clear both source refs so the form re-inits clean next time
          setEditingProduct(null);
          setCopyFromProduct(null);
        }}
        onSave={handleSave}
        editingProduct={editingProduct}
        copyFromProduct={copyFromProduct}
        categories={categories}
      /></DeferredContent>

      <DeferredContent active={bulkEditOpen}><BulkEditProductsModal
        isOpen={bulkEditOpen}
        selectedProducts={selectedProducts}
        categories={categories}
        onClose={() => setBulkEditOpen(false)}
        onSave={handleBulkEditSave}
      /></DeferredContent>

      <DeferredContent active={isImportOpen}><ImportInventoryModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onImported={() => void load(true)}
        existingProducts={products}
        categories={categories}
      /></DeferredContent>

      <DeferredContent active={isSyncLogOpen}><SyncLogDrawer
        open={isSyncLogOpen}
        onClose={() => setIsSyncLogOpen(false)}
      /></DeferredContent>

      <DeferredContent active={isGroupManagerOpen}><ProductGroupManagerModal
        isOpen={isGroupManagerOpen}
        onClose={() => setIsGroupManagerOpen(false)}
        onChanged={() => void load(true)}
      /></DeferredContent>
    </div>
  );
}

// ─── Sub-components ──────────────────────────────────────────────────────

function IconBtn({ children, onClick, disabled, title }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean; title?: string }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className="p-2.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-900 hover:border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed transition"
    >
      {children}
    </button>
  );
}

function KpiCell({
  label, value, hint, accent, last,
}: { label: string; value: string; hint?: string; accent?: 'emerald' | 'amber' | 'red'; last?: boolean }) {
  const accentMap: Record<string, string> = {
    emerald: 'text-emerald-700',
    amber:   'text-amber-700',
    red:     'text-red-700',
  };
  return (
    <div className={`p-5 ${!last ? 'md:border-r border-slate-200' : ''}`}>
      <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-500 mb-2">{label}</div>
      <div className={`text-2xl font-semibold tracking-tight ${accent ? accentMap[accent] : 'text-slate-900'}`}>
        {value}
      </div>
      {hint && <div className="text-xs text-slate-500 mt-1.5">{hint}</div>}
    </div>
  );
}

function SelectField({
  icon, label, value, options, onChange,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="relative">
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        className="appearance-none bg-white border border-slate-200 rounded-lg pl-8 pr-9 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 outline-none cursor-pointer transition"
        aria-label={label}
      >
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">{icon}</span>
      <ChevronDown size={12} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
    </div>
  );
}

function SortableTh({
  label, sortKey, active, dir, onClick, align = 'left',
}: {
  label: string;
  sortKey: SortKey;
  active: SortKey;
  dir: 'asc' | 'desc';
  onClick: (key: SortKey) => void;
  align?: 'left' | 'right' | 'center';
}) {
  const isActive = active === sortKey;
  const alignCls = align === 'right' ? 'text-right justify-end' : align === 'center' ? 'text-center justify-center' : 'text-left';
  return (
    <th className={`px-4 py-3 ${alignCls}`}>
      <button
        onClick={() => onClick(sortKey)}
        className={`inline-flex items-center gap-1 ${alignCls} ${
          isActive ? 'text-slate-900' : 'text-slate-500 hover:text-slate-700'
        } transition`}
      >
        {label}
        {isActive
          ? (dir === 'asc' ? <ArrowUp size={10} /> : <ArrowDown size={10} />)
          : <ArrowUpDown size={10} className="opacity-30" />
        }
      </button>
    </th>
  );
}

function StockCell({
  qty, reorder, unit, statusMeta, statusLabel, reserved, lastSyncedAt,
}: {
  qty: number;
  reorder: number;
  unit: string;
  statusMeta: typeof STATUS_META[StockStatus];
  statusLabel: string;
  reserved: number;
  lastSyncedAt?: string | null;
}) {
  const maxScale = Math.max(reorder * 3, 50, qty);
  const pct = Math.min(100, Math.max(0, (qty / maxScale) * 100));

  return (
    <div className="min-w-[150px]">
      <div className="flex items-baseline gap-2">
        <span className={`text-sm font-semibold ${statusMeta.text}`}>{formatNumber(qty)}</span>
        <span className="text-xs text-slate-500">{unit}</span>
        <span className={`ml-auto inline-flex items-center gap-1 text-[10px] font-medium ${statusMeta.text}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} />
          {statusLabel}
        </span>
      </div>
      <div className="mt-1.5 h-1 rounded-full bg-slate-100 overflow-hidden">
        <div className={`h-full rounded-full ${statusMeta.bar} transition-all`} style={{ width: `${pct}%` }} />
      </div>
      <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1">
        <span>min {reorder}</span>
        {reserved > 0 && <span className="text-amber-600">จอง {reserved}</span>}
      </div>
      {lastSyncedAt && (
        <div
          className="text-[10px] text-emerald-700 mt-1 flex items-center gap-1"
          title={`Sync จาก Google Sheet: ${new Date(lastSyncedAt).toLocaleString('th-TH')}`}
        >
          <RefreshCw size={9} className="text-emerald-600" />
          อัปเดท {relativeTime(lastSyncedAt)}
        </div>
      )}
    </div>
  );
}

function ExpandedRow({
  p,
  warehouses,
  canEditSupplier,
}: {
  p: ProductWithInventory;
  warehouses: Warehouse[];
  canEditSupplier: boolean;
}) {
  const listPrice = Number(p.price);
  const effective = getEffectivePrice(p);
  const hasDisc = effective < listPrice;
  const discVal = Number(p.discount_value ?? 0);
  const supplierItem = isSupplierProduct(p);
  return (
    <div className="space-y-4">
      {supplierItem && (
        <SupplierLinkCard productId={p.id} spec={p.spec} canEdit={canEditSupplier} />
      )}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
      <div>
        <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-500 mb-2">รายละเอียด</div>
        <dl className="space-y-1.5 text-xs">
          <DetailRow label="ID"       value={<code className="font-mono text-slate-700">{p.id.slice(0, 8)}…</code>} />
          <DetailRow label="Cost"     value={p.cost ? formatTHB(Number(p.cost)) : '—'} />
          <DetailRow
            label="ราคาตั้ง"
            value={
              hasDisc ? (
                <span className="line-through text-slate-400">{formatTHB(listPrice)}</span>
              ) : (
                formatTHB(listPrice)
              )
            }
          />
          {hasDisc && (
            <DetailRow
              label="ส่วนลด"
              value={
                <span className="text-rose-600 font-semibold">
                  {p.discount_type === 'percent' ? `-${discVal}%` : `-${formatTHB(discVal)}`}
                </span>
              }
            />
          )}
          {hasDisc && (
            <DetailRow
              label="ราคาขายจริง"
              value={<span className="text-rose-600 font-bold">{formatTHB(effective)}</span>}
            />
          )}
          <DetailRow label="Weight"   value={p.weight_kg ? `${p.weight_kg} kg` : '—'} />
          <DetailRow
            label="ขั้นต่ำสั่งซื้อ"
            value={
              <span className="font-mono text-slate-900 font-medium">
                {formatNumber(Number((p as { min_order_qty?: number }).min_order_qty ?? 1))}{' '}
                <span className="text-slate-400 font-normal">{p.unit}</span>
              </span>
            }
          />
          <DetailRow
            label="Feature"
            value={
              p.feature_tags && p.feature_tags.length > 0 ? (
                <div className="flex flex-wrap gap-1 justify-end">
                  {p.feature_tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              ) : (
                '—'
              )
            }
          />
          <DetailRow
            label="ตัวเลือกเว็บ (ข้อ 3)"
            value={(() => {
              const sfOpt = summarizeStorefrontOptions(p.spec);
              if (sfOpt.kind === 'hidden') {
                return (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                    ปิดไม่แสดงบนหน้าเว็บ
                  </span>
                );
              }
              if (sfOpt.kind === 'custom') {
                return (
                  <div className="flex flex-wrap gap-1 justify-end">
                    {sfOpt.labels.map((lbl) => (
                      <span
                        key={lbl}
                        className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-50 text-sky-700 border border-sky-200"
                      >
                        {lbl}
                      </span>
                    ))}
                  </div>
                );
              }
              return <span className="text-slate-400">อัตโนมัติ (ตามตระกูลสินค้า)</span>;
            })()}
          />
          <DetailRow label="Created"  value={new Date(p.created_at).toLocaleDateString('th-TH')} />
        </dl>
      </div>

      <div>
        <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-500 mb-2">สต๊อกแยกตามคลัง</div>
        <div className="space-y-1.5">
          {p.inventory.length === 0 && <div className="text-xs text-slate-400">ไม่มีข้อมูลคลัง</div>}
          {p.inventory.map(inv => {
            const wh = warehouses.find(w => w.id === inv.warehouse_id);
            return (
              <div key={inv.id} className="flex items-center justify-between text-xs">
                <span className="text-slate-600">
                  <Box size={11} className="inline mr-1 text-slate-400" />
                  {wh?.name ?? 'Unknown'}
                  {inv.shelf && <span className="text-slate-400 ml-2">@ {inv.shelf}{inv.row_no ? `-${inv.row_no}` : ''}</span>}
                </span>
                <span className="font-mono text-slate-900 font-medium">
                  {formatNumber(inv.quantity)} <span className="text-slate-400 font-normal">{p.unit}</span>
                  {inv.reserved > 0 && <span className="text-amber-600 ml-2">(จอง {inv.reserved})</span>}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div>
        <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-500 mb-2">Tags</div>
        <div className="flex flex-wrap gap-1.5 mb-3">
          {p.tags.length === 0 ? (
            <span className="text-xs text-slate-400">ไม่มี tags</span>
          ) : (
            p.tags.map(t => (
              <span key={t} className="px-2 py-0.5 rounded text-[10px] bg-slate-100 border border-slate-200 text-slate-700 font-medium">
                {t}
              </span>
            ))
          )}
        </div>

        {p.description_th && (
          <>
            <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-500 mb-2">คำอธิบาย</div>
            <p className="text-xs text-slate-600 leading-relaxed">{p.description_th}</p>
          </>
        )}
      </div>
      </div>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-slate-900 text-right font-medium">{value}</dd>
    </div>
  );
}
