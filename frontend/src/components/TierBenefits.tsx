import { useEffect, useState } from 'react';
import { Loader2, RefreshCw, AlertCircle, Crown, Check, Star, Percent, Info, ArrowUp, ArrowDown, Send, Wand2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { tierApi, segmentCampaignApi, type TierBenefit, type TierSuggestion } from '../lib/api';

const baht = (n: unknown) => '฿' + new Intl.NumberFormat('th-TH').format(Math.round(Number(n) || 0));

const TIER_RANK: Record<string, number> = { general: 0, silver: 1, gold: 2, vip: 3 };
const TIER_TH: Record<string, string> = { general: 'ทั่วไป', silver: 'เงิน', gold: 'ทอง', vip: 'แพลตตินัม' };

const TIER_STYLE: Record<string, { ring: string; chip: string; icon: string }> = {
  general: { ring: 'border-neutral-200', chip: 'bg-neutral-100 text-neutral-600', icon: 'text-neutral-400' },
  silver:  { ring: 'border-slate-200',   chip: 'bg-slate-100 text-slate-600',     icon: 'text-slate-400' },
  gold:    { ring: 'border-amber-200',   chip: 'bg-amber-100 text-amber-700',     icon: 'text-amber-500' },
  vip:     { ring: 'border-violet-200',  chip: 'bg-violet-100 text-violet-700',   icon: 'text-violet-500' },
};

export default function TierBenefits() {
  const [rows, setRows] = useState<TierBenefit[]>([]);
  const [draft, setDraft] = useState<Record<string, { point_multiplier: number; discount_percent: number }>>({});
  const [suggestions, setSuggestions] = useState<TierSuggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [savingTier, setSavingTier] = useState<string | null>(null);
  const [savedTier, setSavedTier] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notifiedIds, setNotifiedIds] = useState<Set<string>>(new Set());

  async function load() {
    setLoading(true);
    setErr(null);
    try {
      const [data, sugg] = await Promise.all([tierApi.listBenefits(), tierApi.listSuggestions()]);
      setRows(data);
      setSuggestions(sugg);
      const d: Record<string, { point_multiplier: number; discount_percent: number }> = {};
      data.forEach((r) => { d[r.tier] = { point_multiplier: Number(r.point_multiplier), discount_percent: Number(r.discount_percent) }; });
      setDraft(d);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, []);

  async function applySuggestion(s: TierSuggestion) {
    setBusyId(s.id);
    setErr(null);
    try {
      await tierApi.applyTier(s.id, s.suggested_tier);
      setSuggestions((list) => list.filter((x) => x.id !== s.id));
    } catch (e) {
      setErr(`ปรับระดับไม่สำเร็จ: ${(e as Error).message}`);
    } finally {
      setBusyId(null);
    }
  }

  async function notifyUpgrade(s: TierSuggestion) {
    if (!s.conversation_id) return;
    setBusyId(s.id);
    setErr(null);
    try {
      const b = rows.find((r) => r.tier === s.suggested_tier);
      const perks = b ? `รับสิทธิ์: แต้ม x${Number(b.point_multiplier)} · ส่วนลดประจำ ${Number(b.discount_percent)}%` : '';
      const text = `🎉 ยินดีด้วยค่ะ คุณ${s.name}! JNAC ขอเลื่อนระดับสมาชิกของคุณเป็น "${TIER_TH[s.suggested_tier] ?? s.suggested_tier}" 👑 ${perks} ขอบคุณที่ไว้วางใจเราเสมอมานะคะ 🙏`;
      await segmentCampaignApi.send(s.conversation_id, text);
      setNotifiedIds((set) => new Set(set).add(s.id));
    } catch (e) {
      setErr(`แจ้งลูกค้าไม่สำเร็จ: ${(e as Error).message}`);
    } finally {
      setBusyId(null);
    }
  }

  const dirty = (r: TierBenefit) =>
    draft[r.tier] && (draft[r.tier].point_multiplier !== Number(r.point_multiplier) || draft[r.tier].discount_percent !== Number(r.discount_percent));

  async function save(r: TierBenefit) {
    setSavingTier(r.tier);
    setErr(null);
    try {
      await tierApi.updateBenefit(r.tier, draft[r.tier]);
      setRows((rs) => rs.map((x) => x.tier === r.tier ? { ...x, ...draft[r.tier] } : x));
      setSavedTier(r.tier);
      setTimeout(() => setSavedTier((t) => (t === r.tier ? null : t)), 1800);
    } catch (e) {
      setErr(`บันทึกไม่สำเร็จ: ${(e as Error).message}`);
    } finally {
      setSavingTier(null);
    }
  }

  function patch(tier: string, key: 'point_multiplier' | 'discount_percent', val: number) {
    setDraft((d) => ({ ...d, [tier]: { ...d[tier], [key]: val } }));
  }

  if (loading) {
    return (
      <div className="p-10 text-center text-sm text-neutral-500">
        <Loader2 size={18} className="animate-spin inline mr-2" /> กำลังโหลดสิทธิ์ tier...
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-800 leading-relaxed flex items-start gap-2">
        <Crown size={14} className="mt-0.5 flex-shrink-0 text-amber-500" />
        <div>
          <b>สิทธิ์ตามระดับลูกค้า (Tier)</b> — ตั้งค่าได้ว่าแต่ละระดับได้สิทธิ์อะไร ·
          <b>ตัวคูณแต้ม</b> = ซื้อแล้วได้แต้มกี่เท่า (ใช้จริงผ่านปุ่ม "ให้แต้มจากยอดซื้อ" ในโปรไฟล์ลูกค้า) ·
          <b>ส่วนลดประจำ</b> = ส่วนลด % ของระดับนั้น (ใช้อ้างอิงตอนออกใบเสนอราคา/ออเดอร์)
        </div>
      </div>

      {err && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 flex items-start gap-2">
          <AlertCircle size={16} className="mt-0.5 flex-shrink-0" /> <span>{err}</span>
        </div>
      )}

      <div className="flex items-center justify-end">
        <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-700 font-medium">
          <RefreshCw size={12} /> รีเฟรช
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {rows.map((r) => {
          const st = TIER_STYLE[r.tier] ?? TIER_STYLE.general;
          const d = draft[r.tier];
          return (
            <div key={r.tier} className={cn('rounded-xl border bg-white p-4', st.ring)}>
              <div className="flex items-center justify-between mb-3">
                <div className="inline-flex items-center gap-2">
                  <Crown size={18} className={st.icon} />
                  <span className={cn('text-sm font-bold px-2 py-0.5 rounded', st.chip)}>{r.label}</span>
                  <span className="text-[10px] text-neutral-400 font-mono uppercase">{r.tier}</span>
                </div>
                <span className="text-[10px] text-neutral-400">ถึงระดับนี้เมื่อยอดสะสม ≥ {baht(r.min_spend)}</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[11px] font-semibold text-neutral-600 inline-flex items-center gap-1 mb-1"><Star size={12} className="text-amber-500" /> ตัวคูณแต้ม</span>
                  <div className="inline-flex items-center w-full rounded-lg border border-neutral-200 overflow-hidden">
                    <button type="button" onClick={() => patch(r.tier, 'point_multiplier', Math.max(0, +(d.point_multiplier - 0.5).toFixed(2)))} className="px-2.5 py-1.5 text-neutral-500 hover:bg-neutral-50 font-bold">−</button>
                    <input type="number" step={0.5} min={0} value={d.point_multiplier}
                      onChange={(e) => patch(r.tier, 'point_multiplier', Math.max(0, Number(e.target.value) || 0))}
                      className="flex-1 w-full text-center py-1.5 text-sm outline-none tabular-nums" />
                    <span className="px-1.5 text-[10px] text-neutral-400">x</span>
                    <button type="button" onClick={() => patch(r.tier, 'point_multiplier', +(d.point_multiplier + 0.5).toFixed(2))} className="px-2.5 py-1.5 text-neutral-500 hover:bg-neutral-50 font-bold">+</button>
                  </div>
                </label>
                <label className="block">
                  <span className="text-[11px] font-semibold text-neutral-600 inline-flex items-center gap-1 mb-1"><Percent size={12} className="text-emerald-500" /> ส่วนลดประจำ</span>
                  <div className="inline-flex items-center w-full rounded-lg border border-neutral-200 overflow-hidden">
                    <button type="button" onClick={() => patch(r.tier, 'discount_percent', Math.max(0, d.discount_percent - 1))} className="px-2.5 py-1.5 text-neutral-500 hover:bg-neutral-50 font-bold">−</button>
                    <input type="number" step={1} min={0} max={100} value={d.discount_percent}
                      onChange={(e) => patch(r.tier, 'discount_percent', Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                      className="flex-1 w-full text-center py-1.5 text-sm outline-none tabular-nums" />
                    <span className="px-1.5 text-[10px] text-neutral-400">%</span>
                    <button type="button" onClick={() => patch(r.tier, 'discount_percent', Math.min(100, d.discount_percent + 1))} className="px-2.5 py-1.5 text-neutral-500 hover:bg-neutral-50 font-bold">+</button>
                  </div>
                </label>
              </div>

              <div className="mt-3 flex items-center justify-between">
                <span className="text-[10px] text-neutral-400">
                  ซื้อ ฿1,000 → ได้ {Math.floor(10 * d.point_multiplier)} แต้ม
                </span>
                <button type="button" onClick={() => void save(r)} disabled={!dirty(r) || savingTier === r.tier}
                  className={cn('inline-flex items-center gap-1 h-7 px-3 rounded-md text-[11px] font-bold transition',
                    savedTier === r.tier ? 'bg-emerald-100 text-emerald-700'
                      : dirty(r) ? 'bg-indigo-600 text-white hover:bg-indigo-700' : 'bg-neutral-100 text-neutral-400 cursor-not-allowed')}>
                  {savingTier === r.tier ? <><Loader2 size={12} className="animate-spin" /> บันทึก...</>
                    : savedTier === r.tier ? <><Check size={12} /> บันทึกแล้ว</>
                      : <>บันทึก</>}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Auto-tier suggestions */}
      <div className="bg-white rounded-lg border border-neutral-200 overflow-hidden">
        <div className="px-3 py-2 border-b border-neutral-100 bg-neutral-50 text-xs font-bold text-neutral-700 flex items-center gap-1.5">
          <Wand2 size={13} className="text-indigo-500" /> ลูกค้าที่ควรปรับระดับอัตโนมัติ
          {suggestions.length > 0 && <span className="text-[10px] text-neutral-400 font-normal">({suggestions.length} ราย — เทียบยอดสะสมกับเกณฑ์)</span>}
        </div>
        {suggestions.length === 0 ? (
          <div className="p-5 text-center text-xs text-neutral-400">ทุกคนอยู่ในระดับที่เหมาะสมแล้ว 👍<br /><span className="text-neutral-300">(เมื่อยอดสะสมถึงเกณฑ์ ระบบจะเสนอเลื่อนระดับให้ที่นี่)</span></div>
        ) : (
          <div className="divide-y divide-neutral-100">
            {suggestions.map((s) => {
              const up = (TIER_RANK[s.suggested_tier] ?? 0) > (TIER_RANK[s.current_tier] ?? 0);
              const notified = notifiedIds.has(s.id);
              return (
                <div key={s.id} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-neutral-800 truncate">{s.name}</div>
                    <div className="text-[10px] text-neutral-400">{s.code ?? '—'} · ยอดสะสม {baht(s.total_spent)}</div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] whitespace-nowrap">
                    <span className="px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-500">{TIER_TH[s.current_tier] ?? s.current_tier}</span>
                    {up ? <ArrowUp size={13} className="text-emerald-500" /> : <ArrowDown size={13} className="text-amber-500" />}
                    <span className={cn('px-1.5 py-0.5 rounded font-bold', up ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700')}>{TIER_TH[s.suggested_tier] ?? s.suggested_tier}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {up && s.conversation_id && (
                      <button type="button" onClick={() => void notifyUpgrade(s)} disabled={busyId === s.id || notified}
                        className={cn('inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-bold whitespace-nowrap',
                          notified ? 'bg-emerald-100 text-emerald-700' : 'bg-white border border-indigo-200 text-indigo-600 hover:bg-indigo-50 disabled:opacity-50')}>
                        {notified ? <><Check size={12} /> แจ้งแล้ว</> : <><Send size={12} /> แจ้ง LINE</>}
                      </button>
                    )}
                    <button type="button" onClick={() => void applySuggestion(s)} disabled={busyId === s.id}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-indigo-600 text-white text-[11px] font-bold hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap">
                      {busyId === s.id ? <Loader2 size={12} className="animate-spin" /> : 'ปรับระดับ'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <p className="text-[10px] text-neutral-400 leading-relaxed flex items-start gap-1">
        <Info size={11} className="mt-0.5 flex-shrink-0" />
        เกณฑ์ยอดสะสมเป็นค่าอ้างอิงสำหรับเลื่อนระดับ · ฐานแต้ม = 1 แต้มต่อ ฿100 แล้วคูณตัวคูณของระดับ · เมื่อออเดอร์ถูกทำเครื่องหมาย "จ่ายแล้ว" ระบบให้แต้มตามระดับอัตโนมัติ
      </p>
    </div>
  );
}
