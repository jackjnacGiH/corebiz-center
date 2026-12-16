/**
 * ContactPanel — right-side panel on the omni-chat page (LINE OA style).
 *
 * Shows the editable alias name, external ID, customer order/spend stats
 * (when linked), automatic + manual tags, Packer assignment (= assigned_to),
 * and an unlimited list of typed notes (tax invoice, shipping address,
 * reminders, bank account, special terms, etc.).
 *
 * Auto-tags are recomputed in JS on every render so the UI stays accurate
 * without a daily cron pass; the SQL function `recalc_chat_auto_tags`
 * persists them in DB whenever the admin edits the conversation.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  Check,
  Pencil,
  Plus,
  StickyNote,
  ShoppingBag,
  MessageSquare,
  Loader2,
  Hash,
  Bot,
  Link2,
  Brain,
  Save,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  chatProfileApi,
  chatNotesApi,
  profilesApi,
  customersApi,
  type ChatConversation,
  type ChatContactNote,
  type StaffProfile,
  type CustomerSnapshot,
  type Customer,
} from '../../lib/api';
import {
  botMemoryApi,
  type BotConversationMemoryView,
} from '../../lib/bot-memory-api';
import { supabase } from '../../lib/supabase';
import { computeAutoTags, daysSince } from '../../utils/chatAutoTags';
import TagChip from './TagChip';
import TagPicker from './TagPicker';
import PackerSelect from './PackerSelect';
import NoteCard from './NoteCard';
import NoteModal from './NoteModal';
import ChatAvatar from './ChatAvatar';
import { useAsyncScope } from '../../lib/useAsyncScope';
import { listChatDeliveryRecovery, resolveChatDeliveryRecovery, type ChatDeliveryRecovery } from '../../lib/chat-delivery-recovery';
import { useAuth } from '../../lib/AuthProvider';
import { formatBotPauseStatus, isBotEffectivelyEnabled, nextAutoResumeDelayMs } from '@/lib/botPause';

interface Props {
  conversation: ChatConversation;
  onConversationChanged?: () => void;
  onConversationPatched?: (patch: Partial<ChatConversation>) => void;
  prefetchedNotes?: ChatContactNote[];
  customerSnapshot?: CustomerSnapshot | null;
  onCustomerSnapshotChanged?: (customer: CustomerSnapshot | null) => void;
}

const MAX_NOTES_CACHE_ENTRIES = 50;

const MEMORY_LABELS: Record<string, string> = {
  quotation_request: 'ขอใบเสนอราคา',
  product_purchase_inquiry: 'สอบถามราคาและสั่งซื้อสินค้า',
  product_inquiry: 'สอบถามสินค้า',
  product_search: 'ค้นหาสินค้า',
  product_detail: 'ตรวจรายละเอียดสินค้า',
  product_request_validation: 'ตรวจข้อมูลก่อนเสนอราคา',
  quotation_customer_link: 'ผูกข้อมูลลูกค้ากับใบเสนอราคา',
  staff_follow_up: 'ส่งเรื่องให้พนักงานติดตาม',
  product_group_search: 'ค้นหากลุ่มสินค้า',
  product_category_search: 'ค้นหาหมวดสินค้า',
  product: 'สินค้า',
  sku: 'รหัสสินค้า',
  size: 'ขนาด',
  grit: 'เบอร์',
  unit: 'หน่วย',
  quantity: 'จำนวน',
  application: 'ลักษณะงาน',
  machine: 'เครื่องที่ใช้',
  material: 'วัสดุ',
  holes: 'จำนวนรู',
  backing: 'ชนิดแผ่นหลัง',
  sanding: 'งานขัด',
  polishing: 'งานขัดเงา',
  grinding: 'งานเจียร',
  cutting: 'งานตัด',
  'stainless steel': 'สแตนเลส',
  aluminium: 'อะลูมิเนียม',
  steel: 'เหล็ก',
  wood: 'ไม้',
};

function memoryLabel(value: string): string {
  return MEMORY_LABELS[value] ?? value;
}

function memoryFactLabel(value: string): string {
  const match = /^([a-z_]+)=(.+)$/i.exec(value);
  return match ? `${memoryLabel(match[1])} ${memoryLabel(match[2])}` : memoryLabel(value);
}

function formatBotPauseHint(conv: ChatConversation, nowMs = Date.now()): string | null {
  return formatBotPauseStatus(conv, nowMs, 'ปิดด้วยตนเอง');
}

export default function ContactPanel({
  conversation,
  onConversationChanged,
  onConversationPatched,
  prefetchedNotes,
  customerSnapshot = null,
  onCustomerSnapshotChanged,
}: Props) {
  const { profile } = useAuth();
  const canResolveRecovery = profile?.is_active === true && ['owner', 'admin', 'staff'].includes(profile.role);
  const [aliasEditing, setAliasEditing] = useState(false);
  const [aliasEditingConversationId, setAliasEditingConversationId] = useState<string | null>(null);
  const [aliasDraft, setAliasDraft] = useState(conversation.alias_name ?? '');
  const [customer, setCustomer] = useState<CustomerSnapshot | null>(customerSnapshot);
  const [packers, setPackers] = useState<StaffProfile[]>([]);
  const notesCacheRef = useRef(new Map<string, ChatContactNote[]>());
  const [notesCache, setNotesCache] = useState(new Map<string, ChatContactNote[]>());
  const notesRequestVersionsRef = useRef(new Map<string, number>());
  const notesRequestSequenceRef = useRef(0);
  const activeConversationIdRef = useRef(conversation.id);
  useLayoutEffect(() => {
    activeConversationIdRef.current = conversation.id;
  }, [conversation.id]);
  const [notesState, setNotesState] = useState<{
    conversationId: string;
    rows: ChatContactNote[];
    loading: boolean;
    error: boolean;
  }>({ conversationId: conversation.id, rows: [], loading: true, error: false });
  const cachedNotes = notesCache.get(conversation.id) ?? prefetchedNotes;
  const currentNotesReady = notesState.conversationId === conversation.id
    && ((!notesState.loading && !notesState.error) || notesState.rows.length > 0);
  const notes = currentNotesReady ? notesState.rows : cachedNotes ?? [];
  const loadingNotes = notesState.conversationId === conversation.id
    ? notesState.loading && cachedNotes === undefined
    : cachedNotes === undefined;
  const notesError = notesState.conversationId === conversation.id && notesState.error;
  const [modalOpen, setModalOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<ChatContactNote | undefined>();
  const [noteModalConversationId, setNoteModalConversationId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  // Manual customer linking (for chats that never self-registered)
  const [linking, setLinking] = useState(false);
  const [linkingConversationId, setLinkingConversationId] = useState<string | null>(null);
  const [custQuery, setCustQuery] = useState('');
  const [custResults, setCustResults] = useState<Customer[]>([]);
  const [custSearching, setCustSearching] = useState(false);
  const [linkBusy, setLinkBusy] = useState(false);
  const [botToggleBusy, setBotToggleBusy] = useState(false);
  const [optimisticBotEnabled, setOptimisticBotEnabled] = useState<boolean | null>(null);
  const [botResumeNowMs, setBotResumeNowMs] = useState(() => Date.now());
  const onConversationPatchedRef = useRef(onConversationPatched);
  useLayoutEffect(() => {
    onConversationPatchedRef.current = onConversationPatched;
  }, [onConversationPatched]);

  useEffect(() => {
    setOptimisticBotEnabled(null);
  }, [conversation.id, conversation.bot_enabled, conversation.bot_auto_resume_at]);

  useEffect(() => {
    const delayMs = nextAutoResumeDelayMs([conversation], botResumeNowMs);
    if (delayMs == null) return;
    const timer = window.setTimeout(() => {
      const now = Date.now();
      setBotResumeNowMs(now);
      if (conversation.bot_enabled === false && isBotEffectivelyEnabled(conversation, now)) {
        onConversationPatchedRef.current?.({
          bot_enabled: true,
          bot_paused_at: null,
          bot_pause_reason: null,
          bot_auto_resume_at: null,
        });
      }
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [conversation, botResumeNowMs]);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [memoryConversationId, setMemoryConversationId] = useState(conversation.id);
  const memoryScope = useAsyncScope(conversation.id);
  const [deliveryRecovery, setDeliveryRecovery] = useState<{ conversationId: string; rows: ChatDeliveryRecovery[] } | null>(null);
  const pendingDeliveries = deliveryRecovery?.conversationId === conversation.id ? deliveryRecovery.rows : [];
  const recoveryResolvingRef = useRef(new Set<string>());
  const [recoveryResolvingRooms, setRecoveryResolvingRooms] = useState(new Set<string>());
  const [recoveryActionError, setRecoveryActionError] = useState<{ conversationId: string; message: string } | null>(null);
  const currentRecoveryError = recoveryActionError?.conversationId === conversation.id ? recoveryActionError.message : null;
  const showMemory = memoryOpen && memoryConversationId === conversation.id;
  const [memory, setMemory] = useState<BotConversationMemoryView | null>(null);
  const [memoryNote, setMemoryNote] = useState('');
  const [memoryLocked, setMemoryLocked] = useState(false);
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [memorySaving, setMemorySaving] = useState(false);
  const [memoryError, setMemoryError] = useState<string | null>(null);
  const memoryRequestRef = useRef(0);

  useEffect(() => {
    const conversationId = conversation.id;
    const isCurrent = memoryScope.capture();
    void listChatDeliveryRecovery(conversationId).then((rows) => {
      if (isCurrent()) setDeliveryRecovery({ conversationId, rows });
    }).catch(() => { /* Recovery status must never block the contact profile. */ });
  }, [conversation.id, memoryScope]);

  async function closeRecovery(delivery: ChatDeliveryRecovery) {
    const conversationId = conversation.id;
    if (!canResolveRecovery || recoveryResolvingRef.current.has(conversationId)) return;
    const isCurrent = memoryScope.capture();
    recoveryResolvingRef.current.add(conversationId);
    setRecoveryResolvingRooms(new Set(recoveryResolvingRef.current));
    setRecoveryActionError(null);
    try {
      await resolveChatDeliveryRecovery(conversationId, delivery);
      if (!isCurrent()) return;
      setDeliveryRecovery((current) => current?.conversationId === conversationId
        ? { ...current, rows: current.rows.filter((row) => row.event_key !== delivery.event_key) }
        : current);
      const rows = await listChatDeliveryRecovery(conversationId);
      if (isCurrent()) setDeliveryRecovery({ conversationId, rows });
    } catch (error) {
      if (!isCurrent()) return;
      const message = (error as { message?: string })?.message ?? '';
      setRecoveryActionError({ conversationId, message: /conflict|changed|stale/i.test(message)
        ? 'รายการนี้เปลี่ยนแปลงแล้ว กรุณาตรวจข้อมูลล่าสุดก่อนปิดรายการอีกครั้ง'
        : /forbidden|permission|42501/i.test(message)
          ? 'ไม่มีสิทธิ์ปิดรายการตรวจสอบนี้'
          : 'ปิดรายการหรือตรวจข้อมูลล่าสุดไม่สำเร็จ กรุณาลองใหม่' });
      const rows = await listChatDeliveryRecovery(conversationId).catch(() => null);
      if (isCurrent() && rows) setDeliveryRecovery({ conversationId, rows });
    } finally {
      recoveryResolvingRef.current.delete(conversationId);
      setRecoveryResolvingRooms(new Set(recoveryResolvingRef.current));
    }
  }

  // Debounced customer search while the link picker is open.
  const linkingCurrent = linking && linkingConversationId === conversation.id;
  useEffect(() => {
    if (!linkingCurrent) return;
    const term = custQuery.trim();
    if (!term) { setCustResults([]); return; }
    let cancelled = false;
    setCustSearching(true);
    const h = setTimeout(async () => {
      try { const r = await customersApi.search(term, 25); if (!cancelled) setCustResults(r); }
      catch { if (!cancelled) setCustResults([]); }
      finally { if (!cancelled) setCustSearching(false); }
    }, 250);
    return () => { cancelled = true; clearTimeout(h); };
  }, [custQuery, linkingCurrent]);

  async function chooseCustomer(id: string | null) {
    const conversationId = conversation.id;
    setLinkBusy(true);
    try {
      await chatProfileApi.linkCustomer(conversationId, id);
      if (id) {
        const snap = await chatProfileApi.getCustomerSnapshot(id).catch(() => null);
        if (activeConversationIdRef.current !== conversationId) return;
        setCustomer(snap);
        onCustomerSnapshotChanged?.(snap);
      } else {
        if (activeConversationIdRef.current !== conversationId) return;
        setCustomer(null);
        onCustomerSnapshotChanged?.(null);
      }
      setLinking(false); setCustQuery(''); setCustResults([]);
      onConversationChanged?.();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setLinkBusy(false);
    }
  }

  useEffect(() => {
    memoryRequestRef.current += 1;
    setAliasDraft(conversation.alias_name ?? '');
    setAliasEditing(false);
    setAliasEditingConversationId(null);
    setModalOpen(false);
    setEditingNote(undefined);
    setNoteModalConversationId(null);
    setDragId(null);
    setDragOverId(null);
    setLinking(false);
    setLinkingConversationId(null);
    setCustQuery('');
    setCustResults([]);
    setMemoryOpen(false);
    setMemoryConversationId(conversation.id);
    setMemory(null);
    setMemoryNote('');
    setMemoryLocked(false);
    setMemoryLoading(false);
    setMemorySaving(false);
    setMemoryError(null);
  }, [conversation.id, conversation.alias_name]);

  const loadMemory = useCallback(async () => {
    const isCurrent = memoryScope.capture();
    const requestId = ++memoryRequestRef.current;
    const conversationId = conversation.id;
    setMemoryLoading(true);
    setMemoryError(null);
    try {
      const next = await botMemoryApi.getConversationMemory(conversationId);
      if (!isCurrent() || memoryRequestRef.current !== requestId) return;
      setMemory(next);
      setMemoryNote(next?.staff_note ?? '');
      setMemoryLocked(next?.staff_locked === true);
    } catch {
      if (!isCurrent() || memoryRequestRef.current !== requestId) return;
      setMemoryError('โหลดความจำของบอทไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      if (isCurrent() && memoryRequestRef.current === requestId) setMemoryLoading(false);
    }
  }, [conversation.id, memoryScope]);

  async function toggleMemory() {
    const nextOpen = !showMemory;
    setMemoryOpen(nextOpen);
    setMemoryConversationId(conversation.id);
    if (nextOpen && !memory && !memoryLoading) await loadMemory();
  }

  async function saveMemoryNote() {
    const isCurrent = memoryScope.capture();
    const requestId = ++memoryRequestRef.current;
    const conversationId = conversation.id;
    setMemorySaving(true);
    setMemoryError(null);
    try {
      const saved = await botMemoryApi.updateConversationMemory(conversationId, {
        staff_note: memoryNote,
        staff_locked: memoryLocked,
      });
      if (!isCurrent() || memoryRequestRef.current !== requestId) return;
      setMemory(saved);
      setMemoryNote(saved.staff_note);
      setMemoryLocked(saved.staff_locked);
    } catch (e) {
      if (!isCurrent() || memoryRequestRef.current !== requestId) return;
      const code = e instanceof Error ? e.message : '';
      setMemoryError(code === 'unsafe_memory_note'
        ? 'โน้ตความจำห้ามใส่ราคา สต็อก ข้อมูลการชำระเงิน หรือข้อมูลส่วนบุคคล'
        : 'บันทึกความจำไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      if (isCurrent() && memoryRequestRef.current === requestId) setMemorySaving(false);
    }
  }

  // Chat owns the customer snapshot so the quote preview and this panel share
  // one request instead of loading the same customer twice on every room.
  useEffect(() => {
    setCustomer(customerSnapshot);
  }, [customerSnapshot]);
  const visibleCustomer = conversation.customer_id
    ? customerSnapshot?.id === conversation.customer_id
      ? customerSnapshot
      : customer?.id === conversation.customer_id ? customer : null
    : null;

  // Load packer staff list (once)
  useEffect(() => {
    let cancelled = false;
    profilesApi
      .listStaff()
      .then((rows) => !cancelled && setPackers(rows))
      .catch(() => !cancelled && setPackers([]));
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep recently viewed notes in this panel instance. A revisit renders its
  // cached notes immediately while the current conversation refreshes.
  const rememberNotes = useCallback((conversationId: string, rows: ChatContactNote[]) => {
    const cache = notesCacheRef.current;
    cache.delete(conversationId);
    cache.set(conversationId, rows);
    while (cache.size > MAX_NOTES_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest) {
        cache.delete(oldest);
        notesRequestVersionsRef.current.delete(oldest);
      }
    }
    setNotesCache(new Map(cache));
  }, []);

  // Load notes + realtime subscribe per conversation. Older requests may still
  // finish after a room switch, but can only update their own cache entry.
  const reloadNotes = useCallback(async () => {
    const conversationId = conversation.id;
    const requestVersion = ++notesRequestSequenceRef.current;
    notesRequestVersionsRef.current.set(conversationId, requestVersion);
    const cached = notesCacheRef.current.get(conversationId);
    if (activeConversationIdRef.current === conversationId) {
      setNotesState((current) => ({
        conversationId,
        rows: current.conversationId === conversationId ? current.rows : cached ?? [],
        loading: cached === undefined,
        error: false,
      }));
    }
    try {
      const rows = await chatNotesApi.list(conversationId);
      if (notesRequestVersionsRef.current.get(conversationId) !== requestVersion) return;
      rememberNotes(conversationId, rows);
      if (activeConversationIdRef.current === conversationId) {
        setNotesState({ conversationId, rows, loading: false, error: false });
      }
    } catch {
      if (
        notesRequestVersionsRef.current.get(conversationId) === requestVersion
        && activeConversationIdRef.current === conversationId
      ) {
        setNotesState({
          conversationId,
          rows: notesCacheRef.current.get(conversationId) ?? [],
          loading: false,
          error: true,
        });
      }
    }
  }, [conversation.id, rememberNotes]);

  useEffect(() => {
    void reloadNotes();
  }, [reloadNotes]);

  useEffect(() => {
    const ch = supabase
      .channel(`chat:notes:${conversation.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'chat_contact_notes',
          filter: `conversation_id=eq.${conversation.id}`,
        },
        () => void reloadNotes(),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [conversation.id, reloadNotes]);

  const autoTags = useMemo(
    () => computeAutoTags(conversation, visibleCustomer),
    [conversation, visibleCustomer],
  );

  const lastDays = daysSince(
    conversation.last_customer_message_at ?? conversation.last_message_at,
  );

  const handleAliasSave = async () => {
    setAliasEditing(false);
    if (aliasDraft.trim() === (conversation.alias_name ?? '')) return;
    try {
      await chatProfileApi.updateProfile(conversation.id, {
        alias_name: aliasDraft.trim() || null,
      });
      onConversationChanged?.();
    } catch (e) {
      alert(`บันทึกชื่อไม่สำเร็จ: ${(e as Error).message}`);
    }
  };

  const handleAddTag = async (tag: string) => {
    const next = Array.from(new Set([...(conversation.tags ?? []), tag]));
    try {
      await chatProfileApi.updateProfile(conversation.id, { tags: next });
      onConversationChanged?.();
    } catch (e) {
      alert((e as Error).message);
    }
  };

  const handleRemoveTag = async (tag: string) => {
    const next = (conversation.tags ?? []).filter((t) => t !== tag);
    try {
      await chatProfileApi.updateProfile(conversation.id, { tags: next });
      onConversationChanged?.();
    } catch (e) {
      alert((e as Error).message);
    }
  };

  const handleSetPacker = async (userId: string | null) => {
    try {
      await chatProfileApi.setPacker(conversation.id, userId);
      onConversationChanged?.();
    } catch (e) {
      alert((e as Error).message);
    }
  };

  // bot_enabled defaults to true if the column is missing (older conversations
  // created before migration 0014) or null.
  const botEnabled = optimisticBotEnabled ?? isBotEffectivelyEnabled(conversation, botResumeNowMs);
  const botPauseHint = formatBotPauseHint({
    ...conversation,
    bot_enabled: botEnabled,
  }, botResumeNowMs);
  const handleToggleBot = async () => {
    if (botToggleBusy) return;
    const nextEnabled = !botEnabled;
    const patch: Partial<ChatConversation> = nextEnabled
      ? { bot_enabled: true, bot_paused_at: null, bot_pause_reason: null, bot_auto_resume_at: null }
      : { bot_enabled: false, bot_paused_at: new Date().toISOString(), bot_pause_reason: 'manual', bot_auto_resume_at: null };
    setOptimisticBotEnabled(nextEnabled);
    setBotToggleBusy(true);
    onConversationPatched?.(patch);
    try {
      await chatProfileApi.setBotEnabled(conversation.id, nextEnabled);
      onConversationChanged?.();
    } catch (e) {
      setOptimisticBotEnabled(null);
      onConversationPatched?.({
        bot_enabled: conversation.bot_enabled,
        bot_paused_at: conversation.bot_paused_at,
        bot_pause_reason: conversation.bot_pause_reason,
        bot_auto_resume_at: conversation.bot_auto_resume_at,
      });
      alert((e as Error).message);
    } finally {
      setBotToggleBusy(false);
    }
  };

  const handleSubmitNote = async (
    payload: Omit<
      ChatContactNote,
      'id' | 'conversation_id' | 'created_at' | 'updated_at' | 'created_by' | 'sort_order'
    >,
  ) => {
    if (noteModalConversationId !== conversation.id) return;
    try {
      if (editingNote) {
        await chatNotesApi.update(editingNote.id, payload);
      } else {
        await chatNotesApi.create({ ...payload, conversation_id: conversation.id });
      }
      void reloadNotes();
    } catch (e) {
      alert((e as Error).message);
    }
  };

  const handleDeleteNote = async (n: ChatContactNote) => {
    if (n.conversation_id !== conversation.id) return;
    try {
      await chatNotesApi.delete(n.id);
      void reloadNotes();
    } catch (e) {
      alert((e as Error).message);
    }
  };

  const handleTogglePin = async (n: ChatContactNote) => {
    if (n.conversation_id !== conversation.id) return;
    try {
      await chatNotesApi.update(n.id, { is_pinned: !n.is_pinned });
      void reloadNotes();
    } catch (e) {
      alert((e as Error).message);
    }
  };

  // Drag-and-drop reorder. Optimistically updates local state, persists
  // new sort_order values to DB in parallel; on failure, reloads from DB.
  const handleDragStart = (id: string) => (e: React.DragEvent) => {
    setDragId(id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (id: string) => (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (id !== dragOverId) setDragOverId(id);
  };

  const handleDragLeave = () => setDragOverId(null);

  const handleDrop = (targetId: string) => (e: React.DragEvent) => {
    e.preventDefault();
    const source = dragId;
    setDragId(null);
    setDragOverId(null);
    if (!source || source === targetId) return;
    const oldIdx = notes.findIndex((n) => n.id === source);
    const newIdx = notes.findIndex((n) => n.id === targetId);
    if (oldIdx === -1 || newIdx === -1) return;
    const reordered = [...notes];
    const [moved] = reordered.splice(oldIdx, 1);
    reordered.splice(newIdx, 0, moved);
    const conversationId = conversation.id;
    const previous = notes;
    const version = ++notesRequestSequenceRef.current;
    notesRequestVersionsRef.current.set(conversationId, version);
    rememberNotes(conversationId, reordered);
    setNotesState((current) => current.conversationId === conversationId
      ? { ...current, rows: reordered }
      : current);
    chatNotesApi.reorder(reordered.map((n) => n.id)).catch((error: unknown) => {
      if (notesRequestVersionsRef.current.get(conversationId) !== version) return;
      rememberNotes(conversationId, previous);
      if (activeConversationIdRef.current === conversationId) {
        setNotesState({ conversationId, rows: previous, loading: false, error: false });
        alert((error as Error).message);
      }
      // Partial DB success is possible: reload its actual order after rollback.
      void reloadNotes();
    });
  };

  const handleDragEnd = () => {
    setDragId(null);
    setDragOverId(null);
  };

  return (
    <Card className="w-80 flex-shrink-0 flex flex-col gap-0 py-0 overflow-hidden">
      <div className="overflow-y-auto flex-1 p-4 space-y-4">
        {/* Header — avatar + original display_name (read-only) + editable alias (nickname) + channel ID */}
        <div className="flex flex-col items-center text-center">
          <ChatAvatar
            key={`${conversation.id}:${conversation.avatar_url ?? ''}`}
            conversationId={conversation.id}
            channel={conversation.channel}
            src={conversation.avatar_url}
            alt={conversation.display_name}
            imageClassName="w-16 h-16 rounded-full object-cover mb-2 border border-neutral-200 bg-neutral-100"
            fallbackClassName="w-16 h-16 rounded-full bg-gradient-to-br from-indigo-500 to-purple-500 grid place-items-center text-white text-2xl font-bold mb-2"
            fallback={conversation.display_name.charAt(0).toUpperCase()}
            loading="eager"
          />

          {/* Original name from the channel — READ ONLY, no pencil, no click */}
          <div className="text-base font-semibold text-neutral-900 px-2 py-1">
            {conversation.display_name}
          </div>

          {/* Editable nickname (alias_name) — separate row below the original name */}
          {aliasEditing && aliasEditingConversationId === conversation.id ? (
            <div className="flex gap-1 w-full max-w-[220px] mt-1">
              <input
                autoFocus
                value={aliasDraft}
                onChange={(e) => setAliasDraft(e.target.value)}
                onBlur={() => void handleAliasSave()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleAliasSave();
                  if (e.key === 'Escape') {
                    setAliasDraft(conversation.alias_name ?? '');
                    setAliasEditing(false);
                  }
                }}
                placeholder="ใส่ชื่อเล่น..."
                className="flex-1 px-2 h-7 text-xs text-center rounded-md border border-indigo-500 bg-white outline-none focus:ring-2 focus:ring-indigo-100"
              />
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  void handleAliasSave();
                }}
                className="h-7 w-7 grid place-items-center rounded-md bg-indigo-100 text-indigo-700 hover:bg-indigo-200"
              >
                <Check size={12} />
              </button>
            </div>
          ) : conversation.alias_name ? (
            <button
              type="button"
              onClick={() => {
                setAliasDraft(conversation.alias_name ?? '');
                setAliasEditing(true);
                setAliasEditingConversationId(conversation.id);
              }}
              className="inline-flex items-center gap-1 mt-0.5 px-2 py-0.5 rounded-md text-xs text-indigo-700 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100"
              title="แก้ไขชื่อเล่น"
            >
              {conversation.alias_name}
              <Pencil size={9} className="opacity-60" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setAliasDraft('');
                setAliasEditing(true);
                setAliasEditingConversationId(conversation.id);
              }}
              className="inline-flex items-center gap-1 mt-0.5 px-2 py-0.5 rounded-md text-[10px] text-neutral-500 border border-dashed border-neutral-300 hover:bg-neutral-50"
            >
              <Pencil size={9} /> ใส่ชื่อเล่น
            </button>
          )}

          {conversation.external_id && (
            <div className="text-[10px] text-neutral-400 font-mono mt-1.5 inline-flex items-center gap-0.5">
              <Hash size={9} /> {conversation.external_id}
            </div>
          )}
        </div>

        {/* Customer link + stats */}
        <div className="p-3 bg-neutral-50 rounded-lg border border-neutral-200">
          <div className="text-[10px] uppercase font-bold text-neutral-500 mb-2 tracking-wide flex items-center gap-1">
            <Link2 size={11} /> ลูกค้าในระบบ
          </div>
          {visibleCustomer ? (
            <>
              <div className="text-sm font-semibold text-neutral-900 leading-snug">{visibleCustomer.name}</div>
              <div className="text-[10px] text-neutral-400 mb-2 uppercase">Tier: {visibleCustomer.tier}</div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="text-[10px] text-neutral-500 flex items-center gap-1"><ShoppingBag size={10} /> ออเดอร์</div>
                  <div className="text-base font-bold text-neutral-900">{visibleCustomer.total_orders}</div>
                </div>
                <div>
                  <div className="text-[10px] text-neutral-500 flex items-center gap-1">💰 ยอดซื้อ</div>
                  <div className="text-base font-bold text-emerald-600">฿{Number(visibleCustomer.total_spent).toLocaleString()}</div>
                </div>
                {lastDays !== null && (
                  <div className="col-span-2 pt-2 border-t border-neutral-200">
                    <div className="text-[10px] text-neutral-500 flex items-center gap-1"><MessageSquare size={10} /> ลูกค้าทักล่าสุด</div>
                    <div className="text-sm font-medium text-neutral-900">{lastDays === 0 ? 'วันนี้' : `${lastDays} วันที่แล้ว`}</div>
                  </div>
                )}
              </div>
              <div className="mt-2 flex gap-3">
                <button type="button" onClick={() => { setLinking((v) => !v); setLinkingConversationId(conversation.id); }} disabled={linkBusy} className="text-[11px] text-indigo-600 hover:underline disabled:opacity-50">เปลี่ยนลูกค้า</button>
                <button type="button" onClick={() => void chooseCustomer(null)} disabled={linkBusy} className="text-[11px] text-neutral-400 hover:text-red-600 disabled:opacity-50">ยกเลิกการผูก</button>
              </div>
            </>
          ) : conversation.customer_id ? (
            <div className="text-[11px] text-neutral-500 py-2 flex items-center gap-1.5">
              <Loader2 size={12} className="animate-spin" /> กำลังโหลดข้อมูลลูกค้าที่ผูกไว้...
            </div>
          ) : (
            <>
              <p className="text-[11px] text-neutral-500 mb-2 leading-relaxed">
                ยังไม่ได้ผูกกับลูกค้าในระบบ — ผูกเพื่อให้ใบเสนอราคาเติมชื่อ/ที่อยู่ลูกค้าอัตโนมัติ
              </p>
              <button type="button" onClick={() => { setLinking((v) => !v); setLinkingConversationId(conversation.id); }} disabled={linkBusy}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50">
                {linkBusy ? <Loader2 size={12} className="animate-spin" /> : <Link2 size={12} />} ผูกลูกค้า
              </button>
            </>
          )}

          {linkingCurrent && (
            <div className="mt-2.5">
              <input autoFocus value={custQuery} onChange={(e) => setCustQuery(e.target.value)}
                placeholder="ค้นหาชื่อ / รหัส / เบอร์ / เลขผู้เสียภาษี..."
                className="w-full h-8 rounded-md border border-neutral-200 bg-white px-2 text-xs outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" />
              <div className="mt-1.5 max-h-52 overflow-y-auto rounded-md border border-neutral-200 bg-white divide-y divide-neutral-100">
                {custSearching && <div className="p-2 text-center text-[11px] text-neutral-400"><Loader2 size={12} className="inline animate-spin mr-1" /> กำลังค้นหา...</div>}
                {!custSearching && custQuery.trim() && custResults.length === 0 && (
                  <div className="p-2 text-center text-[11px] text-neutral-400">ไม่พบลูกค้า — เพิ่มในเมนู CRM ก่อนได้</div>
                )}
                {custResults.map((c) => (
                  <button key={c.id} type="button" disabled={linkBusy} onClick={() => void chooseCustomer(c.id)}
                    className="w-full text-left px-2 py-1.5 hover:bg-indigo-50 disabled:opacity-50">
                    <div className="text-xs font-medium text-neutral-800 truncate">{c.name}</div>
                    <div className="text-[10px] text-neutral-400 truncate">
                      {[c.code, c.phone || (c as { mobile?: string | null }).mobile, c.tax_id].filter(Boolean).join(' · ') || '—'}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Tags */}
        <div>
          <div className="text-[10px] uppercase font-bold text-neutral-500 mb-2 tracking-wide">
            🏷️ แท็ก
          </div>
          <div className="flex flex-wrap gap-1.5">
            {autoTags.map((t) => (
              <TagChip key={`a-${t}`} label={t} isAuto />
            ))}
            {(conversation.tags ?? []).map((t) => (
              <TagChip key={`m-${t}`} label={t} onRemove={() => void handleRemoveTag(t)} />
            ))}
            <TagPicker
              existing={[...autoTags, ...(conversation.tags ?? [])]}
              onAdd={(t) => void handleAddTag(t)}
            />
          </div>
        </div>

        <Separator />

        {/* Packer + Bot toggle — Packer gets 2/3 (long names fit), bot 1/3 (just the switch) */}
        <div className="grid grid-cols-3 gap-2">
          {/* Packer */}
          <div className="min-w-0 col-span-2">
            <div className="text-[10px] uppercase font-bold text-neutral-500 mb-1.5 tracking-wide truncate">
              👷 ผู้รับผิดชอบ
            </div>
            <PackerSelect
              packers={packers}
              selectedId={conversation.assigned_to}
              onChange={(id) => void handleSetPacker(id)}
            />
          </div>

          {/* Bot auto-reply toggle */}
          <div className="min-w-0">
            <div className="text-[10px] uppercase font-bold text-neutral-500 mb-1.5 tracking-wide flex items-center gap-1 truncate">
              <Bot size={10} /> บอทตอบ
            </div>
            <button
              type="button"
              onClick={() => void handleToggleBot()}
              disabled={botToggleBusy}
              title={
                botEnabled
                  ? 'บอทตอบลูกค้าให้ — กดเพื่อปิดเมื่อต้องการคุยเอง'
                  : 'บอทถูกปิด — ลูกค้าทักเข้ามาจะไม่มีการตอบ. กดเพื่อเปิดกลับ'
              }
              className={`w-full h-9 flex items-center justify-between gap-1.5 px-2.5 rounded-md border transition disabled:opacity-60 ${
                botEnabled
                  ? 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100'
                  : 'border-amber-200 bg-amber-50 hover:bg-amber-100'
              }`}
            >
              <span
                className={`text-xs font-semibold truncate ${
                  botEnabled ? 'text-emerald-800' : 'text-amber-800'
                }`}
              >
                {botToggleBusy ? '...' : botEnabled ? '🤖 เปิด' : '🤖 ปิด'}
              </span>
              <div
                className={`relative w-8 h-4 rounded-full transition flex-shrink-0 ${
                  botEnabled ? 'bg-emerald-500' : 'bg-neutral-300'
                }`}
              >
                <div
                  className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-all ${
                    botEnabled ? 'left-[18px]' : 'left-0.5'
                  }`}
                />
              </div>
            </button>
            {botPauseHint && (
              <div className="mt-1 text-[10px] text-amber-700 leading-tight">
                {botPauseHint}
              </div>
            )}
          </div>
        </div>

        <Separator />

        {/* Bot memory loads only when expanded so chat switching stays fast. */}
        {(pendingDeliveries.length > 0 || currentRecoveryError) && (
          <div role="alert" className="mb-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            {pendingDeliveries.length > 0 && <div className="font-semibold">พบคำตอบที่ยังยืนยันการส่งไม่ได้ {pendingDeliveries.length} รายการ</div>}
            <p className="mt-1">ตรวจประวัติฝั่งลูกค้าก่อนตอบซ้ำ เพื่อป้องกันข้อความหรือใบเสนอราคาซ้ำ</p>
            {pendingDeliveries.map((delivery) => (
              <details key={delivery.event_key} className="mt-2">
                <summary className="cursor-pointer">{delivery.state === 'delivery_unknown' ? 'รอตรวจการส่ง' : 'รอตรวจการประมวลผล'} · {new Date(delivery.updated_at).toLocaleString('th-TH')}</summary>
                {delivery.reply_text && <p className="mt-1 whitespace-pre-wrap break-words">{delivery.reply_text}</p>}
                {canResolveRecovery && <div className="mt-2">
                  <p className="mb-1 text-[10px]">ปิดเมื่อเจ้าหน้าที่ตรวจและจัดการแล้ว การปิดรายการไม่ยืนยันว่าลูกค้าได้รับข้อความ</p>
                  <Button size="xs" variant="outline" disabled={recoveryResolvingRooms.has(conversation.id)} onClick={() => void closeRecovery(delivery)}>
                    {recoveryResolvingRooms.has(conversation.id) && <Loader2 size={10} className="mr-1 animate-spin" />}
                    ปิดรายการตรวจสอบ
                  </Button>
                </div>}
              </details>
            ))}
            {currentRecoveryError && <p className="mt-2 text-red-700">{currentRecoveryError}</p>}
          </div>
        )}
        <div>
          <button
            type="button"
            onClick={() => void toggleMemory()}
            className="flex w-full items-center justify-between rounded-md border border-violet-200 bg-violet-50 px-3 py-2 text-left hover:bg-violet-100"
          >
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-800">
              <Brain size={13} /> ความจำของบอทในห้องนี้
            </span>
            <span className="text-[10px] text-violet-600">{showMemory ? 'ซ่อน' : 'เปิดดู'}</span>
          </button>

          {showMemory && (
            <div className="mt-2 space-y-3 rounded-md border border-violet-100 bg-white p-3">
              {memoryLoading ? (
                <div className="py-2 text-center text-xs text-neutral-400">
                  <Loader2 size={12} className="mr-1 inline animate-spin" /> กำลังโหลด...
                </div>
              ) : (
                <>
                  {memory?.summary ? (
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wide text-neutral-500">สรุปล่าสุด</div>
                      <p className="mt-1 text-xs leading-relaxed text-neutral-700">{memory.summary}</p>
                    </div>
                  ) : (
                    <p className="text-xs text-neutral-400">ยังไม่มีสรุปจากบทสนทนา</p>
                  )}

                  {(memory?.active_intent || memory?.application || memory?.machine || memory?.material) && (
                    <div className="flex flex-wrap gap-1">
                      {[memory.active_intent, memory.application, memory.machine, memory.material]
                        .filter(Boolean)
                        .map((value, index) => (
                          <span key={`${value}-${index}`} className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-600">{memoryLabel(value)}</span>
                        ))}
                    </div>
                  )}

                  {memory?.products?.length ? (
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wide text-sky-700">สินค้าที่กำลังคุย</div>
                      <div className="mt-1 space-y-1.5">
                        {memory.products.map((product, index) => (
                          <div key={`${product.sku ?? product.name ?? 'product'}-${index}`} className="rounded-md border border-sky-100 bg-sky-50/60 px-2 py-1.5 text-xs text-neutral-700">
                            <div className="font-semibold">{product.name ?? product.sku ?? `สินค้า ${index + 1}`}</div>
                            <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-neutral-600">
                              {product.sku && product.name ? <span>รหัส {product.sku}</span> : null}
                              {product.size ? <span>ขนาด {product.size}</span> : null}
                              {product.grit ? <span>เบอร์ {product.grit}</span> : null}
                              {product.unit ? <span>หน่วย {product.unit}</span> : null}
                              {product.quantity ? <span>จำนวน {product.quantity}</span> : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {memory?.confirmed_facts?.length ? (
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">ข้อมูลที่ระบบยืนยันแล้ว</div>
                      <ul className="mt-1 list-inside list-disc text-xs text-neutral-600">
                        {memory.confirmed_facts.map((fact, index) => <li key={`${fact}-${index}`}>{memoryFactLabel(fact)}</li>)}
                      </ul>
                    </div>
                  ) : null}

                  {memory?.pending_questions?.length ? (
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wide text-amber-700">ข้อมูลที่ยังต้องถาม</div>
                      <ul className="mt-1 list-inside list-disc text-xs text-neutral-600">
                        {memory.pending_questions.map((question) => <li key={question}>{memoryLabel(question)}</li>)}
                      </ul>
                    </div>
                  ) : null}

                  <div>
                    <label htmlFor={`bot-memory-note-${conversation.id}`} className="text-[10px] font-bold uppercase tracking-wide text-neutral-500">
                      ข้อมูลที่พนักงานยืนยัน
                    </label>
                    <textarea
                      id={`bot-memory-note-${conversation.id}`}
                      rows={3}
                      maxLength={1000}
                      value={memoryNote}
                      onChange={(e) => setMemoryNote(e.target.value)}
                      placeholder="เช่น ใช้เครื่องขัดลม ต้องการคำตอบสั้นและระบุเบอร์กระดาษทราย"
                      className="mt-1 w-full resize-y rounded-md border border-neutral-200 px-2 py-1.5 text-xs outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100"
                    />
                    <label className="mt-1.5 flex cursor-pointer items-start gap-2 text-[11px] text-neutral-600">
                      <input
                        type="checkbox"
                        checked={memoryLocked}
                        onChange={(e) => setMemoryLocked(e.target.checked)}
                        className="mt-0.5"
                      />
                      ล็อกความจำทั้งห้อง ไม่ให้ AI อัปเดตสรุปและข้อมูลอัตโนมัติ
                    </label>
                  </div>

                  {memoryError && <p className="text-[11px] text-red-600">{memoryError}</p>}

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] text-neutral-400">
                      {memory?.updated_at ? `อัปเดต ${new Date(memory.updated_at).toLocaleString('th-TH')}` : ''}
                    </span>
                    <Button size="xs" onClick={() => void saveMemoryNote()} disabled={memorySaving} className="gap-1 bg-violet-600 hover:bg-violet-700">
                      {memorySaving ? <Loader2 size={10} className="animate-spin" /> : <Save size={10} />}
                      บันทึก
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        <Separator />

        {/* Notes */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <div className="text-[10px] uppercase font-bold text-neutral-500 tracking-wide flex items-center gap-1">
              <StickyNote size={11} /> โน้ต ({notes.length})
            </div>
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                setEditingNote(undefined);
                setNoteModalConversationId(conversation.id);
                setModalOpen(true);
              }}
              className="gap-1 text-[10px] text-indigo-700 border-indigo-200 hover:bg-indigo-50"
            >
              <Plus size={10} /> เพิ่ม
            </Button>
          </div>

          {loadingNotes && (
            <div className="text-xs text-neutral-400 text-center py-3">
              <Loader2 size={12} className="inline animate-spin mr-1" />
              กำลังโหลด...
            </div>
          )}
          {notesError && (
            <div className="text-xs text-red-600 text-center py-2">
              โหลดโน้ตไม่สำเร็จ <button type="button" className="underline" onClick={() => void reloadNotes()}>ลองใหม่</button>
            </div>
          )}
          {!loadingNotes && !notesError && notes.length === 0 && (
            <div className="text-xs text-neutral-400 text-center py-4 border border-dashed border-neutral-200 rounded-lg bg-neutral-50/30">
              ยังไม่มีโน้ต — กด "เพิ่ม" เพื่อสร้างโน้ตแรก
            </div>
          )}
          {notes.map((n) => (
            <NoteCard
              key={n.id}
              note={n}
              draggable
              isDragging={dragId === n.id}
              isDragOver={dragOverId === n.id && dragId !== n.id}
              onDragStart={handleDragStart(n.id)}
              onDragOver={handleDragOver(n.id)}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop(n.id)}
              onDragEnd={handleDragEnd}
              onEdit={() => {
                setEditingNote(n);
                setNoteModalConversationId(conversation.id);
                setModalOpen(true);
              }}
              onDelete={() => void handleDeleteNote(n)}
              onTogglePin={() => void handleTogglePin(n)}
            />
          ))}
        </div>
      </div>

      <NoteModal
        open={modalOpen && noteModalConversationId === conversation.id}
        initial={noteModalConversationId === conversation.id ? editingNote : undefined}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmitNote}
      />
    </Card>
  );
}
