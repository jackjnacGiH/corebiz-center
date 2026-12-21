/**
 * CustomerChat — public customer-facing AI chat widget
 *
 * Designed to be iframed onto jnac.co.th (or any external page). Renders
 * as a floating chat bubble bottom-right; clicking the bubble expands a
 * chat panel above it. No login required.
 *
 * Conversation history is persisted in localStorage so a customer can
 * refresh the page without losing context (up to 30 turns kept).
 *
 * Uses the same rag-chat Edge Function as the admin KnowledgeChat — which
 * means same anti-hallucination guardrails, source grouping, image
 * preservation, language matching, and cost-query refusal apply.
 *
 * Body background is transparent so when iframed, only the bubble and
 * chat panel are visible — the host page's content shows through.
 */
import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import {
    Bot,
    Send,
    Loader2,
    X,
    RefreshCw,
    MessageCircle,
    ImagePlus,
} from 'lucide-react';
import {
    knowledgeChatApi,
    type ChatHistoryItem,
    type RagQuickReply,
} from '../lib/api';
import { supabase } from '../lib/supabase';

interface ChatTurn {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    streaming?: boolean;
    error?: boolean;
    /** data: URL of an image the visitor attached (shown in their bubble) */
    image?: string;
    quickReplies?: RagQuickReply[];
}

interface PendingImage {
    dataUrl: string;   // for preview + bubble
    mimeType: string;
    data: string;      // base64, no prefix — sent to rag-chat
}

const STORAGE_KEY = 'jnac_customer_chat_v1';
const SESSION_KEY = 'jnac_customer_session_id_v1';
const CONV_ID_KEY = 'corebiz_chat_conv_id';
const LAST_REPLY_AT_KEY = 'corebiz_chat_last_reply_at';
const MAX_PERSISTED_TURNS = 30;

function generateSessionId(): string {
    return crypto.randomUUID?.() ?? `s-${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Get-or-create a per-visitor session ID stored in localStorage. The
 * Edge Function uses this as the external_id of a chat_conversations
 * row (channel='livechat') so admin staff can see and reply to the chat
 * from the inbox. The ID survives page refresh and revisits, but is
 * scoped to one browser profile (clearing site data starts fresh).
 */
function getOrCreateSessionId(): string {
    if (typeof window === 'undefined') return '';
    try {
        const existing = window.localStorage.getItem(SESSION_KEY);
        if (existing && existing.length >= 16 && existing.length <= 160) return existing;
        const fresh = generateSessionId();
        window.localStorage.setItem(SESSION_KEY, fresh);
        return fresh;
    } catch {
        // localStorage disabled — fall back to in-memory id for this session only
        return generateSessionId();
    }
}

function loadPersistedValue(key: string): string | null {
    if (typeof window === 'undefined') return null;
    try {
        const v = window.localStorage.getItem(key);
        return v && v.trim() ? v.trim() : null;
    } catch {
        return null;
    }
}

function savePersistedValue(key: string, value: string | null) {
    if (typeof window === 'undefined') return;
    try {
        if (value) window.localStorage.setItem(key, value);
        else window.localStorage.removeItem(key);
    } catch {
        /* storage disabled */
    }
}

function loadHistory(): ChatTurn[] {
    if (typeof window === 'undefined') return [];
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        // Drop any partial streaming turns from a prior crashed session
        return parsed.filter((t) => t && typeof t.content === 'string' && !t.streaming);
    } catch {
        return [];
    }
}

function saveHistory(turns: ChatTurn[]) {
    if (typeof window === 'undefined') return;
    try {
        const safe = turns
            .filter((t) => !t.streaming && typeof t.content === 'string')
            .slice(-MAX_PERSISTED_TURNS);
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(safe));
    } catch {
        /* quota exceeded or storage disabled — silent fail */
    }
}

function detectLang(s: string): 'th' | 'en' {
    return /[฀-๿]/.test(s) ? 'th' : 'en';
}

const OPTION_LINE_RE = /^\s*(\d{1,2})\.\s+(.+)$/;
const OPTION_MENU_HINT_RE = /ตัวเลือกสินค้า|Catalog options|ต้องการใบเสนอราคา|Request a quotation|ไม่มีสินค้าที่ต้องการในตัวเลือก|None of these products match/iu;

function extractQuickRepliesFromContent(content: string): RagQuickReply[] {
    if (!content || !OPTION_MENU_HINT_RE.test(content)) return [];
    const options: RagQuickReply[] = [];
    for (const line of content.split(/\r?\n/)) {
        const match = OPTION_LINE_RE.exec(line);
        if (!match) continue;
        const num = match[1];
        const text = match[2].trim();
        if (!text) continue;
        const label = text.length > 28 ? `${num}. ${text.slice(0, 28)}…` : `${num}. ${text}`;
        options.push({ label, text });
    }
    return options.length >= 2 ? options : [];
}

/**
 * Parse `![alt](url)` in assistant text and render matched URLs as <img>.
 * Streaming-safe: partial markdown stays as plain text until the closing
 * paren arrives in a later SSE chunk.
 */
const IMG_MD_RE = /!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g;
const URL_RE = /(https?:\/\/[^\s)]+)/g;

// Turn bare URLs inside a text fragment into clickable links (e.g. the public
// quote link the system sends after creating a quote from chat).
function linkifyText(text: string, keyBase: string): ReactNode[] {
    const nodes: ReactNode[] = [];
    let last = 0;
    let mm: RegExpExecArray | null;
    URL_RE.lastIndex = 0;
    while ((mm = URL_RE.exec(text)) !== null) {
        if (mm.index > last) nodes.push(text.slice(last, mm.index));
        const url = mm[0];
        nodes.push(
            <a
                key={`${keyBase}-a-${mm.index}`}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-indigo-600 underline break-all hover:text-indigo-700"
            >
                {url}
            </a>,
        );
        last = URL_RE.lastIndex;
    }
    if (last < text.length) nodes.push(text.slice(last));
    return nodes;
}

function renderMessageContent(content: string): ReactNode[] {
    if (!content) return [];
    // Drop the obsolete "บัญชีของฉัน / /account" log-in pointer — quotes are sent
    // as a public no-login link, so telling the customer to log in only confuses.
    content = content
        .split('\n')
        .filter((l) => !/บัญชีของฉัน|\/account|เข้าสู่ระบบด้วยอีเมล/u.test(l))
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    if (!content) return [];
    const out: ReactNode[] = [];
    let lastIndex = 0;
    let m: RegExpExecArray | null;
    IMG_MD_RE.lastIndex = 0;
    while ((m = IMG_MD_RE.exec(content)) !== null) {
        if (m.index > lastIndex) {
            out.push(...linkifyText(content.slice(lastIndex, m.index), `t-${lastIndex}`));
        }
        out.push(
            <img
                key={`img-${m.index}`}
                src={m[2]}
                alt={m[1] || 'image'}
                loading="lazy"
                className="my-1 max-w-[240px] max-h-[240px] rounded-lg border border-neutral-200 object-cover shadow-sm"
            />,
        );
        lastIndex = IMG_MD_RE.lastIndex;
    }
    if (lastIndex < content.length) {
        out.push(...linkifyText(content.slice(lastIndex), `t-${lastIndex}`));
    }
    return out;
}

// Bot persona is "เอย" — matches the Aoey persona configured in
// ai_personas table for the web channel.
const WELCOME_MESSAGE = `✨สวัสดีค่ะ  เอยยินดีให้บริการ  📦อยากเช็กสต็อกสินค้า สอบถามราคา หรือปรึกษาเรื่องบริการต่าง ๆ ถามเอย ได้เลยนะคะ 💖`;

/**
 * Position the widget at a corner of the iframe. Configurable via URL:
 *   /widget?pos=bl  (bottom-left)
 *   /widget?pos=br  (bottom-right, default)
 *   /widget?pos=tl  (top-left)
 *   /widget?pos=tr  (top-right)
 * Useful when the host page already has a chat/contact widget at the
 * default corner (e.g. jnac.co.th has Readyplanet on bottom-right →
 * use pos=bl to avoid overlap).
 */
type Pos = 'br' | 'bl' | 'tr' | 'tl';
interface WidgetConfig {
    pos: Pos;
    /** Pixel offset from the chosen corner (vertical). Default 16. Useful
     *  to slot above/below an existing widget stack (e.g. Readyplanet). */
    offset: number;
    /** Optional label rendered as a pill on the side of the bubble.
     *  Matches the visual style of Readyplanet's contact buttons. */
    label: string | null;
}
function readConfig(): WidgetConfig {
    if (typeof window === 'undefined') return { pos: 'br', offset: 16, label: null };
    const params = new URLSearchParams(window.location.search);
    const p = params.get('pos');
    const pos: Pos = p === 'bl' || p === 'tr' || p === 'tl' ? p : 'br';
    const offsetRaw = Number(params.get('offset'));
    const offset = Number.isFinite(offsetRaw) && offsetRaw >= 0 ? offsetRaw : 16;
    const label = params.get('label');
    return { pos, offset, label: label && label.trim() ? label.trim() : null };
}

/**
 * Tell the host page (parent of the iframe) the widget's collapsed/open
 * state so it can resize the iframe — small around the bubble when
 * collapsed (so it doesn't block host page clicks), full size when open.
 */
function postSize(open: boolean) {
    if (typeof window === 'undefined' || window.parent === window) return;
    try {
        window.parent.postMessage(
            { type: 'corebiz-widget', open },
            '*',
        );
    } catch { /* postMessage rejected by parent, ignore */ }
}

export function shouldRedirectStandaloneWidgetToCnc(
    win: Pick<Window, 'self' | 'top' | 'location'> | undefined,
): boolean {
    if (!win) return false;
    try {
        return win.self === win.top && !win.location.search;
    } catch {
        // Cross-origin frame access throws -> definitely embedded in an iframe.
        return false;
    }
}

export default function CustomerChat() {
    const redirectToCnc = shouldRedirectStandaloneWidgetToCnc(
        typeof window !== 'undefined' ? window : undefined,
    );
    const cfg = readConfig();
    const { pos, offset, label } = cfg;
    const isLeft = pos === 'bl' || pos === 'tl';
    const isTop = pos === 'tr' || pos === 'tl';

    const [open, setOpen] = useState(false);
    const [turns, setTurns] = useState<ChatTurn[]>(() => {
        const persisted = loadHistory();
        return persisted.length > 0
            ? persisted
            : [{ id: 'welcome', role: 'assistant', content: WELCOME_MESSAGE }];
    });
    const [input, setInput] = useState('');
    const [pendingImage, setPendingImage] = useState<PendingImage | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    function onPickImage(file: File | null | undefined) {
        if (!file) return;
        if (!file.type.startsWith('image/')) return;
        if (file.size > 5 * 1024 * 1024) {
            window.alert('ไฟล์รูปใหญ่เกินไป (สูงสุด 5MB) ครับ');
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            const dataUrl = String(reader.result || '');
            const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
            if (!m) return;
            setPendingImage({ dataUrl, mimeType: m[1], data: m[2] });
        };
        reader.readAsDataURL(file);
    }
    const [loading, setLoading] = useState(false);
    /** DB id of the persisted chat_conversations row (received from the
     *  Edge Function after the first message, and persisted across refreshes).
     *  Used to resume polling for staff replies immediately on reload. */
    const [conversationId, setConversationId] = useState<string | null>(() => loadPersistedValue(CONV_ID_KEY));
    const sessionIdRef = useRef<string>(getOrCreateSessionId());
    const lastReplyAtRef = useRef<string | null>(loadPersistedValue(LAST_REPLY_AT_KEY));
    const scrollRef = useRef<HTMLDivElement>(null);

    // Make body transparent so the host page (jnac.co.th) shows through
    // when this widget is embedded via iframe. Restored on unmount.
    // If opened standalone without widget params (e.g. legacy CNC card link),
    // redirect to the dedicated /cnc-service page instead.
    useEffect(() => {
        if (redirectToCnc) {
            window.location.replace('/cnc-service');
            return;
        }
        const prevBg = document.body.style.background;
        const prevHtmlBg = document.documentElement.style.background;
        document.body.style.background = 'transparent';
        document.documentElement.style.background = 'transparent';
        return () => {
            document.body.style.background = prevBg;
            document.documentElement.style.background = prevHtmlBg;
        };
    }, [redirectToCnc]);

    // Send size hint to parent whenever open state changes
    useEffect(() => {
        postSize(open);
    }, [open]);

    // Let the host page open/close the widget remotely — e.g. the storefront's
    // "ปรึกษาผู้เชี่ยวชาญ" / "เริ่มแชทกับเอย" buttons post a command into this
    // iframe so the chat panel pops up in place. Also honour ?open=1 on load.
    useEffect(() => {
        function onCmd(e: MessageEvent) {
            try {
                const url = new URL(e.origin);
                const host = url.hostname;
                const allowed =
                    url.protocol === 'https:' &&
                    (host === 'www.jnac.co.th' ||
                        host === 'jnac.co.th' ||
                        host === 'jnac.online' ||
                        host.endsWith('.jnac.online'));
                if (!allowed) return;
            } catch { return; }
            const d = e.data as { type?: string; action?: string } | null;
            if (!d || typeof d !== 'object' || d.type !== 'corebiz-widget-cmd') return;
            if (d.action === 'open') setOpen(true);
            else if (d.action === 'close') setOpen(false);
            else if (d.action === 'toggle') setOpen((o) => !o);
        }
        window.addEventListener('message', onCmd);
        try {
            if (new URLSearchParams(window.location.search).get('open') === '1') setOpen(true);
        } catch { /* ignore */ }
        return () => window.removeEventListener('message', onCmd);
    }, []);

    // Persist on every change
    useEffect(() => {
        saveHistory(turns);
    }, [turns]);

    // Poll a session-scoped SECURITY DEFINER RPC for staff replies. Direct anon
    // Realtime SELECT on chat_messages used to expose every livechat room.
    // The random session id is the visitor's capability token; the RPC returns
    // only agent replies and server-generated quote links for that one session.
    useEffect(() => {
        if (!conversationId || !open) return;
        let cancelled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let errorStreak = 0;
        const BASE_POLL_MS = 6_000;
        const MAX_ERROR_POLL_MS = 30_000;
        const scheduleNext = (delayMs: number) => {
            if (cancelled) return;
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => { void poll(); }, delayMs);
        };
        const poll = async () => {
            if (cancelled || document.hidden) return;
            try {
                // RPC is introduced by migration 0074 and is not in the generated
                // database types yet.
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const db = supabase as any;
                const { data, error } = await db.rpc('get_livechat_replies', {
                    p_session_id: sessionIdRef.current,
                    p_after: lastReplyAtRef.current,
                });
                if (error) throw error;
                if (cancelled) return;
                errorStreak = 0;
                const rows = (data ?? []) as Array<{
                    id: string;
                    sender_name?: string | null;
                    content: string;
                    created_at?: string | null;
                }>;
                for (const row of rows) {
                    const name = row.sender_name && !row.sender_name.includes('@') ? row.sender_name : null;
                    setTurns((prev) => prev.some((t) => t.id === `db-${row.id}`)
                        ? prev
                        : [...prev, {
                            id: `db-${row.id}`,
                            role: 'assistant',
                            content: name ? `${name}: ${row.content}` : row.content,
                        }]);
                    if (row.created_at && (!lastReplyAtRef.current || row.created_at > lastReplyAtRef.current)) {
                        lastReplyAtRef.current = row.created_at;
                        savePersistedValue(LAST_REPLY_AT_KEY, row.created_at);
                    }
                }
                scheduleNext(BASE_POLL_MS);
            } catch (e) {
                errorStreak += 1;
                console.warn('[CustomerChat] reply polling failed:', e);
                const backoffMs = errorStreak === 1 ? 15_000 : MAX_ERROR_POLL_MS;
                scheduleNext(backoffMs);
            }
        };
        const onVisibilityChange = () => {
            if (!document.hidden && !cancelled) {
                if (timer) clearTimeout(timer);
                void poll();
            }
        };
        document.addEventListener('visibilitychange', onVisibilityChange);
        void poll();
        return () => {
            cancelled = true;
            if (timer) clearTimeout(timer);
            document.removeEventListener('visibilitychange', onVisibilityChange);
        };
    }, [conversationId, open]);

    // Report customer read watermark for Web Chat so OmniChat can show `✓✓ อ่านแล้ว`
    useEffect(() => {
        if (!open || !conversationId || loading) return;
        let disposed = false;
        const reportRead = () => {
            if (disposed || (typeof document !== 'undefined' && document.hidden)) return;
            const sessionId = sessionIdRef.current;
            if (!sessionId) return;
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            void (supabase as any)
                .rpc('mark_livechat_customer_read', { p_session_id: sessionId })
                .then(() => {}, () => {});
        };
        const onVisibility = () => {
            if (!document.hidden) reportRead();
        };
        reportRead();
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            disposed = true;
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [open, conversationId, turns.length, loading]);

    // Auto-scroll on new content
    useEffect(() => {
        if (!open) return;
        scrollRef.current?.scrollTo({
            top: scrollRef.current.scrollHeight,
            behavior: 'smooth',
        });
    }, [turns, open, loading]);

    async function ask(question: string, image?: PendingImage | null) {
        if ((!question.trim() && !image) || loading) return;

        const userTurn: ChatTurn = {
            id: `u-${Date.now()}`,
            role: 'user',
            content: question,
            image: image?.dataUrl,
        };
        const assistantId = `a-${Date.now()}`;
        const placeholderTurn: ChatTurn = {
            id: assistantId,
            role: 'assistant',
            content: '',
            streaming: true,
        };
        setTurns((prev) => [...prev, userTurn, placeholderTurn]);
        setInput('');
        setLoading(true);

        // Last 20 turns for context (skip welcome + errors + the user turn we just added)
        const history: ChatHistoryItem[] = turns
            .filter(
                (t) =>
                    t.role === 'user' ||
                    (t.role === 'assistant' && t.id !== 'welcome' && !t.error),
            )
            .slice(-20)
            .map((t) => ({
                role: t.role as 'user' | 'assistant',
                content: t.content,
            }));

        const lang = detectLang(question);

        try {
            const result = await knowledgeChatApi.askStream(
                {
                    query: question,
                    history,
                    matchCount: 5,
                    threshold: 0.3,
                    // Persist this conversation to chat_conversations + chat_messages
                    // so the admin inbox can see it and reply live via Realtime.
                    sessionId: sessionIdRef.current,
                    displayName: `Visitor #${sessionIdRef.current.slice(0, 6)}`,
                    // Use the 'web' persona (Settings → AI Persona → Web Widget)
                    channel: 'web',
                    images: image ? [{ mimeType: image.mimeType, data: image.data }] : undefined,
                },
                (event) => {
                    if (event.type === 'paused') {
                        // Admin paused the bot — remove placeholder so the chat
                        // looks like the message was sent but nobody is typing.
                        // The customer's own message stays visible; admin reply
                        // will appear via the realtime subscription on
                        // chat_messages once they type one.
                        setTurns((prev) => prev.filter((t) => t.id !== assistantId));
                        return;
                    }
                    setTurns((prev) =>
                        prev.map((t) => {
                            if (t.id !== assistantId) return t;
                            switch (event.type) {
                                case 'text':
                                    return { ...t, content: t.content + event.chunk };
                                case 'blocked':
                                    return { ...t, content: event.answer };
                                case 'done':
                                    return {
                                        ...t,
                                        quickReplies:
                                            Array.isArray(event.quick_replies) && event.quick_replies.length > 0
                                                ? event.quick_replies
                                                : undefined,
                                    };
                                default:
                                    return t;
                            }
                        }),
                    );
                },
            );
            setTurns((prev) =>
                prev.map((t) =>
                    t.id !== assistantId
                        ? t
                        : {
                              ...t,
                              streaming: false,
                              quickReplies:
                                  Array.isArray(result.quick_replies) && result.quick_replies.length > 0
                                      ? result.quick_replies
                                      : t.quickReplies,
                          },
                ),
            );
            // Capture & persist conversation id once known — enables polling
            // for admin replies immediately across page refreshes.
            if (result.conversation_id && result.conversation_id !== conversationId) {
                setConversationId(result.conversation_id);
                savePersistedValue(CONV_ID_KEY, result.conversation_id);
            }
        } catch (e) {
            const errMsg = (e as Error).message;
            const wrapper =
                lang === 'th'
                    ? `ขออภัยค่ะ ระบบมีปัญหาชั่วคราว: ${errMsg}\n\nรบกวนติดต่อทีมงานโดยตรงที่ LINE @jnac`
                    : `Sorry, there was a temporary error: ${errMsg}\n\nPlease contact our team via LINE @jnac`;
            setTurns((prev) =>
                prev.map((t) =>
                    t.id !== assistantId
                        ? t
                        : {
                              ...t,
                              streaming: false,
                              error: true,
                              content: t.content && t.content.length > 0 ? t.content : wrapper,
                          },
                ),
            );
        } finally {
            setLoading(false);
        }
    }

    function handleSubmit(e: FormEvent) {
        e.preventDefault();
        const img = pendingImage;
        if (!input.trim() && !img) return;
        setPendingImage(null);
        void ask(input.trim(), img);
    }

    function resetChat() {
        const fresh: ChatTurn = { id: 'welcome', role: 'assistant', content: WELCOME_MESSAGE };
        const nextSessionId = generateSessionId();
        sessionIdRef.current = nextSessionId;
        lastReplyAtRef.current = null;
        setConversationId(null);
        setPendingImage(null);
        setTurns([fresh]);
        try {
            window.localStorage.setItem(SESSION_KEY, nextSessionId);
            window.localStorage.removeItem(STORAGE_KEY);
            window.localStorage.removeItem(CONV_ID_KEY);
            window.localStorage.removeItem(LAST_REPLY_AT_KEY);
        } catch { /* noop */ }
    }

    const rootCornerClass = `${isTop ? 'top-0' : 'bottom-0'} ${isLeft ? 'left-0' : 'right-0'}`;
    const slideInClass = isTop ? 'slide-in-from-top-4' : 'slide-in-from-bottom-4';

    // Inline styles for precise pixel positioning (offset from corner)
    const bubbleStyle: CSSProperties = {
        [isTop ? 'top' : 'bottom']: `${offset}px`,
        [isLeft ? 'left' : 'right']: '16px',
    };
    // Panel sits 72px away from the corner (above bubble for bottom, below for top)
    const panelStyle: CSSProperties = {
        [isTop ? 'top' : 'bottom']: `${offset + 72}px`,
        [isLeft ? 'left' : 'right']: '16px',
        width: 'min(380px, calc(100vw - 32px))',
        height: 'min(560px, calc(100vh - 120px))',
    };

    if (redirectToCnc) return null;

    return (
        <div className={`fixed ${rootCornerClass} z-[2147483646] pointer-events-none`}>
            {/* Chat panel */}
            {open && (
                <div
                    className={`pointer-events-auto bg-white rounded-2xl shadow-2xl border border-neutral-200 overflow-hidden flex flex-col absolute animate-in fade-in ${slideInClass} duration-200`}
                    style={panelStyle}
                >
                    {/* Header */}
                    <div className="bg-gradient-to-r from-indigo-600 to-purple-600 text-white px-4 py-3 flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-white/20 grid place-items-center">
                            <Bot size={20} />
                        </div>
                        <div className="flex-1 min-w-0">
                            <div className="font-semibold text-sm">J NAC Thailand</div>
                            <div className="text-xs text-white/80 flex items-center gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
                                AI พร้อมให้บริการ
                            </div>
                        </div>
                        <button
                            onClick={resetChat}
                            title="เริ่มแชทใหม่"
                            className="w-7 h-7 rounded-md hover:bg-white/15 grid place-items-center transition"
                        >
                            <RefreshCw size={14} />
                        </button>
                        <button
                            onClick={() => setOpen(false)}
                            title="ย่อแชท"
                            className="w-7 h-7 rounded-md hover:bg-white/15 grid place-items-center transition"
                        >
                            <X size={16} />
                        </button>
                    </div>

                    {/* Messages */}
                    <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3 bg-neutral-50">
                        {turns.map((t, idx) => {
                            const isLatestAssistant =
                                idx === turns.length - 1
                                && t.role === 'assistant'
                                && !t.streaming
                                && !t.error
                                && !loading;
                            const quickReplies = isLatestAssistant
                                ? t.quickReplies && t.quickReplies.length > 0
                                    ? t.quickReplies
                                    : extractQuickRepliesFromContent(t.content)
                                : [];
                            return (
                            <div key={t.id}>
                            <div
                                className={`flex gap-2 ${t.role === 'user' ? 'flex-row-reverse' : ''}`}
                            >
                                {t.role === 'assistant' && (
                                    <div className="w-7 h-7 rounded-full bg-gradient-to-br from-indigo-500 to-purple-500 grid place-items-center flex-shrink-0 mt-0.5">
                                        <Bot size={14} className="text-white" />
                                    </div>
                                )}
                                <div
                                    className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap leading-relaxed ${
                                        t.role === 'user'
                                            ? 'bg-indigo-600 text-white rounded-tr-sm'
                                            : t.error
                                                ? 'bg-red-50 text-red-700 border border-red-200 rounded-tl-sm'
                                                : 'bg-white text-neutral-900 border border-neutral-200 rounded-tl-sm'
                                    }`}
                                >
                                    {t.image && (
                                        <img
                                            src={t.image}
                                            alt="รูปที่ส่ง"
                                            className="rounded-lg mb-1.5 max-h-40 w-auto object-contain"
                                        />
                                    )}
                                    {renderMessageContent(t.content)}
                                    {t.streaming && t.content.length === 0 && (
                                        // Messenger-style typing indicator — three bouncing dots
                                        // staggered 150ms apart. Looks the same in LINE OA, iMessage
                                        // and WhatsApp; signals "someone is typing" without the
                                        // spinning loader which reads as "loading the page".
                                        // Small dots (8px) — a subtle typing cue, not a chunky loader.
                                        <span className="inline-flex items-center gap-2.5 text-neutral-600 py-1.5 px-1">
                                            <span className="text-sm font-medium">เอย กำลังพิมพ์</span>
                                            <span className="inline-flex gap-1.5 ml-0.5">
                                                <span
                                                    className="w-2 h-2 rounded-full bg-indigo-400 animate-bounce"
                                                    style={{ animationDelay: '0ms', animationDuration: '1s' }}
                                                />
                                                <span
                                                    className="w-2 h-2 rounded-full bg-indigo-400 animate-bounce"
                                                    style={{ animationDelay: '150ms', animationDuration: '1s' }}
                                                />
                                                <span
                                                    className="w-2 h-2 rounded-full bg-indigo-400 animate-bounce"
                                                    style={{ animationDelay: '300ms', animationDuration: '1s' }}
                                                />
                                            </span>
                                        </span>
                                    )}
                                    {t.streaming && t.content.length > 0 && (
                                        <span className="inline-block w-2 h-3.5 ml-0.5 align-middle bg-indigo-500 animate-pulse rounded-sm" />
                                    )}
                                </div>
                            </div>
                            {quickReplies.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 pl-9 mt-1.5">
                                    {quickReplies.map((qr) => (
                                        <button
                                            key={`${t.id}-${qr.label}-${qr.text}`}
                                            type="button"
                                            onClick={() => void ask(qr.text)}
                                            disabled={loading}
                                            title={qr.text}
                                            className="rounded-full border border-indigo-200 bg-white px-3 py-1.5 text-xs font-medium text-indigo-700 shadow-sm hover:bg-indigo-600 hover:text-white hover:border-indigo-600 active:scale-[0.98] transition text-left"
                                        >
                                            {qr.label || qr.text}
                                        </button>
                                    ))}
                                </div>
                            )}
                            </div>
                            );
                        })}
                    </div>

                    {/* Pending image preview */}
                    {pendingImage && (
                        <div className="px-3 pt-2 bg-white flex items-center gap-2">
                            <div className="relative">
                                <img
                                    src={pendingImage.dataUrl}
                                    alt="รูปที่จะส่ง"
                                    className="h-14 w-14 rounded-lg object-cover border border-neutral-200"
                                />
                                <button
                                    type="button"
                                    onClick={() => setPendingImage(null)}
                                    className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-neutral-800 text-white grid place-items-center"
                                    aria-label="ลบรูป"
                                >
                                    <X size={12} />
                                </button>
                            </div>
                            <span className="text-xs text-neutral-500">แนบรูปแล้ว — กดส่งเพื่อให้ผู้ช่วยดูรูป</span>
                        </div>
                    )}

                    {/* Input */}
                    <form onSubmit={handleSubmit} className="border-t border-neutral-200 p-3 flex gap-2 bg-white">
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => { onPickImage(e.target.files?.[0]); e.target.value = ''; }}
                        />
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={loading}
                            title="ส่งรูปภาพ"
                            className="h-9 w-9 flex-shrink-0 rounded-lg border border-neutral-200 bg-neutral-50 text-neutral-500 hover:text-indigo-600 hover:border-indigo-300 disabled:opacity-50 flex items-center justify-center transition"
                        >
                            <ImagePlus size={16} />
                        </button>
                        <input
                            type="text"
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            placeholder={pendingImage ? 'เพิ่มข้อความ (ถ้ามี)...' : 'พิมพ์คำถาม...'}
                            disabled={loading}
                            className="flex-1 h-9 rounded-lg border border-neutral-200 bg-neutral-50 px-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:opacity-50"
                            autoFocus
                        />
                        <button
                            type="submit"
                            disabled={loading || (!input.trim() && !pendingImage)}
                            className="h-9 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 flex items-center justify-center transition"
                        >
                            {loading ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                        </button>
                    </form>
                </div>
            )}

            {/* Floating bubble + optional label pill (Readyplanet-style) */}
            <div
                className={`pointer-events-auto absolute flex items-center gap-2 ${isLeft ? 'flex-row' : 'flex-row-reverse'}`}
                style={bubbleStyle}
            >
                <button
                    onClick={() => setOpen((o) => !o)}
                    className="w-12 h-12 rounded-full bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-lg hover:shadow-xl hover:scale-105 active:scale-95 transition grid place-items-center relative"
                    title={open ? 'ย่อแชท' : label ?? 'สอบถามข้อมูล'}
                >
                    {open ? <X size={20} /> : <MessageCircle size={20} />}
                    {!open && turns.some((t) => t.id !== 'welcome' && t.role === 'assistant') && (
                        <span className="absolute top-0 right-0 w-3 h-3 rounded-full bg-green-400 ring-2 ring-white" />
                    )}
                </button>
                {label && !open && (
                    <button
                        onClick={() => setOpen(true)}
                        className="bg-white hover:bg-neutral-50 text-neutral-800 text-xs font-medium px-3 py-1.5 rounded-full shadow border border-neutral-200 whitespace-nowrap transition"
                    >
                        {label}
                    </button>
                )}
            </div>
        </div>
    );
}
