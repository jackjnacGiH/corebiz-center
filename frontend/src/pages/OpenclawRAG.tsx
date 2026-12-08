import { useEffect, useMemo, useRef, useState, type FormEvent, type ChangeEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import {
    BrainCircuit,
    RefreshCw,
    Trash2,
    Search,
    FileText,
    Sparkles,
    ExternalLink,
    MessageCircle,
    Save,
    Tag,
    FolderOpen,
    Loader2,
    AlertCircle,
    CheckCircle,
    Plus,
    FileEdit,
    FlaskConical,
    ImagePlus,
    Repeat,
    X,
    Pencil,
} from 'lucide-react';
import {
    knowledgeAdminApi,
    knowledgeApi,
    knowledgeCategoriesApi,
    keywordSynonymsApi,
    type KnowledgeSource,
    type KnowledgeChunkRow,
    type KnowledgeMatch,
    type KnowledgeCategory,
    type KeywordSynonym,
} from '../lib/api';
import { supabase } from '../lib/supabase';
import { useRealtimeTable } from '../lib/useRealtimeTable';
import { useLanguage } from '../i18n';
import PageHeader from '../components/PageHeader';
import StatTile from '../components/StatTile';
import CategoryManagerModal from '../components/CategoryManagerModal';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

/**
 * Fallback categories shown only when the categories table is empty / the
 * DB query fails. The real source of truth is `knowledge_categories` —
 * staff can manage it via the CategoryManagerModal.
 */
const FALLBACK_CATEGORIES: KnowledgeCategory[] = [
    { id: 'fallback-faq', value: 'faq', label: 'คำถามที่พบบ่อย', sort_order: 0, created_at: '', updated_at: '' },
];

// ─── Page ─────────────────────────────────────────────────────────────────────

/**
 * Editing payload handed from BrowseTab → AddKnowledgeTab when the user
 * clicks "แก้ไข" on an existing source. The form pre-fills with these
 * values; on save we call `replaceManual` (delete-then-insert) instead of
 * the regular `addManual` so the source_path stays stable.
 */
export interface EditingSource {
    source_path: string;
    title: string;
    category: string;
    tags: string[];
    language: 'th' | 'en' | 'mixed';
    visibility: 'public' | 'internal';
    content: string; // reconstructed by joining chunks in order
}

export default function OpenclawRAG() {
    const { t } = useLanguage();
    const [tab, setTab] = useState<'add' | 'browse' | 'test' | 'synonyms'>('add');
    const [sources, setSources] = useState<KnowledgeSource[]>([]);
    const [categories, setCategories] = useState<KnowledgeCategory[]>(FALLBACK_CATEGORIES);
    const [loading, setLoading] = useState(true);
    const [err, setErr] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    /** Non-null when the form should run in "edit mode" instead of "add mode". */
    const [editing, setEditing] = useState<EditingSource | null>(null);
    const [isCategoryManagerOpen, setIsCategoryManagerOpen] = useState(false);

    async function loadSources() {
        setLoading(true);
        setErr(null);
        try {
            setSources(await knowledgeAdminApi.listSources());
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setLoading(false);
        }
    }

    async function loadCategories() {
        try {
            const list = await knowledgeCategoriesApi.list();
            if (list.length > 0) setCategories(list);
            // If empty, keep the FALLBACK so the form is at least usable.
        } catch (e) {
            console.warn('loadCategories failed, using fallback:', e);
        }
    }

    useEffect(() => {
        void loadSources();
        void loadCategories();
    }, []);
    // When another tab/user edits categories, refresh ours so the dropdown stays in sync.
    useRealtimeTable('knowledge_categories', () => void loadCategories());

    const stats = useMemo(() => {
        const chunks = sources.reduce((acc, s) => acc + s.chunks_count, 0);
        const tokens = sources.reduce((acc, s) => acc + s.total_tokens, 0);
        return { sources: sources.length, chunks, tokens };
    }, [sources]);

    const filteredSources = useMemo(() => {
        if (!search) return sources;
        const s = search.toLowerCase();
        return sources.filter(
            (src) =>
                src.source_path.toLowerCase().includes(s) ||
                (src.title?.toLowerCase().includes(s) ?? false) ||
                src.tags.some((t) => t.toLowerCase().includes(s)),
        );
    }, [sources, search]);

    return (
        <div className="animate-fade-in space-y-6">
            <PageHeader
                title={t.rag.title}
                subtitle={t.rag.subtitle}
                icon={<BrainCircuit size={20} />}
                actions={
                    <Link
                        to="/ask"
                        className="inline-flex items-center gap-2 h-9 px-4 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-sm font-semibold transition"
                    >
                        <MessageCircle size={14} />
                        {t.rag.openAdminChat}
                        <ExternalLink size={11} />
                    </Link>
                }
            />

            {/* ── KPI ─────────────────────────────────────────────────── */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <StatTile
                    icon={<FolderOpen size={18} />}
                    label={t.rag.stats.sources}
                    value={stats.sources.toString()}
                    tone="indigo"
                />
                <StatTile
                    icon={<FileText size={18} />}
                    label={t.rag.stats.chunks}
                    value={stats.chunks.toString()}
                    tone="emerald"
                />
                <StatTile
                    icon={<Sparkles size={18} />}
                    label={t.rag.stats.tokens}
                    value={stats.tokens.toLocaleString()}
                    tone="amber"
                />
            </div>

            {err && (
                <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                    <AlertCircle size={16} className="mt-0.5 flex-shrink-0" />
                    <span>{err}</span>
                </div>
            )}

            {/* ── Tabs ────────────────────────────────────────────────── */}
            <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="space-y-4">
                <TabsList className="bg-neutral-100">
                    <TabsTrigger value="add" className="gap-2">
                        <Plus size={14} /> {t.rag.tabs.add}
                    </TabsTrigger>
                    <TabsTrigger value="browse" className="gap-2">
                        <FileEdit size={14} /> {t.rag.tabs.browse}
                    </TabsTrigger>
                    <TabsTrigger value="synonyms" className="gap-2">
                        <Repeat size={14} /> {t.rag.tabs.synonyms}
                    </TabsTrigger>
                    <TabsTrigger value="test" className="gap-2">
                        <FlaskConical size={14} /> {t.rag.tabs.test}
                    </TabsTrigger>
                </TabsList>

                <TabsContent value="add">
                    <AddKnowledgeTab
                        editing={editing}
                        categories={categories}
                        onManageCategories={() => setIsCategoryManagerOpen(true)}
                        onDone={() => {
                            setEditing(null);
                            void loadSources();
                        }}
                        onCancelEdit={() => setEditing(null)}
                    />
                </TabsContent>
                <TabsContent value="browse">
                    <BrowseTab
                        sources={filteredSources}
                        search={search}
                        setSearch={setSearch}
                        loading={loading}
                        onReload={loadSources}
                        onEditRequest={(e) => {
                            setEditing(e);
                            setTab('add');
                        }}
                    />
                </TabsContent>
                <TabsContent value="synonyms">
                    <SynonymsTab />
                </TabsContent>
                <TabsContent value="test">
                    <TestRAGTab />
                </TabsContent>
            </Tabs>

            <CategoryManagerModal
                isOpen={isCategoryManagerOpen}
                onClose={() => setIsCategoryManagerOpen(false)}
                onChanged={() => void loadCategories()}
            />
        </div>
    );
}

// ─── Add Knowledge Tab ────────────────────────────────────────────────────────

function AddKnowledgeTab({
    editing,
    categories,
    onManageCategories,
    onDone,
    onCancelEdit,
}: {
    editing: EditingSource | null;
    categories: KnowledgeCategory[];
    onManageCategories: () => void;
    onDone: () => void;
    onCancelEdit: () => void;
}) {
    const [title, setTitle] = useState('');
    // Default to the first available category — keeps the dropdown valid even
    // if 'faq' was deleted by the operator.
    const [category, setCategory] = useState(categories[0]?.value ?? 'manual');
    const [tagsInput, setTagsInput] = useState('');
    const [content, setContent] = useState('');
    const [language, setLanguage] = useState<'th' | 'en' | 'mixed'>('th');
    const [visibility, setVisibility] = useState<'public' | 'internal'>('public');
    const [saving, setSaving] = useState(false);
    const [success, setSuccess] = useState<string | null>(null);
    const [err, setErr] = useState<string | null>(null);
    const [uploading, setUploading] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const contentRef = useRef<HTMLTextAreaElement>(null);

    const isEditMode = editing !== null;

    /**
     * Upload an image to knowledge-assets bucket and insert markdown image
     * syntax at the textarea's cursor position. The QR/diagram/screenshot
     * becomes part of the chunk's content — when AI retrieves this chunk
     * from RAG, it includes the image markdown verbatim and the chat
     * frontend renders it as <img> automatically.
     */
    async function handleImageUpload(e: ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) {
            setErr('ไฟล์ใหญ่เกิน 5MB');
            return;
        }
        if (!file.type.startsWith('image/')) {
            setErr('รองรับเฉพาะไฟล์รูปภาพ (PNG, JPG, WEBP, GIF, SVG)');
            return;
        }
        setUploading(true);
        setErr(null);
        try {
            const ext = file.name.split('.').pop() || 'png';
            const stamp = Date.now();
            const rand = Math.random().toString(36).slice(2, 8);
            const path = `${stamp}-${rand}.${ext}`;
            const { error: upErr } = await supabase.storage
                .from('knowledge-assets')
                .upload(path, file, { cacheControl: '3600', upsert: false });
            if (upErr) throw upErr;
            const { data } = supabase.storage
                .from('knowledge-assets')
                .getPublicUrl(path);
            const url = data.publicUrl;
            const alt = file.name.replace(/\.[^.]+$/, '');
            const markdown = `![${alt}](${url})`;

            const ta = contentRef.current;
            if (ta) {
                const start = ta.selectionStart ?? content.length;
                const end = ta.selectionEnd ?? content.length;
                const newContent =
                    content.slice(0, start) + markdown + content.slice(end);
                setContent(newContent);
                // restore cursor right after the inserted markdown
                requestAnimationFrame(() => {
                    ta.focus();
                    ta.setSelectionRange(
                        start + markdown.length,
                        start + markdown.length,
                    );
                });
            } else {
                setContent(content + '\n\n' + markdown);
            }
            setSuccess(`อัปโหลดรูป ${file.name} สำเร็จ`);
        } catch (uploadErr) {
            setErr(`อัปโหลดล้มเหลว: ${(uploadErr as Error).message}`);
        } finally {
            setUploading(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    }

    // When BrowseTab signals an edit, copy the source into the form. Reset
    // when the parent clears `editing` (after a successful save or cancel).
    useEffect(() => {
        if (editing) {
            setTitle(editing.title);
            setCategory(editing.category);
            setTagsInput(editing.tags.join(', '));
            setContent(editing.content);
            setLanguage(editing.language);
            setVisibility(editing.visibility);
            setErr(null);
            setSuccess(null);
        }
    }, [editing]);

    // If the currently-selected category gets deleted (live via realtime),
    // fall back to the first available one so the dropdown never points at
    // an invalid value.
    useEffect(() => {
        if (categories.length === 0) return;
        if (!categories.some((c) => c.value === category)) {
            setCategory(categories[0].value);
        }
    }, [categories, category]);

    function resetForm() {
        setTitle('');
        setCategory(categories[0]?.value ?? 'faq');
        setTagsInput('');
        setContent('');
        setLanguage('th');
        setVisibility('public');
    }

    async function handleSubmit(e: FormEvent) {
        e.preventDefault();
        if (!title.trim() || !content.trim()) return;
        setSaving(true);
        setErr(null);
        setSuccess(null);
        try {
            const tags = tagsInput
                .split(',')
                .map((t) => t.trim())
                .filter(Boolean);
            const payload = { title, content, category, tags, language, visibility };
            const result = isEditMode
                ? await knowledgeAdminApi.replaceManual({
                      ...payload,
                      source_path: editing!.source_path,
                  })
                : await knowledgeAdminApi.addManual(payload);
            setSuccess(
                isEditMode
                    ? `อัปเดต ${result.chunks_count} chunks ที่ ${result.source_path}`
                    : `บันทึก ${result.chunks_count} chunks ที่ ${result.source_path}`,
            );
            if (!isEditMode) resetForm();
            onDone();
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setSaving(false);
        }
    }

    const selectClass =
        'w-full h-9 rounded-md border border-neutral-200 bg-white px-3 text-sm text-neutral-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100';

    return (
        <Card className="max-w-3xl gap-5 py-6">
            <CardContent className="px-6">
                <form onSubmit={handleSubmit} className="space-y-5">
                    {isEditMode && (
                        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                            <FileEdit size={16} className="mt-0.5 flex-shrink-0 text-amber-700" />
                            <div className="flex-1">
                                <div className="font-semibold">โหมดแก้ไข</div>
                                <div className="text-xs text-amber-700 mt-0.5">
                                    กำลังแก้ไข{' '}
                                    <code className="bg-white border border-amber-200 px-1 py-0.5 rounded font-mono">
                                        {editing!.source_path}
                                    </code>
                                    {' '}— บันทึกแล้วระบบจะลบ chunks เดิมและสร้างใหม่ทั้งหมด
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={onCancelEdit}
                                className="text-xs font-semibold text-amber-700 hover:underline flex-shrink-0"
                            >
                                ยกเลิกการแก้ไข
                            </button>
                        </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="md:col-span-2 space-y-2">
                            <Label htmlFor="title" className="text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                หัวข้อ * (Title)
                            </Label>
                            <Input
                                id="title"
                                required
                                placeholder="เช่น นโยบายการรับประกัน, FAQ การชำระเงิน"
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                            />
                        </div>
                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <Label htmlFor="category" className="text-xs font-semibold text-neutral-700 uppercase tracking-wider flex items-center gap-1">
                                    <FolderOpen size={11} /> หมวด
                                </Label>
                                <button
                                    type="button"
                                    onClick={onManageCategories}
                                    className="text-[10px] font-semibold text-indigo-600 hover:underline inline-flex items-center gap-0.5"
                                    title="เพิ่ม / แก้ไข / ลบ หมวด"
                                >
                                    <FileEdit size={9} /> จัดการ
                                </button>
                            </div>
                            <select
                                id="category"
                                value={category}
                                onChange={(e) => setCategory(e.target.value)}
                                className={selectClass}
                            >
                                {categories.map((c) => (
                                    <option key={c.id} value={c.value}>
                                        {c.label}
                                    </option>
                                ))}
                                {/* Preserve the editing source's category even if it was
                                    deleted from the categories table — show it as a
                                    disabled hint so the user knows what's selected. */}
                                {editing && !categories.some((c) => c.value === category) && (
                                    <option key="orphan" value={category} disabled>
                                        {category} (หมวดถูกลบไปแล้ว)
                                    </option>
                                )}
                            </select>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="md:col-span-2 space-y-2">
                            <Label htmlFor="tags" className="text-xs font-semibold text-neutral-700 uppercase tracking-wider flex items-center gap-1">
                                <Tag size={11} /> แท็ก (คั่นด้วย comma)
                            </Label>
                            <Input
                                id="tags"
                                placeholder="เช่น warranty, return, payment"
                                value={tagsInput}
                                onChange={(e) => setTagsInput(e.target.value)}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label className="text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                ภาษา / มองเห็น
                            </Label>
                            <div className="flex gap-2">
                                <select
                                    value={language}
                                    onChange={(e) =>
                                        setLanguage(e.target.value as 'th' | 'en' | 'mixed')
                                    }
                                    className={selectClass}
                                >
                                    <option value="th">TH</option>
                                    <option value="en">EN</option>
                                    <option value="mixed">Mixed</option>
                                </select>
                                <select
                                    value={visibility}
                                    onChange={(e) =>
                                        setVisibility(e.target.value as 'public' | 'internal')
                                    }
                                    className={selectClass}
                                >
                                    <option value="public">Public</option>
                                    <option value="internal">Internal</option>
                                </select>
                            </div>
                        </div>
                    </div>

                    <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                            <Label htmlFor="content" className="text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                เนื้อหา * (Markdown ก็ได้ — ระบบจะแตก chunks ตาม heading `##` อัตโนมัติ)
                            </Label>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                                className="hidden"
                                onChange={handleImageUpload}
                            />
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={uploading}
                                onClick={() => fileInputRef.current?.click()}
                                className="gap-1.5 text-xs h-7"
                                title="อัปโหลดรูป (QR Code, รูปสินค้า, แผนภาพ) — AI จะส่งให้ลูกค้าอัตโนมัติ"
                            >
                                {uploading ? (
                                    <Loader2 size={12} className="animate-spin" />
                                ) : (
                                    <ImagePlus size={12} />
                                )}
                                {uploading ? 'กำลังอัปโหลด...' : 'แทรกรูป'}
                            </Button>
                        </div>
                        <textarea
                            ref={contentRef}
                            id="content"
                            required
                            rows={14}
                            placeholder={
                                '# หัวข้อหลัก\n\n## หัวข้อย่อยที่ 1\n\nเนื้อหา...\n\n## หัวข้อย่อยที่ 2\n\nเนื้อหาเพิ่ม...\n\n(กดปุ่ม "แทรกรูป" เพื่อแนบ QR Code / รูปสินค้า — AI จะส่งให้ลูกค้าอัตโนมัติ)'
                            }
                            value={content}
                            onChange={(e) => setContent(e.target.value)}
                            className="w-full rounded-md border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 font-mono resize-y"
                        />
                        <div className="text-xs text-neutral-500 tabular-nums">
                            ประมาณ {Math.ceil(content.length / 3)} tokens — จะถูกแตกเป็น ~
                            {Math.max(1, Math.ceil(content.length / 1500))} chunks
                        </div>
                    </div>

                    {err && (
                        <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                            <AlertCircle size={16} className="mt-0.5 flex-shrink-0" />
                            <span>{err}</span>
                        </div>
                    )}
                    {success && (
                        <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
                            <CheckCircle size={16} className="mt-0.5 flex-shrink-0" />
                            <span>{success}</span>
                        </div>
                    )}

                    <div className="flex items-center gap-3 flex-wrap">
                        <Button
                            type="submit"
                            disabled={saving || !title.trim() || !content.trim()}
                            className={cn(
                                'gap-2',
                                isEditMode
                                    ? 'bg-amber-600 hover:bg-amber-700'
                                    : 'bg-indigo-500 hover:bg-indigo-600',
                            )}
                        >
                            {saving ? (
                                <Loader2 size={14} className="animate-spin" />
                            ) : (
                                <Save size={14} />
                            )}
                            {saving
                                ? isEditMode
                                    ? 'กำลังอัปเดต + re-embed...'
                                    : 'กำลัง embed + บันทึก...'
                                : isEditMode
                                  ? 'บันทึกการแก้ไข'
                                  : 'บันทึก + Embed'}
                        </Button>
                        {isEditMode && (
                            <Button
                                type="button"
                                variant="outline"
                                onClick={onCancelEdit}
                                disabled={saving}
                            >
                                ยกเลิก
                            </Button>
                        )}
                        <span className="text-xs text-neutral-500">
                            ระบบใช้ OpenAI text-embedding-3-small (1536 dim) สร้าง embedding อัตโนมัติ
                        </span>
                    </div>
                </form>
            </CardContent>
        </Card>
    );
}

// ─── Browse Tab ───────────────────────────────────────────────────────────────

function BrowseTab({
    sources,
    search,
    setSearch,
    loading,
    onReload,
    onEditRequest,
}: {
    sources: KnowledgeSource[];
    search: string;
    setSearch: (s: string) => void;
    loading: boolean;
    onReload: () => void;
    onEditRequest: (e: EditingSource) => void;
}) {
    const [selectedSource, setSelectedSource] = useState<string | null>(null);
    const [chunks, setChunks] = useState<KnowledgeChunkRow[]>([]);
    const [chunksLoading, setChunksLoading] = useState(false);

    useEffect(() => {
        if (!selectedSource) return;
        setChunksLoading(true);
        knowledgeAdminApi
            .listChunksForSource(selectedSource)
            .then(setChunks)
            .finally(() => setChunksLoading(false));
    }, [selectedSource]);

    async function handleDelete(source_path: string) {
        if (!window.confirm(`ลบ "${source_path}" ทั้งหมดใช่ไหม?`)) return;
        try {
            await knowledgeAdminApi.deleteSource(source_path);
            setSelectedSource(null);
            setChunks([]);
            onReload();
        } catch (e) {
            alert((e as Error).message);
        }
    }

    /**
     * Reconstruct the markdown content from the source's chunks so the user
     * can edit it. We join the chunks in `chunk_index` order; each chunk
     * already includes its `## heading` (added by the chunker), so the
     * concatenation is a faithful round-trip of the original markdown body.
     */
    async function handleEdit(source_path: string) {
        try {
            const all = await knowledgeAdminApi.listChunksForSource(source_path);
            if (all.length === 0) {
                alert('ไม่พบ chunks ของแหล่งนี้ — อาจถูกลบไปแล้ว');
                return;
            }
            const sorted = [...all].sort((a, b) => a.chunk_index - b.chunk_index);
            const reconstructed = sorted.map((c) => c.content).join('\n\n');
            const first = sorted[0];
            onEditRequest({
                source_path,
                title: first.title ?? '',
                category: first.category ?? 'manual',
                tags: first.tags ?? [],
                language: (first.language as 'th' | 'en' | 'mixed') ?? 'th',
                visibility: (first.visibility as 'public' | 'internal') ?? 'public',
                content: reconstructed,
            });
        } catch (e) {
            alert((e as Error).message);
        }
    }

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Source list */}
            <Card className="gap-0 py-0 overflow-hidden">
                <div className="p-3 border-b border-neutral-200 flex items-center gap-2">
                    <div className="relative flex-1">
                        <Search
                            size={14}
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
                        />
                        <input
                            type="text"
                            placeholder="ค้นหาแหล่ง / tag..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="w-full h-9 pl-9 pr-3 rounded-md border border-neutral-200 bg-neutral-50 text-sm text-neutral-900 placeholder:text-neutral-400 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                        />
                    </div>
                    <Button
                        variant="outline"
                        size="icon"
                        onClick={onReload}
                        disabled={loading}
                        className="h-9 w-9"
                    >
                        <RefreshCw size={14} className={cn(loading && 'animate-spin')} />
                    </Button>
                </div>
                <div className="overflow-y-auto" style={{ maxHeight: 600 }}>
                    {loading && (
                        <div className="p-6 text-sm text-neutral-500 text-center">
                            กำลังโหลด...
                        </div>
                    )}
                    {!loading && sources.length === 0 && (
                        <div className="p-8 text-sm text-neutral-500 text-center">
                            ยังไม่มีความรู้ในระบบ — เริ่มเพิ่มที่แท็บ "เพิ่มความรู้"
                        </div>
                    )}
                    {sources.map((src) => (
                        <button
                            key={src.source_path}
                            onClick={() => setSelectedSource(src.source_path)}
                            className={cn(
                                'w-full text-left p-3 border-b border-neutral-200 hover:bg-neutral-50 transition',
                                selectedSource === src.source_path &&
                                    'bg-indigo-50 border-l-2 border-l-indigo-500',
                            )}
                        >
                            <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="font-mono text-xs text-indigo-600 truncate">
                                    {src.source_path}
                                </span>
                                <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 tracking-wider">
                                    {src.category}
                                </span>
                            </div>
                            {src.title && (
                                <div className="text-sm font-medium text-neutral-900 truncate">
                                    {src.title}
                                </div>
                            )}
                            <div className="flex items-center gap-2.5 mt-1 text-[10px] text-neutral-500 tabular-nums">
                                <span>📄 {src.chunks_count} chunks</span>
                                <span>~{src.total_tokens} tokens</span>
                                <span
                                    className={cn(
                                        'px-1.5 py-0.5 rounded',
                                        src.visibility === 'public'
                                            ? 'bg-emerald-50 text-emerald-700'
                                            : 'bg-amber-50 text-amber-700',
                                    )}
                                >
                                    {src.visibility}
                                </span>
                            </div>
                        </button>
                    ))}
                </div>
            </Card>

            {/* Chunk detail */}
            <Card className="gap-0 py-0 overflow-hidden">
                {!selectedSource && (
                    <div className="p-12 text-center text-neutral-500 text-sm">
                        <FileText size={32} className="mx-auto mb-3 text-neutral-300" />
                        เลือก source ฝั่งซ้ายเพื่อดู chunks ภายใน
                    </div>
                )}
                {selectedSource && (
                    <>
                        <div className="p-3 border-b border-neutral-200 flex items-center justify-between gap-2">
                            <code className="text-xs text-indigo-600 truncate">
                                {selectedSource}
                            </code>
                            <div className="flex items-center gap-1.5 flex-shrink-0">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => void handleEdit(selectedSource)}
                                    className="h-8 gap-1 border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 hover:text-amber-800"
                                    title="แก้ไขเอกสารนี้ — ระบบจะ delete + re-embed"
                                >
                                    <FileEdit size={12} /> แก้ไข
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleDelete(selectedSource)}
                                    className="h-8 gap-1 border-red-200 bg-red-50 text-red-700 hover:bg-red-100 hover:text-red-800"
                                >
                                    <Trash2 size={12} /> ลบทั้งหมด
                                </Button>
                            </div>
                        </div>
                        <div
                            className="overflow-y-auto p-4 space-y-3"
                            style={{ maxHeight: 600 }}
                        >
                            {chunksLoading && (
                                <div className="text-sm text-neutral-500 text-center py-4">
                                    โหลด chunks...
                                </div>
                            )}
                            {!chunksLoading &&
                                chunks.map((c) => (
                                    <div
                                        key={c.id}
                                        className="rounded-lg border border-neutral-200 bg-neutral-50 p-3"
                                    >
                                        <div className="flex items-center justify-between mb-2 text-[10px]">
                                            <span className="font-bold text-indigo-700 bg-indigo-100 px-2 py-0.5 rounded">
                                                #{c.chunk_index}
                                            </span>
                                            <span className="text-neutral-500 tabular-nums">
                                                {c.token_count ?? '?'} tokens
                                            </span>
                                        </div>
                                        <div className="text-sm text-neutral-800 whitespace-pre-wrap leading-relaxed">
                                            {c.content}
                                        </div>
                                        {c.tags.length > 0 && (
                                            <div className="flex gap-1 mt-2 flex-wrap">
                                                {c.tags.map((t) => (
                                                    <span
                                                        key={t}
                                                        className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-neutral-200 text-neutral-600"
                                                    >
                                                        {t}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                ))}
                        </div>
                    </>
                )}
            </Card>
        </div>
    );
}

// ─── Test RAG Tab ─────────────────────────────────────────────────────────────

function TestRAGTab() {
    const [query, setQuery] = useState('');
    const [matches, setMatches] = useState<KnowledgeMatch[]>([]);
    const [loading, setLoading] = useState(false);
    const [err, setErr] = useState<string | null>(null);
    const [meta, setMeta] = useState<{ embed_ms: number; search_ms: number } | null>(null);

    async function handleSearch(e: FormEvent) {
        e.preventDefault();
        if (!query.trim()) return;
        setLoading(true);
        setErr(null);
        try {
            const result = await knowledgeApi.ask(query, { matchCount: 5, threshold: 0.4 });
            setMatches(result.matches);
            setMeta({ embed_ms: result.embed_ms, search_ms: result.search_ms });
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setLoading(false);
        }
    }

    return (
        <Card className="max-w-3xl gap-5 py-6">
            <CardContent className="px-6 space-y-4">
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
                    <FlaskConical size={16} className="mt-0.5 flex-shrink-0" />
                    <span>
                        หน้านี้ใช้ทดสอบคุณภาพ RAG retrieval เท่านั้น — ผู้ใช้จริงควรไปถามที่{' '}
                        <a href="/ask" className="underline font-bold">
                            AI Admin Chat
                        </a>
                    </span>
                </div>

                <form onSubmit={handleSearch} className="flex gap-2">
                    <Input
                        type="text"
                        placeholder="ลองพิมพ์คำถาม เช่น 'คืนสินค้าได้กี่วัน'"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        disabled={loading}
                        className="flex-1"
                    />
                    <Button
                        type="submit"
                        disabled={loading || !query.trim()}
                        className="gap-2 bg-indigo-500 hover:bg-indigo-600"
                    >
                        {loading ? (
                            <Loader2 size={14} className="animate-spin" />
                        ) : (
                            <Search size={14} />
                        )}
                        ค้นหา
                    </Button>
                </form>

                {err && (
                    <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                        <AlertCircle size={16} className="mt-0.5 flex-shrink-0" />
                        <span>{err}</span>
                    </div>
                )}

                {meta && (
                    <div className="text-xs text-neutral-500 flex gap-4 tabular-nums">
                        <span>⚡ embed: {meta.embed_ms}ms</span>
                        <span>🔍 search: {meta.search_ms}ms</span>
                        <span>📊 {matches.length} matches</span>
                    </div>
                )}

                <div className="space-y-3">
                    {matches.map((m, i) => (
                        <div
                            key={m.id}
                            className="rounded-lg border border-neutral-200 bg-white p-4"
                        >
                            <div className="flex items-center justify-between mb-2">
                                <div className="flex items-center gap-2">
                                    <span className="text-[10px] font-bold text-indigo-700 bg-indigo-100 px-2 py-0.5 rounded">
                                        #{i + 1}
                                    </span>
                                    <span className="text-sm font-semibold text-neutral-900">
                                        {m.title ?? 'Untitled'}
                                    </span>
                                </div>
                                <span className="text-xs font-mono font-semibold text-emerald-700 tabular-nums">
                                    {(m.similarity * 100).toFixed(0)}%
                                </span>
                            </div>
                            <div className="text-xs text-neutral-700 whitespace-pre-wrap leading-relaxed">
                                {m.content.slice(0, 400)}
                                {m.content.length > 400 ? '...' : ''}
                            </div>
                            <div className="text-[10px] text-neutral-500 font-mono mt-2">
                                {m.source_path}
                            </div>
                        </div>
                    ))}
                </div>
            </CardContent>
        </Card>
    );
}

// ─── Synonyms Tab ─────────────────────────────────────────────────────────────
// Admin-managed canonical → aliases mapping. rag-chat rewrites any customer
// query containing an alias to the canonical word before the product search.

function SynonymsTab() {
    const [rows, setRows] = useState<KeywordSynonym[]>([]);
    const [loading, setLoading] = useState(true);
    const [err, setErr] = useState<string | null>(null);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState<KeywordSynonym | null>(null);

    async function load() {
        setLoading(true);
        setErr(null);
        try {
            setRows(await keywordSynonymsApi.list());
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        void load();
    }, []);

    async function handleDelete(row: KeywordSynonym) {
        if (!confirm(`ลบ "${row.canonical}" และ alias ${row.aliases.length} คำ?`)) return;
        try {
            await keywordSynonymsApi.remove(row.id);
            void load();
        } catch (e) {
            alert((e as Error).message);
        }
    }

    async function handleToggleActive(row: KeywordSynonym) {
        try {
            await keywordSynonymsApi.update(row.id, { is_active: !row.is_active });
            void load();
        } catch (e) {
            alert((e as Error).message);
        }
    }

    return (
        <Card>
            <CardContent className="p-6 space-y-4">
                <div className="flex items-start gap-2.5 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-800">
                    <Repeat size={16} className="mt-0.5 flex-shrink-0" />
                    <div>
                        Map "คำที่ลูกค้าใช้เรียก" → "คำหลักที่ระบบใช้ค้นหา" — เช่น{' '}
                        <code className="px-1.5 py-0.5 rounded bg-white text-indigo-700 font-mono text-[11px]">
                            จานทราย
                        </code>{' '}
                        มี alias{' '}
                        <code className="px-1.5 py-0.5 rounded bg-white text-indigo-700 font-mono text-[11px]">
                            จานทรายซ้อน, จานทรายเรียงซ้อน, ใบทรายซ้อน
                        </code>{' '}
                        เมื่อลูกค้าทักด้วยคำพวกนี้ AI จะค้นด้วย "จานทราย" แทน
                    </div>
                </div>

                <div className="flex items-center justify-between">
                    <div className="text-sm text-neutral-600">
                        {loading ? '...' : `${rows.length} กลุ่ม • ${rows.filter((r) => r.is_active).length} เปิดใช้งาน`}
                    </div>
                    <Button
                        size="sm"
                        onClick={() => {
                            setEditing(null);
                            setModalOpen(true);
                        }}
                        className="gap-2 bg-indigo-500 hover:bg-indigo-600"
                    >
                        <Plus size={14} /> เพิ่มกลุ่มคำ
                    </Button>
                </div>

                {err && (
                    <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                        <AlertCircle size={16} className="mt-0.5 flex-shrink-0" />
                        <span>{err}</span>
                    </div>
                )}

                {loading && (
                    <div className="text-center text-sm text-neutral-400 py-8">
                        <Loader2 size={16} className="inline animate-spin mr-2" />
                        กำลังโหลด...
                    </div>
                )}

                {!loading && rows.length === 0 && (
                    <div className="text-center text-sm text-neutral-400 py-12 border border-dashed border-neutral-200 rounded-lg bg-neutral-50/50">
                        ยังไม่มีกลุ่มคำพ้องความหมาย — กด "+ เพิ่มกลุ่มคำ" เพื่อสร้างกลุ่มแรก
                    </div>
                )}

                <div className="space-y-2">
                    {rows.map((row) => (
                        <div
                            key={row.id}
                            className={cn(
                                'rounded-lg border p-4 transition',
                                row.is_active
                                    ? 'border-neutral-200 bg-white hover:border-indigo-300'
                                    : 'border-neutral-200 bg-neutral-50 opacity-60',
                            )}
                        >
                            <div className="flex items-start justify-between gap-3">
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 mb-1.5">
                                        <span className="text-sm font-semibold text-neutral-900">
                                            📦 {row.canonical}
                                        </span>
                                        {!row.is_active && (
                                            <span className="text-[10px] uppercase font-bold text-neutral-500 bg-neutral-200 px-1.5 py-0.5 rounded">
                                                ปิด
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-xs text-neutral-600 mb-1">
                                        ลูกค้าเรียก:{' '}
                                        {row.aliases.length === 0 ? (
                                            <span className="text-neutral-400 italic">ยังไม่มี alias</span>
                                        ) : (
                                            <span className="font-medium text-neutral-800">
                                                {row.aliases.join(' · ')}
                                            </span>
                                        )}
                                    </div>
                                    {row.notes && (
                                        <div className="text-[11px] text-neutral-500 italic mt-1.5">
                                            💬 {row.notes}
                                        </div>
                                    )}
                                </div>
                                <div className="flex items-center gap-1 flex-shrink-0">
                                    <button
                                        onClick={() => void handleToggleActive(row)}
                                        title={row.is_active ? 'ปิดใช้งาน' : 'เปิดใช้งาน'}
                                        className="h-8 w-8 grid place-items-center rounded-md hover:bg-neutral-100 text-neutral-600 transition"
                                    >
                                        {row.is_active ? <CheckCircle size={14} /> : <X size={14} />}
                                    </button>
                                    <button
                                        onClick={() => {
                                            setEditing(row);
                                            setModalOpen(true);
                                        }}
                                        title="แก้ไข"
                                        className="h-8 w-8 grid place-items-center rounded-md hover:bg-indigo-50 text-indigo-600 transition"
                                    >
                                        <Pencil size={14} />
                                    </button>
                                    <button
                                        onClick={() => void handleDelete(row)}
                                        title="ลบ"
                                        className="h-8 w-8 grid place-items-center rounded-md hover:bg-red-50 text-red-600 transition"
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>

                <SynonymModal
                    open={modalOpen}
                    initial={editing}
                    onClose={() => setModalOpen(false)}
                    onSaved={() => {
                        setModalOpen(false);
                        void load();
                    }}
                />
            </CardContent>
        </Card>
    );
}

function SynonymModal({
    open,
    initial,
    onClose,
    onSaved,
}: {
    open: boolean;
    initial: KeywordSynonym | null;
    onClose: () => void;
    onSaved: () => void;
}) {
    const [canonical, setCanonical] = useState('');
    const [aliases, setAliases] = useState<string[]>([]);
    const [aliasInput, setAliasInput] = useState('');
    const [notes, setNotes] = useState('');
    const [isActive, setIsActive] = useState(true);
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;
        setCanonical(initial?.canonical ?? '');
        setAliases(initial?.aliases ?? []);
        setAliasInput('');
        setNotes(initial?.notes ?? '');
        setIsActive(initial?.is_active ?? true);
        setErr(null);
    }, [open, initial]);

    if (!open) return null;

    function addAlias(raw: string) {
        const v = raw.trim();
        if (!v) return;
        if (aliases.some((a) => a.toLowerCase() === v.toLowerCase())) return;
        setAliases([...aliases, v]);
        setAliasInput('');
    }

    function handleAliasKey(e: KeyboardEvent<HTMLInputElement>) {
        if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            addAlias(aliasInput);
        } else if (e.key === 'Backspace' && aliasInput === '' && aliases.length > 0) {
            setAliases(aliases.slice(0, -1));
        }
    }

    async function handleSave(e: FormEvent) {
        e.preventDefault();
        setErr(null);
        if (!canonical.trim()) {
            setErr('กรุณาใส่คำหลัก');
            return;
        }
        // Capture any unsubmitted alias still in the input
        const finalAliases = aliasInput.trim()
            ? [...aliases, aliasInput.trim()].filter(
                  (a, i, arr) => arr.findIndex((x) => x.toLowerCase() === a.toLowerCase()) === i,
              )
            : aliases;
        if (finalAliases.length === 0) {
            setErr('ใส่ alias อย่างน้อย 1 คำ (กด Enter หลังพิมพ์)');
            return;
        }
        setSaving(true);
        try {
            if (initial) {
                await keywordSynonymsApi.update(initial.id, {
                    canonical,
                    aliases: finalAliases,
                    notes,
                    is_active: isActive,
                });
            } else {
                await keywordSynonymsApi.create({
                    canonical,
                    aliases: finalAliases,
                    notes,
                    is_active: isActive,
                });
            }
            onSaved();
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setSaving(false);
        }
    }

    return (
        <div
            className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-4"
            onClick={onClose}
        >
            <div
                className="bg-white rounded-xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-hidden flex flex-col"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between bg-gradient-to-r from-indigo-50 to-purple-50">
                    <div className="font-semibold text-neutral-900 flex items-center gap-2">
                        <Repeat size={16} className="text-indigo-600" />
                        {initial ? 'แก้ไขกลุ่มคำ' : 'เพิ่มกลุ่มคำพ้องความหมาย'}
                    </div>
                    <button
                        onClick={onClose}
                        className="h-7 w-7 grid place-items-center rounded-md hover:bg-white/60 text-neutral-600"
                    >
                        <X size={16} />
                    </button>
                </div>

                <form onSubmit={handleSave} className="p-5 space-y-4 overflow-y-auto">
                    <div>
                        <Label className="text-xs font-semibold mb-1.5 block">
                            คำหลัก (ใช้ค้นจริงในระบบ) <span className="text-red-500">*</span>
                        </Label>
                        <Input
                            value={canonical}
                            onChange={(e) => setCanonical(e.target.value)}
                            placeholder="เช่น จานทราย"
                            autoFocus
                        />
                        <div className="text-[11px] text-neutral-500 mt-1">
                            ต้องเป็นคำที่มีอยู่จริงในชื่อสินค้า (ระบบจะค้น ilike เทียบกับ name_th)
                        </div>
                    </div>

                    <div>
                        <Label className="text-xs font-semibold mb-1.5 block">
                            คำที่ลูกค้าใช้เรียก (Aliases) <span className="text-red-500">*</span>
                        </Label>
                        <div className="rounded-md border border-neutral-200 bg-white px-2 py-1.5 flex flex-wrap items-center gap-1.5 focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-100 transition">
                            {aliases.map((a, i) => (
                                <span
                                    key={`${a}-${i}`}
                                    className="inline-flex items-center gap-1 bg-indigo-100 text-indigo-800 text-xs font-medium px-2 py-0.5 rounded-full"
                                >
                                    {a}
                                    <button
                                        type="button"
                                        onClick={() => setAliases(aliases.filter((_, idx) => idx !== i))}
                                        className="hover:text-indigo-600"
                                    >
                                        <X size={11} />
                                    </button>
                                </span>
                            ))}
                            <input
                                type="text"
                                value={aliasInput}
                                onChange={(e) => setAliasInput(e.target.value)}
                                onKeyDown={handleAliasKey}
                                onBlur={() => addAlias(aliasInput)}
                                placeholder={aliases.length === 0 ? 'พิมพ์แล้วกด Enter เพื่อเพิ่ม' : ''}
                                className="flex-1 min-w-[120px] text-sm bg-transparent outline-none px-1 py-1"
                            />
                        </div>
                        <div className="text-[11px] text-neutral-500 mt-1">
                            กด Enter หรือ comma เพื่อเพิ่ม • Backspace ลบคำท้าย
                        </div>
                    </div>

                    <div>
                        <Label className="text-xs font-semibold mb-1.5 block">
                            หมายเหตุ (ไม่บังคับ)
                        </Label>
                        <textarea
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            rows={2}
                            placeholder="เช่น ใช้เรียกในตลาดสด, มาจากภาษาช่าง..."
                            className="w-full rounded-md border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 resize-none"
                        />
                    </div>

                    <label className="flex items-center gap-2 cursor-pointer text-sm">
                        <input
                            type="checkbox"
                            checked={isActive}
                            onChange={(e) => setIsActive(e.target.checked)}
                            className="rounded border-neutral-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="text-neutral-700">เปิดใช้งานกลุ่มนี้</span>
                    </label>

                    {err && (
                        <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                            <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />
                            <span>{err}</span>
                        </div>
                    )}

                    <div className="flex gap-2 pt-2 border-t border-neutral-100">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={onClose}
                            disabled={saving}
                            className="flex-1"
                        >
                            ยกเลิก
                        </Button>
                        <Button
                            type="submit"
                            disabled={saving}
                            className="flex-1 gap-2 bg-indigo-500 hover:bg-indigo-600"
                        >
                            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                            {initial ? 'บันทึก' : 'เพิ่ม'}
                        </Button>
                    </div>
                </form>
            </div>
        </div>
    );
}
