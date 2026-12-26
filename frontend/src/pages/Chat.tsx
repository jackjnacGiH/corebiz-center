/**
 * Chat — Omni-channel chat inbox for admin staff.
 *
 * One unified inbox for every channel the company supports:
 *   - livechat (web AI chat at /widget on jnac.co.th)
 *   - line     (LINE OA via line-webhook + line-push Edge Functions)
 *   - messenger, instagram, whatsapp, email (Phase 3+ — same tables,
 *     just need their webhooks)
 *
 * Two-pane layout: conversation list on the left, selected conversation
 * thread on the right with a reply box. Filters by channel + status +
 * search. Realtime updates via Supabase channels so new customer
 * messages light up instantly. When admin replies to a non-livechat
 * conversation, chatInboxApi.sendMessage forwards the message to the
 * relevant channel's send API (line-push for LINE).
 */
import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type ChangeEvent,
    type ClipboardEvent,
    type FormEvent,
    type ReactNode,
} from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import {
    MessageSquare,
    Search,
    Send,
    User,
    Bot,
    Globe,
    Mail,
    MessageCircle,
    Phone as PhoneIcon,
    Image as ImageIcon,
    Paperclip,
    Crop,
    X,
    Loader2,
    RefreshCw,
    AlertCircle,
    ChevronLeft,
    Download,
    FileText,
    Reply,
    Check,
    CheckCheck,
    Building2,
    BadgeCheck,
    ThumbsUp,
    ThumbsDown,
    Lightbulb,
    PanelLeft,
    PanelRight,
} from 'lucide-react';
import {
    chatInboxApi,
    chatProfileApi,
    chatFeedbackApi,
    isSafeLearningGuidanceForReview,
    type ChatChannel,
    type ChatConversation,
    type ChatConversationCursor,
    type ChatMessage,
    type ChatMessageFeedback,
    type ChatMessagePage,
    type ChatStatus,
    type CustomerSnapshot,
} from '../lib/api';
import { uploadChatImage, validateImage, uploadChatFile } from '../lib/storage';
import { supabase } from '../lib/supabase';
import { resolveChatAttachmentUrl } from '../lib/chat-attachment-url';
import { useLanguage } from '../i18n';
import { useAuth } from '../lib/AuthProvider';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import ContactPanel from '../components/chat/ContactPanel';
import ChatAvatar from '../components/chat/ChatAvatar';
import EmojiButton from '../components/chat/EmojiButton';
import QuickReplyButton from '../components/chat/QuickReplyButton';
import ImageCropModal, { captureScreen } from '../components/chat/ImageCropModal';
import ProductCardButton from '../components/chat/ProductCardButton';
import StickerButton from '../components/chat/StickerButton';
import type { LayoutOutletContext } from '../components/layout/Layout';
import BotMasterSwitch from '../components/chat/BotMasterSwitch';
import { getOutboundReceiptStatus } from '../lib/chat-read-status';
import {
    STAFF_REPLY_AUTO_RESUME_MS,
    formatBotPauseStatus,
    isBotEffectivelyEnabled,
    nextAutoResumeDelayMs,
} from '../lib/botPause';

const CHANNEL_LABEL: Record<ChatChannel, string> = {
    livechat: 'Web Chat',
    line: 'LINE',
    messenger: 'Facebook',
    instagram: 'Instagram',
    whatsapp: 'WhatsApp',
    email: 'Email',
};

const CHANNEL_ICON: Record<ChatChannel, ReactNode> = {
    livechat: <Globe size={12} />,
    line: <MessageCircle size={12} />,
    messenger: <MessageCircle size={12} />,
    instagram: <MessageCircle size={12} />,
    whatsapp: <PhoneIcon size={12} />,
    email: <Mail size={12} />,
};

const CHANNEL_COLOR: Record<ChatChannel, string> = {
    livechat: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    line: 'bg-green-50 text-green-700 border-green-200',
    messenger: 'bg-blue-50 text-blue-700 border-blue-200',
    instagram: 'bg-pink-50 text-pink-700 border-pink-200',
    whatsapp: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    email: 'bg-amber-50 text-amber-700 border-amber-200',
};

// Localised status label. Reads from the active translation set so
// "Inbox / Unread / In progress / Resolved" follow the global TH/EN
// toggle. `archived` is kept in the DB enum but collapses into resolved.
function statusLabel(
    s: ChatStatus,
    chatT: { statusFilter: { inbox: string; unread: string; inProgress: string; resolved: string } },
): string {
    switch (s) {
        case 'open': return chatT.statusFilter.unread;
        case 'assigned': return chatT.statusFilter.inProgress;
        case 'resolved':
        case 'archived':
            return chatT.statusFilter.resolved;
    }
}

// Status flow shown in the UI. `archived` is kept in the DB enum for
// historical rows but no longer exposed — collapses into 'เสร็จสิ้น'.
const ACTIVE_STATUSES: ChatStatus[] = ['open', 'assigned', 'resolved'];
const CHAT_INBOX_PANEL_STORAGE_KEY = 'corebiz.chat.showInboxPanel';
const CHAT_PROFILE_PANEL_STORAGE_KEY = 'corebiz.chat.showProfilePanel';

function readStoredPanelOpen(key: string, fallback = true): boolean {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            return window.localStorage.getItem(key) === 'false' ? false : fallback;
        }
    } catch {
        // Ignore storage read errors in restricted environments.
    }
    return fallback;
}
const CHAT_FAST_LOAD_ENABLED = import.meta.env.VITE_CHAT_FAST_LOAD_ENABLED !== 'false';
const CHAT_PERSISTENT_CACHE_ENABLED = import.meta.env.VITE_CHAT_PERSISTENT_CACHE_ENABLED !== 'false';
const CHAT_REALTIME_DELTA_ENABLED = import.meta.env.VITE_CHAT_REALTIME_DELTA_ENABLED !== 'false';
const MESSAGE_PAGE_SIZE = CHAT_FAST_LOAD_ENABLED ? 50 : 100;
const CONVERSATION_REFRESH_DELAY_MS = 200;
const REALTIME_RECONNECT_BACKOFF_MS = [3_000, 6_000, 12_000, 30_000] as const;
const MESSAGE_LOAD_TIMEOUT_MS = 10_000;

function nextRealtimeReconnectDelayMs(attempt: number): number {
    return REALTIME_RECONNECT_BACKOFF_MS[
        Math.min(Math.max(0, attempt), REALTIME_RECONNECT_BACKOFF_MS.length - 1)
    ];
}
const MESSAGE_CACHE_TTL_MS = 10 * 60_000;
const PERSISTENT_CACHE_TTL_MS = 12 * 60 * 60_000;
const MAX_CACHED_CONVERSATIONS = 20;
const MAX_PERSISTENT_MESSAGE_PAGES = 30;
const MAX_PERSISTENT_CONVERSATION_LISTS = 8;
const STAFF_OVERRIDE_WINDOW_MS = 15 * 60 * 1000;

function formatBotPauseLabel(conv: ChatConversation, nowMs = Date.now()): string | null {
    return formatBotPauseStatus(conv, nowMs, 'ปิดเอง');
}

interface CachedMessagePage extends ChatMessagePage {
    cachedAt: number;
}

const messagePageCache = new Map<string, CachedMessagePage>();

type ChatCacheKind = 'message-page' | 'conversation-list';

interface PersistentChatCacheRecord<T> {
    key: string;
    userId: string;
    kind: ChatCacheKind;
    cachedAt: number;
    value: T;
}

let chatCacheDbPromise: Promise<IDBDatabase> | null = null;

function openChatCacheDb(): Promise<IDBDatabase> {
    if (chatCacheDbPromise) return chatCacheDbPromise;
    chatCacheDbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open('corebiz-chat-cache', 1);
        request.onupgradeneeded = () => {
            const db = request.result;
            const store = db.createObjectStore('entries', { keyPath: 'key' });
            store.createIndex('by-user-kind-time', ['userId', 'kind', 'cachedAt']);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
    return chatCacheDbPromise;
}

function persistentCacheKey(userId: string, kind: ChatCacheKind, id: string): string {
    return `${userId}:${kind}:${id}`;
}

async function readPersistentChatCache<T>(
    userId: string,
    kind: ChatCacheKind,
    id: string,
): Promise<T | null> {
    if (!CHAT_PERSISTENT_CACHE_ENABLED) return null;
    try {
        const db = await openChatCacheDb();
        const key = persistentCacheKey(userId, kind, id);
        const transaction = db.transaction('entries', 'readonly');
        const request = transaction.objectStore('entries').get(key);
        const record = await new Promise<PersistentChatCacheRecord<T> | undefined>((resolve, reject) => {
            request.onsuccess = () => resolve(request.result as PersistentChatCacheRecord<T> | undefined);
            request.onerror = () => reject(request.error);
        });
        if (!record || Date.now() - record.cachedAt > PERSISTENT_CACHE_TTL_MS) return null;
        return record.value;
    } catch {
        return null;
    }
}

async function writePersistentChatCache<T>(
    userId: string,
    kind: ChatCacheKind,
    id: string,
    value: T,
    maxRecords: number,
): Promise<void> {
    if (!CHAT_PERSISTENT_CACHE_ENABLED) return;
    try {
        const db = await openChatCacheDb();
        const transaction = db.transaction('entries', 'readwrite');
        const store = transaction.objectStore('entries');
        const cachedAt = Date.now();
        store.put({
            key: persistentCacheKey(userId, kind, id),
            userId,
            kind,
            cachedAt,
            value,
        } satisfies PersistentChatCacheRecord<T>);
        const range = IDBKeyRange.bound(
            [userId, kind, 0],
            [userId, kind, Number.MAX_SAFE_INTEGER],
        );
        const keysRequest = store.index('by-user-kind-time').getAllKeys(range);
        keysRequest.onsuccess = () => {
            const overflow = keysRequest.result.length - maxRecords;
            if (overflow <= 0) return;
            keysRequest.result.slice(0, overflow).forEach((key) => store.delete(key));
        };
    } catch {
        // Browser storage is an optional speed-up; network reads remain canonical.
    }
}

function conversationCacheId(filters: { channel: ChatChannel | null; status: ChatStatus | null; search: string }): string {
    return `${filters.channel ?? 'all'}|${filters.status ?? 'all'}|${filters.search.trim().toLowerCase()}`;
}

function compareConversations(a: ChatConversation, b: ChatConversation): number {
    if (a.last_message_at === null && b.last_message_at !== null) return 1;
    if (b.last_message_at === null && a.last_message_at !== null) return -1;
    return Date.parse(b.last_message_at ?? '1970-01-01') - Date.parse(a.last_message_at ?? '1970-01-01')
        || Date.parse(b.created_at) - Date.parse(a.created_at)
        || b.id.localeCompare(a.id);
}

function readMessageCache(conversationId: string): ChatMessagePage | null {
    const cached = messagePageCache.get(conversationId);
    if (!cached || Date.now() - cached.cachedAt > MESSAGE_CACHE_TTL_MS) {
        messagePageCache.delete(conversationId);
        return null;
    }
    messagePageCache.delete(conversationId);
    messagePageCache.set(conversationId, cached);
    return { messages: cached.messages, hasMore: cached.hasMore };
}

function writeMessageCache(conversationId: string, page: ChatMessagePage) {
    messagePageCache.delete(conversationId);
    messagePageCache.set(conversationId, {
        messages: [...page.messages],
        hasMore: page.hasMore,
        cachedAt: Date.now(),
    });
    while (messagePageCache.size > MAX_CACHED_CONVERSATIONS) {
        const oldest = messagePageCache.keys().next().value as string | undefined;
        if (!oldest) break;
        messagePageCache.delete(oldest);
    }
}

function updateCachedMessageRows(
    conversationId: string,
    updater: (messages: ChatMessage[]) => ChatMessage[],
): ChatMessagePage | null {
    const cached = messagePageCache.get(conversationId);
    if (!cached) return null;
    const page = {
        messages: updater(cached.messages),
        hasMore: cached.hasMore,
    };
    writeMessageCache(conversationId, page);
    return page;
}

// Force-download an image. Storage URLs are cross-origin, so the <a download>
// attribute is ignored by browsers — fetch the bytes as a blob and save that.
// Falls back to opening the image in a new tab if the fetch is blocked.
async function downloadImage(url: string) {
    try {
        const freshUrl = await resolveChatAttachmentUrl(url);
        const res = await fetch(freshUrl);
        if (!res.ok) throw new Error(String(res.status));
        const blob = await res.blob();
        const ext = blob.type.includes('png') ? 'png'
            : blob.type.includes('webp') ? 'webp'
            : blob.type.includes('gif') ? 'gif' : 'jpg';
        const obj = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = obj;
        a.download = `jnac-chat-${Date.now()}.${ext}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(obj);
    } catch {
        window.open(url, '_blank', 'noopener');
    }
}

// Chat image: click to open full-size in a new tab, hover (or tap the badge)
// to download the original file.
function useAttachmentUrl(source: string | null) {
    const privateUrl = !!source && /\/storage\/v1\/object\/sign\/chat-private-attachments\//.test(source);
    const [resolved, setResolved] = useState<{ source: string; url: string } | null>(null);
    useEffect(() => {
        if (!source || !privateUrl) return;
        let cancelled = false;
        const refresh = () => { void resolveChatAttachmentUrl(source).then((url) => {
            if (!cancelled) setResolved({ source, url });
        }).catch(() => { if (!cancelled) setResolved(null); }); };
        refresh();
        const timer = setInterval(refresh, 240_000);
        return () => { cancelled = true; clearInterval(timer); };
    }, [source, privateUrl]);
    return privateUrl ? resolved?.source === source ? resolved.url : null : source;
}

function ChatImage({ src, alt }: { src: string; alt: string }) {
    const url = useAttachmentUrl(src);
    if (!url) return <span className="text-xs text-neutral-500">กำลังเตรียมรูปแนบ…</span>;
    return (
        <span className="relative inline-block my-2 group align-top">
            <img
                src={url}
                alt={alt}
                loading="lazy"
                onClick={() => window.open(url, '_blank', 'noopener')}
                className="max-w-[260px] max-h-[260px] rounded-lg border border-neutral-200 object-cover shadow-sm cursor-zoom-in"
            />
            <button
                type="button"
                title="ดาวน์โหลดรูป"
                onClick={(e) => { e.stopPropagation(); void downloadImage(url); }}
                className="absolute top-1.5 right-1.5 grid place-items-center w-7 h-7 rounded-md bg-black/55 text-white opacity-80 sm:opacity-0 group-hover:opacity-100 transition hover:bg-black/80"
            >
                <Download size={14} />
            </button>
        </span>
    );
}

const IMG_MD_RE = /!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g;
// Turn bare http(s) URLs in a text run into clickable links (open in new tab).
const URL_RE = /(https?:\/\/[^\s<]+)/g;
function AttachmentLink({ url }: { url: string }) {
    const href = useAttachmentUrl(url);
    return href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline break-all hover:text-blue-700">{url}</a>
        : <span className="text-xs text-neutral-500">กำลังเตรียมลิงก์ไฟล์…</span>;
}
function linkifyText(text: string, keyBase: string): ReactNode[] {
    if (!text) return [];
    const nodes: ReactNode[] = [];
    let last = 0;
    let i = 0;
    let m: RegExpExecArray | null;
    URL_RE.lastIndex = 0;
    while ((m = URL_RE.exec(text)) !== null) {
        if (m.index > last) nodes.push(text.slice(last, m.index));
        let url = m[1];
        let trail = '';
        const tm = url.match(/[)\].,!?]+$/); // keep trailing punctuation out of the link
        if (tm) { trail = tm[0]; url = url.slice(0, -trail.length); }
        nodes.push(
            <AttachmentLink key={`lnk-${keyBase}-${i++}`} url={url} />,
        );
        if (trail) nodes.push(trail);
        last = m.index + m[1].length;
    }
    if (last < text.length) nodes.push(text.slice(last));
    return nodes;
}

function renderMessageContent(content: string): ReactNode[] {
    if (!content) return [];
    const out: ReactNode[] = [];
    let lastIndex = 0;
    let m: RegExpExecArray | null;
    IMG_MD_RE.lastIndex = 0;
    while ((m = IMG_MD_RE.exec(content)) !== null) {
        if (m.index > lastIndex) out.push(...linkifyText(content.slice(lastIndex, m.index), `t${m.index}`));
        out.push(<ChatImage key={`img-${m.index}`} src={m[2]} alt={m[1] || 'image'} />);
        lastIndex = IMG_MD_RE.lastIndex;
    }
    if (lastIndex < content.length) out.push(...linkifyText(content.slice(lastIndex), 'tail'));
    return out;
}

function timeAgo(iso: string | null): string {
    if (!iso) return '';
    const ms = Date.now() - new Date(iso).getTime();
    const sec = Math.floor(ms / 1000);
    if (sec < 60) return `${sec}วิ`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}น.`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}ชม.`;
    const day = Math.floor(hr / 24);
    if (day < 7) return `${day}วัน`;
    return new Date(iso).toLocaleDateString('th-TH');
}

function hasNewerCustomerActivity(
    conversation: ChatConversation,
    readThrough: string | null,
): boolean {
    if (!conversation.last_customer_message_at) return false;
    if (!readThrough) return true;
    return new Date(conversation.last_customer_message_at).getTime() > new Date(readThrough).getTime();
}

function newestCustomerMessageAt(messages: ChatMessage[]): string | null {
    return messages.reduce<string | null>((latest, message) => (
        message.sender_type === 'customer' && (!latest || message.created_at > latest)
            ? message.created_at
            : latest
    ), null);
}

function compareMessages(a: ChatMessage, b: ChatMessage): number {
    const byCreatedAt = a.created_at.localeCompare(b.created_at);
    return byCreatedAt || a.id.localeCompare(b.id);
}

function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
    if (incoming.length === 0) return current;
    const byId = new Map(current.map((message) => [message.id, message]));
    let changed = false;
    for (const message of incoming) {
        if (byId.has(message.id)) continue;
        byId.set(message.id, message);
        changed = true;
    }
    if (!changed) return current;
    return Array.from(byId.values()).sort(compareMessages);
}

function messagePreview(content: string): string {
    return content
        .replace(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/g, '🖼️ รูปภาพ')
        .trim()
        .slice(0, 140);
}

export default function Chat() {
    const { t } = useLanguage();
    const { profile, session } = useAuth();
    const chatCacheUserId = session?.user.id ?? null;
    const { setTopBarContent } = useOutletContext<LayoutOutletContext>();
    const [searchParams, setSearchParams] = useSearchParams();
    const urlId = searchParams.get('id');
    // Name shown to the customer + in the inbox when this admin replies.
    const agentName = (profile?.full_name ?? '').trim() || undefined;
    // Filters — default to "Inbox" (no filter, show all)
    const [channel, setChannel] = useState<ChatChannel | null>(null);
    const [status, setStatus] = useState<ChatStatus | null>(null);
    const [search, setSearch] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');

    // Data
    const [conversations, setConversations] = useState<ChatConversation[]>([]);
    const conversationsRef = useRef<ChatConversation[]>([]);
    const [loadingList, setLoadingList] = useState(true);
    const [listErr, setListErr] = useState<string | null>(null);
    const [loadingMoreConvs, setLoadingMoreConvs] = useState(false);
    const [hasMoreConvs, setHasMoreConvs] = useState(false);
    const conversationCursorRef = useRef<ChatConversationCursor | null>(null);
    const conversationPagesRef = useRef(1);
    const moreConversationsInFlightRef = useRef(false);
    const conversationFiltersRef = useRef({ channel, status, search: debouncedSearch });
    const conversationRefreshRef = useRef({ inFlight: false, queued: false, version: 0, forceNotes: false });
    const conversationRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const conversationNetworkCacheKeyRef = useRef<string | null>(null);
    const conversationHydrationVersionRef = useRef(0);
    const localReadMutationUntilRef = useRef(new Map<string, number>());
    const lastPerAdminReadEventRef = useRef(new Map<string, { unreadCount: number; receivedAt: number }>());
    const recordPerAdminReadEvent = useCallback((conversationId: string, unreadCount: number) => {
        const now = Date.now();
        const events = lastPerAdminReadEventRef.current;
        if (events.size > 100) {
            for (const [id, entry] of events) {
                if (now - entry.receivedAt >= 10_000) events.delete(id);
            }
        }
        events.set(conversationId, { unreadCount, receivedAt: now });
    }, []);
    const [convChannelNonce, setConvChannelNonce] = useState(0);
    const [msgChannelNonce, setMsgChannelNonce] = useState(0);
    const convRealtimeStateRef = useRef<'connecting' | 'subscribed' | 'degraded'>('connecting');
    const msgRealtimeStateRef = useRef<'connecting' | 'subscribed' | 'degraded'>('connecting');
    const convReconnectAttemptRef = useRef(0);
    const msgReconnectAttemptRef = useRef(0);
    const hadConvDisconnectRef = useRef(false);
    const hadMsgDisconnectRef = useRef(false);
    const lastLiveSyncAtRef = useRef(0);
    useEffect(() => {
        conversationFiltersRef.current = { channel, status, search: debouncedSearch };
    }, [channel, status, debouncedSearch]);
    useEffect(() => {
        conversationsRef.current = conversations;
    }, [conversations]);

    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [selectedConversation, setSelectedConversation] = useState<ChatConversation | null>(null);
    const [customerSnapshots, setCustomerSnapshots] = useState<Record<string, {
        customer: CustomerSnapshot | null;
        fetchedAt: number;
    }>>({});
    const [showQuoteCustomerPreview, setShowQuoteCustomerPreview] = useState(false);
    const [showInboxPanel, setShowInboxPanel] = useState<boolean>(() =>
        readStoredPanelOpen(CHAT_INBOX_PANEL_STORAGE_KEY, true),
    );
    const [showProfilePanel, setShowProfilePanel] = useState<boolean>(() =>
        readStoredPanelOpen(CHAT_PROFILE_PANEL_STORAGE_KEY, true),
    );

    useEffect(() => {
        try {
            if (typeof window !== 'undefined' && window.localStorage) {
                window.localStorage.setItem(CHAT_INBOX_PANEL_STORAGE_KEY, String(showInboxPanel));
                window.localStorage.setItem(CHAT_PROFILE_PANEL_STORAGE_KEY, String(showProfilePanel));
            }
        } catch {
            // Ignore storage write errors in restricted environments.
        }
    }, [showInboxPanel, showProfilePanel]);
    const [readThroughByConversation, setReadThroughByConversation] = useState<Record<string, string | null>>({});
    const quoteCustomerId = selectedConversation?.customer_id ?? null;
    const cachedQuoteCustomer = quoteCustomerId ? customerSnapshots[quoteCustomerId] : undefined;
    const quoteCustomerPreview = cachedQuoteCustomer?.customer ?? null;

    // Read conversation ID from URL parameters and clear parameter to clean up URL
    useEffect(() => {
        if (urlId) {
            setSelectedConversation(null);
            setSelectedId(urlId);
            setSearchParams({}, { replace: true });
        }
    }, [urlId, setSearchParams]);

    // Keep the selected thread separate from the filtered inbox list. Once an
    // unread chat is marked as read it must disappear from the left-hand
    // "ยังไม่อ่าน" list while its open thread remains visible on the right.
    useEffect(() => {
        if (!selectedId) {
            setSelectedConversation(null);
            return;
        }
        const listed = conversations.find((c) => c.id === selectedId);
        if (listed) {
            const hasReadThrough = Object.prototype.hasOwnProperty.call(readThroughByConversation, listed.id);
            const readThrough = readThroughByConversation[listed.id] ?? null;
            setSelectedConversation((current) => (
                hasReadThrough && listed.status === 'open' && !hasNewerCustomerActivity(listed, readThrough)
                    ? current && current.id === listed.id
                        ? listed.customer_last_read_at && listed.customer_last_read_at !== current.customer_last_read_at
                            ? { ...current, customer_last_read_at: listed.customer_last_read_at }
                            : current
                        : { ...listed, unread_count: 0, status: 'assigned' }
                    : listed
            ));
            return;
        }
        if (selectedConversation?.id === selectedId) return;

        let cancelled = false;
        void (async () => {
            try {
                const { data } = await supabase
                    .from('chat_conversations')
                    .select('*')
                    .eq('id', selectedId)
                    .single();
                if (data && !cancelled) setSelectedConversation(data as ChatConversation);
            } catch {
                // ignore
            }
        })();
        return () => { cancelled = true; };
    }, [selectedId, conversations, selectedConversation?.id, readThroughByConversation]);
    const [messages, setMessages] = useState<ChatMessage[]>([]);

    useEffect(() => {
        setShowQuoteCustomerPreview(false);
    }, [quoteCustomerId]);

    useEffect(() => {
        if (!quoteCustomerId) return;
        if (cachedQuoteCustomer && Date.now() - cachedQuoteCustomer.fetchedAt < 60_000) return;
        let cancelled = false;
        void chatProfileApi.getCustomerSnapshot(quoteCustomerId)
            .then((customer) => {
                if (cancelled) return;
                setCustomerSnapshots((current) => {
                    const next = { ...current };
                    delete next[quoteCustomerId];
                    next[quoteCustomerId] = { customer, fetchedAt: Date.now() };
                    const oldest = Object.keys(next)[0];
                    if (Object.keys(next).length > 40 && oldest) delete next[oldest];
                    return next;
                });
            })
            .catch(() => { /* keep any cached snapshot when the refresh fails */ });
        return () => { cancelled = true; };
    }, [quoteCustomerId, cachedQuoteCustomer]);
    const [loadingMsgs, setLoadingMsgs] = useState(false);
    const [loadingOlderMsgs, setLoadingOlderMsgs] = useState(false);
    const [hasOlderMessages, setHasOlderMessages] = useState(false);
    const [msgErr, setMsgErr] = useState<string | null>(null);
    const [messageReloadKey, setMessageReloadKey] = useState(0);
    const [botToggleBusy, setBotToggleBusy] = useState(false);
    const [botResumeNowMs, setBotResumeNowMs] = useState(() => Date.now());
    useEffect(() => {
        const delayMs = nextAutoResumeDelayMs([selectedConversation, ...conversations], botResumeNowMs);
        if (delayMs == null) return;
        const timer = window.setTimeout(() => {
            const now = Date.now();
            setBotResumeNowMs(now);
            const clearIfExpired = (c: ChatConversation): ChatConversation => (
                c.bot_enabled === false && isBotEffectivelyEnabled(c, now)
                    ? { ...c, bot_enabled: true, bot_paused_at: null, bot_pause_reason: null, bot_auto_resume_at: null }
                    : c
            );
            setConversations((current) => current.some((c) => c.bot_enabled === false && isBotEffectivelyEnabled(c, now))
                ? current.map(clearIfExpired)
                : current);
            setSelectedConversation((current) => current ? clearIfExpired(current) : current);
        }, delayMs);
        return () => window.clearTimeout(timer);
    }, [selectedConversation, conversations, botResumeNowMs]);
    const [feedbackByMsg, setFeedbackByMsg] = useState<Record<string, ChatMessageFeedback>>({});
    const [queuedMsgIds, setQueuedMsgIds] = useState<Record<string, boolean>>({});
    const selectedIdRef = useRef(selectedId);
    const selectedConversationRef = useRef(selectedConversation);
    useLayoutEffect(() => {
        selectedIdRef.current = selectedId;
        selectedConversationRef.current = selectedConversation;
    }, [selectedId, selectedConversation]);

    // Reply
    const [drafts, setDrafts] = useState<Record<string, string>>({});
    const reply = selectedId ? drafts[selectedId] ?? '' : '';
    const setReply = (value: string | ((previous: string) => string)) => {
        if (!selectedId) return;
        setDrafts((current) => ({ ...current, [selectedId]: typeof value === 'function' ? value(current[selectedId] ?? '') : value }));
    };
    const sendingRoomsRef = useRef(new Set<string>());
    const [sendingRooms, setSendingRooms] = useState(new Set<string>());
    const sending = !!selectedId && sendingRooms.has(selectedId);
    const beginSend = (conversationId: string) => {
        if (sendingRoomsRef.current.has(conversationId)) return false;
        sendingRoomsRef.current.add(conversationId);
        setSendingRooms(new Set(sendingRoomsRef.current));
        return true;
    };
    const finishSend = (conversationId: string) => {
        sendingRoomsRef.current.delete(conversationId);
        setSendingRooms(new Set(sendingRoomsRef.current));
    };
    // Quote-reply: the message the admin is replying to (null = normal send)
    const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);

    // Composer attachments: images queued via the attach button or clipboard
    // paste (screen-crop → Ctrl+V). Each keeps the File plus a local
    // object-URL for the thumbnail preview; uploaded on send.
    // `file` = a local upload/paste/crop to push to storage on send.
    // `url`  = an already-hosted image (e.g. a product photo) embedded as-is.
    const [pendingImages, setPendingImages] = useState<{ previewUrl: string; file?: File; url?: string }[]>([]);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const docInputRef = useRef<HTMLInputElement>(null);

    // Auto-grow the composer with its content, up to ~8 lines, then scroll.
    // Shrinks back to the 2-row base when the text is cleared.
    useEffect(() => {
        const ta = textareaRef.current;
        if (!ta) return;
        const cs = getComputedStyle(ta);
        const lh = parseFloat(cs.lineHeight) || 20;
        const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
        const maxH = lh * 8 + pad;
        ta.style.height = 'auto';
        ta.style.height = Math.min(ta.scrollHeight, maxH) + 'px';
        ta.style.overflowY = ta.scrollHeight > maxH ? 'auto' : 'hidden';
    }, [reply]);

    // Drop any pending reply target when switching conversations — it points at
    // a message in the previous thread.
    useEffect(() => { setReplyingTo(null); }, [selectedId]);

    // Screen capture → crop → attach. `cropSrc` holds the captured frame
    // (data-URL) while the crop modal is open.
    const [cropSrc, setCropSrc] = useState<string | null>(null);
    const [capturing, setCapturing] = useState(false);

    const threadScrollRef = useRef<HTMLDivElement>(null);
    const preserveThreadScrollRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
    const messageNodesRef = useRef<Map<string, HTMLDivElement>>(new Map());
    const pendingJumpMessageIdRef = useRef<string | null>(null);
    const highlightTimerRef = useRef<number | null>(null);
    const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);

    const registerMessageNode = useCallback((id: string, node: HTMLDivElement | null) => {
        if (node) messageNodesRef.current.set(id, node);
        else messageNodesRef.current.delete(id);
    }, []);

    const triggerMessageHighlight = useCallback((id: string) => {
        if (highlightTimerRef.current !== null) {
            window.clearTimeout(highlightTimerRef.current);
            highlightTimerRef.current = null;
        }
        setHighlightedMsgId(id);
        highlightTimerRef.current = window.setTimeout(() => {
            setHighlightedMsgId((cur) => (cur === id ? null : cur));
            highlightTimerRef.current = null;
        }, 1800);
    }, []);

    useEffect(() => {
        pendingJumpMessageIdRef.current = null;
        setHighlightedMsgId(null);
        if (highlightTimerRef.current !== null) {
            window.clearTimeout(highlightTimerRef.current);
            highlightTimerRef.current = null;
        }
        return () => {
            if (highlightTimerRef.current !== null) {
                window.clearTimeout(highlightTimerRef.current);
                highlightTimerRef.current = null;
            }
        };
    }, [selectedId]);

    // Debounce the search box
    useEffect(() => {
        const t = setTimeout(() => setDebouncedSearch(search), 300);
        return () => clearTimeout(t);
    }, [search]);

    // Load the conversation list whenever filters change.
    // NOTE: we deliberately do NOT auto-select the first row. Boss Jack
    // hit a bug where the top conversation was getting auto-queued for the
    // 'open' → 'assigned' deferred transition while he was actually reading
    // a different chat further down the list — when he then switched tabs,
    // the chat he never opened got promoted. Admin must click explicitly.
    const loadConvs = useCallback(async (options: { showLoading?: boolean; forceNotes?: boolean } = {}) => {
        const refresh = conversationRefreshRef.current;
        const showLoading = options.showLoading ?? true;
        const requestForceNotes = options.forceNotes ?? showLoading;
        refresh.version += 1;
        refresh.queued = true;
        if (requestForceNotes) refresh.forceNotes = true;
        if (showLoading) {
            setLoadingList(true);
            setListErr(null);
        }
        if (refresh.inFlight) return;

        refresh.inFlight = true;
        try {
            while (refresh.queued) {
                refresh.queued = false;
                const forceNotes = refresh.forceNotes;
                refresh.forceNotes = false;
                const requestVersion = refresh.version;
                const filters = { ...conversationFiltersRef.current };
                try {
                    const cacheId = conversationCacheId(filters);
                    const publishRows = (rows: ChatConversation[], complete: boolean) => {
                        const latestFilters = conversationFiltersRef.current;
                        if (
                            requestVersion !== refresh.version
                            || filters.channel !== latestFilters.channel
                            || filters.status !== latestFilters.status
                            || filters.search !== latestFilters.search
                        ) return;
                        conversationNetworkCacheKeyRef.current = cacheId;
                        if (complete) {
                            // A Realtime update may land while company names load.
                            // Add only the enrichment, preserving newer room state.
                            const companies = new Map(rows.map((row) => [row.id, row.company ?? null]));
                            setConversations((current) => current.map((row) => {
                                if (!companies.has(row.id)) return row;
                                const company = companies.get(row.id) ?? null;
                                return row.company === company ? row : { ...row, company };
                            }));
                        } else {
                            setConversations(rows);
                        }
                        setListErr(null);
                        setLoadingList(false);
                        if (complete && chatCacheUserId) {
                            void writePersistentChatCache(
                                chatCacheUserId,
                                'conversation-list',
                                cacheId,
                                rows,
                                MAX_PERSISTENT_CONVERSATION_LISTS,
                            );
                        }
                    };
                    let rows: ChatConversation[] = [];
                    let after: ChatConversationCursor | null = null;
                    for (let index = 0; index < conversationPagesRef.current; index += 1) {
                        const page = await chatInboxApi.listConversations(
                            {
                                ...filters,
                                after,
                                bypassNotesCache: forceNotes,
                                cacheScope: chatCacheUserId,
                            },
                            (base) => publishRows([...rows, ...base.conversations], false),
                        );
                        if (requestVersion !== refresh.version) break;
                        rows = [...rows, ...page.conversations];
                        after = page.cursor;
                        conversationCursorRef.current = after;
                        setHasMoreConvs(page.hasMore);
                        if (!page.hasMore) break;
                    }
                    publishRows(rows, true);
                } catch (e) {
                    if (requestVersion === refresh.version) {
                        setListErr((e as Error).message);
                    }
                }
            }
        } finally {
            refresh.inFlight = false;
            setLoadingList(false);
        }
    }, [chatCacheUserId]);

    async function loadMoreConversations() {
        if (moreConversationsInFlightRef.current || conversationRefreshRef.current.inFlight || !hasMoreConvs || !conversationCursorRef.current) return;
        moreConversationsInFlightRef.current = true;
        setLoadingMoreConvs(true);
        const version = conversationRefreshRef.current.version;
        const filters = { ...conversationFiltersRef.current };
        try {
            const page = await chatInboxApi.listConversations({
                ...filters,
                after: conversationCursorRef.current,
                cacheScope: chatCacheUserId,
            });
            if (version !== conversationRefreshRef.current.version) return;
            setConversations((current) => {
                const byId = new Map(current.map((row) => [row.id, row]));
                for (const row of page.conversations) if (!byId.has(row.id)) byId.set(row.id, row);
                return [...byId.values()];
            });
            conversationPagesRef.current += 1;
            conversationCursorRef.current = page.cursor;
            setHasMoreConvs(page.hasMore);
            setListErr(null);
        } catch (error) {
            if (version === conversationRefreshRef.current.version) setListErr((error as Error).message);
        } finally {
            moreConversationsInFlightRef.current = false;
            setLoadingMoreConvs(false);
        }
    }

    const topBarContent = useMemo(() => ({
        title: t.chat.title,
        subtitle: t.chat.subtitle,
        icon: <MessageSquare size={16} />,
        toolbarActions: <BotMasterSwitch />,
        actions: (
            <div className="flex items-center gap-1.5">
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void loadConvs()}
                    className="h-8 gap-1.5 bg-white px-2"
                    disabled={loadingList}
                    aria-label="รีเฟรชรายการแชท"
                    aria-busy={loadingList}
                    title="Refresh"
                >
                    <RefreshCw size={13} className={loadingList ? 'animate-spin' : ''} />
                    <span className="hidden sm:inline">Refresh</span>
                </Button>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowInboxPanel((prev) => !prev)}
                    aria-pressed={showInboxPanel}
                    aria-label={showInboxPanel ? 'ซ่อนแถบ Inbox ด้านซ้าย' : 'แสดงแถบ Inbox ด้านซ้าย'}
                    title={showInboxPanel ? 'ซ่อนแถบ Inbox ด้านซ้าย' : 'แสดงแถบ Inbox ด้านซ้าย'}
                    className={cn(
                        'hidden md:inline-flex h-8 gap-1.5 px-2',
                        showInboxPanel
                            ? 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                            : 'bg-white text-neutral-600',
                    )}
                >
                    <PanelLeft size={14} />
                    <span className="hidden xl:inline">Inbox</span>
                </Button>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowProfilePanel((prev) => !prev)}
                    aria-pressed={showProfilePanel}
                    aria-label={showProfilePanel ? 'ซ่อนแถบโปรไฟล์ลูกค้าด้านขวา' : 'แสดงแถบโปรไฟล์ลูกค้าด้านขวา'}
                    title={showProfilePanel ? 'ซ่อนแถบโปรไฟล์ลูกค้าด้านขวา' : 'แสดงแถบโปรไฟล์ลูกค้าด้านขวา'}
                    className={cn(
                        'hidden md:inline-flex h-8 gap-1.5 px-2',
                        showProfilePanel
                            ? 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                            : 'bg-white text-neutral-600',
                    )}
                >
                    <PanelRight size={14} />
                    <span className="hidden xl:inline">โปรไฟล์</span>
                </Button>
            </div>
        ),
    }), [loadConvs, loadingList, showInboxPanel, showProfilePanel, t.chat.subtitle, t.chat.title]);

    useLayoutEffect(() => {
        setTopBarContent(topBarContent);
        return () => {
            setTopBarContent((current) => current === topBarContent ? null : current);
        };
    }, [setTopBarContent, topBarContent]);

    const scheduleConversationRefresh = useCallback(() => {
        if (conversationRefreshTimerRef.current) {
            clearTimeout(conversationRefreshTimerRef.current);
        }
        conversationRefreshTimerRef.current = setTimeout(() => {
            conversationRefreshTimerRef.current = null;
            void loadConvs({ showLoading: false });
        }, CONVERSATION_REFRESH_DELAY_MS);
    }, [loadConvs]);
    const scheduleConversationRefreshRef = useRef(scheduleConversationRefresh);
    useLayoutEffect(() => {
        scheduleConversationRefreshRef.current = scheduleConversationRefresh;
    }, [scheduleConversationRefresh]);

    useEffect(() => {
        const filters = { channel, status, search: debouncedSearch };
        conversationPagesRef.current = 1;
        conversationCursorRef.current = null;
        setHasMoreConvs(false);
        const cacheId = conversationCacheId(filters);
        const hydrationVersion = ++conversationHydrationVersionRef.current;
        conversationNetworkCacheKeyRef.current = null;
        let cancelled = false;

        if (CHAT_PERSISTENT_CACHE_ENABLED && chatCacheUserId) {
            void readPersistentChatCache<ChatConversation[]>(
                chatCacheUserId,
                'conversation-list',
                cacheId,
            ).then((cachedRows) => {
                if (
                    cancelled
                    || !cachedRows
                    || hydrationVersion !== conversationHydrationVersionRef.current
                    || conversationNetworkCacheKeyRef.current === cacheId
                ) return;
                setConversations(cachedRows);
                setLoadingList(false);
            });
        }
        void loadConvs();
        return () => { cancelled = true; };
    }, [loadConvs, chatCacheUserId, channel, status, debouncedSearch]);

    useEffect(() => () => {
        if (conversationRefreshTimerRef.current) {
            clearTimeout(conversationRefreshTimerRef.current);
        }
    }, []);

    useEffect(() => {
        convReconnectAttemptRef.current = 0;
    }, [chatCacheUserId]);

    useEffect(() => {
        msgReconnectAttemptRef.current = 0;
    }, [selectedId, chatCacheUserId]);

    // Realtime updates and inserts update the inbox immediately in place. Full
    // refreshes run in the background for company enrichment, filtered search,
    // or reconnect recovery.
    useEffect(() => {
        let disposed = false;
        let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
        convRealtimeStateRef.current = 'connecting';
        let ch = supabase
            .channel('chat:conversations')
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'chat_conversations' },
                (payload) => {
                    const row = payload.new as Partial<ChatConversation>;
                    const oldRow = payload.old as Partial<ChatConversation>;
                    const suppressUntil = row.id
                        ? localReadMutationUntilRef.current.get(row.id)
                        : undefined;
                    if (
                        CHAT_FAST_LOAD_ENABLED
                        && row.id
                        && row.unread_count === 0
                        && suppressUntil
                        && suppressUntil > Date.now()
                    ) {
                        localReadMutationUntilRef.current.delete(row.id);
                        return;
                    }
                    if (CHAT_REALTIME_DELTA_ENABLED && payload.eventType === 'DELETE' && oldRow.id) {
                        setConversations((current) => current.filter((conversation) => conversation.id !== oldRow.id));
                        return;
                    }
                    if (
                        CHAT_REALTIME_DELTA_ENABLED
                        && (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE')
                        && row.id
                    ) {
                        if (payload.eventType === 'UPDATE' && row.customer_last_read_at) {
                            const readAt = row.customer_last_read_at;
                            setSelectedConversation((current) => (
                                current && current.id === row.id && current.customer_last_read_at !== readAt
                                    ? { ...current, customer_last_read_at: readAt }
                                    : current
                            ));
                        }
                        const existing = conversationsRef.current.find((conversation) => conversation.id === row.id);
                        const filters = conversationFiltersRef.current;
                        let merged: ChatConversation;
                        if (existing) {
                            const existingCustomerMs = existing.last_customer_message_at
                                ? Date.parse(existing.last_customer_message_at)
                                : 0;
                            const incomingCustomerMs = row.last_customer_message_at
                                ? Date.parse(row.last_customer_message_at)
                                : 0;
                            const customerAdvanced = Boolean(row.last_customer_message_at)
                                && incomingCustomerMs > existingCustomerMs;
                            const recentPerAdminRead = chatCacheUserId
                                ? lastPerAdminReadEventRef.current.get(row.id)
                                : undefined;
                            const hasFreshPerAdminRead = Boolean(
                                recentPerAdminRead && Date.now() - recentPerAdminRead.receivedAt < 3_000,
                            );
                            const nextUnreadCount = hasFreshPerAdminRead && recentPerAdminRead
                                ? recentPerAdminRead.unreadCount
                                : customerAdvanced
                                    ? (existing.unread_count ?? 0) + 1
                                    : (existing.unread_count ?? 0);
                            merged = {
                                ...existing,
                                ...row,
                                unread_count: nextUnreadCount,
                            } as ChatConversation;
                        } else {
                            merged = row as ChatConversation;
                        }
                        const statusMatches = filters.status === 'open'
                            ? (merged.unread_count ?? 0) > 0
                            : (!filters.status || merged.status === filters.status);
                        const matchesFilters = (!filters.channel || merged.channel === filters.channel)
                            && statusMatches;
                        if (!matchesFilters) {
                            if (existing) {
                                setConversations((current) => current.filter((conversation) => conversation.id !== row.id));
                            } else if (chatCacheUserId && filters.status === 'open') {
                                scheduleConversationRefreshRef.current();
                            }
                            return;
                        }
                        if (!filters.search && (existing || merged.display_name)) {
                            setConversations((current) => {
                                const without = current.filter((conversation) => conversation.id !== row.id);
                                return [merged, ...without].sort(compareConversations);
                            });
                            if (!existing) scheduleConversationRefreshRef.current();
                            return;
                        }
                        scheduleConversationRefreshRef.current();
                        return;
                    }
                    scheduleConversationRefreshRef.current();
                },
            );

        if (chatCacheUserId) {
            ch = ch.on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'chat_conversation_reads',
                    filter: `user_id=eq.${chatCacheUserId}`,
                },
                (payload) => {
                    const readRow = (payload.eventType === 'DELETE' ? payload.old : payload.new) as Partial<{
                        conversation_id: string;
                        user_id: string;
                        unread_count: number;
                    }> | null;
                    if (!readRow?.conversation_id) return;
                    if (readRow.user_id && readRow.user_id !== chatCacheUserId) return;
                    const convId = readRow.conversation_id;
                    const nextUnread = payload.eventType === 'DELETE'
                        ? 0
                        : Number(readRow.unread_count ?? 0);
                    recordPerAdminReadEvent(convId, nextUnread);

                    if (nextUnread > 0) {
                        setReadThroughByConversation((current) => {
                            if (!Object.prototype.hasOwnProperty.call(current, convId)) return current;
                            const next = { ...current };
                            delete next[convId];
                            return next;
                        });
                    }
                    setSelectedConversation((current) => (
                        current?.id === convId
                            ? { ...current, unread_count: nextUnread }
                            : current
                    ));

                    const filters = conversationFiltersRef.current;
                    const existing = conversationsRef.current.find((conversation) => conversation.id === convId);
                    if (!existing) {
                        if (filters.status === 'open' && nextUnread > 0) {
                            scheduleConversationRefreshRef.current();
                        }
                        return;
                    }
                    if (filters.status === 'open' && nextUnread <= 0) {
                        setConversations((current) => current.filter((conversation) => conversation.id !== convId));
                        return;
                    }
                    setConversations((current) => current.map((conversation) => (
                        conversation.id === convId
                            ? { ...conversation, unread_count: nextUnread }
                            : conversation
                    )));
                },
            );
        }

        ch.subscribe((subStatus) => {
                if (disposed) return;
                if (subStatus === 'SUBSCRIBED') {
                    convRealtimeStateRef.current = 'subscribed';
                    convReconnectAttemptRef.current = 0;
                    if (reconnectTimer) {
                        clearTimeout(reconnectTimer);
                        reconnectTimer = null;
                    }
                    if (hadConvDisconnectRef.current) {
                        hadConvDisconnectRef.current = false;
                        lastLiveSyncAtRef.current = Date.now();
                        scheduleConversationRefreshRef.current();
                    }
                } else if (subStatus === 'CHANNEL_ERROR' || subStatus === 'TIMED_OUT' || subStatus === 'CLOSED') {
                    convRealtimeStateRef.current = 'degraded';
                    hadConvDisconnectRef.current = true;
                    scheduleConversationRefreshRef.current();
                    if (!reconnectTimer) {
                        const delayMs = nextRealtimeReconnectDelayMs(convReconnectAttemptRef.current);
                        convReconnectAttemptRef.current += 1;
                        reconnectTimer = setTimeout(() => {
                            reconnectTimer = null;
                            if (!disposed) setConvChannelNonce((n) => n + 1);
                        }, delayMs);
                    }
                }
            });
        return () => {
            disposed = true;
            if (reconnectTimer) clearTimeout(reconnectTimer);
            void supabase.removeChannel(ch);
        };
    }, [chatCacheUserId, convChannelNonce]);

    const markConversationRead = useCallback(async (
        conversationId: string,
        lastSeenCustomerAt: string | null,
        currentStatus?: ChatStatus,
    ) => {
        const current = selectedConversationRef.current?.id === conversationId
            ? selectedConversationRef.current
            : null;
        if (
            CHAT_FAST_LOAD_ENABLED
            && current
            && currentStatus !== 'open'
            && current.status !== 'open'
            && current.unread_count <= 0
        ) return true;

        if (CHAT_FAST_LOAD_ENABLED) {
            const now = Date.now();
            for (const [id, expiresAt] of localReadMutationUntilRef.current) {
                if (expiresAt <= now) localReadMutationUntilRef.current.delete(id);
            }
            localReadMutationUntilRef.current.set(conversationId, Date.now() + 5_000);
        }
        const startedAt = performance.now();
        const marked = await chatInboxApi.markRead(conversationId, lastSeenCustomerAt, currentStatus);
        console.info('[chat-performance]', {
            phase: 'mark_read',
            duration_ms: Math.round(performance.now() - startedAt),
            updated: marked,
        });
        if (!marked) localReadMutationUntilRef.current.delete(conversationId);
        if (!marked) return false;
        recordPerAdminReadEvent(conversationId, 0);
        const asRead = (conversation: ChatConversation): ChatConversation => ({
            ...conversation,
            unread_count: 0,
            status: conversation.status === 'open' ? 'assigned' : conversation.status,
        });
        setReadThroughByConversation((current) => ({
            ...current,
            [conversationId]: lastSeenCustomerAt,
        }));
        setSelectedConversation((current) => (
            current?.id === conversationId ? asRead(current) : current
        ));
        setConversations((current) => current.map((conversation) => (
            conversation.id === conversationId ? asRead(conversation) : conversation
        )));
        return true;
    }, []);

    const cacheMessagePage = useCallback((conversationId: string, page: ChatMessagePage) => {
        writeMessageCache(conversationId, page);
        if (chatCacheUserId) {
            void writePersistentChatCache(
                chatCacheUserId,
                'message-page',
                conversationId,
                page,
                MAX_PERSISTENT_MESSAGE_PAGES,
            );
        }
    }, [chatCacheUserId]);
    const markConversationReadRef = useRef(markConversationRead);
    const cacheMessagePageRef = useRef(cacheMessagePage);
    useLayoutEffect(() => {
        markConversationReadRef.current = markConversationRead;
        cacheMessagePageRef.current = cacheMessagePage;
    }, [markConversationRead, cacheMessagePage]);

    // Load existing staff feedback for bot messages in this conversation
    useEffect(() => {
        if (!selectedId) {
            setFeedbackByMsg({});
            setQueuedMsgIds({});
            return;
        }
        let cancelled = false;
        setFeedbackByMsg({});
        setQueuedMsgIds({});
        void chatFeedbackApi?.listForConversation?.(selectedId)
            ?.then((rows) => {
                if (cancelled) return;
                const map: Record<string, ChatMessageFeedback> = {};
                for (const r of rows) {
                    if (!map[r.message_id]) map[r.message_id] = r;
                }
                setFeedbackByMsg(map);
            })
            ?.catch(() => {
                /* best-effort — ignore if feedback table not yet migrated */
            });
        return () => { cancelled = true; };
    }, [selectedId]);

    // Load messages for selected conversation + mark as read
    useEffect(() => {
        if (!selectedId) {
            setMessages([]);
            setHasOlderMessages(false);
            setLoadingOlderMsgs(false);
            return;
        }
        let cancelled = false;
        let networkResolved = false;
        const controller = new AbortController();
        const cached = CHAT_FAST_LOAD_ENABLED ? readMessageCache(selectedId) : null;
        setLoadingMsgs(!cached);
        setLoadingOlderMsgs(false);
        setHasOlderMessages(cached?.hasMore ?? false);
        setMessages(cached?.messages ?? []);
        setMsgErr(null);
        if (!cached && CHAT_PERSISTENT_CACHE_ENABLED && chatCacheUserId) {
            void readPersistentChatCache<ChatMessagePage>(
                chatCacheUserId,
                'message-page',
                selectedId,
            ).then((persistentPage) => {
                if (cancelled || networkResolved || !persistentPage) return;
                writeMessageCache(selectedId, persistentPage);
                setMessages(persistentPage.messages);
                setHasOlderMessages(persistentPage.hasMore);
                setLoadingMsgs(false);
                console.info('[chat-performance]', {
                    phase: 'messages_persistent_cache',
                    count: persistentPage.messages.length,
                });
            });
        }
        void (async () => {
            const startedAt = performance.now();
            const timeout = window.setTimeout(() => controller.abort(), MESSAGE_LOAD_TIMEOUT_MS);
            try {
                let page = await chatInboxApi.listMessages(selectedId, {
                    limit: MESSAGE_PAGE_SIZE,
                    signal: controller.signal,
                });
                window.clearTimeout(timeout);
                if (cancelled) return;
                networkResolved = true;
                let rows = page.messages;
                setMessages(rows);
                setHasOlderMessages(page.hasMore);
                cacheMessagePage(selectedId, page);
                setLoadingMsgs(false);
                console.info('[chat-performance]', {
                    phase: 'messages',
                    duration_ms: Math.round(performance.now() - startedAt),
                    count: rows.length,
                    cache_hit: Boolean(cached),
                });

                // Clear the badge and move an open conversation out of the
                // "ยังไม่อ่าน" list without blocking message rendering.
                let readThrough = newestCustomerMessageAt(rows)
                    ?? selectedConversationRef.current?.last_customer_message_at
                    ?? null;
                const statusSnapshot = selectedConversationRef.current?.status;
                void (async () => {
                    const marked = await markConversationRead(selectedId, readThrough, statusSnapshot);
                    if (!marked && !cancelled) {
                        // A customer message landed between snapshots. Re-sync
                        // once in the background so its unread state is safe.
                        page = await chatInboxApi.listMessages(selectedId, {
                            limit: MESSAGE_PAGE_SIZE,
                            signal: AbortSignal.timeout(MESSAGE_LOAD_TIMEOUT_MS),
                        });
                        if (cancelled) return;
                        rows = page.messages;
                        setMessages(rows);
                        setHasOlderMessages(page.hasMore);
                        cacheMessagePage(selectedId, page);
                        readThrough = newestCustomerMessageAt(rows)
                            ?? selectedConversationRef.current?.last_customer_message_at
                            ?? null;
                        await markConversationRead(selectedId, readThrough, selectedConversationRef.current?.status);
                    }
                })().catch((error) => {
                    console.warn('[chat-performance] background mark-read failed', error);
                });
            } catch (e) {
                window.clearTimeout(timeout);
                if (!cancelled) {
                    setMsgErr(controller.signal.aborted
                        ? 'โหลดข้อความใช้เวลานานเกิน 10 วินาที กรุณาลองใหม่'
                        : `โหลดข้อความไม่สำเร็จ: ${(e as Error).message}`);
                }
            } finally {
                if (!cancelled) setLoadingMsgs(false);
            }
        })();
        return () => {
            cancelled = true;
            controller.abort();
        };
    }, [selectedId, messageReloadKey, markConversationRead, cacheMessagePage, chatCacheUserId]);

    async function loadOlderMessages() {
        if (!selectedId || loadingOlderMsgs || !hasOlderMessages || messages.length === 0) return;
        const conversationId = selectedId;
        const oldest = messages[0];
        const scrollElement = threadScrollRef.current;
        const scrollSnapshot = scrollElement
            ? { scrollHeight: scrollElement.scrollHeight, scrollTop: scrollElement.scrollTop }
            : null;
        setLoadingOlderMsgs(true);
        setMsgErr(null);
        try {
            const page = await chatInboxApi.listMessages(conversationId, {
                limit: MESSAGE_PAGE_SIZE,
                before: { createdAt: oldest.created_at, id: oldest.id },
            });
            if (selectedIdRef.current !== conversationId) return;
            preserveThreadScrollRef.current = scrollSnapshot;
            setMessages((current) => {
                const next = mergeMessages(current, page.messages);
                cacheMessagePage(conversationId, { messages: next, hasMore: page.hasMore });
                return next;
            });
            setHasOlderMessages(page.hasMore);
        } catch (e) {
            if (selectedIdRef.current === conversationId) {
                setMsgErr((e as Error).message);
            }
        } finally {
            if (selectedIdRef.current === conversationId) {
                setLoadingOlderMsgs(false);
            }
        }
    }

    async function jumpToMessage(targetId: string) {
        if (!targetId) return;
        const existingNode = messageNodesRef.current.get(targetId);
        if (existingNode) {
            if (typeof existingNode.scrollIntoView === 'function') {
                existingNode.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
            triggerMessageHighlight(targetId);
            return;
        }
        if (!selectedId || loadingOlderMsgs || !hasOlderMessages || messages.length === 0) return;

        const MAX_JUMP_OLDER_PAGES = 5;
        const conversationId = selectedId;
        const scrollElement = threadScrollRef.current;
        const scrollSnapshot = scrollElement
            ? { scrollHeight: scrollElement.scrollHeight, scrollTop: scrollElement.scrollTop }
            : null;
        setLoadingOlderMsgs(true);
        setMsgErr(null);
        try {
            let cursorOldest = messages[0];
            let hasMore: boolean = hasOlderMessages;
            let found = false;
            const accumulated: ChatMessage[] = [];
            for (let pageIdx = 0; pageIdx < MAX_JUMP_OLDER_PAGES && hasMore && cursorOldest; pageIdx++) {
                const page = await chatInboxApi.listMessages(conversationId, {
                    limit: MESSAGE_PAGE_SIZE,
                    before: { createdAt: cursorOldest.created_at, id: cursorOldest.id },
                });
                if (selectedIdRef.current !== conversationId) return;
                if (page.messages.length === 0) {
                    hasMore = false;
                    break;
                }
                accumulated.push(...page.messages);
                hasMore = page.hasMore;
                if (page.messages.some((m) => m.id === targetId)) {
                    found = true;
                    break;
                }
                const mergedSoFar = mergeMessages(messages, accumulated);
                cursorOldest = mergedSoFar[0];
            }
            if (selectedIdRef.current !== conversationId) return;
            if (accumulated.length > 0) {
                if (found) {
                    pendingJumpMessageIdRef.current = targetId;
                    preserveThreadScrollRef.current = null;
                } else {
                    preserveThreadScrollRef.current = scrollSnapshot;
                }
                setMessages((current) => {
                    const next = mergeMessages(current, accumulated);
                    cacheMessagePage(conversationId, { messages: next, hasMore });
                    return next;
                });
                setHasOlderMessages(hasMore);
            }
        } catch (e) {
            if (selectedIdRef.current === conversationId) {
                setMsgErr((e as Error).message);
            }
        } finally {
            if (selectedIdRef.current === conversationId) {
                setLoadingOlderMsgs(false);
            }
        }
    }

    const syncSelectedMessages = useCallback(async (conversationId: string) => {
        if (!conversationId || selectedIdRef.current !== conversationId) return;
        try {
            const page = await chatInboxApi.listMessages(conversationId, { limit: MESSAGE_PAGE_SIZE });
            if (selectedIdRef.current !== conversationId) return;
            let addedCustomerAt: string | null = null;
            setMessages((prev) => {
                const seenIds = new Set(prev.map((m) => m.id));
                const addedCustomer = page.messages.filter((m) => !seenIds.has(m.id) && m.sender_type === 'customer');
                if (addedCustomer.length > 0) addedCustomerAt = newestCustomerMessageAt(addedCustomer);
                const next = mergeMessages(prev, page.messages);
                const cachedPage = updateCachedMessageRows(conversationId, () => next);
                if (cachedPage) cacheMessagePageRef.current(conversationId, cachedPage);
                return next;
            });
            if (addedCustomerAt) {
                void markConversationReadRef.current(conversationId, addedCustomerAt, 'open').catch(() => {});
            }
        } catch {
            /* background resync is best-effort; foreground errors surface normally */
        }
    }, []);
    const syncSelectedMessagesRef = useRef(syncSelectedMessages);
    useLayoutEffect(() => {
        syncSelectedMessagesRef.current = syncSelectedMessages;
    }, [syncSelectedMessages]);

    // Realtime: messages for selected conversation
    useEffect(() => {
        if (!selectedId) {
            msgRealtimeStateRef.current = 'subscribed';
            return;
        }
        let disposed = false;
        let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
        msgRealtimeStateRef.current = 'connecting';
        const ch = supabase
            .channel(`chat:msgs:${selectedId}`)
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'chat_messages',
                    filter: `conversation_id=eq.${selectedId}`,
                },
                (payload) => {
                    if (selectedIdRef.current !== selectedId) return;
                    const row = payload.new as ChatMessage;
                    setMessages((prev) => {
                        const next = mergeMessages(prev, [row]);
                        const cachedPage = updateCachedMessageRows(selectedId, () => next);
                        if (cachedPage) cacheMessagePageRef.current(selectedId, cachedPage);
                        return next;
                    });
                    // The DB trigger re-opens the conversation as "ยังไม่อ่าน"
                    // on any customer message. But the admin is looking at THIS
                    // thread right now, so clear its unread badge immediately.
                    if (row.sender_type === 'customer') {
                        void markConversationReadRef.current(selectedId, row.created_at, 'open').catch((e) => {
                            if (selectedIdRef.current === selectedId) setMsgErr((e as Error).message);
                        });
                    }
                },
            )
            .on(
                'postgres_changes',
                {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'chat_messages',
                    filter: `conversation_id=eq.${selectedId}`,
                },
                (payload) => {
                    // e.g. a background LINE push flagged the message as undelivered
                    if (selectedIdRef.current !== selectedId) return;
                    const row = payload.new as ChatMessage;
                    setMessages((prev) => {
                        const next = prev.map((m) => (m.id === row.id ? { ...m, ...row } : m));
                        const cachedPage = updateCachedMessageRows(selectedId, () => next);
                        if (cachedPage) cacheMessagePageRef.current(selectedId, cachedPage);
                        return next;
                    });
                },
            )
            .subscribe((subStatus) => {
                if (disposed) return;
                if (subStatus === 'SUBSCRIBED') {
                    msgRealtimeStateRef.current = 'subscribed';
                    msgReconnectAttemptRef.current = 0;
                    if (reconnectTimer) {
                        clearTimeout(reconnectTimer);
                        reconnectTimer = null;
                    }
                    if (hadMsgDisconnectRef.current) {
                        hadMsgDisconnectRef.current = false;
                        void syncSelectedMessagesRef.current(selectedId);
                    }
                } else if (subStatus === 'CHANNEL_ERROR' || subStatus === 'TIMED_OUT' || subStatus === 'CLOSED') {
                    msgRealtimeStateRef.current = 'degraded';
                    hadMsgDisconnectRef.current = true;
                    void syncSelectedMessagesRef.current(selectedId);
                    if (!reconnectTimer) {
                        const delayMs = nextRealtimeReconnectDelayMs(msgReconnectAttemptRef.current);
                        msgReconnectAttemptRef.current += 1;
                        reconnectTimer = setTimeout(() => {
                            reconnectTimer = null;
                            if (!disposed) setMsgChannelNonce((n) => n + 1);
                        }, delayMs);
                    }
                }
            });
        return () => {
            disposed = true;
            if (reconnectTimer) clearTimeout(reconnectTimer);
            void supabase.removeChannel(ch);
        };
    }, [selectedId, chatCacheUserId, msgChannelNonce]);

    // Instant tab-return / focus / online resync + lightweight safety-net heartbeat
    useEffect(() => {
        const syncLive = (force = false, reconnectDegraded = force) => {
            if (typeof document !== 'undefined' && document.hidden) return;
            const now = Date.now();
            if (!force && now - lastLiveSyncAtRef.current < 1_500) return;
            lastLiveSyncAtRef.current = now;
            void loadConvs({ showLoading: false });
            if (selectedIdRef.current) {
                void syncSelectedMessagesRef.current(selectedIdRef.current);
            }
            // Only force-reconnect channels on explicit tab-return/online events;
            // background heartbeats let each channel's exponential backoff run.
            if (reconnectDegraded && convRealtimeStateRef.current === 'degraded') {
                convReconnectAttemptRef.current = 0;
                setConvChannelNonce((n) => n + 1);
            }
            if (reconnectDegraded && selectedIdRef.current && msgRealtimeStateRef.current === 'degraded') {
                msgReconnectAttemptRef.current = 0;
                setMsgChannelNonce((n) => n + 1);
            }
        };
        const onVisibilityChange = () => {
            if (typeof document !== 'undefined' && !document.hidden) syncLive(true);
        };
        const onFocus = () => { syncLive(false); };
        const onOnline = () => {
            if (convRealtimeStateRef.current !== 'subscribed') {
                convReconnectAttemptRef.current = 0;
                setConvChannelNonce((n) => n + 1);
            }
            if (selectedIdRef.current && msgRealtimeStateRef.current !== 'subscribed') {
                msgReconnectAttemptRef.current = 0;
                setMsgChannelNonce((n) => n + 1);
            }
            syncLive(true, false);
        };
        const hasDoc = typeof document !== 'undefined' && typeof document.addEventListener === 'function';
        const hasWin = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
        if (hasDoc) document.addEventListener('visibilitychange', onVisibilityChange);
        if (hasWin) {
            window.addEventListener('focus', onFocus);
            window.addEventListener('online', onOnline);
        }
        const timer = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            const realtimeDegraded = convRealtimeStateRef.current !== 'subscribed'
                || (Boolean(selectedIdRef.current) && msgRealtimeStateRef.current !== 'subscribed');
            if (realtimeDegraded || Date.now() - lastLiveSyncAtRef.current >= 30_000) {
                syncLive(false);
            }
        }, 10_000);
        return () => {
            clearInterval(timer);
            if (hasDoc) document.removeEventListener('visibilitychange', onVisibilityChange);
            if (hasWin) {
                window.removeEventListener('focus', onFocus);
                window.removeEventListener('online', onOnline);
            }
        };
    }, [loadConvs]);

    // Auto-scroll on new/initial messages, jump to quoted target when requested,
    // or preserve the viewport when an older page is prepended above what is read.
    useLayoutEffect(() => {
        const scrollElement = threadScrollRef.current;
        if (!scrollElement) return;
        const pendingJumpId = pendingJumpMessageIdRef.current;
        if (pendingJumpId) {
            const targetNode = messageNodesRef.current.get(pendingJumpId);
            if (targetNode) {
                pendingJumpMessageIdRef.current = null;
                preserveThreadScrollRef.current = null;
                if (typeof targetNode.scrollIntoView === 'function') {
                    targetNode.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
                triggerMessageHighlight(pendingJumpId);
                return;
            }
        }
        const preserve = preserveThreadScrollRef.current;
        if (preserve) {
            preserveThreadScrollRef.current = null;
            scrollElement.scrollTop = preserve.scrollTop
                + (scrollElement.scrollHeight - preserve.scrollHeight);
            return;
        }
        scrollElement.scrollTo({
            top: scrollElement.scrollHeight,
            behavior: 'smooth',
        });
    }, [messages, triggerMessageHighlight]);

    const selectedConv = selectedConversation;
    const linkedTaxId = (quoteCustomerPreview?.tax_id ?? '').replace(/\D/g, '');
    const quoteCustomerReady = Boolean(selectedConv?.customer_id && linkedTaxId.length === 13);
    const visibleConversations = useMemo(() => (
        status === 'open'
            ? conversations.filter((conversation) => {
                if (!Object.prototype.hasOwnProperty.call(readThroughByConversation, conversation.id)) return true;
                return hasNewerCustomerActivity(
                    conversation,
                    readThroughByConversation[conversation.id] ?? null,
                );
            })
            : conversations
    ), [conversations, readThroughByConversation, status]);

    // Warm only before a room is selected; foreground messages, profile and
    // notes must not compete with speculative requests for other rooms.
    useEffect(() => {
        if (!CHAT_PERSISTENT_CACHE_ENABLED || !chatCacheUserId || selectedId || visibleConversations.length === 0) return;
        const controller = new AbortController();
        const candidates = visibleConversations
            .filter((conversation) => conversation.id !== selectedId)
            .slice(0, 3);
        const idleWindow = window as typeof window & {
            requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
            cancelIdleCallback?: (handle: number) => void;
        };
        let idleHandle: number | null = null;
        let timerHandle: number | null = null;

        const prefetch = () => {
            void Promise.allSettled(candidates.map(async (conversation) => {
                if (readMessageCache(conversation.id)) return;
                const persistentPage = await readPersistentChatCache<ChatMessagePage>(
                    chatCacheUserId,
                    'message-page',
                    conversation.id,
                );
                if (persistentPage) writeMessageCache(conversation.id, persistentPage);
                const freshPage = await chatInboxApi.listMessages(conversation.id, {
                    limit: MESSAGE_PAGE_SIZE,
                    signal: controller.signal,
                });
                if (!controller.signal.aborted) cacheMessagePage(conversation.id, freshPage);
            }));
        };

        if (idleWindow.requestIdleCallback) {
            idleHandle = idleWindow.requestIdleCallback(prefetch, { timeout: 1_500 });
        } else {
            timerHandle = window.setTimeout(prefetch, 1_200);
        }
        return () => {
            controller.abort();
            if (idleHandle !== null) idleWindow.cancelIdleCallback?.(idleHandle);
            if (timerHandle !== null) window.clearTimeout(timerHandle);
        };
    }, [cacheMessagePage, chatCacheUserId, selectedId, visibleConversations]);

    // Drop any queued attachments when switching conversations. Only blob
    // previews (local files) need revoking; hosted product URLs don't.
    useEffect(() => {
        setPendingImages((prev) => {
            prev.forEach((p) => { if (p.file) URL.revokeObjectURL(p.previewUrl); });
            return [];
        });
    }, [selectedId]);

    // ── Composer helpers ──────────────────────────────────────────────
    /** Insert text (emoji or quick-reply template) at the textarea caret. */
    function insertAtCursor(text: string) {
        const ta = textareaRef.current;
        if (!ta) {
            setReply((r) => r + text);
            return;
        }
        const start = ta.selectionStart ?? ta.value.length;
        const end = ta.selectionEnd ?? ta.value.length;
        setReply((r) => r.slice(0, start) + text + r.slice(end));
        requestAnimationFrame(() => {
            ta.focus();
            const pos = start + text.length;
            ta.setSelectionRange(pos, pos);
        });
    }

    /** Queue image files (from the attach button or clipboard paste). */
    function addImageFiles(files: File[]) {
        const valid: { file: File; previewUrl: string }[] = [];
        for (const file of files) {
            try {
                validateImage(file);
                valid.push({ file, previewUrl: URL.createObjectURL(file) });
            } catch (err) {
                alert((err as Error).message);
            }
        }
        if (valid.length) setPendingImages((prev) => [...prev, ...valid]);
    }

    /** Capture a screen frame, then open the crop modal to pick a region. */
    async function handleCaptureScreen() {
        if (capturing) return;
        setCapturing(true);
        try {
            const dataUrl = await captureScreen();
            setCropSrc(dataUrl);
        } catch (err) {
            // Dismissing the browser share picker rejects with
            // NotAllowedError / AbortError — treat that as a silent cancel.
            const name = (err as Error)?.name;
            if (name !== 'NotAllowedError' && name !== 'AbortError') {
                alert((err as Error).message || 'จับภาพหน้าจอไม่สำเร็จ');
            }
        } finally {
            setCapturing(false);
        }
    }

    /** Cropped region from the modal → drop it into the composer (pending),
     *  so the agent reviews / adds a caption and presses Send when ready. */
    function handleCropToComposer(blob: Blob) {
        const ext = blob.type === 'image/jpeg' ? 'jpg' : 'png';
        const file = new File([blob], `screenshot-${Date.now()}.${ext}`, {
            type: blob.type || 'image/png',
        });
        addImageFiles([file]);
        setCropSrc(null);
    }

    /** Attach an already-hosted image (e.g. a product photo) without re-upload. */
    function attachHostedImage(url: string) {
        setPendingImages((prev) => [...prev, { url, previewUrl: url }]);
    }

    /** Product-card picker → drop the formatted card text + product image into
     *  the composer so the agent can review / tweak, then press Send. */
    function handlePickProductCard(cardText: string, imageUrl: string | null) {
        insertAtCursor(cardText);
        if (imageUrl) attachHostedImage(imageUrl);
    }

    const applySentMessage = useCallback((message: ChatMessage) => {
        const isAgentMsg = message.sender_type === 'agent';
        if (isAgentMsg) {
            recordPerAdminReadEvent(message.conversation_id, 0);
        }
        const autoResumeAt = isAgentMsg
            ? new Date(Date.parse(message.created_at) + STAFF_REPLY_AUTO_RESUME_MS).toISOString()
            : undefined;
        const updateConversation = (conversation: ChatConversation): ChatConversation => ({
            ...conversation,
            last_message_at: message.created_at,
            last_message_preview: messagePreview(message.content),
            unread_count: 0,
            ...(isAgentMsg
                ? {
                      bot_enabled: false,
                      bot_paused_at: message.created_at,
                      bot_pause_reason: 'staff_reply',
                      bot_auto_resume_at: autoResumeAt ?? null,
                  }
                : {}),
        });
        if (selectedIdRef.current === message.conversation_id) {
            setMessages((current) => mergeMessages(current, [message]));
            setSelectedConversation((current) => (
                current?.id === message.conversation_id ? updateConversation(current) : current
            ));
        }
        setConversations((current) => {
            const existing = current.find((conversation) => conversation.id === message.conversation_id);
            if (!existing) return current;
            const updated = updateConversation(existing);
            return [updated, ...current.filter((conversation) => conversation.id !== message.conversation_id)];
        });
    }, []);

    /** Upload + send documents (PDF/doc/etc.) immediately as file messages
     *  (a file card here; a link to the customer on LINE). */
    async function sendFiles(files: File[]) {
        if (!files.length || !selectedId || sending) return;
        const conversationId = selectedId;
        if (!beginSend(conversationId)) return;
        try {
            for (const file of files) {
                const up = await uploadChatFile(file, conversationId);
                const sent = await chatInboxApi.sendFileMessage({
                    conversationId,
                    fileUrl: up.url,
                    fileName: up.name,
                    fileSize: up.size,
                    mimeType: up.type,
                    senderName: agentName,
                });
                applySentMessage(sent);
            }
        } catch (err) {
            alert(`ส่งไฟล์ไม่สำเร็จ: ${(err as Error).message}`);
        } finally {
            finishSend(conversationId);
        }
    }

    // Either attach button funnels here. Images queue for a captioned send;
    // anything else (PDF/doc/…) is uploaded + sent as a file — so a PDF works
    // whichever button the user picked (the OS dialog lets them override the
    // accept filter and choose any file).
    function onFilesSelected(e: ChangeEvent<HTMLInputElement>) {
        const files = Array.from(e.target.files ?? []);
        e.target.value = ''; // allow re-selecting the same file
        const imgs = files.filter((f) => f.type.startsWith('image/'));
        const docs = files.filter((f) => !f.type.startsWith('image/'));
        if (imgs.length) addImageFiles(imgs);
        if (docs.length) void sendFiles(docs);
    }

    function onDocsSelected(e: ChangeEvent<HTMLInputElement>) {
        const files = Array.from(e.target.files ?? []);
        e.target.value = '';
        void sendFiles(files);
    }

    /** Clipboard paste — captures screenshots / cropped images (Ctrl+V). */
    function handlePaste(e: ClipboardEvent<HTMLTextAreaElement>) {
        const imgs = Array.from(e.clipboardData.items)
            .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
            .map((it) => it.getAsFile())
            .filter((f): f is File => f !== null);
        if (imgs.length > 0) {
            e.preventDefault(); // don't also paste the binary as garbage text
            addImageFiles(imgs);
        }
    }

    function removePending(idx: number) {
        setPendingImages((prev) => {
            const next = [...prev];
            const [removed] = next.splice(idx, 1);
            if (removed?.file) URL.revokeObjectURL(removed.previewUrl);
            return next;
        });
    }

    function clearPending() {
        setPendingImages((prev) => {
            prev.forEach((p) => { if (p.file) URL.revokeObjectURL(p.previewUrl); });
            return [];
        });
    }

    async function handleSend(e: FormEvent) {
        e.preventDefault();
        if (!selectedId || sending) return;
        const text = reply.trim();
        const imgs = pendingImages;
        if (!text && imgs.length === 0) return;
        const conversationId = selectedId;
        const sentDraft = reply;
        if (!beginSend(conversationId)) return;
        try {
            let content = text;
            if (imgs.length > 0) {
                // Local files upload to storage; already-hosted product photos
                // are used as-is. Each becomes markdown ![image](url) — line-push
                // splits these into native LINE image messages and the web widget
                // renders them inline, so no backend change is needed.
                const urls: string[] = [];
                for (const p of imgs) {
                    urls.push(p.url ?? (await uploadChatImage(p.file!, conversationId)));
                }
                const md = urls.map((u) => `![image](${u})`).join('\n');
                content = text ? `${text}\n${md}` : md;
            }
            const sent = await chatInboxApi.sendMessage({
                conversationId,
                content,
                contentType: imgs.length > 0 ? 'image' : 'text',
                senderName: agentName,
                replyTo: replyingTo
                    ? {
                          id: replyingTo.id,
                          sender_type: replyingTo.sender_type,
                          sender_name: replyingTo.sender_name,
                          preview: msgPreview(replyingTo),
                          quoteToken: (replyingTo.metadata as { quote_token?: string | null } | null)?.quote_token ?? null,
                      }
                    : null,
            });
            // Non-blocking self-learning signal when staff follows up within 15m after a bot reply
            if (text) {
                const lastBotMsg = [...messages].reverse().find((m) => m.sender_type === 'bot');
                if (lastBotMsg) {
                    const deltaMs = Date.parse(sent.created_at) - Date.parse(lastBotMsg.created_at);
                    if (Number.isFinite(deltaMs) && deltaMs >= 0 && deltaMs <= STAFF_OVERRIDE_WINDOW_MS) {
                        void chatFeedbackApi?.recordStaffOverride?.({
                                conversationId,
                                botMessageId: lastBotMsg.id,
                                botMessageText: lastBotMsg.content,
                                staffReplyText: text,
                            })
                            ?.catch(() => { /* best-effort background learning */ });
                    }
                }
            }
            applySentMessage(sent);
            setDrafts((current) => current[conversationId] === sentDraft ? { ...current, [conversationId]: '' } : current);
            if (selectedIdRef.current === conversationId) {
                setReplyingTo(null);
                clearPending();
            }
        } catch (e) {
            alert(`ส่งไม่สำเร็จ: ${(e as Error).message}`);
        } finally {
            finishSend(conversationId);
        }
    }

    /** Send a sticker as a one-tap image message (same pipeline as photos). */
    async function sendSticker(url: string) {
        if (!selectedId || sending) return;
        const conversationId = selectedId;
        if (!beginSend(conversationId)) return;
        try {
            const sent = await chatInboxApi.sendMessage({
                conversationId,
                content: `![image](${url})`,
                contentType: 'image',
                senderName: agentName,
            });
            applySentMessage(sent);
        } catch (e) {
            alert(`ส่งไม่สำเร็จ: ${(e as Error).message}`);
        } finally {
            finishSend(conversationId);
        }
    }

    async function handleMarkAllRead() {
        try {
            await chatInboxApi.markAllRead();
            setReadThroughByConversation((current) => {
                const next = { ...current };
                for (const conversation of conversations) {
                    if (conversation.status === 'open' || conversation.unread_count > 0) {
                        next[conversation.id] = conversation.last_customer_message_at ?? null;
                        recordPerAdminReadEvent(conversation.id, 0);
                    }
                }
                return next;
            });
            setConversations((current) => (
                status === 'open'
                    ? []
                    : current.map((conversation) => (
                        conversation.unread_count > 0
                            ? { ...conversation, unread_count: 0 }
                            : conversation
                    ))
            ));
            setSelectedConversation((current) => current
                ? { ...current, unread_count: 0 }
                : current);
            void loadConvs();
        } catch (e) {
            alert((e as Error).message);
        }
    }

    const patchSelectedConversation = useCallback((conversationId: string, patch: Partial<ChatConversation>) => {
        setSelectedConversation((current) => (
            current?.id === conversationId ? { ...current, ...patch } : current
        ));
        setConversations((current) =>
            current.map((c) => (c.id === conversationId ? { ...c, ...patch } : c)),
        );
    }, []);

    async function handleToggleBot() {
        if (!selectedConv || botToggleBusy) return;
        const convId = selectedConv.id;
        const prevSnapshot = {
            bot_enabled: selectedConv.bot_enabled,
            bot_paused_at: selectedConv.bot_paused_at,
            bot_pause_reason: selectedConv.bot_pause_reason,
            bot_auto_resume_at: selectedConv.bot_auto_resume_at,
        };
        const nextEnabled = !isBotEffectivelyEnabled(selectedConv, Date.now());
        const optimisticPatch: Partial<ChatConversation> = nextEnabled
            ? { bot_enabled: true, bot_paused_at: null, bot_pause_reason: null, bot_auto_resume_at: null }
            : { bot_enabled: false, bot_paused_at: new Date().toISOString(), bot_pause_reason: 'manual', bot_auto_resume_at: null };
        setBotToggleBusy(true);
        patchSelectedConversation(convId, optimisticPatch);
        try {
            await chatProfileApi.setBotEnabled(convId, nextEnabled);
            void loadConvs();
        } catch (e) {
            patchSelectedConversation(convId, prevSnapshot);
            alert((e as Error).message);
        } finally {
            setBotToggleBusy(false);
        }
    }

    async function handleSetStatus(s: ChatStatus) {
        if (!selectedId) return;
        try {
            await chatInboxApi.setStatus(selectedId, s);
            if (s === 'open') {
                setReadThroughByConversation((current) => {
                    const next = { ...current };
                    delete next[selectedId];
                    return next;
                });
            }
            const resumePatch: Partial<ChatConversation> = s === 'resolved'
                ? { status: s, bot_enabled: true, bot_paused_at: null, bot_pause_reason: null, bot_auto_resume_at: null }
                : s === 'open'
                    ? { status: s, unread_count: Math.max(selectedConv?.unread_count ?? 0, 1) }
                    : { status: s };
            patchSelectedConversation(selectedId, resumePatch);
            void loadConvs();
        } catch (e) {
            alert((e as Error).message);
        }
    }

    // Reuse the inbox subtree while composing or loading unrelated room panels.
    const conversationRows = useMemo(() => visibleConversations.map((c) => (
                            <button
                                key={c.id}
                                style={CHAT_PERSISTENT_CACHE_ENABLED ? {
                                    contentVisibility: 'auto',
                                    containIntrinsicSize: '80px',
                                } : undefined}
                                onClick={() => {
                                    setSelectedConversation(c);
                                    setSelectedId(c.id);
                                }}
                                className={cn(
                                    'w-full text-left p-3 border-b border-neutral-100 hover:bg-neutral-50 transition',
                                    selectedId === c.id && 'bg-indigo-50 border-l-2 border-l-indigo-500',
                                )}
                            >
                                <div className="flex items-center gap-2 mb-1">
                                    <span
                                        className={cn(
                                            'inline-flex items-center gap-1 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded border',
                                            CHANNEL_COLOR[c.channel],
                                        )}
                                    >
                                        {CHANNEL_ICON[c.channel]} {CHANNEL_LABEL[c.channel]}
                                    </span>
                                    {!isBotEffectivelyEnabled(c, botResumeNowMs) && (
                                        <span
                                            className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-700"
                                            title="บอทถูกปิดสำหรับแชทนี้ — แอดมินตอบเอง"
                                        >
                                            🤖 Off
                                        </span>
                                    )}
                                    <span className="text-[10px] text-neutral-400 tabular-nums ml-auto">
                                        {timeAgo(c.last_message_at ?? c.created_at)}
                                    </span>
                                </div>
                                <div className="flex items-start gap-2">
                                    <ChatAvatar
                                        key={`${c.id}:${c.avatar_url ?? ''}`}
                                        conversationId={c.id}
                                        channel={c.channel}
                                        src={c.avatar_url}
                                        alt={c.display_name}
                                        imageClassName="w-8 h-8 rounded-full object-cover flex-shrink-0 border border-neutral-200 bg-neutral-100"
                                        fallbackClassName="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-400 to-purple-500 grid place-items-center text-white text-sm font-bold flex-shrink-0"
                                        fallback={c.display_name.charAt(0).toUpperCase()}
                                    />
                                    <div className="flex-1 min-w-0">
                                        <div className="text-sm font-medium text-neutral-900 truncate">
                                            {c.display_name}
                                        </div>
                                        {c.company && (
                                            <div className="text-[11px] text-indigo-600 truncate flex items-center gap-1" title={c.company}>
                                                <span aria-hidden>🏢</span>
                                                <span className="truncate">{c.company}</span>
                                            </div>
                                        )}
                                        {c.last_message_preview && (
                                            <div className="text-xs text-neutral-500 truncate mt-0.5">
                                                {c.last_message_preview}
                                            </div>
                                        )}
                                        {c.unread_count > 0 && (
                                            <span className="inline-block mt-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-red-500 text-white">
                                                {c.unread_count} new
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </button>
                        )), [visibleConversations, selectedId, botResumeNowMs]);

    return (
        <div
            className="animate-fade-in flex flex-col"
            style={{ height: 'calc(100vh - 56px - 48px)' }}
        >
            {/* Two-pane */}
            <div className="flex gap-4 flex-1 min-h-0">
                {/* List — full-width on phone; collapsible on md+ */}
                <Card className={cn('w-full md:w-80 flex-shrink-0 flex-col gap-0 py-0 overflow-hidden', selectedId ? 'hidden' : 'flex', showInboxPanel ? 'md:flex' : 'md:hidden')}>
                    {/* Filters */}
                    <div className="p-3 border-b border-neutral-200 space-y-2">
                        <div className="relative">
                            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder={t.chat.searchPlaceholder}
                                className="w-full pl-7 pr-2 h-8 rounded-md border border-neutral-200 bg-neutral-50 text-xs outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                            />
                        </div>
                        <div className="flex gap-1 flex-wrap text-[10px]">
                            <FilterChip
                                label="All channels"
                                active={channel === null}
                                onClick={() => setChannel(null)}
                            />
                            {(['livechat', 'line', 'messenger', 'email'] as ChatChannel[]).map((c) => (
                                <FilterChip
                                    key={c}
                                    label={CHANNEL_LABEL[c]}
                                    icon={CHANNEL_ICON[c]}
                                    active={channel === c}
                                    onClick={() => setChannel(channel === c ? null : c)}
                                />
                            ))}
                        </div>
                        <div className="flex gap-1 flex-wrap text-[10px]">
                            <FilterChip
                                label={t.chat.statusFilter.inbox}
                                active={status === null}
                                onClick={() => setStatus(null)}
                            />
                            {ACTIVE_STATUSES.map((s) => (
                                <FilterChip
                                    key={s}
                                    label={statusLabel(s, t.chat)}
                                    active={status === s}
                                    onClick={() => setStatus(s)}
                                />
                            ))}
                        </div>
                    </div>

                    {/* Mark every conversation as read (clears all unread badges) */}
                    <div className="px-3 py-1.5 border-b border-neutral-100 flex justify-end">
                        <button
                            type="button"
                            onClick={() => void handleMarkAllRead()}
                            title="ทำเครื่องหมายว่าอ่านแล้วทุกแชท"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-500 hover:text-indigo-600 transition"
                        >
                            <CheckCheck size={13} /> อ่านแล้วทั้งหมด
                        </button>
                    </div>

                    {/* List body */}
                    <div className="flex-1 overflow-y-auto">
                        {loadingList && visibleConversations.length === 0 && (
                            <div className="p-6 text-center text-xs text-neutral-500">
                                <Loader2 size={14} className="animate-spin inline mr-1" />
                                {t.chat.loading}
                            </div>
                        )}
                        {listErr && (
                            <div className="m-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2">
                                <AlertCircle size={12} className="inline mr-1" />
                                {listErr}
                            </div>
                        )}
                        {!loadingList && visibleConversations.length === 0 && !listErr && (
                            <div className="p-6 text-center text-xs text-neutral-400">
                                {t.chat.emptyList}
                            </div>
                        )}
                        {conversationRows}
                        {hasMoreConvs && (
                            <Button variant="ghost" className="w-full my-2" disabled={loadingMoreConvs || loadingList} onClick={() => void loadMoreConversations()}>
                                {loadingMoreConvs && <Loader2 size={14} className="animate-spin mr-1" />}
                                โหลดแชตเพิ่มเติม
                            </Button>
                        )}
                    </div>
                </Card>

                {/* Thread — hidden on phone until a chat is selected */}
                <Card className={cn('flex-1 min-w-0 flex-col gap-0 py-0 overflow-hidden', selectedId ? 'flex' : 'hidden md:flex')}>
                    {!selectedConv && (
                        <div className="flex-1 grid place-items-center text-neutral-400 text-sm">
                            <div className="text-center">
                                <MessageSquare size={32} className="mx-auto mb-2 text-neutral-300" />
                                {t.chat.emptySelect}
                                {!showInboxPanel && (
                                    <div>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={() => setShowInboxPanel(true)}
                                            className="mt-3 hidden md:inline-flex gap-1.5"
                                        >
                                            <PanelLeft size={14} /> แสดงรายการ Inbox
                                        </Button>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                    {selectedConv && (
                        <>
                            {/* Thread header */}
                            <div className="flex flex-wrap items-center gap-2 border-b border-neutral-200 px-3 py-2 md:flex-nowrap">
                                <button
                                    type="button"
                                    onClick={() => setSelectedId(null)}
                                    className="md:hidden -ml-1.5 p-1 text-neutral-500 hover:text-neutral-900 flex-shrink-0"
                                    aria-label="ย้อนกลับไปรายการแชท"
                                >
                                    <ChevronLeft size={20} />
                                </button>
                                <ChatAvatar
                                    key={`${selectedConv.id}:${selectedConv.avatar_url ?? ''}`}
                                    conversationId={selectedConv.id}
                                    channel={selectedConv.channel}
                                    src={selectedConv.avatar_url}
                                    alt={selectedConv.display_name}
                                    imageClassName="w-9 h-9 rounded-full object-cover flex-shrink-0 border border-neutral-200 bg-neutral-100"
                                    fallbackClassName="w-9 h-9 rounded-full bg-gradient-to-br from-indigo-500 to-purple-500 grid place-items-center text-white flex-shrink-0"
                                    fallback={<User size={16} />}
                                    loading="eager"
                                />
                                <div className="min-w-0 flex-1">
                                    <div className="truncate text-sm font-semibold text-neutral-900">
                                        {selectedConv.display_name}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-neutral-500">
                                        <span
                                            className={cn(
                                                'inline-flex items-center gap-1 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border',
                                                CHANNEL_COLOR[selectedConv.channel],
                                            )}
                                        >
                                            {CHANNEL_ICON[selectedConv.channel]} {CHANNEL_LABEL[selectedConv.channel]}
                                        </span>
                                        <span>·</span>
                                        <span>{statusLabel(selectedConv.status, t.chat)}</span>
                                        <button
                                            type="button"
                                            onClick={() => setShowQuoteCustomerPreview(true)}
                                            className={cn(
                                                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1',
                                                quoteCustomerReady
                                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                                    : 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100',
                                            )}
                                            aria-label="ดูข้อมูลลูกค้าสำหรับใบเสนอราคา"
                                        >
                                            {quoteCustomerReady ? <BadgeCheck size={11} /> : <AlertCircle size={11} />}
                                            {quoteCustomerReady ? 'ผูก CRM แล้ว' : 'รอข้อมูลออกบิล'}
                                        </button>
                                        {(() => {
                                            const selectedBotEnabled = isBotEffectivelyEnabled(selectedConv, botResumeNowMs);
                                            const hint = selectedBotEnabled ? null : formatBotPauseLabel(selectedConv, botResumeNowMs);
                                            return (
                                                <button
                                                    type="button"
                                                    onClick={() => void handleToggleBot()}
                                                    disabled={botToggleBusy}
                                                    title={
                                                        selectedBotEnabled
                                                            ? 'บอทกำลังตอบอัตโนมัติ — กดเพื่อพักบอท'
                                                            : 'บอทถูกพักอยู่ — กดเพื่อเปิดให้บอทตอบอีกครั้ง'
                                                    }
                                                    className={cn(
                                                        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors disabled:opacity-60',
                                                        selectedBotEnabled
                                                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                                            : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100',
                                                    )}
                                                >
                                                    <Bot size={11} />
                                                    {selectedBotEnabled ? 'บอทเปิด' : 'บอทพัก'}
                                                    {hint ? <span className="font-normal text-amber-700">({hint})</span> : null}
                                                </button>
                                            );
                                        })()}
                                    </div>
                                </div>
                                {/* Status toggle — any → any direction */}
                                <div className="order-last inline-flex w-full rounded-md border border-neutral-200 bg-neutral-50 p-0.5 md:order-none md:w-auto">
                                    {ACTIVE_STATUSES.map((s) => {
                                        const isCurrent =
                                            selectedConv.status === s ||
                                            (s === 'resolved' && selectedConv.status === 'archived');
                                        return (
                                            <button
                                                key={s}
                                                type="button"
                                                onClick={() => {
                                                    if (!isCurrent) void handleSetStatus(s);
                                                }}
                                                className={cn(
                                                    'h-7 flex-1 rounded px-3 text-xs font-medium transition md:flex-none',
                                                    isCurrent
                                                        ? 'bg-indigo-600 text-white shadow-sm'
                                                        : 'text-neutral-600 hover:bg-white hover:text-neutral-900',
                                                )}
                                            >
                                                {statusLabel(s, t.chat)}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Messages */}
                            <div ref={threadScrollRef} className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3 bg-neutral-50">
                                {hasOlderMessages && !loadingMsgs && (
                                    <div className="flex justify-center">
                                        <button
                                            type="button"
                                            onClick={() => void loadOlderMessages()}
                                            disabled={loadingOlderMsgs}
                                            className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-xs text-neutral-600 shadow-sm hover:bg-neutral-100 disabled:cursor-wait disabled:opacity-60"
                                        >
                                            {loadingOlderMsgs && <Loader2 size={12} className="animate-spin" />}
                                            {loadingOlderMsgs ? 'กำลังโหลดข้อความเก่า...' : 'โหลดข้อความเก่ากว่านี้'}
                                        </button>
                                    </div>
                                )}
                                {loadingMsgs && (
                                    <div className="text-center text-xs text-neutral-500">
                                        <Loader2 size={14} className="animate-spin inline mr-1" />
                                        {t.chat.loadingMessages}
                                    </div>
                                )}
                                {msgErr && (
                                    <div className="flex items-center justify-center gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2">
                                        <span><AlertCircle size={12} className="inline mr-1" />{msgErr}</span>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="h-7 bg-white px-2 text-xs"
                                            onClick={() => setMessageReloadKey((value) => value + 1)}
                                        >
                                            ลองใหม่
                                        </Button>
                                    </div>
                                )}
                                {messages.map((m) => (
                                    <MessageRow
                                        key={m.id}
                                        msg={m}
                                        channel={selectedConv.channel}
                                        customerLastReadAt={selectedConv.customer_last_read_at ?? null}
                                        conversationId={selectedId ?? undefined}
                                        feedback={feedbackByMsg[m.id]}
                                        queued={!!queuedMsgIds[m.id]}
                                        highlighted={highlightedMsgId === m.id}
                                        onRegisterNode={registerMessageNode}
                                        onJumpToMessage={(targetId) => { void jumpToMessage(targetId); }}
                                        onFeedbackSaved={(fb) => setFeedbackByMsg((prev) => ({ ...prev, [fb.message_id]: fb }))}
                                        onQueued={(msgId) => setQueuedMsgIds((prev) => ({ ...prev, [msgId]: true }))}
                                        onReply={(rm) => { setReplyingTo(rm); textareaRef.current?.focus(); }}
                                    />
                                ))}
                            </div>

                            {/* Reply box */}
                            <form
                                onSubmit={handleSend}
                                className="border-t border-neutral-200 px-3 pt-2 pb-3 bg-white"
                            >
                                {/* Quote-reply preview — the message being replied to */}
                                {replyingTo && (
                                    <div className="flex items-start gap-2 mb-2 rounded-lg border border-indigo-200 bg-indigo-50/60 pl-2 pr-1 py-1.5">
                                        <Reply size={14} className="text-indigo-500 mt-0.5 flex-shrink-0" />
                                        <button
                                            type="button"
                                            onClick={() => void jumpToMessage(replyingTo.id)}
                                            title="ไปที่ข้อความต้นทาง"
                                            className="min-w-0 flex-1 text-left cursor-pointer hover:opacity-80 transition"
                                        >
                                            <div className="text-[11px] font-semibold text-indigo-600">
                                                ตอบกลับ {quotedSenderLabel(replyingTo.sender_type, replyingTo.sender_name)}
                                            </div>
                                            <div className="text-[11px] text-neutral-500 truncate">{msgPreview(replyingTo)}</div>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setReplyingTo(null)}
                                            title="ยกเลิกการตอบกลับ"
                                            className="w-6 h-6 grid place-items-center rounded-full text-neutral-400 hover:text-neutral-700 hover:bg-neutral-200 flex-shrink-0"
                                        >
                                            <X size={13} />
                                        </button>
                                    </div>
                                )}

                                {/* Pending image attachments (device upload / paste) */}
                                {pendingImages.length > 0 && (
                                    <div className="flex flex-wrap gap-2 mb-2">
                                        {pendingImages.map((p, i) => (
                                            <div
                                                key={p.previewUrl}
                                                className="relative w-16 h-16 rounded-lg border border-neutral-200 overflow-hidden bg-neutral-50"
                                            >
                                                <img src={p.previewUrl} alt="" className="w-full h-full object-cover" />
                                                <button
                                                    type="button"
                                                    onClick={() => removePending(i)}
                                                    title="เอารูปออก"
                                                    className="absolute top-0.5 right-0.5 w-4 h-4 grid place-items-center rounded-full bg-black/60 text-white hover:bg-black/80"
                                                >
                                                    <X size={10} />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {/* Row 1: Composer toolbar above textarea (no overflow-x-auto so popovers are never clipped) */}
                                <div className="flex flex-wrap items-center gap-1 pb-1.5 mb-2 border-b border-neutral-100" data-testid="chat-composer-toolbar">
                                    <EmojiButton onPick={insertAtCursor} disabled={sending} />
                                    <button
                                        type="button"
                                        onClick={() => fileInputRef.current?.click()}
                                        disabled={sending}
                                        title="แนบรูปภาพ (หรือวางรูปที่ครอป/ก๊อปปี้ไว้ด้วย Ctrl+V)"
                                        className="grid place-items-center w-8 h-8 rounded-md text-neutral-500 hover:text-indigo-600 hover:bg-indigo-50 transition disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                        <Paperclip size={18} />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => docInputRef.current?.click()}
                                        disabled={sending}
                                        title="แนบไฟล์เอกสาร (PDF, Word, Excel ฯลฯ) — ส่งให้ลูกค้าเปิด/ดาวน์โหลดได้"
                                        className="grid place-items-center w-8 h-8 rounded-md text-neutral-500 hover:text-indigo-600 hover:bg-indigo-50 transition disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                        <FileText size={18} />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => void handleCaptureScreen()}
                                        disabled={sending || capturing}
                                        title="จับภาพหน้าจอแล้วครอป → ใส่ในช่องพิมพ์ · หรือกด Win+Shift+S ครอปเองทั้งจอ แล้ววาง Ctrl+V"
                                        className="grid place-items-center w-8 h-8 rounded-md text-neutral-500 hover:text-indigo-600 hover:bg-indigo-50 transition disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                        {capturing ? <Loader2 size={18} className="animate-spin" /> : <Crop size={18} />}
                                    </button>
                                    <QuickReplyButton draft={reply} onPick={insertAtCursor} disabled={sending} />
                                    <ProductCardButton onPick={handlePickProductCard} disabled={sending} />
                                    <StickerButton onSend={sendSticker} disabled={sending} />
                                </div>

                                {/* Row 2: Full-width textarea + Send button */}
                                <div className="flex items-end gap-2" data-testid="chat-composer-input-row">
                                    <textarea
                                        ref={textareaRef}
                                        value={reply}
                                        onChange={(e) => setReply(e.target.value)}
                                        onPaste={handlePaste}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' && !e.shiftKey) {
                                                e.preventDefault();
                                                void handleSend(e as unknown as FormEvent);
                                            }
                                        }}
                                        rows={2}
                                        placeholder={t.chat.inputPlaceholder}
                                        disabled={sending}
                                        className="flex-1 min-w-0 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 resize-none disabled:opacity-50"
                                    />
                                    <Button
                                        type="submit"
                                        disabled={sending || (!reply.trim() && pendingImages.length === 0)}
                                        className="bg-indigo-600 hover:bg-indigo-700 self-end h-10 gap-2 flex-shrink-0"
                                    >
                                        {sending ? (
                                            <Loader2 size={14} className="animate-spin" />
                                        ) : (
                                            <Send size={14} />
                                        )}
                                        {t.chat.send}
                                    </Button>
                                </div>

                                {/* Hidden file input driven by the attach button */}
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept="image/png,image/jpeg,image/webp,image/gif,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,application/pdf"
                                    multiple
                                    className="hidden"
                                    onChange={onFilesSelected}
                                />
                                {/* Hidden document input (PDF/Word/Excel/…) */}
                                <input
                                    ref={docInputRef}
                                    type="file"
                                    accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,application/pdf"
                                    multiple
                                    className="hidden"
                                    onChange={onDocsSelected}
                                />
                            </form>
                        </>
                    )}
                </Card>

                {/* Contact panel (right side) — desktop/tablet (md+), collapsible from top bar */}
                {selectedConv && (
                    <div className={cn('flex-shrink-0', showProfilePanel ? 'hidden md:flex' : 'hidden')}>
                        <ContactPanel
                            conversation={selectedConv}
                            onConversationPatched={(patch) => patchSelectedConversation(selectedConv.id, patch)}
                            customerSnapshot={quoteCustomerPreview}
                            onCustomerSnapshotChanged={(customer) => {
                                const customerId = customer?.id ?? selectedConv.customer_id;
                                if (!customerId) return;
                                setCustomerSnapshots((current) => {
                                    const next = { ...current };
                                    delete next[customerId];
                                    next[customerId] = { customer, fetchedAt: Date.now() };
                                    return next;
                                });
                            }}
                            onConversationChanged={() => void loadConvs()}
                        />
                    </div>
                )}
            </div>

            {/* Screen-capture → crop → attach */}
            {cropSrc && (
                <ImageCropModal
                    src={cropSrc}
                    onCrop={handleCropToComposer}
                    onCancel={() => setCropSrc(null)}
                />
            )}

            {showQuoteCustomerPreview && selectedConv && (
                <div
                    className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="quote-customer-preview-title"
                    onMouseDown={(event) => {
                        if (event.currentTarget === event.target) setShowQuoteCustomerPreview(false);
                    }}
                >
                    <Card className="w-full max-w-lg gap-0 overflow-hidden py-0 shadow-xl">
                        <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-3">
                            <div>
                                <div id="quote-customer-preview-title" className="flex items-center gap-2 text-sm font-semibold text-neutral-900">
                                    <Building2 size={16} className="text-indigo-600" /> ข้อมูลลูกค้าบนใบเสนอราคา
                                </div>
                                <div className="mt-0.5 text-xs text-neutral-500">แสดงข้อมูลจาก CRM แบบอ่านอย่างเดียว</div>
                            </div>
                            <button type="button" onClick={() => setShowQuoteCustomerPreview(false)} className="rounded p-1 text-neutral-500 hover:bg-neutral-100" aria-label="ปิด">
                                <X size={18} />
                            </button>
                        </div>
                        <div className="space-y-3 p-4 text-sm">
                            {quoteCustomerReady && quoteCustomerPreview ? (
                                <>
                                    <PreviewField label="ชื่อบริษัท/ลูกค้า" value={quoteCustomerPreview.name} />
                                    <PreviewField label="เลขผู้เสียภาษี" value={quoteCustomerPreview.tax_id ?? '—'} mono />
                                    <PreviewField label="ที่อยู่ออกบิล" value={formatBillingAddress(quoteCustomerPreview.billing_address)} />
                                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                                        ข้อมูลครบและพร้อมใช้กับใบเสนอราคา
                                    </div>
                                </>
                            ) : (
                                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                                    ห้องแชตนี้ยังไม่ได้ผูกลูกค้า CRM ที่มีเลขผู้เสียภาษี 13 หลัก บอทจะขอชื่อบริษัท ที่อยู่ออกบิล เลขผู้เสียภาษี และสาขาก่อนสร้างใบเสนอราคา
                                </div>
                            )}
                        </div>
                    </Card>
                </div>
            )}
        </div>
    );
}

function formatBillingAddress(address: Record<string, unknown> | null): string {
    if (!address) return '—';
    const preferredKeys = ['line', 'line1', 'subdistrict', 'district', 'province', 'postcode', 'branch'];
    const parts = preferredKeys.map((key) => String(address[key] ?? '').trim()).filter(Boolean);
    return parts.length > 0 ? parts.join(' ') : '—';
}

function PreviewField({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
    return (
        <div className="rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">{label}</div>
            <div className={cn('mt-1 whitespace-pre-wrap text-sm text-neutral-900', mono && 'font-mono tabular-nums')}>{value}</div>
        </div>
    );
}

function FilterChip({
    label,
    icon,
    active,
    onClick,
}: {
    label: string;
    icon?: ReactNode;
    active: boolean;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={cn(
                'inline-flex items-center gap-1 px-2 py-0.5 rounded-full border transition',
                active
                    ? 'bg-indigo-500 text-white border-indigo-500'
                    : 'bg-white text-neutral-600 border-neutral-200 hover:bg-neutral-100',
            )}
        >
            {icon} {label}
        </button>
    );
}

/** Download card for a customer-sent file (PDF / docs) — built from the
 *  message metadata that line-webhook stores (file_url / file_name / size). */
function FileAttachment({ meta, fallback }: { meta: Record<string, unknown>; fallback: string }) {
    const publicUrl = typeof meta?.file_url === 'string' ? meta.file_url : null;
    const bucket = typeof meta?.file_bucket === 'string' ? meta.file_bucket : null;
    const path = typeof meta?.file_path === 'string' ? meta.file_path : null;
    const publicFallback = useAttachmentUrl(bucket && path ? null : publicUrl);
    const fileKey = `${bucket ?? ''}/${path ?? ''}`;
    const [signed, setSigned] = useState<{ key: string; url: string } | null>(null);
    const [signing, setSigning] = useState(false);
    useEffect(() => {
        let cancelled = false;
        if (!bucket || !path) { setSigned(null); setSigning(false); return; }
        setSigning(true);
        const refresh = () => { void supabase.storage.from(bucket).createSignedUrl(path, 300).then(({ data, error }) => {
                if (cancelled) return;
                setSigned(error || !data?.signedUrl ? null : { key: fileKey, url: data.signedUrl });
                setSigning(false);
            }).catch(() => { if (!cancelled) { setSigned(null); setSigning(false); } }); };
        refresh();
        const timer = setInterval(refresh, 240_000);
        return () => { cancelled = true; clearInterval(timer); };
    }, [bucket, path, fileKey]);
    const url = bucket && path ? signed?.key === fileKey ? signed.url : null : publicFallback;
    const name = (typeof meta?.file_name === 'string' && meta.file_name) || 'ไฟล์แนบ';
    const size = typeof meta?.file_size === 'number' ? meta.file_size : null;
    const mime = typeof meta?.mime_type === 'string' ? meta.mime_type : '';
    if (!url) return <span className="text-sm text-neutral-600">{signing ? 'กำลังเตรียมลิงก์ไฟล์…' : (fallback || '[ไฟล์แนบ]')}</span>;
    const sizeLabel = size != null
        ? (size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / 1048576).toFixed(1)} MB`)
        : '';
    const kind = mime.includes('pdf') ? 'PDF' : (name.split('.').pop() || '').slice(0, 5).toUpperCase();
    return (
        <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            download={name}
            title={`เปิด/ดาวน์โหลด ${name}`}
            className="flex items-center gap-2.5 rounded-lg border border-neutral-200 bg-white px-3 py-2 hover:bg-neutral-50 transition no-underline max-w-[260px]"
        >
            <span className="grid place-items-center w-9 h-9 rounded bg-red-50 text-red-600 flex-shrink-0">
                <FileText size={18} />
            </span>
            <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-neutral-800 truncate">{name}</span>
                <span className="block text-[11px] text-neutral-400">
                    {[kind, sizeLabel].filter(Boolean).join(' · ')} · กดเพื่อเปิด/ดาวน์โหลด
                </span>
            </span>
            <Download size={15} className="text-neutral-400 flex-shrink-0" />
        </a>
    );
}

/** A short, clean one-line snippet of a message for quote-reply previews. */
function msgPreview(msg: Pick<ChatMessage, 'content' | 'content_type' | 'metadata'>): string {
    if (msg.content_type === 'file') {
        const name = (msg.metadata as { file_name?: string } | null)?.file_name;
        return `📎 ${name || 'ไฟล์แนบ'}`;
    }
    if (msg.content_type === 'sticker' || msg.metadata?.line_message_type === 'sticker') {
        return '👍 สติกเกอร์';
    }
    const cleaned = (msg.content || '')
        .replace(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/g, '🖼️ รูปภาพ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) return msg.content_type === 'image' ? '🖼️ รูปภาพ' : '…';
    return cleaned.length > 90 ? cleaned.slice(0, 90) + '…' : cleaned;
}

/** Who-sent label for a quoted message. */
function quotedSenderLabel(senderType: string, senderName?: string | null): string {
    if (senderType === 'customer') return 'ลูกค้า';
    if (senderType === 'bot') return 'AI (เอย)';
    return senderName || 'ทีมงาน';
}

function MessageRow({
    msg,
    channel,
    customerLastReadAt,
    conversationId,
    feedback,
    queued,
    highlighted,
    onRegisterNode,
    onJumpToMessage,
    onFeedbackSaved,
    onQueued,
    onReply,
}: {
    msg: ChatMessage;
    channel?: ChatChannel;
    customerLastReadAt?: string | null;
    conversationId?: string;
    feedback?: ChatMessageFeedback;
    queued?: boolean;
    highlighted?: boolean;
    onRegisterNode?: (id: string, node: HTMLDivElement | null) => void;
    onJumpToMessage?: (messageId: string) => void;
    onFeedbackSaved?: (fb: ChatMessageFeedback) => void;
    onQueued?: (messageId: string) => void;
    onReply?: (m: ChatMessage) => void;
}) {
    const { t } = useLanguage();
    const isCustomer = msg.sender_type === 'customer';
    const isBot = msg.sender_type === 'bot';
    const isSystem = msg.sender_type === 'system';
    const replyTo = (msg.metadata as { reply_to?: { id?: string; sender_type: string; sender_name?: string | null; preview: string } } | null)?.reply_to;
    const receiptStatus = getOutboundReceiptStatus({
        channel,
        senderType: msg.sender_type,
        createdAt: msg.created_at,
        metadata: msg.metadata,
        customerLastReadAt,
    });
    const deliveryNeedsReview = receiptStatus === 'failed' || receiptStatus === 'unsupported' || receiptStatus === 'pending';

    const [fbBusy, setFbBusy] = useState(false);
    const [panelMode, setPanelMode] = useState<'down' | 'queue' | null>(null);
    const [fbReason, setFbReason] = useState('');
    const [fbGuidance, setFbGuidance] = useState('');
    const [sendToQueue, setSendToQueue] = useState(true);
    const [fbErr, setFbErr] = useState<string | null>(null);

    async function handleQuickThumb(rating: 'up' | 'down') {
        if (!conversationId || fbBusy) return;
        if (rating === 'down') {
            setFbReason(feedback?.reason ?? '');
            setFbGuidance(feedback?.staff_correction ?? '');
            setSendToQueue(true);
            setFbErr(null);
            setPanelMode((cur) => (cur === 'down' ? null : 'down'));
            return;
        }
        setFbBusy(true);
        setFbErr(null);
        try {
            const saved = await chatFeedbackApi.submitFeedback({
                messageId: msg.id,
                conversationId,
                rating: 'up',
            });
            onFeedbackSaved?.(saved);
            setPanelMode(null);
        } catch (e) {
            setFbErr((e as Error).message);
        } finally {
            setFbBusy(false);
        }
    }

    async function handleSubmitPanel(e: FormEvent) {
        e.preventDefault();
        if (!conversationId || fbBusy) return;
        const guidance = fbGuidance.trim();
        const reason = fbReason.trim();
        const shouldQueue = panelMode === 'queue' || sendToQueue;
        if (shouldQueue && guidance && !isSafeLearningGuidanceForReview(guidance)) {
            setFbErr('แนวทางเรียนรู้ห้ามมีตัวเลขราคา สต็อก ต้นทุน เลขบัญชี เบอร์โทร อีเมล หรือเลขผู้เสียภาษี');
            return;
        }
        setFbBusy(true);
        setFbErr(null);
        try {
            if (panelMode === 'down') {
                const saved = await chatFeedbackApi.submitFeedback({
                    messageId: msg.id,
                    conversationId,
                    rating: 'down',
                    reason: reason || null,
                    staffCorrection: guidance || null,
                });
                onFeedbackSaved?.(saved);
            }
            if (shouldQueue) {
                await chatFeedbackApi.createCandidateFromChat({
                    conversationId,
                    messageId: msg.id,
                    candidateKind: 'follow_up_needed',
                    sampleText: msg.content.slice(0, 500),
                    approvedGuidance: guidance || null,
                    reviewNote: reason || null,
                });
                onQueued?.(msg.id);
            }
            setPanelMode(null);
        } catch (err) {
            setFbErr((err as Error).message);
        } finally {
            setFbBusy(false);
        }
    }

    if (isSystem) {
        return (
            <div className="text-center text-[10px] text-neutral-400 my-1">
                {msg.content}
            </div>
        );
    }

    return (
        <div
            ref={(el) => onRegisterNode?.(msg.id, el)}
            data-message-id={msg.id}
            className={`group flex gap-2 ${isCustomer ? '' : 'flex-row-reverse'}`}
        >
            <div
                className={cn(
                    'w-7 h-7 rounded-full grid place-items-center flex-shrink-0 mt-0.5',
                    isCustomer && 'bg-neutral-200 text-neutral-700',
                    isBot && 'bg-gradient-to-br from-indigo-500 to-purple-500 text-white',
                    !isCustomer && !isBot && 'bg-emerald-500 text-white',
                )}
            >
                {isCustomer ? <User size={13} /> : isBot ? <Bot size={13} /> : <MessageSquare size={13} />}
            </div>
            <div className="max-w-[85%] sm:max-w-[70%]">
                <div className="text-[10px] text-neutral-400 mb-0.5 px-1">
                    {isCustomer ? t.chat.customer : isBot ? 'AI' : msg.sender_name ?? 'Staff'}
                    {' · '}
                    {new Date(msg.created_at).toLocaleString('th-TH', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                    })}
                </div>
                {/* Bubble + hover "reply" action */}
                <div className={`flex items-center gap-1.5 ${isCustomer ? '' : 'flex-row-reverse'}`}>
                    <div
                        className={cn(
                            'rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap leading-relaxed transition-shadow duration-300',
                            isCustomer
                                ? 'bg-white border border-neutral-200 text-neutral-900 rounded-tl-sm'
                                : isBot
                                    ? 'bg-gradient-to-br from-indigo-50 to-purple-50 border border-indigo-200 text-neutral-900 rounded-tr-sm'
                                    : 'bg-emerald-50 border border-emerald-200 text-neutral-900 rounded-tr-sm',
                            highlighted && 'ring-2 ring-indigo-500 ring-offset-2 ring-offset-neutral-50 shadow-md',
                        )}
                    >
                        {/* Quoted message this reply is responding to */}
                        {replyTo && (
                            replyTo.id && onJumpToMessage ? (
                                <button
                                    type="button"
                                    onClick={() => onJumpToMessage(replyTo.id!)}
                                    title="ไปที่ข้อความต้นทาง"
                                    className="block w-full text-left mb-1.5 border-l-2 border-indigo-400 bg-black/5 hover:bg-black/10 active:bg-black/15 transition rounded-r px-2 py-1 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                                >
                                    <div className="text-[10px] font-semibold text-indigo-600">
                                        {quotedSenderLabel(replyTo.sender_type, replyTo.sender_name)}
                                    </div>
                                    <div className="text-[11px] text-neutral-500 line-clamp-2 whitespace-pre-wrap">{replyTo.preview}</div>
                                </button>
                            ) : (
                                <div className="mb-1.5 border-l-2 border-indigo-300 bg-black/5 rounded-r px-2 py-1">
                                    <div className="text-[10px] font-semibold text-indigo-600">
                                        {quotedSenderLabel(replyTo.sender_type, replyTo.sender_name)}
                                    </div>
                                    <div className="text-[11px] text-neutral-500 line-clamp-2 whitespace-pre-wrap">{replyTo.preview}</div>
                                </div>
                            )
                        )}
                        {msg.content_type === 'file' ? (
                            <FileAttachment meta={msg.metadata} fallback={msg.content} />
                        ) : msg.content_type === 'sticker' || msg.metadata?.line_message_type === 'sticker' ? (
                            (() => {
                                const rawStickerId = msg.metadata?.sticker_id;
                                const stickerId = typeof rawStickerId === 'string' || typeof rawStickerId === 'number'
                                    ? String(rawStickerId)
                                    : null;
                                if (stickerId) {
                                    return (
                                        <img
                                            src={`https://stickershop.line-scdn.net/stickershop/v1/sticker/${stickerId}/android/sticker.png`}
                                            alt="สติกเกอร์"
                                            className="max-w-[120px] max-h-[120px] object-contain my-1"
                                            loading="lazy"
                                        />
                                    );
                                }
                                return renderMessageContent(msg.content);
                            })()
                        ) : (
                            <>
                                {msg.content_type === 'image' && msg.content && (
                                    <ImageIcon size={14} className="inline mr-1 text-neutral-400" />
                                )}
                                {renderMessageContent(msg.content)}
                            </>
                        )}
                    </div>
                    {onReply && (
                        <button
                            type="button"
                            onClick={() => onReply(msg)}
                            title="ตอบกลับข้อความนี้"
                            className="opacity-0 group-hover:opacity-100 transition w-7 h-7 grid place-items-center rounded-full text-neutral-400 hover:text-indigo-600 hover:bg-indigo-50 flex-shrink-0"
                        >
                            <Reply size={14} />
                        </button>
                    )}
                </div>
                {deliveryNeedsReview && !isCustomer && (
                    <div className={`mt-0.5 px-1 text-[10px] ${receiptStatus === 'pending' ? 'text-amber-600' : 'text-rose-500'} flex items-center gap-1 justify-end`}>
                        <AlertCircle size={11} /> {receiptStatus === 'pending' ? 'รอยืนยันการส่งถึงลูกค้า' : receiptStatus === 'unsupported' ? 'ช่องทางนี้ยังส่งถึงลูกค้าไม่ได้' : 'ส่งไม่ถึงลูกค้า — กรุณาตรวจสถานะช่องทาง'}
                    </div>
                )}
                {!deliveryNeedsReview && receiptStatus === 'read' && (
                    <div
                        className="mt-0.5 px-1 text-[10px] text-sky-600 font-medium flex items-center gap-0.5 justify-end"
                        title={customerLastReadAt ? `ลูกค้าอ่านแล้วเมื่อ ${new Date(customerLastReadAt).toLocaleString('th-TH')}` : 'ลูกค้าเปิดอ่านแล้ว'}
                    >
                        <CheckCheck size={12} /> อ่านแล้ว
                    </div>
                )}
                {!deliveryNeedsReview && receiptStatus === 'sent' && (
                    <div
                        className="mt-0.5 px-1 text-[10px] text-neutral-400 flex items-center gap-0.5 justify-end"
                        title={channel === 'line' ? 'ส่งถึง LINE แล้ว (LINE API ไม่แจ้งสถานะการเปิดอ่านของลูกค้า)' : 'ส่งแล้ว — ลูกค้ายังไม่ได้เปิดอ่าน'}
                    >
                        <Check size={12} /> ส่งแล้ว
                    </div>
                )}
                {isBot && conversationId && (
                    <div className="mt-1 px-1 flex flex-col items-end gap-1">
                        <div className="flex items-center gap-1.5 text-[11px] text-neutral-400">
                            <button
                                type="button"
                                disabled={fbBusy}
                                onClick={() => void handleQuickThumb('up')}
                                title="บอทตอบดี"
                                className={cn(
                                    'inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 border transition',
                                    feedback?.rating === 'up'
                                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                        : 'border-transparent hover:border-neutral-200 hover:bg-white hover:text-emerald-600',
                                )}
                            >
                                <ThumbsUp size={11} />
                            </button>
                            <button
                                type="button"
                                disabled={fbBusy}
                                onClick={() => void handleQuickThumb('down')}
                                title="บอทตอบไม่ตรง / ส่งแก้ไขเข้าคิวเรียนรู้"
                                className={cn(
                                    'inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 border transition',
                                    feedback?.rating === 'down'
                                        ? 'border-rose-300 bg-rose-50 text-rose-700'
                                        : 'border-transparent hover:border-neutral-200 hover:bg-white hover:text-rose-600',
                                )}
                            >
                                <ThumbsDown size={11} />
                            </button>
                            <button
                                type="button"
                                disabled={fbBusy}
                                onClick={() => {
                                    setFbReason('');
                                    setFbGuidance('');
                                    setSendToQueue(true);
                                    setFbErr(null);
                                    setPanelMode((cur) => (cur === 'queue' ? null : 'queue'));
                                }}
                                title="ส่งข้อความนี้เข้าคิวเรียนรู้"
                                className={cn(
                                    'inline-flex items-center gap-1 rounded px-1.5 py-0.5 border text-[10px] transition',
                                    queued
                                        ? 'border-violet-200 bg-violet-50 text-violet-700'
                                        : 'border-transparent hover:border-neutral-200 hover:bg-white hover:text-violet-600',
                                )}
                            >
                                <Lightbulb size={11} />
                                {queued ? 'ส่งเข้าคิวแล้ว' : 'ส่งเข้าคิวเรียนรู้'}
                            </button>
                        </div>
                        {panelMode && (
                            <form
                                onSubmit={handleSubmitPanel}
                                className="w-full max-w-sm rounded-lg border border-violet-200 bg-white p-2.5 shadow-sm space-y-2 text-left"
                            >
                                <div className="flex items-center justify-between text-[11px] font-semibold text-violet-800">
                                    <span>{panelMode === 'down' ? 'ให้คะแนน 👎 และแนะนำแนวทาง' : 'ส่งเข้าคิวเรียนรู้ (Safe Learning)'}</span>
                                    <button
                                        type="button"
                                        onClick={() => setPanelMode(null)}
                                        className="text-neutral-400 hover:text-neutral-700"
                                    >
                                        <X size={12} />
                                    </button>
                                </div>
                                <input
                                    type="text"
                                    value={fbReason}
                                    onChange={(e) => setFbReason(e.target.value)}
                                    placeholder="เหตุผลสั้นๆ (เช่น ตอบผิดรุ่น / ขาดขั้นตอน)"
                                    maxLength={300}
                                    className="w-full h-7 rounded border border-neutral-200 px-2 text-xs outline-none focus:border-violet-500"
                                />
                                <textarea
                                    value={fbGuidance}
                                    onChange={(e) => setFbGuidance(e.target.value)}
                                    rows={2}
                                    maxLength={800}
                                    placeholder="แนวทางที่ควรตอบ (ไม่ใส่ตัวเลขราคา/สต็อก/ข้อมูลส่วนตัว)"
                                    className="w-full rounded border border-neutral-200 px-2 py-1 text-xs outline-none focus:border-violet-500 resize-y"
                                />
                                {panelMode === 'down' && (
                                    <label className="flex items-center gap-1.5 text-[11px] text-neutral-600 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={sendToQueue}
                                            onChange={(e) => setSendToQueue(e.target.checked)}
                                        />
                                        ส่งเข้าคิวเรียนรู้ให้ทีมตรวจสอบด้วย
                                    </label>
                                )}
                                {fbErr && (
                                    <div className="text-[11px] text-rose-600">{fbErr}</div>
                                )}
                                <div className="flex justify-end gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => setPanelMode(null)}
                                        className="px-2 py-1 rounded text-[11px] text-neutral-600 hover:bg-neutral-100"
                                    >
                                        ยกเลิก
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={fbBusy}
                                        className="px-2.5 py-1 rounded text-[11px] font-medium bg-violet-600 text-white hover:bg-violet-700 disabled:opacity-50"
                                    >
                                        {fbBusy ? 'กำลังส่ง...' : 'บันทึก'}
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
