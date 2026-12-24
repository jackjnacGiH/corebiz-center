import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BellOff,
  Check,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Loader2,
  Package,
  RefreshCw,
  Save,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  proactiveFollowupApi,
  type ProactiveFollowupQueueItem,
  type ProactiveFollowupScanResult,
  type ProactiveFollowupSettings,
  type ProactiveLineRoomOption,
  type ProactiveStrategy,
} from '../lib/api';

const STRATEGY_META: Record<ProactiveStrategy, { label: string; badge: string }> = {
  interested_product: { label: 'สินค้าที่ลูกค้าเคยสนใจ', badge: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  group_high_stock: { label: 'กลุ่มเดียวกัน · พร้อมส่ง', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  high_stock_spotlight: { label: 'แนะนำสต็อกเยอะ', badge: 'bg-amber-50 text-amber-700 border-amber-200' },
  generic_checkin: { label: 'ทักทายทั่วไป', badge: 'bg-neutral-100 text-neutral-700 border-neutral-200' },
};

const fmtDate = (s: string | null) =>
  s ? new Date(s).toLocaleString('th-TH', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-';

const quietDays = (s: string | null) => {
  if (!s) return 0;
  return Math.max(0, Math.round(((Date.now() - Date.parse(s)) / 86_400_000) * 10) / 10);
};

export default function CustomerProactiveFollowup() {
  const [settings, setSettings] = useState<ProactiveFollowupSettings | null>(null);
  const [items, setItems] = useState<ProactiveFollowupQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [sendingBatch, setSendingBatch] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tab, setTab] = useState<'pending' | 'history'>('pending');
  const [copyOpen, setCopyOpen] = useState(false);
  const [productCopy, setProductCopy] = useState('');
  const [spotlightCopy, setSpotlightCopy] = useState('');
  const [genericCopy, setGenericCopy] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [lastScan, setLastScan] = useState<ProactiveFollowupScanResult | null>(null);

  // Test-send modal/panel state
  const [testOpen, setTestOpen] = useState(false);
  const [roomQuery, setRoomQuery] = useState('');
  const [rooms, setRooms] = useState<ProactiveLineRoomOption[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(false);
  const [selectedRoom, setSelectedRoom] = useState<ProactiveLineRoomOption | null>(null);
  const [testing, setTesting] = useState(false);

  async function load() {
    setLoading(true);
    setErr(null);
    try {
      const [s, q] = await Promise.all([
        proactiveFollowupApi.getSettings(),
        proactiveFollowupApi.listQueue(),
      ]);
      setSettings(s);
      setProductCopy((s.product_variants ?? []).join('\n'));
      setSpotlightCopy((s.spotlight_variants ?? []).join('\n'));
      setGenericCopy((s.generic_variants ?? []).join('\n'));
      setItems(q);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!testOpen) return;
    let active = true;
    setRoomsLoading(true);
    proactiveFollowupApi
      .listLineRooms(roomQuery)
      .then((res) => { if (active) setRooms(res); })
      .catch((e) => { if (active) setErr((e as Error).message); })
      .finally(() => { if (active) setRoomsLoading(false); });
    return () => { active = false; };
  }, [testOpen, roomQuery]);

  const pendingItems = useMemo(() => items.filter((i) => i.status === 'pending'), [items]);
  const historyItems = useMemo(() => items.filter((i) => i.status !== 'pending'), [items]);
  const sentToday = useMemo(() => {
    const bkkNow = new Date(Date.now() + 7 * 3600_000);
    bkkNow.setUTCHours(0, 0, 0, 0);
    const startMs = bkkNow.getTime() - 7 * 3600_000;
    return items.filter((i) => i.status === 'sent' && i.sent_at && Date.parse(i.sent_at) >= startMs).length;
  }, [items]);

  async function saveSettings() {
    if (!settings) return;
    const rawStart = Number(settings.send_hour_start);
    const rawEnd = Number(settings.send_hour_end);
    const sendHourStart = Math.max(0, Math.min(23, Number.isFinite(rawStart) ? rawStart : 9));
    const sendHourEnd = Math.max(1, Math.min(24, Number.isFinite(rawEnd) ? rawEnd : 18));
    if (sendHourEnd <= sendHourStart) {
      setErr('เวลาสิ้นสุดต้องมากกว่าเวลาเริ่มต้น (เช่น 9 - 18 น.)');
      return;
    }
    setSaving(true);
    setErr(null);
    setMsg(null);
    try {
      const updated = await proactiveFollowupApi.saveSettings({
        enabled: settings.enabled,
        mode: settings.mode,
        interval_days: Math.max(1, Math.min(60, Number(settings.interval_days) || 3)),
        max_quiet_days: Math.max(3, Math.min(180, Number(settings.max_quiet_days) || 30)),
        max_attempts_per_cycle: Math.max(1, Math.min(10, Number(settings.max_attempts_per_cycle) || 3)),
        daily_cap: Math.max(1, Math.min(500, Number(settings.daily_cap) || 30)),
        send_hour_start: sendHourStart,
        send_hour_end: sendHourEnd,
        allow_high_stock_spotlight: settings.allow_high_stock_spotlight,
        high_stock_min_qty: Math.max(1, Number(settings.high_stock_min_qty) || 20),
        product_variants: productCopy.split('\n').map((l) => l.trim()).filter(Boolean),
        spotlight_variants: spotlightCopy.split('\n').map((l) => l.trim()).filter(Boolean),
        generic_variants: genericCopy.split('\n').map((l) => l.trim()).filter(Boolean),
      });
      setSettings(updated);
      setProductCopy((updated.product_variants ?? []).join('\n'));
      setSpotlightCopy((updated.spotlight_variants ?? []).join('\n'));
      setGenericCopy((updated.generic_variants ?? []).join('\n'));
      setMsg('บันทึกการตั้งค่าเรียบร้อยแล้ว');
    } catch (e) {
      setErr(`บันทึกไม่สำเร็จ: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  async function handleScan() {
    setScanning(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await proactiveFollowupApi.scanNow();
      setLastScan(res);
      setMsg(`สแกนแล้ว ${res.scanned} ห้อง · เพิ่มเข้าคิว ${res.queued} รายการ · ข้าม ${res.skipped} ห้อง`);
      const q = await proactiveFollowupApi.listQueue();
      setItems(q);
    } catch (e) {
      setErr(`สแกนไม่สำเร็จ: ${(e as Error).message}`);
    } finally {
      setScanning(false);
    }
  }

  async function handleSendOne(item: ProactiveFollowupQueueItem) {
    setBusyId(item.id);
    setErr(null);
    setMsg(null);
    try {
      await proactiveFollowupApi.sendItem(item.id);
      setMsg(`ส่งให้ ${item.alias_name || item.display_name || 'ลูกค้า'} เรียบร้อยแล้ว`);
      setItems(await proactiveFollowupApi.listQueue());
    } catch (e) {
      setErr(`ส่งไม่สำเร็จ: ${(e as Error).message}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleSendAll() {
    if (pendingItems.length === 0) return;
    setSendingBatch(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await proactiveFollowupApi.sendBatch(pendingItems.map((i) => i.id));
      setMsg(`ส่งสำเร็จ ${res.sent} · ข้าม ${res.skipped} · ล้มเหลว ${res.failed}`);
      setItems(await proactiveFollowupApi.listQueue());
    } catch (e) {
      setErr(`ส่งแบบชุดไม่สำเร็จ: ${(e as Error).message}`);
    } finally {
      setSendingBatch(false);
    }
  }

  async function handleCancel(id: string) {
    setBusyId(id);
    setErr(null);
    try {
      await proactiveFollowupApi.cancelItem(id);
      setItems(await proactiveFollowupApi.listQueue());
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleMute(item: ProactiveFollowupQueueItem) {
    setBusyId(item.id);
    setErr(null);
    try {
      await proactiveFollowupApi.muteConversation(item.conversation_id, true);
      setMsg(`ปิดการติดตามห้อง ${item.alias_name || item.display_name || ''} แล้ว`);
      setItems(await proactiveFollowupApi.listQueue());
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleTestSend() {
    if (!selectedRoom) return;
    setTesting(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await proactiveFollowupApi.testSend(selectedRoom.id);
      setMsg(`ส่งการ์ดทดสอบเข้าห้อง ${selectedRoom.alias_name || selectedRoom.display_name || ''} แล้ว (${STRATEGY_META[res.strategy as ProactiveStrategy]?.label ?? res.strategy}${res.product_name ? ` · ${res.product_name}` : ''})`);
      setTestOpen(false);
      setSelectedRoom(null);
    } catch (e) {
      setErr(`ส่งทดสอบไม่สำเร็จ: ${(e as Error).message}`);
    } finally {
      setTesting(false);
    }
  }

  if (loading) {
    return (
      <div className="p-10 text-center text-sm text-neutral-500">
        <Loader2 size={18} className="animate-spin inline mr-2" /> กำลังโหลดระบบติดตามแชท AI...
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 flex items-center justify-between gap-3">
        <span className="flex items-start gap-2">
          <AlertCircle size={16} className="mt-0.5 flex-shrink-0" />
          <span>โหลดการตั้งค่าไม่สำเร็จ{err ? `: ${err}` : ''}</span>
        </span>
        <button
          type="button"
          onClick={() => void load()}
          className="h-8 px-3 rounded border border-red-300 bg-white text-red-700 hover:bg-red-100 text-xs font-semibold flex-shrink-0"
        >
          ลองใหม่
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Info banner */}
      <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-[11px] text-indigo-900 leading-relaxed flex items-start gap-2">
        <Sparkles size={14} className="mt-0.5 flex-shrink-0 text-indigo-500" />
        <div>
          <b>ติดตามแชท (AI) · วนซ้ำทุก {settings.interval_days} วัน</b> — ส่งการ์ดสินค้า LINE Flex (รูป + สเปก + ข้อความหมุนเวียน + Quick Reply)
          เพียง <b>1 ข้อความต่อลูกค้า 1 คน</b> เพื่อประหยัดโควต้า LINE OA · <b>ไม่แสดงราคาในข้อความทัก</b> (ลูกค้ากดปุ่ม <b>สนใจสอบถามราคา</b> เมื่อพร้อมคุยต่อ) ·
          ข้ามอัตโนมัติสำหรับห้องที่แจ้งเลขขนส่ง/ส่งสลิปแล้ว
        </div>
      </div>

      {err && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 flex items-start gap-2">
          <AlertCircle size={16} className="mt-0.5 flex-shrink-0" /> <span>{err}</span>
        </div>
      )}
      {msg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 flex items-start gap-2">
          <Check size={16} className="mt-0.5 flex-shrink-0" /> <span>{msg}</span>
        </div>
      )}

      {/* Settings card */}
      <div className="bg-white rounded-lg border border-neutral-200 overflow-hidden">
        <div className="px-3 py-2 border-b border-neutral-100 bg-neutral-50 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-neutral-700 flex items-center gap-2">
            <span>ตั้งค่าระบบติดตามอัตโนมัติ</span>
            <span className={cn('px-2 py-0.5 rounded-full text-[10px] font-semibold border', settings.enabled ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200')}>
              {settings.enabled ? (settings.mode === 'auto' ? 'เปิดอยู่ · ส่งอัตโนมัติ' : 'เปิดอยู่ · คิวอนุมัติ') : 'ปิดอยู่ (โหมดปลอดภัย)'}
            </span>
          </div>
          <div className="text-[11px] text-neutral-500">
            ส่งวันนี้ <b className="text-neutral-800">{sentToday}</b> / {settings.daily_cap} · รออนุมัติ <b className="text-indigo-600">{pendingItems.length}</b>
          </div>
        </div>

        <div className="p-3 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs">
          <label className="col-span-2 sm:col-span-1 flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
              className="rounded border-neutral-300"
            />
            <span className="font-semibold text-neutral-700">เปิดระบบอัตโนมัติ</span>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[10px] text-neutral-500">โหมดการทำงาน</span>
            <select
              value={settings.mode}
              onChange={(e) => setSettings({ ...settings, mode: e.target.value === 'auto' ? 'auto' : 'queue' })}
              className="h-8 rounded border border-neutral-300 px-2 text-xs bg-white"
            >
              <option value="queue">คิวอนุมัติก่อนส่ง</option>
              <option value="auto">ส่งอัตโนมัติ (ในเวลาทำการ)</option>
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[10px] text-neutral-500">เว้นระยะทักซ้ำ (วัน)</span>
            <input
              type="number"
              min={1}
              max={60}
              value={settings.interval_days}
              onChange={(e) => setSettings({ ...settings, interval_days: Number(e.target.value) })}
              className="h-8 rounded border border-neutral-300 px-2 text-xs"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[10px] text-neutral-500">สูงสุดต่อรอบ (ครั้ง)</span>
            <input
              type="number"
              min={1}
              max={10}
              value={settings.max_attempts_per_cycle}
              onChange={(e) => setSettings({ ...settings, max_attempts_per_cycle: Number(e.target.value) })}
              className="h-8 rounded border border-neutral-300 px-2 text-xs"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[10px] text-neutral-500">เพดานส่ง/วัน (ห้อง)</span>
            <input
              type="number"
              min={1}
              max={500}
              value={settings.daily_cap}
              onChange={(e) => setSettings({ ...settings, daily_cap: Number(e.target.value) })}
              className="h-8 rounded border border-neutral-300 px-2 text-xs"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[10px] text-neutral-500">เวลาทำการ (น.)</span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={0}
                max={23}
                value={settings.send_hour_start}
                onChange={(e) => setSettings({ ...settings, send_hour_start: Number(e.target.value) })}
                className="h-8 w-full rounded border border-neutral-300 px-1.5 text-xs"
              />
              <span>-</span>
              <input
                type="number"
                min={1}
                max={24}
                value={settings.send_hour_end}
                onChange={(e) => setSettings({ ...settings, send_hour_end: Number(e.target.value) })}
                className="h-8 w-full rounded border border-neutral-300 px-1.5 text-xs"
              />
            </div>
          </label>

          <label className="col-span-2 sm:col-span-2 flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={settings.allow_high_stock_spotlight}
              onChange={(e) => setSettings({ ...settings, allow_high_stock_spotlight: e.target.checked })}
              className="rounded border-neutral-300"
            />
            <span className="text-neutral-700">แนะนำสินค้ากลุ่มเดียวกัน / สต็อกเยอะในรอบถัดไป</span>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[10px] text-neutral-500">เกณฑ์สต็อกเยอะ (≥)</span>
            <input
              type="number"
              min={1}
              value={settings.high_stock_min_qty}
              onChange={(e) => setSettings({ ...settings, high_stock_min_qty: Number(e.target.value) })}
              className="h-8 rounded border border-neutral-300 px-2 text-xs"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[10px] text-neutral-500">เงียบไม่เกิน (วัน)</span>
            <input
              type="number"
              min={3}
              max={180}
              value={settings.max_quiet_days}
              onChange={(e) => setSettings({ ...settings, max_quiet_days: Number(e.target.value) })}
              className="h-8 rounded border border-neutral-300 px-2 text-xs"
            />
          </label>

          <div className="col-span-2 flex items-end justify-end gap-2">
            <button
              type="button"
              onClick={() => setCopyOpen((v) => !v)}
              className="h-8 px-2.5 rounded border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50 inline-flex items-center gap-1 text-xs font-medium"
            >
              ข้อความหมุนเวียน {copyOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={saveSettings}
              className="h-8 px-3 rounded bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60 inline-flex items-center gap-1.5 text-xs font-semibold"
            >
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} บันทึก
            </button>
          </div>
        </div>

        {copyOpen && (
          <div className="px-3 pb-3 pt-2 border-t border-neutral-100 bg-neutral-50/60 grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
            <label className="flex flex-col gap-1">
              <span className="font-semibold text-neutral-700">สินค้าที่ลูกค้าเคยสนใจ (บรรทัดละ 1 แบบ)</span>
              <textarea
                rows={4}
                value={productCopy}
                onChange={(e) => setProductCopy(e.target.value)}
                className="rounded border border-neutral-300 p-2 text-[11px] bg-white"
              />
              <span className="text-[10px] text-neutral-400">ตัวแปร: {'{ชื่อ}'}, {'{สินค้า}'} (ห้ามใส่ราคา)</span>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-semibold text-neutral-700">สินค้ากลุ่มเดียวกัน / สต็อกเยอะ</span>
              <textarea
                rows={4}
                value={spotlightCopy}
                onChange={(e) => setSpotlightCopy(e.target.value)}
                className="rounded border border-neutral-300 p-2 text-[11px] bg-white"
              />
              <span className="text-[10px] text-neutral-400">ตัวแปร: {'{ชื่อ}'}, {'{สินค้า}'} (ห้ามใส่ราคา)</span>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-semibold text-neutral-700">ทักทายทั่วไป (ไม่มีสินค้าเจาะจง)</span>
              <textarea
                rows={4}
                value={genericCopy}
                onChange={(e) => setGenericCopy(e.target.value)}
                className="rounded border border-neutral-300 p-2 text-[11px] bg-white"
              />
              <span className="text-[10px] text-neutral-400">ตัวแปร: {'{ชื่อ}'}</span>
            </label>
          </div>
        )}
      </div>

      {/* Action toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 bg-white rounded-lg border border-neutral-200 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setTab('pending')}
            className={cn('h-7 px-3 rounded font-semibold', tab === 'pending' ? 'bg-indigo-500 text-white' : 'text-neutral-600 hover:bg-neutral-100')}
          >
            รออนุมัติ ({pendingItems.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={cn('h-7 px-3 rounded font-semibold', tab === 'history' ? 'bg-indigo-500 text-white' : 'text-neutral-600 hover:bg-neutral-100')}
          >
            ประวัติ ({historyItems.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTestOpen((v) => !v)}
            className="h-8 px-3 rounded border border-indigo-300 bg-white text-indigo-700 hover:bg-indigo-50 inline-flex items-center gap-1.5 text-xs font-semibold"
          >
            <FlaskConical size={13} /> ส่งทดสอบเข้าห้อง LINE
          </button>
          <button
            type="button"
            disabled={scanning}
            onClick={handleScan}
            className="h-8 px-3 rounded border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50 disabled:opacity-60 inline-flex items-center gap-1.5 text-xs font-semibold"
          >
            {scanning ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} สแกนคิวตอนนี้
          </button>
          {tab === 'pending' && pendingItems.length > 0 && (
            <button
              type="button"
              disabled={sendingBatch || busyId !== null || scanning}
              onClick={handleSendAll}
              className="h-8 px-3 rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60 inline-flex items-center gap-1.5 text-xs font-semibold"
            >
              {sendingBatch ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} ส่งทั้งหมดที่รออนุมัติ ({pendingItems.length})
            </button>
          )}
        </div>
      </div>

      {/* Test-send panel */}
      {testOpen && (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3 flex flex-col gap-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold text-indigo-900 inline-flex items-center gap-1.5">
              <FlaskConical size={13} /> เลือกห้อง LINE เพื่อส่งการ์ดทดสอบ 1 ใบ
            </span>
            <button type="button" onClick={() => setTestOpen(false)} className="text-neutral-500 hover:text-neutral-800">
              <X size={14} />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={13} className="absolute left-2.5 top-2 text-neutral-400" />
              <input
                value={roomQuery}
                onChange={(e) => setRoomQuery(e.target.value)}
                placeholder="ค้นหาชื่อลูกค้า / ห้อง LINE..."
                className="w-full h-8 pl-8 pr-3 rounded border border-neutral-300 bg-white text-xs"
              />
            </div>
            <button
              type="button"
              disabled={!selectedRoom || testing}
              onClick={handleTestSend}
              className="h-8 px-3 rounded bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 inline-flex items-center gap-1.5 text-xs font-semibold"
            >
              {testing ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} ยืนยันส่งทดสอบ
            </button>
          </div>
          <div className="max-h-40 overflow-y-auto rounded border border-neutral-200 bg-white divide-y divide-neutral-100">
            {roomsLoading ? (
              <div className="p-3 text-center text-neutral-500"><Loader2 size={14} className="animate-spin inline mr-1" /> กำลังค้นหาห้อง...</div>
            ) : rooms.length === 0 ? (
              <div className="p-3 text-center text-neutral-400">ไม่พบห้อง LINE</div>
            ) : (
              rooms.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRoom(r)}
                  className={cn(
                    'w-full text-left px-3 py-2 flex items-center justify-between hover:bg-indigo-50',
                    selectedRoom?.id === r.id && 'bg-indigo-100 text-indigo-900 font-semibold',
                  )}
                >
                  <span>{r.alias_name || r.display_name || r.id.slice(0, 8)}</span>
                  <span className="text-[10px] text-neutral-400">{fmtDate(r.last_message_at)}</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {lastScan && Object.keys(lastScan.skipped_reasons).length > 0 && (
        <div className="text-[11px] text-neutral-500 px-1">
          สรุปการข้ามล่าสุด: {Object.entries(lastScan.skipped_reasons).map(([k, v]) => `${k}: ${v}`).join(' · ')}
        </div>
      )}

      {/* Queue list */}
      <div className="flex flex-col gap-2">
        {(tab === 'pending' ? pendingItems : historyItems).length === 0 ? (
          <div className="bg-white rounded-lg border border-neutral-200 p-8 text-center text-sm text-neutral-400">
            {tab === 'pending' ? 'ยังไม่มีรายการรออนุมัติ กด "สแกนคิวตอนนี้" เพื่อดึงห้อง LINE ที่เงียบครบเกณฑ์' : 'ยังไม่มีประวัติการส่ง'}
          </div>
        ) : (
          (tab === 'pending' ? pendingItems : historyItems).map((item) => {
            const meta = STRATEGY_META[item.strategy] ?? STRATEGY_META.generic_checkin;
            const name = item.alias_name || item.display_name || item.customer_name || 'ลูกค้า LINE';
            return (
              <div key={item.id} className="bg-white rounded-lg border border-neutral-200 p-3 flex flex-col sm:flex-row gap-3">
                {item.product_image_url ? (
                  <img
                    src={item.product_image_url}
                    alt={item.product_name || 'product'}
                    className="w-20 h-20 rounded-md object-cover border border-neutral-200 flex-shrink-0 bg-neutral-50"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-md border border-dashed border-neutral-200 bg-neutral-50 flex items-center justify-center text-neutral-300 flex-shrink-0">
                    <Package size={22} />
                  </div>
                )}

                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-bold text-neutral-800">{name}</span>
                    <span className={cn('px-1.5 py-0.5 rounded border text-[10px] font-semibold', meta.badge)}>
                      {meta.label}
                    </span>
                    <span className="text-[10px] text-neutral-500">
                      รอบที่ {item.attempt_number} · เงียบ {quietDays(item.last_customer_message_at)} วัน
                    </span>
                    {item.status !== 'pending' && (
                      <span className={cn('ml-auto px-1.5 py-0.5 rounded text-[10px] font-semibold', item.status === 'sent' ? 'bg-emerald-100 text-emerald-700' : item.status === 'failed' ? 'bg-red-100 text-red-700' : 'bg-neutral-100 text-neutral-600')}>
                        {item.status} {item.sent_at ? `· ${fmtDate(item.sent_at)}` : item.skip_reason ? `· ${item.skip_reason}` : item.error_message ? `· ${item.error_message}` : ''}
                      </span>
                    )}
                  </div>

                  {item.product_name && (
                    <div className="text-xs font-semibold text-indigo-800">
                      {item.product_name} {item.product_sku ? <span className="text-[10px] font-normal text-neutral-400">({item.product_sku})</span> : null}
                    </div>
                  )}
                  {item.product_spec_summary && (
                    <div className="text-[11px] text-neutral-500 whitespace-pre-line">{item.product_spec_summary}</div>
                  )}
                  <div className="text-xs text-neutral-700 bg-neutral-50 rounded p-2 border border-neutral-100">
                    {item.message_text}
                  </div>
                  {Array.isArray(item.quick_replies) && item.quick_replies.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {item.quick_replies.map((qr, idx) => (
                        <span key={idx} className="px-2 py-0.5 rounded-full border border-indigo-200 bg-white text-[10px] text-indigo-700 font-medium">
                          {qr.label}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {tab === 'pending' && (
                  <div className="flex sm:flex-col gap-1.5 sm:justify-center flex-shrink-0">
                    <button
                      type="button"
                      disabled={sendingBatch || busyId === item.id}
                      onClick={() => handleSendOne(item)}
                      className="h-8 px-3 rounded bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60 inline-flex items-center justify-center gap-1 text-xs font-semibold"
                    >
                      {busyId === item.id ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} ส่งเลย
                    </button>
                    <button
                      type="button"
                      disabled={sendingBatch || busyId === item.id}
                      onClick={() => handleCancel(item.id)}
                      className="h-8 px-3 rounded border border-neutral-300 bg-white text-neutral-600 hover:bg-neutral-50 disabled:opacity-60 inline-flex items-center justify-center gap-1 text-xs"
                    >
                      <Trash2 size={12} /> ยกเลิก
                    </button>
                    <button
                      type="button"
                      disabled={sendingBatch || busyId === item.id}
                      onClick={() => handleMute(item)}
                      title="ปิดการติดตามห้องนี้ถาวร"
                      className="h-8 px-3 rounded border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 disabled:opacity-60 inline-flex items-center justify-center gap-1 text-xs"
                    >
                      <BellOff size={12} /> ปิดติดตาม
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
