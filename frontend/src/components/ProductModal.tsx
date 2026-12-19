import { useRef, useState, type FormEvent, type ChangeEvent, type DragEvent } from 'react';
import {
    Package,
    Tag,
    DollarSign,
    Hash,
    Barcode,
    Loader2,
    ImagePlus,
    X,
    AlertTriangle,
    Weight,
    Star,
    GripVertical,
    Percent,
} from 'lucide-react';
import type { Category } from '../lib/database.types';
import type { ProductWithInventory } from '../lib/api';
import { deleteProductImage, validateImage } from '../lib/storage';
import { supabase } from '../lib/supabase';
import { optimizeProductImage } from '../lib/optimize-product-image';
import { useAuth } from '../lib/AuthProvider';
import { canWrite } from '../lib/permissions';
import { buildCategoryHierarchyOptions, isSupplierProduct } from '../lib/supplier-sync-api';
import SupplierLinkCard from './SupplierLinkCard';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import StorefrontOptionsEditor, {
    createDefaultStorefrontOptionsDraft,
    getStorefrontOptionLabels,
    parseStorefrontOptionsFromSpec,
    type StorefrontOptionsDraft,
} from './StorefrontOptionsEditor';

const MAX_IMAGES = 5;

/** Sentinel meaning "do not show on storefront" — when selected, all other
    tags are cleared. Empty `feature_tags` array == this state. */
export const FEATURE_TAG_NONE = 'ไม่แสดง';

/** Feature tags shown as checkboxes — kept in alphabetical order so editors
    can scan them. `ไม่แสดง` is rendered first as an exclusive option. */
export const FEATURE_TAG_OPTIONS = [
    'Aluminium',
    'Furniture',
    'Glass',
    'Metal',
    'Paint',
    'Plastic',
    'Stainless',
    'Steel',
    'Titanum',
    'Wood',
];

export interface ProductFormData {
    sku: string;
    name_th: string;
    name_en: string;
    description_th: string;
    description_en: string;
    images: string[]; // public URLs
    category_id: string | null;
    brand: string;
    unit: string;
    price: number;
    cost: number;
    discount_value: number;
    discount_type: 'fixed' | 'percent';
    weight_kg: number;
    feature_tags: string[];
    status: 'active' | 'draft' | 'archived';
    /** Used only when creating a new product — initial qty in default warehouse */
    initial_quantity: number;
    reorder_level: number;
    /** Minimum order quantity. AI quotes this after the price as
     *  "จำนวนขั้นต่ำในการสั่งซื้อ: N [unit]" to customers. Defaults to 1. */
    min_order_qty: number;
    /** Configurable Step 3 special options stored in `products.spec.storefront_options`. */
    storefront_options: StorefrontOptionsDraft;
}

interface ProductModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSave: (data: ProductFormData) => Promise<void> | void;
    /** Product being edited. Mutually exclusive with `copyFromProduct`. */
    editingProduct?: ProductWithInventory | null;
    /** Product whose data should pre-fill a NEW product (Copy flow).
     *  SKU is cleared so the user must enter a unique one. Mutually
     *  exclusive with `editingProduct`. */
    copyFromProduct?: ProductWithInventory | null;
    categories: Category[];
}

const UNITS = ['ชิ้น', 'กล่อง', 'ชุด', 'คู่', 'ม้วน', 'แพ็ค', 'ลัง'];

const selectClass =
    'w-full h-9 rounded-md border border-neutral-200 bg-white px-3 text-sm text-neutral-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100';

function buildInitialForm(p: ProductWithInventory | null | undefined): ProductFormData {
    if (!p) {
        return {
            sku: '',
            name_th: '',
            name_en: '',
            description_th: '',
            description_en: '',
            images: [],
            category_id: null,
            brand: '',
            unit: 'ชิ้น',
            price: 0,
            cost: 0,
            discount_value: 0,
            discount_type: 'fixed',
            weight_kg: 0,
            feature_tags: [],
            status: 'active',
            initial_quantity: 0,
            reorder_level: 10,
            min_order_qty: 1,
            storefront_options: createDefaultStorefrontOptionsDraft(),
        };
    }
    const inv0 = p.inventory[0];
    // images stored as jsonb (string[] of public URLs)
    const imgs = Array.isArray(p.images)
        ? (p.images as unknown[]).filter((x): x is string => typeof x === 'string')
        : [];
    return {
        sku: p.sku,
        name_th: p.name_th,
        name_en: p.name_en ?? '',
        description_th: p.description_th ?? '',
        description_en: p.description_en ?? '',
        images: imgs,
        category_id: p.category_id,
        brand: p.brand ?? '',
        unit: p.unit,
        price: Number(p.price),
        cost: Number(p.cost ?? 0),
        discount_value: Number(p.discount_value ?? 0),
        discount_type: (p.discount_type === 'percent' ? 'percent' : 'fixed') as 'fixed' | 'percent',
        weight_kg: Number(p.weight_kg ?? 0),
        feature_tags: Array.isArray(p.feature_tags) ? [...p.feature_tags] : [],
        status: p.status as ProductFormData['status'],
        initial_quantity: inv0?.quantity ?? 0,
        reorder_level: inv0?.reorder_level ?? 10,
        min_order_qty: Number((p as { min_order_qty?: number }).min_order_qty ?? 1),
        storefront_options: parseStorefrontOptionsFromSpec(p.spec),
    };
}

export default function ProductModal(props: ProductModalProps) {
    const { isOpen, editingProduct, copyFromProduct } = props;
    if (!isOpen) return null;
    // Key forces a clean form remount when switching between modes
    const key = editingProduct?.id
        ?? (copyFromProduct ? `copy-${copyFromProduct.id}` : 'new');
    return <ProductModalForm key={key} {...props} />;
}

function ProductModalForm({
    isOpen,
    onClose,
    onSave,
    editingProduct,
    copyFromProduct,
    categories,
}: ProductModalProps) {
    const { profile } = useAuth();
    const canEditSupplier = canWrite(profile?.role);
    const categoryOptions = buildCategoryHierarchyOptions(categories);
    const isEdit = !!editingProduct;
    const isCopy = !isEdit && !!copyFromProduct;
    const isNew = !isEdit; // copy treated as "new product" for save flow

    const [form, setForm] = useState<ProductFormData>(() => {
        const sourceProduct = editingProduct ?? copyFromProduct ?? null;
        const base = buildInitialForm(sourceProduct);
        if (isCopy) {
            // Force the editor to enter a unique SKU — the DB unique
            // constraint would reject duplicates anyway, but emptying
            // it here makes the requirement obvious in the UI.
            base.sku = '';
        }
        return base;
    });
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState<string | null>(null);
    const [uploadingCount, setUploadingCount] = useState(0);
    const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
    const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    /** Stable namespace under which uploaded files live. For a new product we
        mint a one-off key — the files end up under `pending-xxx/...` regardless
        of which product they later belong to. */
    const productKeyRef = useRef<string>(
        editingProduct?.id ?? `pending-${Math.random().toString(36).slice(2, 10)}`,
    );

    async function handleFilesPicked(e: ChangeEvent<HTMLInputElement>) {
        const files = Array.from(e.target.files ?? []);
        // reset input so picking the same file again still fires the event
        if (fileInputRef.current) fileInputRef.current.value = '';
        if (files.length === 0) return;

        const slotsLeft = MAX_IMAGES - form.images.length;
        if (slotsLeft <= 0) {
            setErr(`อัปโหลดได้สูงสุด ${MAX_IMAGES} รูป — ลบรูปเก่าก่อน`);
            return;
        }
        const toUpload = files.slice(0, slotsLeft);
        if (files.length > slotsLeft) {
            setErr(
                `เลือกมา ${files.length} ไฟล์ แต่เหลือช่องว่างแค่ ${slotsLeft} — รับไปแค่ ${slotsLeft} ไฟล์แรก`,
            );
        } else {
            setErr(null);
        }

        // Quick client-side validation before kicking off uploads
        try {
            for (const f of toUpload) validateImage(f);
        } catch (e) {
            setErr((e as Error).message);
            return;
        }

        /** Build a clean ASCII SEO filename prefix for NEW product image uploads only.
            Existing DB image URLs and Storage objects are never renamed or moved. */
        function buildUploadSeoSlug(index: number): string {
            const toTokens = (value: string) =>
                value
                    .normalize('NFKD')
                    .replace(/(\d+(?:\.\d+)?)\s*(?:["″”]|inch(?:es)?|นิ้ว)(?=$|[^a-zA-Z0-9])/gi, '$1in')
                    .toLowerCase()
                    .replace(/['’`#]/g, ' ')
                    .replace(/[^a-z0-9]+/g, ' ')
                    .trim()
                    .split(/\s+/)
                    .filter(Boolean);
            const tokens: string[] = [];
            const seen = new Set<string>();
            const pushUnique = (list: string[]) => {
                for (const token of list) {
                    if (!seen.has(token)) {
                        seen.add(token);
                        tokens.push(token);
                    }
                }
            };
            pushUnique(toTokens(form.brand));
            const nameEnTokens = toTokens(form.name_en);
            const skuTokens = toTokens(form.sku);
            if (nameEnTokens.length > 0) {
                pushUnique(nameEnTokens);
                if (skuTokens.length > 0 && tokens.length < 8 && !tokens.join('-').includes(skuTokens.join('-'))) {
                    pushUnique(skuTokens);
                }
            } else {
                pushUnique(toTokens(form.name_th));
                pushUnique(skuTokens);
            }
            const suffix = index > 0 ? `-${index + 1}` : '';
            const raw = tokens.length > 0 ? tokens.join('-') : (productKeyRef.current || 'jnac-product');
            const maxBase = Math.max(16, 72 - suffix.length);
            const trimmed = raw.length > maxBase ? raw.slice(0, maxBase).replace(/-+$/g, '') : raw;
            return `${trimmed || 'jnac-product'}${suffix}`;
        }

        function fileExtFor(file: File): string {
            const m = file.name.toLowerCase().match(/\.([a-z0-9]+)$/);
            if (m) return m[1];
            switch (file.type) {
                case 'image/jpeg': return 'jpg';
                case 'image/png': return 'png';
                case 'image/webp': return 'webp';
                case 'image/gif': return 'gif';
                default: return 'bin';
            }
        }

        async function uploadSeoProductImage(file: File, index: number): Promise<string> {
            validateImage(file);
            const optimized = await optimizeProductImage(file);
            const ext = fileExtFor(optimized);
            const slug = buildUploadSeoSlug(index);
            const path = `${slug}-${Date.now()}.${ext}`;
            const { error: uploadErr } = await supabase.storage
                .from('products')
                .upload(path, optimized, {
                    cacheControl: '31536000',
                    upsert: false,
                    contentType: optimized.type,
                });
            if (uploadErr) throw uploadErr;
            const { data } = supabase.storage.from('products').getPublicUrl(path);
            return data.publicUrl;
        }

        setUploadingCount(toUpload.length);
        try {
            const baseIndex = form.images.length;
            const urls = await Promise.all(
                toUpload.map((f, i) => uploadSeoProductImage(f, baseIndex + i)),
            );
            setForm((prev) => ({ ...prev, images: [...prev.images, ...urls] }));
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setUploadingCount(0);
        }
    }

    function removeImage(url: string) {
        setForm((prev) => ({ ...prev, images: prev.images.filter((u) => u !== url) }));
        // In copy mode, the URL is still owned by the source product —
        // dropping it from our form should NOT delete the underlying
        // storage object. In edit/create the file is ours to clean up.
        if (!isCopy) {
            void deleteProductImage(url);
        }
    }

    // ── Drag-and-drop reorder ──────────────────────────────────────────
    // Index 0 is the "hero" image shown in Inventory thumbnail column and
    // the Ecommerce product card. Reordering changes which image is the hero.

    function handleDragStart(e: DragEvent<HTMLDivElement>, index: number) {
        setDraggedIndex(index);
        e.dataTransfer.effectAllowed = 'move';
        // Firefox requires non-empty data to allow drag
        e.dataTransfer.setData('text/plain', String(index));
    }

    function handleDragOver(e: DragEvent<HTMLDivElement>, index: number) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (index !== dragOverIndex) setDragOverIndex(index);
    }

    function handleDragLeave() {
        setDragOverIndex(null);
    }

    function handleDrop(e: DragEvent<HTMLDivElement>, targetIndex: number) {
        e.preventDefault();
        setDragOverIndex(null);
        if (draggedIndex === null || draggedIndex === targetIndex) {
            setDraggedIndex(null);
            return;
        }
        setForm((prev) => {
            const next = [...prev.images];
            const [moved] = next.splice(draggedIndex, 1);
            next.splice(targetIndex, 0, moved);
            return { ...prev, images: next };
        });
        setDraggedIndex(null);
    }

    function handleDragEnd() {
        setDraggedIndex(null);
        setDragOverIndex(null);
    }

    async function handleSubmit(e: FormEvent) {
        e.preventDefault();
        if (
            form.storefront_options.mode === 'custom' &&
            getStorefrontOptionLabels(form.storefront_options).length === 0
        ) {
            setErr('กรุณาเลือกตัวเลือกพิเศษหน้าเว็บอย่างน้อย 1 รายการ หรือเลือกโหมดอัตโนมัติ/ปิดไม่แสดง');
            return;
        }
        setErr(null);
        setSaving(true);
        try {
            await onSave(form);
            onClose();
        } catch (e2) {
            setErr((e2 as Error).message);
        } finally {
            setSaving(false);
        }
    }

    return (
        <Dialog open={isOpen} onOpenChange={(o) => !o && onClose()}>
            <DialogContent className="sm:max-w-2xl p-0 gap-0 max-h-[90vh] flex flex-col">
                {/* Header */}
                <DialogHeader className="px-6 py-5 border-b border-neutral-200 bg-neutral-50">
                    <div className="flex items-center gap-4">
                        <div className="w-11 h-11 rounded-lg bg-indigo-500 grid place-items-center flex-shrink-0">
                            <Package size={20} className="text-white" />
                        </div>
                        <div className="min-w-0">
                            <DialogTitle className="text-lg font-bold text-neutral-900">
                                {isEdit
                                    ? 'แก้ไขข้อมูลสินค้า'
                                    : isCopy
                                      ? 'คัดลอกสินค้า'
                                      : 'เพิ่มสินค้าใหม่'}
                            </DialogTitle>
                            <p className="text-[11px] text-neutral-500 mt-0.5 uppercase tracking-wider font-semibold font-mono">
                                {isEdit
                                    ? `SKU: ${editingProduct?.sku}`
                                    : isCopy
                                      ? `Copied from ${copyFromProduct?.sku}`
                                      : 'New Product'}
                            </p>
                        </div>
                    </div>
                </DialogHeader>

                <form
                    onSubmit={handleSubmit}
                    className="flex flex-col overflow-hidden flex-1"
                >
                    <div className="px-6 py-5 space-y-5 overflow-y-auto">
                        {err && (
                            <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                                <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" />
                                <span>{err}</span>
                            </div>
                        )}

                        {isEdit && editingProduct && isSupplierProduct(editingProduct) && (
                            <SupplierLinkCard
                                productId={editingProduct.id}
                                spec={editingProduct.spec}
                                canEdit={canEditSupplier}
                                compact
                            />
                        )}

                        {isCopy && (
                            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                                <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" />
                                <span>
                                    คัดลอกข้อมูลจาก{' '}
                                    <strong className="font-mono">
                                        {copyFromProduct?.sku}
                                    </strong>{' '}
                                    — กรอก SKU ใหม่ที่ <u>ไม่ซ้ำกับสินค้าตัวอื่น</u>{' '}
                                    ก่อนบันทึก
                                </span>
                            </div>
                        )}

                        {/* ── Images uploader ─────────────────────────── */}
                        <div className="space-y-2">
                            <Label className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                <ImagePlus size={12} /> รูปสินค้า ({form.images.length}/{MAX_IMAGES})
                            </Label>
                            <div className="grid grid-cols-5 gap-3">
                                {form.images.map((url, idx) => {
                                    const isHero = idx === 0;
                                    const isDragging = draggedIndex === idx;
                                    const isDragOver = dragOverIndex === idx && draggedIndex !== idx;
                                    return (
                                        <div
                                            key={url}
                                            draggable
                                            onDragStart={(e) => handleDragStart(e, idx)}
                                            onDragOver={(e) => handleDragOver(e, idx)}
                                            onDragLeave={handleDragLeave}
                                            onDrop={(e) => handleDrop(e, idx)}
                                            onDragEnd={handleDragEnd}
                                            className={cn(
                                                'group relative aspect-square rounded-lg border bg-neutral-50 overflow-hidden cursor-grab active:cursor-grabbing transition',
                                                isHero
                                                    ? 'border-amber-300 ring-2 ring-amber-200'
                                                    : 'border-neutral-200',
                                                isDragging && 'opacity-40',
                                                isDragOver &&
                                                    'ring-2 ring-indigo-400 border-indigo-400 scale-105',
                                            )}
                                            title={
                                                isHero
                                                    ? 'รูป hero — แสดงในตาราง Inventory + Ecommerce. ลากเพื่อย้ายตำแหน่ง'
                                                    : 'ลากเพื่อจัดลำดับ — รูปแรก (#1) คือรูปที่แสดง'
                                            }
                                        >
                                            <img
                                                src={url}
                                                alt={`product ${idx + 1}`}
                                                className="w-full h-full object-cover pointer-events-none"
                                                loading="lazy"
                                                draggable={false}
                                            />

                                            {/* Drag handle hint (top-left) */}
                                            <div className="absolute top-1.5 left-1.5 w-5 h-5 rounded bg-white/90 border border-neutral-200 grid place-items-center text-neutral-500 opacity-0 group-hover:opacity-100 transition">
                                                <GripVertical size={12} />
                                            </div>

                                            {/* Hero badge (#1 = first image, used everywhere) */}
                                            {isHero && (
                                                <div className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-amber-500 text-white text-[9px] font-bold uppercase tracking-wider flex items-center gap-1 shadow-sm">
                                                    <Star size={9} className="fill-white" />
                                                    หลัก
                                                </div>
                                            )}
                                            {!isHero && (
                                                <div className="absolute bottom-1.5 left-1.5 w-5 h-5 rounded-full bg-white/90 border border-neutral-200 text-neutral-700 text-[10px] font-bold grid place-items-center">
                                                    {idx + 1}
                                                </div>
                                            )}

                                            {/* Remove button */}
                                            <button
                                                type="button"
                                                onClick={() => removeImage(url)}
                                                className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-white/95 border border-neutral-200 shadow-sm grid place-items-center text-neutral-700 hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition opacity-0 group-hover:opacity-100"
                                                title="ลบรูปนี้"
                                            >
                                                <X size={12} />
                                            </button>
                                        </div>
                                    );
                                })}
                                {form.images.length < MAX_IMAGES && (
                                    <button
                                        type="button"
                                        onClick={() => fileInputRef.current?.click()}
                                        disabled={uploadingCount > 0}
                                        className="aspect-square rounded-lg border-2 border-dashed border-neutral-300 hover:border-indigo-400 hover:bg-indigo-50 transition flex flex-col items-center justify-center gap-1 text-neutral-500 hover:text-indigo-700 disabled:opacity-50"
                                    >
                                        {uploadingCount > 0 ? (
                                            <>
                                                <Loader2 size={20} className="animate-spin" />
                                                <span className="text-[10px] font-semibold">
                                                    กำลังอัปโหลด...
                                                </span>
                                            </>
                                        ) : (
                                            <>
                                                <ImagePlus size={20} />
                                                <span className="text-[10px] font-semibold">
                                                    เพิ่มรูป
                                                </span>
                                            </>
                                        )}
                                    </button>
                                )}
                            </div>
                            <p className="text-[11px] text-neutral-500">
                                JPG / PNG / WebP / GIF · ขนาดไม่เกิน 5 MB · สูงสุด {MAX_IMAGES} รูป ·{' '}
                                <span className="font-medium text-amber-700">
                                    ลากรูปเพื่อจัดลำดับ — รูปที่ #1 (มีดาว) คือรูปหลักใน Inventory + Ecommerce
                                </span>
                            </p>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept="image/jpeg,image/png,image/webp,image/gif"
                                multiple
                                onChange={handleFilesPicked}
                                className="hidden"
                            />
                        </div>

                        {/* ── SKU + Status ────────────────────────────── */}
                        <div className="grid grid-cols-3 gap-3">
                            <div className="col-span-2 space-y-2">
                                <Label htmlFor="prod-sku" className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                    <Barcode size={12} /> SKU (รหัสสินค้า) *
                                </Label>
                                <Input
                                    id="prod-sku"
                                    type="text"
                                    required
                                    placeholder={
                                        isCopy
                                            ? 'กรอกรหัสใหม่ — ห้ามซ้ำกับสินค้าตัวอื่น'
                                            : 'เช่น ABR-001'
                                    }
                                    autoFocus={isCopy}
                                    value={form.sku}
                                    onChange={(e) =>
                                        setForm({ ...form, sku: e.target.value.toUpperCase() })
                                    }
                                    className="font-mono"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="prod-status" className="text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                    สถานะ
                                </Label>
                                <select
                                    id="prod-status"
                                    className={selectClass}
                                    value={form.status}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            status: e.target.value as ProductFormData['status'],
                                        })
                                    }
                                >
                                    <option value="active">Active</option>
                                    <option value="draft">Draft</option>
                                    <option value="archived">Archived</option>
                                </select>
                            </div>
                        </div>

                        {/* ── Names ───────────────────────────────────── */}
                        <div className="space-y-2">
                            <Label htmlFor="prod-name-th" className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                <Tag size={12} /> ชื่อภาษาไทย *
                            </Label>
                            <Input
                                id="prod-name-th"
                                type="text"
                                required
                                placeholder="เช่น ใบเจียรเหล็ก 4 นิ้ว"
                                value={form.name_th}
                                onChange={(e) => setForm({ ...form, name_th: e.target.value })}
                            />
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="prod-name-en" className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                <Tag size={12} /> Name (English) — optional
                            </Label>
                            <Input
                                id="prod-name-en"
                                type="text"
                                placeholder="e.g. Grinding Disc 4 inch"
                                value={form.name_en}
                                onChange={(e) => setForm({ ...form, name_en: e.target.value })}
                            />
                        </div>

                        {/* ── Description (TH/EN) ─────────────────────── */}
                        <div className="space-y-2">
                            <Label htmlFor="prod-desc-th" className="text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                รายละเอียดสินค้า (ภาษาไทย)
                            </Label>
                            <textarea
                                id="prod-desc-th"
                                rows={4}
                                placeholder="เช่น สเปคสินค้า, จุดเด่น, การใช้งาน..."
                                value={form.description_th}
                                onChange={(e) =>
                                    setForm({ ...form, description_th: e.target.value })
                                }
                                className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 resize-y"
                            />
                        </div>

                        <details className="group">
                            <summary className="cursor-pointer text-xs font-semibold text-neutral-500 uppercase tracking-wider hover:text-indigo-700 transition select-none">
                                + Description (English) — optional
                            </summary>
                            <div className="space-y-2 mt-2">
                                <textarea
                                    id="prod-desc-en"
                                    rows={4}
                                    placeholder="e.g. specs, key features, use cases..."
                                    value={form.description_en}
                                    onChange={(e) =>
                                        setForm({ ...form, description_en: e.target.value })
                                    }
                                    className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 resize-y"
                                />
                            </div>
                        </details>

                        {/* ── Category + Brand ────────────────────────── */}
                        <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-2">
                                <Label htmlFor="prod-cat" className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                    <Package size={12} /> หมวดหมู่
                                </Label>
                                <select
                                    id="prod-cat"
                                    className={selectClass}
                                    value={form.category_id ?? ''}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            category_id: e.target.value || null,
                                        })
                                    }
                                >
                                    <option value="">— ไม่ระบุ —</option>
                                    {categoryOptions.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.label}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="prod-brand" className="text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                    แบรนด์
                                </Label>
                                <Input
                                    id="prod-brand"
                                    type="text"
                                    placeholder="เช่น Bosch, 3M"
                                    value={form.brand}
                                    onChange={(e) => setForm({ ...form, brand: e.target.value })}
                                />
                            </div>
                        </div>

                        {/* ── Price + Cost + Unit ─────────────────────── */}
                        <div className="grid grid-cols-3 gap-3">
                            <div className="space-y-2">
                                <Label htmlFor="prod-price" className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                    <DollarSign size={12} /> ราคาขาย (฿)
                                </Label>
                                <Input
                                    id="prod-price"
                                    type="number"
                                    required
                                    min="0"
                                    step="0.01"
                                    value={form.price}
                                    onChange={(e) =>
                                        setForm({ ...form, price: Number(e.target.value) })
                                    }
                                    className="tabular-nums"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="prod-cost" className="text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                    ต้นทุน (฿)
                                </Label>
                                <Input
                                    id="prod-cost"
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={form.cost}
                                    onChange={(e) =>
                                        setForm({ ...form, cost: Number(e.target.value) })
                                    }
                                    className="tabular-nums"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="prod-unit" className="text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                    หน่วย
                                </Label>
                                <select
                                    id="prod-unit"
                                    className={selectClass}
                                    value={form.unit}
                                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                                >
                                    {UNITS.map((u) => (
                                        <option key={u} value={u}>
                                            {u}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        {/* ── Stock ───────────────────────────────────── */}
                        <div className="grid grid-cols-3 gap-3">
                            <div className="space-y-2">
                                <Label htmlFor="prod-qty" className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                    <Hash size={12} /> {isNew ? 'จำนวนเริ่มต้น' : 'จำนวนคงเหลือ'}
                                </Label>
                                <Input
                                    id="prod-qty"
                                    type="number"
                                    required
                                    min="0"
                                    value={form.initial_quantity}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            initial_quantity: Number(e.target.value),
                                        })
                                    }
                                    className="tabular-nums"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="prod-reorder" className="text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                    จุดสั่งซื้อใหม่
                                </Label>
                                <Input
                                    id="prod-reorder"
                                    type="number"
                                    required
                                    min="0"
                                    value={form.reorder_level}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            reorder_level: Number(e.target.value),
                                        })
                                    }
                                    className="tabular-nums"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label
                                    htmlFor="prod-moq"
                                    className="text-xs font-semibold text-neutral-700 uppercase tracking-wider"
                                    title="AI จะแจ้งให้ลูกค้าว่าสั่งขั้นต่ำกี่ชิ้น หลังบอกราคา"
                                >
                                    ขั้นต่ำ/ออเดอร์
                                </Label>
                                <Input
                                    id="prod-moq"
                                    type="number"
                                    required
                                    min="1"
                                    value={form.min_order_qty}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            min_order_qty: Math.max(1, Number(e.target.value)),
                                        })
                                    }
                                    className="tabular-nums"
                                />
                            </div>
                        </div>

                        {/* ── Discount ───────────────────────────────── */}
                        <div className="space-y-2">
                            <Label
                                htmlFor="prod-discount"
                                className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700 uppercase tracking-wider flex-wrap"
                            >
                                <Percent size={12} /> ส่วนลด
                                {form.discount_value > 0 && form.price > 0 && (
                                    <span className="font-normal normal-case tracking-normal flex items-baseline gap-1.5">
                                        <span className="text-neutral-500">— ราคาตั้ง</span>
                                        <span className="line-through text-neutral-400 tabular-nums">
                                            ฿
                                            {form.price.toLocaleString('th-TH', {
                                                maximumFractionDigits: 2,
                                            })}
                                        </span>
                                        <span className="text-neutral-500">ขายจริง</span>
                                        <span className="text-rose-600 font-semibold tabular-nums">
                                            ฿
                                            {Math.max(
                                                0,
                                                form.discount_type === 'percent'
                                                    ? form.price * (1 - form.discount_value / 100)
                                                    : form.price - form.discount_value,
                                            ).toLocaleString('th-TH', { maximumFractionDigits: 2 })}
                                        </span>
                                    </span>
                                )}
                            </Label>
                            <div className="flex gap-2">
                                <Input
                                    id="prod-discount"
                                    type="number"
                                    min="0"
                                    step={form.discount_type === 'percent' ? '1' : '0.01'}
                                    max={form.discount_type === 'percent' ? 100 : undefined}
                                    placeholder="0"
                                    value={form.discount_value}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            discount_value: Number(e.target.value),
                                        })
                                    }
                                    className="tabular-nums flex-1"
                                />
                                {/* Segment toggle: ฿ | % */}
                                <div
                                    className="inline-flex h-9 items-center gap-0.5 rounded-md border border-neutral-200 bg-neutral-50 p-0.5"
                                    role="group"
                                    aria-label="ประเภทส่วนลด"
                                >
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setForm({ ...form, discount_type: 'fixed' })
                                        }
                                        aria-pressed={form.discount_type === 'fixed'}
                                        className={cn(
                                            'h-full min-w-[44px] px-2.5 rounded text-sm font-semibold transition',
                                            form.discount_type === 'fixed'
                                                ? 'bg-white shadow-sm text-indigo-700 border border-indigo-200'
                                                : 'text-neutral-500 hover:text-neutral-900',
                                        )}
                                    >
                                        ฿
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setForm({ ...form, discount_type: 'percent' })
                                        }
                                        aria-pressed={form.discount_type === 'percent'}
                                        className={cn(
                                            'h-full min-w-[44px] px-2.5 rounded text-sm font-semibold transition',
                                            form.discount_type === 'percent'
                                                ? 'bg-white shadow-sm text-indigo-700 border border-indigo-200'
                                                : 'text-neutral-500 hover:text-neutral-900',
                                        )}
                                    >
                                        %
                                    </button>
                                </div>
                            </div>
                            <p className="text-[11px] text-neutral-500">
                                {form.discount_type === 'percent'
                                    ? 'ลดเป็นเปอร์เซ็นต์ของราคาขาย (0–100)'
                                    : 'ลดเป็นจำนวนบาท หักจากราคาขาย'}
                            </p>
                        </div>

                        {/* ── Weight ──────────────────────────────────── */}
                        <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-2">
                                <Label htmlFor="prod-weight" className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                    <Weight size={12} /> น้ำหนัก (kg)
                                </Label>
                                <Input
                                    id="prod-weight"
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    placeholder="0.00"
                                    value={form.weight_kg}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            weight_kg: Number(e.target.value),
                                        })
                                    }
                                    className="tabular-nums"
                                />
                            </div>
                        </div>

                        {/* ── Feature tags ────────────────────────────── */}
                        <div className="space-y-2">
                            <Label className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700 uppercase tracking-wider">
                                <Star size={12} /> Feature
                                {form.feature_tags.length > 0 && (
                                    <span className="font-normal text-neutral-500 normal-case tracking-normal">
                                        ({form.feature_tags.length} ที่เลือก)
                                    </span>
                                )}
                            </Label>
                            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 rounded-md border border-neutral-200 bg-neutral-50 p-3">
                                {/* "ไม่แสดง" — exclusive: selecting clears all other tags. */}
                                <FeatureCheckbox
                                    label={FEATURE_TAG_NONE}
                                    checked={form.feature_tags.length === 0}
                                    onChange={() =>
                                        setForm((f) => ({ ...f, feature_tags: [] }))
                                    }
                                    accent="muted"
                                />
                                {FEATURE_TAG_OPTIONS.map((tag) => {
                                    const checked = form.feature_tags.includes(tag);
                                    return (
                                        <FeatureCheckbox
                                            key={tag}
                                            label={tag}
                                            checked={checked}
                                            onChange={() =>
                                                setForm((f) => ({
                                                    ...f,
                                                    feature_tags: checked
                                                        ? f.feature_tags.filter((t) => t !== tag)
                                                        : [...f.feature_tags, tag],
                                                }))
                                            }
                                        />
                                    );
                                })}
                            </div>
                            <p className="text-[11px] text-neutral-500">
                                เลือกได้มากกว่า 1 รายการ — ติ๊ก "{FEATURE_TAG_NONE}" เพื่อไม่ให้แสดง
                            </p>
                        </div>

                        {/* ── Storefront Step 3 Special Options ────────── */}
                        <StorefrontOptionsEditor
                            value={form.storefront_options}
                            onChange={(next) =>
                                setForm((f) => ({ ...f, storefront_options: next }))
                            }
                            productName={form.name_th}
                        />
                    </div>

                    {/* Footer */}
                    <DialogFooter
                        className={cn(
                            'px-6 py-4 border-t border-neutral-200 bg-neutral-50 gap-2',
                            uploadingCount > 0 && 'opacity-60 pointer-events-none',
                        )}
                    >
                        <Button
                            type="button"
                            variant="outline"
                            onClick={onClose}
                            disabled={saving}
                        >
                            ยกเลิก
                        </Button>
                        <Button
                            type="submit"
                            disabled={saving || uploadingCount > 0}
                            className="gap-2 bg-indigo-500 hover:bg-indigo-600"
                        >
                            {saving && <Loader2 size={14} className="animate-spin" />}
                            {saving
                                ? 'กำลังบันทึก...'
                                : isCopy
                                  ? 'สร้างสำเนา'
                                  : isEdit
                                    ? 'บันทึก'
                                    : 'เพิ่มสินค้า'}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

// ─── FeatureCheckbox ──────────────────────────────────────────────────────────
// Custom checkbox styled to match the rest of the form.
// `accent="muted"` is used for "ไม่แสดง" (neutral grey) vs. the default
// indigo for actual feature tags.

interface FeatureCheckboxProps {
    label: string;
    checked: boolean;
    onChange: () => void;
    accent?: 'indigo' | 'muted';
}

function FeatureCheckbox({ label, checked, onChange, accent = 'indigo' }: FeatureCheckboxProps) {
    const isMuted = accent === 'muted';
    return (
        <label
            className={cn(
                'flex items-center gap-2 px-2.5 py-1.5 rounded-md border cursor-pointer transition select-none text-sm',
                checked
                    ? isMuted
                        ? 'border-neutral-300 bg-white text-neutral-900 ring-1 ring-neutral-300'
                        : 'border-indigo-300 bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200'
                    : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300 hover:bg-neutral-50',
            )}
        >
            <input
                type="checkbox"
                checked={checked}
                onChange={onChange}
                className={cn(
                    'h-4 w-4 rounded border-neutral-300 focus:ring-2 focus:ring-offset-0',
                    isMuted ? 'accent-neutral-700' : 'accent-indigo-500',
                )}
            />
            <span className="truncate">{label}</span>
        </label>
    );
}
