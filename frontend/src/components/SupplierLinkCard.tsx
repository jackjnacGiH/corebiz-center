import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Link2, Loader2, Lock, Unlock } from 'lucide-react';
import {
  readProductSupplierSpec,
  supplierLinksApi,
  type SupplierLinkSyncStatus,
  type SupplierProductLink,
} from '../lib/supplier-sync-api';
import type { Json } from '../lib/database.types';
import { cn } from '@/lib/utils';

const SYNC_STATUS_BADGE: Record<SupplierLinkSyncStatus, { label: string; cls: string }> = {
  active: { label: 'เชื่อมต่อปกติ', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  missing: { label: 'ไม่พบในต้นทาง', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  archived: { label: 'ปิดขายต้นทาง', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  error: { label: 'ซิงค์ขัดข้อง', cls: 'bg-red-50 text-red-700 border-red-200' },
};

function formatPrice(val: number | null | undefined): string {
  if (val == null || Number.isNaN(Number(val))) return '—';
  return `฿${Number(val).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export interface SupplierLinkCardProps {
  productId: string;
  spec?: Json | null;
  canEdit?: boolean;
  compact?: boolean;
}

export default function SupplierLinkCard({
  productId,
  spec,
  canEdit = false,
  compact = false,
}: SupplierLinkCardProps) {
  const specMeta = readProductSupplierSpec(spec);
  const [link, setLink] = useState<SupplierProductLink | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErr(null);
    supplierLinksApi
      .getByProductId(productId)
      .then((row) => {
        if (active) setLink(row);
      })
      .catch((e) => {
        if (active) setErr((e as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [productId]);

  async function handleCopySku(sku: string) {
    try {
      await navigator.clipboard.writeText(sku);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  }

  async function handleToggleOverride() {
    if (!link || !canEdit || toggling) return;
    setToggling(true);
    setErr(null);
    try {
      const updated = await supplierLinksApi.setManualPriceOverride(
        link.id,
        !link.manual_price_override,
      );
      setLink(updated);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setToggling(false);
    }
  }

  const extSku = link?.external_sku ?? specMeta.manufacturerSku ?? '—';
  const statusInfo = link ? SYNC_STATUS_BADGE[link.sync_status] : null;

  return (
    <div
      className={cn(
        'rounded-lg border border-violet-200 bg-violet-50/40 text-xs',
        compact ? 'p-3 space-y-2' : 'p-3.5 space-y-2.5',
      )}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 font-semibold text-violet-900">
          <Link2 size={13} className="text-violet-600" />
          <span>ข้อมูลสินค้าตัวแทน (Private)</span>
          {(link?.supplier?.name || specMeta.supplierCode) && (
            <span className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 text-[10px] font-semibold">
              {link?.supplier?.name ?? specMeta.supplierCode}
            </span>
          )}
        </div>
        {statusInfo && (
          <span className={cn('px-2 py-0.5 rounded-full border text-[10px] font-semibold', statusInfo.cls)}>
            {statusInfo.label}
          </span>
        )}
      </div>

      {loading && (
        <div className="flex items-center gap-1.5 text-slate-500">
          <Loader2 size={12} className="animate-spin" />
          <span>กำลังโหลดลิงก์พาร์ทเนอร์...</span>
        </div>
      )}

      {err && (
        <div className="text-[11px] text-red-600">
          โหลดข้อมูลพาร์ทเนอร์ไม่สำเร็จ: {err}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
        <div className="flex items-center justify-between gap-2 rounded bg-white/80 border border-violet-100 px-2.5 py-1.5">
          <span className="text-slate-500">External SKU</span>
          <div className="flex items-center gap-1.5 min-w-0">
            <code className="font-mono font-semibold text-slate-900 truncate">{extSku}</code>
            {extSku !== '—' && (
              <button
                type="button"
                onClick={() => void handleCopySku(extSku)}
                className="p-0.5 rounded text-slate-400 hover:text-violet-700 hover:bg-violet-50 transition"
                title="คัดลอก External SKU"
              >
                {copied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 rounded bg-white/80 border border-violet-100 px-2.5 py-1.5">
          <span className="text-slate-500">ราคาต้นทาง</span>
          <span className="font-mono font-semibold text-slate-900 tabular-nums">
            {formatPrice(link?.source_price)}
            {link?.source_sale_price != null &&
              link.source_sale_price !== link.source_price && (
                <span className="ml-1 text-[10px] text-slate-500 font-normal">
                  (เว็บ {formatPrice(link.source_sale_price)})
                </span>
              )}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 flex-wrap pt-0.5">
        {link?.source_url ? (
          <a
            href={link.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-violet-600 hover:bg-violet-700 text-white font-semibold text-[11px] transition"
          >
            <ExternalLink size={12} />
            เปิดหน้าเว็บพาร์ทเนอร์เพื่อสั่งซื้อ
          </a>
        ) : (
          <span className="text-[11px] text-slate-400">
            {loading ? '' : 'ไม่มีลิงก์หน้าเว็บพาร์ทเนอร์'}
          </span>
        )}

        {link && (
          <button
            type="button"
            disabled={!canEdit || toggling}
            onClick={() => void handleToggleOverride()}
            title={
              canEdit
                ? 'ล็อกราคาไม่ให้ระบบซิงค์เขียนทับราคาขายในรอบถัดไป'
                : 'เฉพาะ Owner / Admin / Staff เท่านั้นที่แก้ไขได้'
            }
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] font-semibold transition disabled:opacity-60 disabled:cursor-not-allowed',
              link.manual_price_override
                ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50',
            )}
          >
            {toggling ? (
              <Loader2 size={12} className="animate-spin" />
            ) : link.manual_price_override ? (
              <Lock size={12} className="text-amber-700" />
            ) : (
              <Unlock size={12} className="text-slate-400" />
            )}
            <span>
              {link.manual_price_override ? 'ล็อกราคา (Manual Override)' : 'อัปเดตราคาตามซิงค์'}
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
