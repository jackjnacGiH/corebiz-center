import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  CloudDownload,
  Edit2,
  FolderTree,
  Globe,
  History,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Save,
  Settings2,
  Square,
  Trash2,
} from 'lucide-react';
import { categoriesApi, warehousesApi } from '../lib/api';
import { CK, invalidateList } from '../lib/cache';
import { useAuth } from '../lib/AuthProvider';
import { canWrite } from '../lib/permissions';
import type { Category, Warehouse } from '../lib/database.types';
import {
  SUNRISE_ALL_CATEGORY_IDS,
  SUNRISE_PILOT_CATEGORY_IDS,
  buildCategoryHierarchyOptions,
  supplierCategoryMapsApi,
  supplierSourcesApi,
  supplierSyncRunsApi,
  type SupplierAdapterType,
  type SupplierCategoryMap,
  type SupplierPriceBasis,
  type SupplierRoundingMode,
  type SupplierSource,
  type SupplierSourceConfig,
  type SupplierSyncMode,
  type SupplierSyncRun,
  type SupplierSyncRunStatus,
  type SyncTriggerResponse,
} from '../lib/supplier-sync-api';
import PageHeader from '../components/PageHeader';
import StatTile from '../components/StatTile';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

const ADAPTER_LABELS: Record<SupplierAdapterType, string> = {
  woocommerce_store_api: 'WooCommerce Store API',
  shopify_json: 'Shopify Products JSON',
  custom_feed: 'Custom Feed (JSON/XML)',
};

const RUN_STATUS_META: Record<SupplierSyncRunStatus, { label: string; cls: string }> = {
  running: { label: 'กำลังทำงาน', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  partial: { label: 'ดำเนินการบางส่วน', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  success: { label: 'สำเร็จ', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  skipped: { label: 'ข้าม (ไม่เปลี่ยนแปลง)', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  error: { label: 'ผิดพลาด', cls: 'bg-red-50 text-red-700 border-red-200' },
};

const TRIGGER_LABELS: Record<string, string> = {
  cron: 'Cron อัตโนมัติ',
  manual: 'กดซิงค์เอง',
  cli: 'CLI Script',
};

type ScopePreset = 'pilot' | 'all' | 'custom';

function detectScopePreset(ids: number[] | undefined): ScopePreset {
  if (!ids || ids.length === 0) return 'all';
  if (ids.length === 1 && ids[0] === 115) return 'pilot';
  const set = new Set(ids);
  if (SUNRISE_ALL_CATEGORY_IDS.every((id) => set.has(id)) && set.size === SUNRISE_ALL_CATEGORY_IDS.length) {
    return 'all';
  }
  return 'custom';
}

function previewSupplierPricing(
  basePrice: number,
  markupPercent: number,
  discountPercent: number,
  step: number,
  mode: SupplierRoundingMode,
): { listPrice: number; netPrice: number } {
  const raw = basePrice * (1 + markupPercent / 100);
  const safeStep = Math.max(1, step || 1);
  let listPrice = raw;
  if (mode === 'ceil') listPrice = Math.ceil(raw / safeStep) * safeStep;
  else if (mode === 'round') listPrice = Math.round(raw / safeStep) * safeStep;
  else if (mode === 'floor') listPrice = Math.floor(raw / safeStep) * safeStep;
  const netPrice = Math.max(0, listPrice * (1 - discountPercent / 100));
  return {
    listPrice: Math.round(listPrice * 100) / 100,
    netPrice: Math.round(netPrice * 100) / 100,
  };
}

function isCloudflare403Error(message: string | null | undefined): boolean {
  if (!message) return false;
  return /\b403\b|HTTP\s*403|cloudflare/i.test(message);
}

function Cloudflare403Banner({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={cn(
        'rounded-lg border border-amber-300 bg-amber-50 text-amber-950 flex items-start gap-2.5',
        compact ? 'px-3 py-2.5 text-xs' : 'px-4 py-3 text-sm',
      )}
    >
      <AlertTriangle size={compact ? 15 : 17} className="mt-0.5 flex-shrink-0 text-amber-600" />
      <div className="space-y-1">
        <div className="font-bold text-amber-900">
          ถูกบล็อกโดย Cloudflare / WAF ของเว็บพาร์ทเนอร์ (HTTP 403)
        </div>
        <p className="text-amber-900/90 leading-relaxed">
          ระบบ Cloudflare/WAF ของเว็บพาร์ทเนอร์บล็อกการเชื่อมต่อจาก IP ของ Cloud Datacenter (Supabase Edge Function)
          แนะนำให้รันคำสั่ง{' '}
          <code className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-200 font-mono text-[11px] text-amber-950">
            node scripts/sync-supplier-local.mjs --apply
          </code>{' '}
          จากเครื่อง PC ในออฟฟิศ (Thailand IP) หรือติดต่อฝ่าย IT ของพาร์ทเนอร์เพื่อขอ Whitelist IP / Dealer Feed URL
        </p>
      </div>
    </div>
  );
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('th-TH', {
    dateStyle: 'short',
    timeStyle: 'medium',
  });
}

function formatDuration(startIso: string, endIso: string | null): string {
  if (!endIso) return '—';
  const ms = Math.max(0, new Date(endIso).getTime() - new Date(startIso).getTime());
  if (ms < 1000) return `${ms} ms`;
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec} วิ`;
  const min = Math.floor(sec / 60);
  return `${min} น. ${sec % 60} วิ`;
}

function parseCategoryIdList(raw: string): number[] {
  return Array.from(
    new Set(
      raw
        .split(/[\s,]+/)
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0),
    ),
  );
}

interface SourceFormState {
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
  root_category_id: number;
  scope_preset: ScopePreset;
  custom_category_ids_text: string;
  include_gallery: boolean;
  concurrency: number;
  per_page: number;
}

function buildSourceFormState(
  source: SupplierSource | null,
  warehouses: Warehouse[],
): SourceFormState {
  if (!source) {
    const defaultSupplierWh =
      warehouses.find((w) => !w.is_default)?.id ?? warehouses[0]?.id ?? '';
    return {
      code: '',
      name: '',
      adapter_type: 'woocommerce_store_api',
      base_url: 'https://',
      sku_prefix: '',
      warehouse_id: defaultSupplierWh,
      price_basis: 'list_price',
      markup_percent: 80,
      discount_percent: 15,
      price_rounding_step: 10,
      price_rounding_mode: 'ceil',
      cost_discount_percent: 0,
      schedule_cron: '0 17 * * 0',
      is_active: true,
      root_category_id: 29,
      scope_preset: 'pilot',
      custom_category_ids_text: '115',
      include_gallery: true,
      concurrency: 5,
      per_page: 100,
    };
  }
  const cfg = (source.config ?? {}) as SupplierSourceConfig;
  const activeIds = Array.isArray(cfg.active_category_ids)
    ? cfg.active_category_ids.map(Number).filter((n) => Number.isFinite(n) && n > 0)
    : [];
  const preset = detectScopePreset(activeIds);
  return {
    code: source.code,
    name: source.name,
    adapter_type: source.adapter_type,
    base_url: source.base_url,
    sku_prefix: source.sku_prefix,
    warehouse_id: source.warehouse_id,
    price_basis: source.price_basis,
    markup_percent: Number(source.markup_percent ?? 0),
    discount_percent: Number(source.discount_percent ?? 0),
    price_rounding_step: Number(source.price_rounding_step ?? 10),
    price_rounding_mode: source.price_rounding_mode,
    cost_discount_percent: Number(source.cost_discount_percent ?? 0),
    schedule_cron: source.schedule_cron,
    is_active: source.is_active,
    root_category_id: Number(cfg.root_category_id ?? 29),
    scope_preset: preset,
    custom_category_ids_text: activeIds.join(', '),
    include_gallery: cfg.include_gallery !== false,
    concurrency: Number(cfg.concurrency ?? 5),
    per_page: Number(cfg.per_page ?? 100),
  };
}

interface SyncLiveProgress {
  mode: SupplierSyncMode;
  run_id: string | null;
  status: string;
  batch: number;
  next_page: number;
  total_pages: number | null;
  fetched_count: number;
  created_count: number;
  updated_count: number;
  unchanged_count: number;
  archived_count: number;
  images_mirrored: number;
  skipped_reason?: string | null;
}

export default function SupplierSync() {
  const { profile } = useAuth();
  const canEdit = canWrite(profile?.role);

  const [sources, setSources] = useState<SupplierSource[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [categoryMaps, setCategoryMaps] = useState<SupplierCategoryMap[]>([]);
  const [runs, setRuns] = useState<SupplierSyncRun[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);

  const [loading, setLoading] = useState(true);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Source create/edit modal
  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [editingSource, setEditingSource] = useState<SupplierSource | null>(null);
  const [sourceForm, setSourceForm] = useState<SourceFormState>(() =>
    buildSourceFormState(null, []),
  );
  const [savingSource, setSavingSource] = useState(false);
  const [sourceModalErr, setSourceModalErr] = useState<string | null>(null);

  // Category map inline edit & add
  const [mapDrafts, setMapDrafts] = useState<
    Record<string, { target_category_id: string; priority: number; is_active: boolean }>
  >({});
  const [savingMapId, setSavingMapId] = useState<string | null>(null);
  const [newMapOpen, setNewMapOpen] = useState(false);
  const [newMapForm, setNewMapForm] = useState({
    external_category_id: '',
    external_category_slug: '',
    external_category_name: '',
    target_category_id: '',
    priority: 50,
  });

  // Live sync progress
  const [syncRunning, setSyncRunning] = useState(false);
  const [liveProgress, setLiveProgress] = useState<SyncLiveProgress | null>(null);
  const stopSyncRef = useRef(false);

  // Expanded run history row
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);

  const selectedSource = useMemo(
    () => sources.find((s) => s.id === selectedSourceId) ?? sources[0] ?? null,
    [sources, selectedSourceId],
  );

  const categoryOptions = useMemo(
    () => buildCategoryHierarchyOptions(categories),
    [categories],
  );

  const warehouseMap = useMemo(
    () => new Map(warehouses.map((w) => [w.id, w])),
    [warehouses],
  );

  const loadBase = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const [srcs, cats, whs] = await Promise.all([
        supplierSourcesApi.list(),
        categoriesApi.list(),
        warehousesApi.list(),
      ]);
      setSources(srcs);
      setCategories(cats);
      setWarehouses(whs);
      setSelectedSourceId((prev) =>
        prev && srcs.some((s) => s.id === prev) ? prev : (srcs[0]?.id ?? ''),
      );
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSourceDetails = useCallback(async (sourceId: string) => {
    if (!sourceId) {
      setCategoryMaps([]);
      setRuns([]);
      return;
    }
    setDetailsLoading(true);
    try {
      const [maps, runRows] = await Promise.all([
        supplierCategoryMapsApi.listBySupplier(sourceId),
        supplierSyncRunsApi.list(sourceId, 30),
      ]);
      setCategoryMaps(maps);
      setRuns(runRows);
      setMapDrafts(
        Object.fromEntries(
          maps.map((m) => [
            m.id,
            {
              target_category_id: m.target_category_id,
              priority: m.priority,
              is_active: m.is_active,
            },
          ]),
        ),
      );
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setDetailsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBase();
  }, [loadBase]);

  useEffect(() => {
    if (selectedSource?.id) {
      void loadSourceDetails(selectedSource.id);
    }
  }, [selectedSource?.id, loadSourceDetails]);

  function openCreateSourceModal() {
    setEditingSource(null);
    setSourceForm(buildSourceFormState(null, warehouses));
    setSourceModalErr(null);
    setSourceModalOpen(true);
  }

  function openEditSourceModal(source: SupplierSource) {
    setEditingSource(source);
    setSourceForm(buildSourceFormState(source, warehouses));
    setSourceModalErr(null);
    setSourceModalOpen(true);
  }

  async function handleSaveSource(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setSourceModalErr(null);
    const cleanCode = sourceForm.code.trim().toLowerCase();
    const cleanName = sourceForm.name.trim();
    const cleanUrl = sourceForm.base_url.trim().replace(/\/+$/, '');
    if (!cleanCode || !/^[a-z0-9_-]+$/.test(cleanCode)) {
      setSourceModalErr('รหัสแหล่งสินค้า (code) ต้องเป็นตัวพิมพ์เล็ก a-z, ตัวเลข, - หรือ _ เท่านั้น');
      return;
    }
    if (!cleanName || !cleanUrl.startsWith('http')) {
      setSourceModalErr('กรุณากรอกชื่อแหล่งสินค้าและ Base URL (https://...) ให้ถูกต้อง');
      return;
    }
    if (!sourceForm.warehouse_id) {
      setSourceModalErr('กรุณาเลือกคลังสินค้าปลายทาง');
      return;
    }

    let activeCategoryIds: number[] = [];
    if (sourceForm.scope_preset === 'pilot') {
      activeCategoryIds = [...SUNRISE_PILOT_CATEGORY_IDS];
    } else if (sourceForm.scope_preset === 'all') {
      activeCategoryIds = [...SUNRISE_ALL_CATEGORY_IDS];
    } else {
      activeCategoryIds = parseCategoryIdList(sourceForm.custom_category_ids_text);
    }

    const baseConfig = (editingSource?.config ?? {}) as SupplierSourceConfig;
    const nextConfig: SupplierSourceConfig = {
      ...baseConfig,
      root_category_id: Number(sourceForm.root_category_id) || 29,
      active_category_ids: activeCategoryIds,
      include_gallery: sourceForm.include_gallery,
      concurrency: Math.max(1, Math.min(10, Number(sourceForm.concurrency) || 5)),
      per_page: Math.max(10, Math.min(100, Number(sourceForm.per_page) || 100)),
    };

    setSavingSource(true);
    try {
      if (editingSource) {
        const updated = await supplierSourcesApi.update(editingSource.id, {
          name: cleanName,
          adapter_type: sourceForm.adapter_type,
          base_url: cleanUrl,
          sku_prefix: sourceForm.sku_prefix.trim(),
          warehouse_id: sourceForm.warehouse_id,
          price_basis: sourceForm.price_basis,
          markup_percent: Number(sourceForm.markup_percent),
          discount_percent: Number(sourceForm.discount_percent),
          price_rounding_step: Math.max(1, Math.floor(Number(sourceForm.price_rounding_step) || 1)),
          price_rounding_mode: sourceForm.price_rounding_mode,
          cost_discount_percent: Number(sourceForm.cost_discount_percent),
          schedule_cron: sourceForm.schedule_cron.trim() || '0 17 * * 0',
          is_active: sourceForm.is_active,
          config: nextConfig,
        });
        setSources((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
        setNotice(`บันทึกการตั้งค่า "${updated.name}" เรียบร้อย`);
      } else {
        const created = await supplierSourcesApi.create({
          code: cleanCode,
          name: cleanName,
          adapter_type: sourceForm.adapter_type,
          base_url: cleanUrl,
          sku_prefix: sourceForm.sku_prefix.trim(),
          warehouse_id: sourceForm.warehouse_id,
          price_basis: sourceForm.price_basis,
          markup_percent: Number(sourceForm.markup_percent),
          discount_percent: Number(sourceForm.discount_percent),
          price_rounding_step: Math.max(1, Math.floor(Number(sourceForm.price_rounding_step) || 1)),
          price_rounding_mode: sourceForm.price_rounding_mode,
          cost_discount_percent: Number(sourceForm.cost_discount_percent),
          schedule_cron: sourceForm.schedule_cron.trim() || '0 17 * * 0',
          is_active: sourceForm.is_active,
          config: nextConfig,
        });
        setSources((prev) => [...prev, created]);
        setSelectedSourceId(created.id);
        setNotice(`เพิ่มเว็บพาร์ทเนอร์ "${created.name}" สำเร็จ`);
      }
      setSourceModalOpen(false);
    } catch (error) {
      setSourceModalErr((error as Error).message);
    } finally {
      setSavingSource(false);
    }
  }

  async function handleSaveMapRow(mapId: string) {
    if (!canEdit) return;
    const draft = mapDrafts[mapId];
    if (!draft) return;
    setSavingMapId(mapId);
    setErr(null);
    try {
      const updated = await supplierCategoryMapsApi.update(mapId, {
        target_category_id: draft.target_category_id,
        priority: Number(draft.priority) || 50,
        is_active: draft.is_active,
      });
      setCategoryMaps((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setNotice('บันทึก Category Mapping แล้ว');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSavingMapId(null);
    }
  }

  async function handleCreateMap(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || !selectedSource) return;
    if (!newMapForm.external_category_id.trim() || !newMapForm.target_category_id) {
      setErr('กรุณาระบุ External Category ID และหมวดหมู่ปลายทาง J-NaC');
      return;
    }
    setSavingMapId('new');
    setErr(null);
    try {
      await supplierCategoryMapsApi.upsert({
        supplier_id: selectedSource.id,
        external_category_id: newMapForm.external_category_id.trim(),
        external_category_slug: newMapForm.external_category_slug.trim() || null,
        external_category_name: newMapForm.external_category_name.trim() || null,
        target_category_id: newMapForm.target_category_id,
        priority: Number(newMapForm.priority) || 50,
        is_active: true,
      });
      setNewMapOpen(false);
      setNewMapForm({
        external_category_id: '',
        external_category_slug: '',
        external_category_name: '',
        target_category_id: categoryOptions[0]?.id ?? '',
        priority: 50,
      });
      await loadSourceDetails(selectedSource.id);
      setNotice('เพิ่ม Category Mapping เรียบร้อย');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSavingMapId(null);
    }
  }

  async function handleDeleteMap(row: SupplierCategoryMap) {
    if (!canEdit || !selectedSource) return;
    if (!window.confirm(`ลบ mapping หมวด ${row.external_category_id} (${row.external_category_name ?? ''})?`)) return;
    setErr(null);
    try {
      await supplierCategoryMapsApi.remove(row.id);
      await loadSourceDetails(selectedSource.id);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function handleTriggerSync(mode: SupplierSyncMode) {
    if (!canEdit || !selectedSource || syncRunning) return;
    setSyncRunning(true);
    stopSyncRef.current = false;
    setErr(null);
    setNotice(null);

    let resumeRunId: string | undefined;
    let batch = 0;

    setLiveProgress({
      mode,
      run_id: null,
      status: 'running',
      batch: 0,
      next_page: 1,
      total_pages: null,
      fetched_count: 0,
      created_count: 0,
      updated_count: 0,
      unchanged_count: 0,
      archived_count: 0,
      images_mirrored: 0,
    });

    try {
      while (true) {
        batch += 1;
        const res: SyncTriggerResponse = await supplierSyncRunsApi.triggerSync({
          supplier_id: selectedSource.id,
          supplier_code: selectedSource.code,
          mode,
          resume_run_id: resumeRunId,
          max_pages_per_call: 8,
        });

        setLiveProgress({
          mode,
          run_id: res.run_id,
          status: res.status,
          batch,
          next_page: res.next_page,
          total_pages: res.total_pages,
          fetched_count: res.fetched_count,
          created_count: res.created_count,
          updated_count: res.updated_count,
          unchanged_count: res.unchanged_count,
          archived_count: res.archived_count,
          images_mirrored: res.images_mirrored,
          skipped_reason: res.skipped_reason,
        });

        if (res.status !== 'partial' || !res.resume_run_id) {
          if (res.status === 'skipped') {
            setNotice(
              `ข้ามการซิงค์ (${mode.toUpperCase()}): ${res.skipped_reason ?? 'ข้อมูลต้นทางยังไม่เปลี่ยนแปลง'}`,
            );
          } else {
            setNotice(
              `ซิงค์ ${selectedSource.name} (${mode.toUpperCase()}) เสร็จสิ้น — ดึง ${res.fetched_count} / เพิ่ม ${res.created_count} / อัปเดต ${res.updated_count} / รูปใหม่ ${res.images_mirrored}`,
            );
          }
          break;
        }

        if (stopSyncRef.current) {
          setNotice(
            `หยุดพักการซิงค์ชั่วคราวที่หน้า ${res.next_page}${res.total_pages ? `/${res.total_pages}` : ''} (Run ID: ${res.run_id.slice(0, 8)}…)`,
          );
          break;
        }

        resumeRunId = res.resume_run_id;
      }

      invalidateList(CK.products);
      await Promise.all([loadBase(), loadSourceDetails(selectedSource.id)]);
    } catch (e) {
      setErr((e as Error).message);
      await loadSourceDetails(selectedSource.id);
    } finally {
      setSyncRunning(false);
      stopSyncRef.current = false;
    }
  }

  const latestRun = runs[0] ?? null;
  const showTop403Banner =
    isCloudflare403Error(err) ||
    (latestRun?.status === 'error' && isCloudflare403Error(latestRun.error_message));
  const pricingSample = useMemo(
    () =>
      previewSupplierPricing(
        1000,
        Number(sourceForm.markup_percent || 0),
        Number(sourceForm.discount_percent || 0),
        Number(sourceForm.price_rounding_step || 10),
        sourceForm.price_rounding_mode,
      ),
    [
      sourceForm.markup_percent,
      sourceForm.discount_percent,
      sourceForm.price_rounding_step,
      sourceForm.price_rounding_mode,
    ],
  );

  return (
    <div className="animate-fade-in space-y-6">
      <PageHeader
        title="ซิงค์สินค้าตัวแทน (Multi-Supplier Sync)"
        subtitle="จัดการเว็บพาร์ทเนอร์ สูตรคำนวณราคา หมวดหมู่สินค้า และซิงค์สต็อกอัตโนมัติ"
        icon={<CloudDownload size={20} />}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void loadBase();
                if (selectedSource?.id) void loadSourceDetails(selectedSource.id);
              }}
              disabled={loading || syncRunning}
              className="gap-1.5"
            >
              <RefreshCw size={14} className={cn((loading || detailsLoading) && 'animate-spin')} />
              รีโหลด
            </Button>
            {canEdit && (
              <Button
                size="sm"
                onClick={openCreateSourceModal}
                disabled={syncRunning}
                className="gap-1.5 bg-indigo-600 hover:bg-indigo-700"
              >
                <Plus size={14} />
                เพิ่มเว็บพาร์ทเนอร์ใหม่
              </Button>
            )}
          </>
        }
      />

      {err && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-start gap-2">
          <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" />
          <span>{err}</span>
        </div>
      )}

      {showTop403Banner && <Cloudflare403Banner />}

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-start gap-2">
          <CheckCircle2 size={16} className="mt-0.5 flex-shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      {/* ── KPI Summary for selected source ───────────────────────────── */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatTile
          icon={<Globe size={20} />}
          label="เว็บพาร์ทเนอร์ที่เปิดใช้งาน"
          value={`${sources.filter((s) => s.is_active).length} / ${sources.length}`}
          tone="indigo"
          sublabel={selectedSource ? `กำลังดู: ${selectedSource.name}` : 'ยังไม่มีข้อมูล'}
        />
        <StatTile
          icon={<FolderTree size={20} />}
          label="Category Mapping"
          value={String(categoryMaps.filter((m) => m.is_active).length)}
          tone="violet"
          sublabel={`ทั้งหมด ${categoryMaps.length} หมวดปลายทาง`}
        />
        <StatTile
          icon={<Clock size={20} />}
          label="ซิงค์ล่าสุด"
          value={selectedSource?.last_sync_at ? formatDateTime(selectedSource.last_sync_at) : 'ยังไม่เคยซิงค์'}
          tone="blue"
          compact
          sublabel={`Cron: ${selectedSource?.schedule_cron ?? '0 17 * * 0'}`}
        />
        <StatTile
          icon={<History size={20} />}
          label="ผลรอบล่าสุด"
          value={
            latestRun
              ? `${latestRun.fetched_count.toLocaleString('th-TH')} รายการ`
              : '—'
          }
          tone={latestRun?.status === 'error' ? 'rose' : 'emerald'}
          sublabel={
            latestRun
              ? `${RUN_STATUS_META[latestRun.status]?.label ?? latestRun.status} · +${latestRun.created_count} / ~${latestRun.updated_count}`
              : 'ยังไม่มีประวัติการซิงค์'
          }
        />
      </section>

      {/* ── Supplier Source Cards ──────────────────────────────────────── */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-600">
            แหล่งสินค้าตัวแทน (Supplier Sources)
          </h2>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="h-40 rounded-xl border border-slate-200 bg-white animate-pulse" />
            ))}
          </div>
        ) : sources.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-slate-500">
              ยังไม่มีแหล่งสินค้าตัวแทน — กด "เพิ่มเว็บพาร์ทเนอร์ใหม่" เพื่อเริ่มต้น
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {sources.map((src) => {
              const isSelected = selectedSource?.id === src.id;
              const wh = warehouseMap.get(src.warehouse_id);
              const activeCats = Array.isArray(src.config?.active_category_ids)
                ? src.config.active_category_ids
                : [];
              const preset = detectScopePreset(activeCats.map(Number));
              const sample = previewSupplierPricing(
                1000,
                Number(src.markup_percent),
                Number(src.discount_percent),
                Number(src.price_rounding_step),
                src.price_rounding_mode,
              );

              return (
                <Card
                  key={src.id}
                  onClick={() => setSelectedSourceId(src.id)}
                  className={cn(
                    'cursor-pointer transition border-2 gap-0 py-4',
                    isSelected
                      ? 'border-indigo-500 ring-2 ring-indigo-500/10 shadow-sm'
                      : 'border-slate-200 hover:border-indigo-200',
                  )}
                >
                  <CardContent className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-base font-bold text-slate-900 truncate">
                            {src.name}
                          </h3>
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded-full text-[10px] font-bold border',
                              src.is_active
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-500 border-slate-200',
                            )}
                          >
                            {src.is_active ? 'Active' : 'Paused'}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold border border-indigo-200">
                            {ADAPTER_LABELS[src.adapter_type] ?? src.adapter_type}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-1 flex items-center gap-2 flex-wrap">
                          <code className="font-mono text-indigo-600 font-semibold">{src.code}</code>
                          <span>·</span>
                          <span className="truncate">{src.base_url}</span>
                        </div>
                      </div>
                      {canEdit && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditSourceModal(src);
                          }}
                          className="h-8 gap-1 text-xs"
                        >
                          <Edit2 size={12} />
                          ตั้งค่า
                        </Button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1">
                      <div className="rounded-md bg-slate-50 border border-slate-200/80 px-2.5 py-1.5">
                        <div className="text-[10px] text-slate-500">SKU Prefix</div>
                        <div className="font-mono font-bold text-slate-900">
                          {src.sku_prefix || '—'}
                        </div>
                      </div>
                      <div className="rounded-md bg-slate-50 border border-slate-200/80 px-2.5 py-1.5">
                        <div className="text-[10px] text-slate-500">สูตรราคา (ฐาน 1,000)</div>
                        <div className="font-semibold text-slate-900 tabular-nums">
                          {sample.listPrice.toLocaleString()} →{' '}
                          <span className="text-rose-600">{sample.netPrice.toLocaleString()}</span>
                        </div>
                      </div>
                      <div className="rounded-md bg-slate-50 border border-slate-200/80 px-2.5 py-1.5">
                        <div className="text-[10px] text-slate-500">คลังปลายทาง</div>
                        <div className="font-medium text-slate-900 truncate">
                          {wh?.code ?? '—'}
                        </div>
                      </div>
                      <div className="rounded-md bg-slate-50 border border-slate-200/80 px-2.5 py-1.5">
                        <div className="text-[10px] text-slate-500">ขอบเขตหมวด</div>
                        <div className="font-semibold text-slate-900 truncate">
                          {preset === 'pilot'
                            ? 'ทดลอง [115]'
                            : preset === 'all'
                              ? `ทุกหมวด (${activeCats.length || 11})`
                              : `กำหนดเอง (${activeCats.length})`}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {selectedSource && (
        <>
          {/* ── Manual Sync Trigger & Live Progress ───────────────────── */}
          <Card className="border-indigo-200/80">
            <CardHeader className="pb-3">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div>
                  <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Play size={16} className="text-indigo-600" />
                    สั่งซิงค์สินค้า: {selectedSource.name}
                  </CardTitle>
                  <p className="text-xs text-slate-500 mt-1">
                    <strong>Delta</strong> ตรวจสอบเฉพาะสินค้าที่เปลี่ยนแปลง (รองรับ 304 Not Modified) ·{' '}
                    <strong>Full</strong> สแกนทุกหน้าในขอบเขตหมวดหมู่และตรวจสอบรายการที่หายไปอัตโนมัติ
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {syncRunning ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        stopSyncRef.current = true;
                      }}
                      className="gap-1.5 border-red-200 text-red-700 hover:bg-red-50"
                    >
                      <Square size={14} />
                      หยุดหลังจบรอบหน้านี้
                    </Button>
                  ) : (
                    <>
                      <Button
                        type="button"
                        disabled={!canEdit || !selectedSource.is_active}
                        onClick={() => void handleTriggerSync('delta')}
                        className="gap-1.5 bg-indigo-600 hover:bg-indigo-700"
                      >
                        <RefreshCw size={14} />
                        ซิงค์ทันที (Delta)
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={!canEdit || !selectedSource.is_active}
                        onClick={() => void handleTriggerSync('full')}
                        className="gap-1.5 border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                      >
                        <CloudDownload size={14} />
                        ซิงค์เต็มรอบ (Full)
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </CardHeader>

            {liveProgress && (
              <CardContent className="pt-0">
                <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-indigo-900">
                      {syncRunning && <Loader2 size={14} className="animate-spin text-indigo-600" />}
                      <span>
                        โหมด {liveProgress.mode.toUpperCase()} · Batch #{liveProgress.batch}
                        {liveProgress.run_id && (
                          <span className="ml-2 font-mono text-indigo-600">
                            ({liveProgress.run_id.slice(0, 8)}…)
                          </span>
                        )}
                      </span>
                    </div>
                    <span className="font-semibold text-indigo-800 tabular-nums">
                      {liveProgress.total_pages
                        ? `หน้า ${Math.min(liveProgress.next_page, liveProgress.total_pages)} / ${liveProgress.total_pages}`
                        : `หน้าถัดไป: ${liveProgress.next_page}`}
                    </span>
                  </div>

                  {liveProgress.total_pages && liveProgress.total_pages > 0 && (
                    <div className="h-2 w-full rounded-full bg-indigo-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-indigo-600 transition-all duration-300"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round(
                              ((liveProgress.status === 'success'
                                ? liveProgress.total_pages
                                : Math.max(0, liveProgress.next_page - 1)) /
                                liveProgress.total_pages) *
                                100,
                            ),
                          )}%`,
                        }}
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-xs">
                    <MiniCounter label="ดึงมา" value={liveProgress.fetched_count} />
                    <MiniCounter label="สร้างใหม่" value={liveProgress.created_count} tone="emerald" />
                    <MiniCounter label="อัปเดต" value={liveProgress.updated_count} tone="blue" />
                    <MiniCounter label="ไม่เปลี่ยน" value={liveProgress.unchanged_count} />
                    <MiniCounter label="ปิด/หาย" value={liveProgress.archived_count} tone="amber" />
                    <MiniCounter label="รูปที่ Mirror" value={liveProgress.images_mirrored} tone="violet" />
                  </div>
                </div>
              </CardContent>
            )}
          </Card>

          {/* ── Category Mapping Table ────────────────────────────────── */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <FolderTree size={16} className="text-violet-600" />
                    ตารางจับคู่หมวดหมู่ (Category Mapping)
                  </CardTitle>
                  <p className="text-xs text-slate-500 mt-1">
                    กำหนดว่า Category จากพาร์ทเนอร์จะเข้าหมวดใดใน J-NaC และใช้ Priority (เลขน้อยชนะ) เมื่อสินค้าอยู่หลายหมวด
                  </p>
                </div>
                {canEdit && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setNewMapForm((f) => ({
                        ...f,
                        target_category_id: f.target_category_id || categoryOptions[0]?.id || '',
                      }));
                      setNewMapOpen((v) => !v);
                    }}
                    className="gap-1.5"
                  >
                    <Plus size={14} />
                    เพิ่ม Mapping
                  </Button>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-3">
              {newMapOpen && canEdit && (
                <form
                  onSubmit={(e) => void handleCreateMap(e)}
                  className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3 grid grid-cols-1 md:grid-cols-6 gap-2 items-end"
                >
                  <div>
                    <Label className="text-[11px] font-semibold text-slate-700">External ID *</Label>
                    <Input
                      value={newMapForm.external_category_id}
                      onChange={(e) =>
                        setNewMapForm((f) => ({ ...f, external_category_id: e.target.value }))
                      }
                      placeholder="เช่น 115"
                      className="h-8 text-xs mt-1"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px] font-semibold text-slate-700">External Slug</Label>
                    <Input
                      value={newMapForm.external_category_slug}
                      onChange={(e) =>
                        setNewMapForm((f) => ({ ...f, external_category_slug: e.target.value }))
                      }
                      placeholder="grinding-wheels"
                      className="h-8 text-xs mt-1"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px] font-semibold text-slate-700">ชื่อหมวดต้นทาง</Label>
                    <Input
                      value={newMapForm.external_category_name}
                      onChange={(e) =>
                        setNewMapForm((f) => ({ ...f, external_category_name: e.target.value }))
                      }
                      placeholder="หินเจียร"
                      className="h-8 text-xs mt-1"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <Label className="text-[11px] font-semibold text-slate-700">หมวดปลายทาง J-NaC *</Label>
                    <select
                      value={newMapForm.target_category_id}
                      onChange={(e) =>
                        setNewMapForm((f) => ({ ...f, target_category_id: e.target.value }))
                      }
                      className="w-full h-8 mt-1 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-900"
                    >
                      {categoryOptions.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      value={newMapForm.priority}
                      onChange={(e) =>
                        setNewMapForm((f) => ({ ...f, priority: Number(e.target.value) }))
                      }
                      className="h-8 text-xs w-16"
                      title="Priority (น้อยกว่า = ชนะ)"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={savingMapId === 'new'}
                      className="h-8 bg-indigo-600 hover:bg-indigo-700 text-xs"
                    >
                      เพิ่ม
                    </Button>
                  </div>
                </form>
              )}

              <div className="rounded-lg border border-slate-200 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                      <TableHead className="w-24">Ext ID</TableHead>
                      <TableHead>หมวดต้นทาง (External)</TableHead>
                      <TableHead>หมวดปลายทาง J-NaC (Parent → Child)</TableHead>
                      <TableHead className="w-28 text-center">Priority</TableHead>
                      <TableHead className="w-24 text-center">สถานะ</TableHead>
                      {canEdit && <TableHead className="w-28 text-right">จัดการ</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {categoryMaps.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={canEdit ? 6 : 5} className="text-center py-8 text-xs text-slate-400">
                          ยังไม่มี Category Mapping สำหรับแหล่งนี้
                        </TableCell>
                      </TableRow>
                    ) : (
                      categoryMaps.map((m) => {
                        const draft = mapDrafts[m.id] ?? {
                          target_category_id: m.target_category_id,
                          priority: m.priority,
                          is_active: m.is_active,
                        };
                        const dirty =
                          draft.target_category_id !== m.target_category_id ||
                          draft.priority !== m.priority ||
                          draft.is_active !== m.is_active;

                        return (
                          <TableRow key={m.id}>
                            <TableCell className="font-mono text-xs font-semibold text-indigo-600">
                              {m.external_category_id}
                            </TableCell>
                            <TableCell>
                              <div className="text-xs font-semibold text-slate-900">
                                {m.external_category_name || '—'}
                              </div>
                              {m.external_category_slug && (
                                <div className="text-[11px] font-mono text-slate-400">
                                  {m.external_category_slug}
                                </div>
                              )}
                            </TableCell>
                            <TableCell>
                              <select
                                disabled={!canEdit}
                                value={draft.target_category_id}
                                onChange={(e) =>
                                  setMapDrafts((prev) => ({
                                    ...prev,
                                    [m.id]: { ...draft, target_category_id: e.target.value },
                                  }))
                                }
                                className="w-full max-w-xs h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-900 disabled:bg-slate-50"
                              >
                                {categoryOptions.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.label}
                                  </option>
                                ))}
                              </select>
                            </TableCell>
                            <TableCell className="text-center">
                              <input
                                type="number"
                                disabled={!canEdit}
                                value={draft.priority}
                                onChange={(e) =>
                                  setMapDrafts((prev) => ({
                                    ...prev,
                                    [m.id]: { ...draft, priority: Number(e.target.value) },
                                  }))
                                }
                                className="w-20 h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-center tabular-nums disabled:bg-slate-50"
                              />
                            </TableCell>
                            <TableCell className="text-center">
                              <button
                                type="button"
                                disabled={!canEdit}
                                onClick={() =>
                                  setMapDrafts((prev) => ({
                                    ...prev,
                                    [m.id]: { ...draft, is_active: !draft.is_active },
                                  }))
                                }
                                className={cn(
                                  'px-2 py-0.5 rounded-full text-[10px] font-bold border transition',
                                  draft.is_active
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-slate-100 text-slate-500 border-slate-200',
                                )}
                              >
                                {draft.is_active ? 'เปิด' : 'ปิด'}
                              </button>
                            </TableCell>
                            {canEdit && (
                              <TableCell className="text-right">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={!dirty || savingMapId === m.id}
                                    onClick={() => void handleSaveMapRow(m.id)}
                                    className={cn(
                                      'inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold transition',
                                      dirty
                                        ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                                        : 'text-slate-300 cursor-not-allowed',
                                    )}
                                    title="บันทึกการเปลี่ยนแปลง"
                                  >
                                    {savingMapId === m.id ? (
                                      <Loader2 size={12} className="animate-spin" />
                                    ) : (
                                      <Save size={12} />
                                    )}
                                    บันทึก
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteMap(m)}
                                    className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                                    title="ลบ mapping"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          {/* ── Sync Run History ──────────────────────────────────────── */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <History size={16} className="text-blue-600" />
                ประวัติการซิงค์ (Sync Run History)
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="rounded-lg border border-slate-200 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                      <TableHead className="w-8"></TableHead>
                      <TableHead>เวลาเริ่ม</TableHead>
                      <TableHead>ที่มา</TableHead>
                      <TableHead>โหมด</TableHead>
                      <TableHead>สถานะ</TableHead>
                      <TableHead className="text-right">ดึง / ใหม่ / อัปเดต / เดิม / ปิด / รูป</TableHead>
                      <TableHead className="text-right">ระยะเวลา</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {runs.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center py-8 text-xs text-slate-400">
                          ยังไม่มีประวัติการซิงค์
                        </TableCell>
                      </TableRow>
                    ) : (
                      runs.map((r) => {
                        const meta = RUN_STATUS_META[r.status] ?? {
                          label: r.status,
                          cls: 'bg-slate-100 text-slate-700 border-slate-200',
                        };
                        const expanded = expandedRunId === r.id;
                        return (
                          <Fragment key={r.id}>
                            <TableRow
                              onClick={() => setExpandedRunId(expanded ? null : r.id)}
                              className="cursor-pointer hover:bg-slate-50/70"
                            >
                              <TableCell className="text-slate-400">
                                {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                              </TableCell>
                              <TableCell className="text-xs font-medium text-slate-900 whitespace-nowrap">
                                {formatDateTime(r.started_at)}
                              </TableCell>
                              <TableCell className="text-xs text-slate-600">
                                {TRIGGER_LABELS[r.trigger_source] ?? r.trigger_source}
                              </TableCell>
                              <TableCell>
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-mono font-semibold uppercase">
                                  {r.mode}
                                </span>
                              </TableCell>
                              <TableCell>
                                <span
                                  className={cn(
                                    'inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border',
                                    meta.cls,
                                  )}
                                >
                                  {meta.label}
                                </span>
                              </TableCell>
                              <TableCell className="text-right font-mono text-xs tabular-nums text-slate-800 whitespace-nowrap">
                                {r.fetched_count} /{' '}
                                <span className="text-emerald-700 font-semibold">{r.created_count}</span> /{' '}
                                <span className="text-blue-700 font-semibold">{r.updated_count}</span> /{' '}
                                <span className="text-slate-500">{r.unchanged_count}</span> /{' '}
                                <span className="text-amber-700">{r.archived_count}</span> /{' '}
                                <span className="text-violet-700">{r.images_mirrored}</span>
                              </TableCell>
                              <TableCell className="text-right text-xs text-slate-500 tabular-nums whitespace-nowrap">
                                {formatDuration(r.started_at, r.finished_at)}
                              </TableCell>
                            </TableRow>
                            {expanded && (
                              <TableRow className="bg-slate-50/70">
                                <TableCell colSpan={7} className="p-4 text-xs space-y-2">
                                  <div className="flex flex-wrap items-center gap-4 text-slate-600">
                                    <span>
                                      Run ID: <code className="font-mono text-slate-900">{r.id}</code>
                                    </span>
                                    <span>
                                      หน้า: {r.next_page}
                                      {r.total_pages ? ` / ${r.total_pages}` : ''}
                                    </span>
                                    {r.finished_at && (
                                      <span>เสร็จเมื่อ: {formatDateTime(r.finished_at)}</span>
                                    )}
                                  </div>
                                  {r.error_message && (
                                    <div className="space-y-2">
                                      <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-red-700 font-mono whitespace-pre-wrap">
                                        {r.error_message}
                                      </div>
                                      {isCloudflare403Error(r.error_message) && (
                                        <Cloudflare403Banner compact />
                                      )}
                                    </div>
                                  )}
                                  {r.details && Object.keys(r.details).length > 0 && (
                                    <pre className="rounded border border-slate-200 bg-white p-3 text-[11px] text-slate-700 overflow-x-auto">
                                      {JSON.stringify(r.details, null, 2)}
                                    </pre>
                                  )}
                                </TableCell>
                              </TableRow>
                            )}
                          </Fragment>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {/* ── Create / Edit Supplier Source Dialog ──────────────────────── */}
      <Dialog open={sourceModalOpen} onOpenChange={setSourceModalOpen}>
        <DialogContent className="sm:max-w-2xl p-0 gap-0 max-h-[90vh] flex flex-col">
          <DialogHeader className="px-6 py-4 border-b border-slate-200 bg-slate-50">
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Settings2 size={18} className="text-indigo-600" />
              {editingSource ? `ตั้งค่าแหล่งสินค้า: ${editingSource.name}` : 'เพิ่มเว็บพาร์ทเนอร์ใหม่'}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={(e) => void handleSaveSource(e)} className="flex flex-col flex-1 overflow-hidden">
            <div className="px-6 py-4 space-y-4 overflow-y-auto text-sm">
              {sourceModalErr && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 flex items-center gap-2">
                  <AlertTriangle size={14} />
                  <span>{sourceModalErr}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">ชื่อเว็บพาร์ทเนอร์ *</Label>
                  <Input
                    required
                    value={sourceForm.name}
                    onChange={(e) => setSourceForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="เช่น Sunrise Abrasive Tools"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">รหัส Code (ห้ามซ้ำ) *</Label>
                  <Input
                    required
                    disabled={!!editingSource}
                    value={sourceForm.code}
                    onChange={(e) => setSourceForm((f) => ({ ...f, code: e.target.value }))}
                    placeholder="sunrise"
                    className="font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Adapter Type</Label>
                  <select
                    value={sourceForm.adapter_type}
                    onChange={(e) =>
                      setSourceForm((f) => ({
                        ...f,
                        adapter_type: e.target.value as SupplierAdapterType,
                      }))
                    }
                    className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-sm"
                  >
                    <option value="woocommerce_store_api">WooCommerce Store API</option>
                    <option value="shopify_json">Shopify Products JSON</option>
                    <option value="custom_feed">Custom Feed</option>
                  </select>
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label className="text-xs font-semibold">Base URL *</Label>
                  <Input
                    required
                    value={sourceForm.base_url}
                    onChange={(e) => setSourceForm((f) => ({ ...f, base_url: e.target.value }))}
                    placeholder="https://sunrise.co.th"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">SKU Prefix</Label>
                  <Input
                    value={sourceForm.sku_prefix}
                    onChange={(e) => setSourceForm((f) => ({ ...f, sku_prefix: e.target.value }))}
                    placeholder="SR-"
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">คลังสต็อกเสมือน *</Label>
                  <select
                    value={sourceForm.warehouse_id}
                    onChange={(e) => setSourceForm((f) => ({ ...f, warehouse_id: e.target.value }))}
                    className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-sm"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Cron Schedule (UTC)</Label>
                  <Input
                    value={sourceForm.schedule_cron}
                    onChange={(e) => setSourceForm((f) => ({ ...f, schedule_cron: e.target.value }))}
                    placeholder="0 17 * * 0"
                    className="font-mono"
                  />
                </div>
              </div>

              {/* Pricing Rules */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    สูตรคำนวณราคาขาย J-NaC
                  </span>
                  <span className="text-xs text-slate-600">
                    ตัวอย่างราคาตั้ง 1,000 → ราคาตั้ง J-NaC{' '}
                    <strong className="text-slate-900">
                      ฿{pricingSample.listPrice.toLocaleString()}
                    </strong>{' '}
                    · สุทธิหลังส่วนลด{' '}
                    <strong className="text-rose-600">
                      ฿{pricingSample.netPrice.toLocaleString()}
                    </strong>
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">ฐานราคาต้นทาง (price_basis)</Label>
                    <select
                      value={sourceForm.price_basis}
                      onChange={(e) =>
                        setSourceForm((f) => ({
                          ...f,
                          price_basis: e.target.value as SupplierPriceBasis,
                        }))
                      }
                      className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
                    >
                      <option value="list_price">list_price (ราคาตั้งพาร์ทเนอร์)</option>
                      <option value="web_sale_price">web_sale_price (ราคาหน้าเว็บ)</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">Markup (%)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={sourceForm.markup_percent}
                      onChange={(e) =>
                        setSourceForm((f) => ({ ...f, markup_percent: Number(e.target.value) }))
                      }
                      className="h-8 text-xs tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">Discount (%)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={sourceForm.discount_percent}
                      onChange={(e) =>
                        setSourceForm((f) => ({ ...f, discount_percent: Number(e.target.value) }))
                      }
                      className="h-8 text-xs tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">ปัดเศษ Step (บาท)</Label>
                    <Input
                      type="number"
                      min="1"
                      value={sourceForm.price_rounding_step}
                      onChange={(e) =>
                        setSourceForm((f) => ({
                          ...f,
                          price_rounding_step: Number(e.target.value),
                        }))
                      }
                      className="h-8 text-xs tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">โหมดปัดเศษ</Label>
                    <select
                      value={sourceForm.price_rounding_mode}
                      onChange={(e) =>
                        setSourceForm((f) => ({
                          ...f,
                          price_rounding_mode: e.target.value as SupplierRoundingMode,
                        }))
                      }
                      className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
                    >
                      <option value="ceil">ceil (ปัดขึ้น)</option>
                      <option value="round">round (ปัดใกล้สุด)</option>
                      <option value="floor">floor (ปัดลง)</option>
                      <option value="none">none (ไม่ปัด)</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">ส่วนลดต้นทุน (%)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={sourceForm.cost_discount_percent}
                      onChange={(e) =>
                        setSourceForm((f) => ({
                          ...f,
                          cost_discount_percent: Number(e.target.value),
                        }))
                      }
                      className="h-8 text-xs tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {/* Category Scope Toggle */}
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-2.5">
                <Label className="text-xs font-bold text-indigo-950 uppercase tracking-wider">
                  ขอบเขตหมวดหมู่ที่ซิงค์ (Category Scope)
                </Label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      {
                        id: 'pilot',
                        title: 'โหมดทดลอง: เฉพาะหมวดหินเจียร [115]',
                        desc: '71 SKUs · แนะนำสำหรับทดสอบระบบ',
                      },
                      {
                        id: 'all',
                        title: 'เปิดครบทุกหมวด (11 หมวด)',
                        desc: '3,776+ SKUs ภายใต้ Cat 29',
                      },
                      {
                        id: 'custom',
                        title: 'กำหนด Category IDs เอง',
                        desc: 'ระบุ External ID คั่นด้วยจุลภาค',
                      },
                    ] as const
                  ).map((opt) => {
                    const active = sourceForm.scope_preset === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setSourceForm((f) => ({
                            ...f,
                            scope_preset: opt.id,
                            custom_category_ids_text:
                              opt.id === 'pilot'
                                ? '115'
                                : opt.id === 'all'
                                  ? SUNRISE_ALL_CATEGORY_IDS.join(', ')
                                  : f.custom_category_ids_text,
                          }))
                        }
                        className={cn(
                          'text-left rounded-lg border p-2.5 transition',
                          active
                            ? 'border-indigo-500 bg-white ring-2 ring-indigo-500/15'
                            : 'border-slate-200 bg-white/70 hover:bg-white',
                        )}
                      >
                        <div className="text-xs font-bold text-slate-900">{opt.title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>

                {sourceForm.scope_preset === 'custom' && (
                  <div className="space-y-1 pt-1">
                    <Label className="text-[11px] font-semibold">
                      External Category IDs (คั่นด้วย ,)
                    </Label>
                    <Input
                      value={sourceForm.custom_category_ids_text}
                      onChange={(e) =>
                        setSourceForm((f) => ({ ...f, custom_category_ids_text: e.target.value }))
                      }
                      placeholder="115, 116, 117"
                      className="h-8 text-xs font-mono bg-white"
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sourceForm.include_gallery}
                      onChange={(e) =>
                        setSourceForm((f) => ({ ...f, include_gallery: e.target.checked }))
                      }
                      className="w-4 h-4 rounded accent-indigo-600"
                    />
                    <span>Mirror รูปแกลเลอรีทั้งหมดลง Supabase Storage</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sourceForm.is_active}
                      onChange={(e) =>
                        setSourceForm((f) => ({ ...f, is_active: e.target.checked }))
                      }
                      className="w-4 h-4 rounded accent-emerald-600"
                    />
                    <span>เปิดใช้งานแหล่งสินค้านี้ (Active)</span>
                  </label>
                </div>
              </div>
            </div>

            <DialogFooter className="px-6 py-3 border-t border-slate-200 bg-slate-50 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setSourceModalOpen(false)}
                disabled={savingSource}
              >
                ยกเลิก
              </Button>
              <Button
                type="submit"
                disabled={savingSource}
                className="gap-1.5 bg-indigo-600 hover:bg-indigo-700"
              >
                {savingSource && <Loader2 size={14} className="animate-spin" />}
                {editingSource ? 'บันทึกการตั้งค่า' : 'เพิ่มแหล่งสินค้า'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MiniCounter({
  label,
  value,
  tone = 'slate',
}: {
  label: string;
  value: number;
  tone?: 'slate' | 'emerald' | 'blue' | 'amber' | 'violet';
}) {
  const toneCls: Record<string, string> = {
    slate: 'text-slate-900',
    emerald: 'text-emerald-700',
    blue: 'text-blue-700',
    amber: 'text-amber-700',
    violet: 'text-violet-700',
  };
  return (
    <div className="rounded-md bg-white border border-indigo-100 px-2.5 py-1.5">
      <div className="text-[10px] text-slate-500">{label}</div>
      <div className={cn('text-sm font-bold tabular-nums', toneCls[tone])}>
        {value.toLocaleString('th-TH')}
      </div>
    </div>
  );
}
