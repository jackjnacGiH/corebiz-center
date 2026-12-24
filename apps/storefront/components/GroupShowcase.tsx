"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import CatalogImage from "@/components/CatalogImage";
import TierPrice from "@/components/TierPrice";
import { useCartActions } from "@/components/cart/CartProvider";
import type { CatalogImageVariant } from "@/lib/catalogImages";
import { effectivePrice, formatTHB } from "@/lib/format";
import type {
  GroupShowcaseConfig,
  ParsedGroupVariant,
  ShowcaseGritStage,
} from "@/lib/groupShowcase";
import {
  buildShowcaseMatrix,
  extractProductBullets,
  formatGroupVariantHeading,
  isBkkModelDropdownPilot,
  resolveProductOptionPicker,
  shouldShowShowcaseInfographic,
  shouldUseFullWidthGroupLayout,
  sortShowcaseVariants,
} from "@/lib/groupShowcase";
import { isSupplierStockHidden } from "@/components/ui";
import type { SGroup, SProduct } from "@/lib/products";

const INITIAL_VISIBLE_TABLE_ROWS = 20;

type GallerySlide = {
  id: string;
  label: string;
  title: string;
  alt: string;
  source: string;
  src: string;
  variant?: CatalogImageVariant;
};

type MatrixMode = "compact" | "detailed";

function stageForVariant(stages: ShowcaseGritStage[], v: ParsedGroupVariant): ShowcaseGritStage | null {
  if (!v.hasGrit) return stages[0] ?? null;
  return stages.find((s) => v.grit >= s.range[0] && v.grit <= s.range[1]) ?? null;
}

function VariantStockBadge({
  inStock,
  stockQty,
  spec,
}: {
  inStock: boolean;
  stockQty?: number;
  spec?: Record<string, unknown> | null;
}) {
  const isSupplier = spec?.is_supplier_item === true;
  const stockMode = typeof spec?.supplier_stock_mode === "string" ? spec.supplier_stock_mode : undefined;
  const qty = typeof stockQty === "number" ? stockQty : inStock ? 1 : 0;
  if (stockMode === "inquire_only") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold text-[#0879BD] shadow-sm">
        ✦ สอบถามสต็อก
      </span>
    );
  }
  if (inStock && qty > 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-green-200 bg-green-50 px-3 py-1 text-xs font-semibold text-green-700 shadow-sm">
        {isSupplier || spec?.supplier_stock_mode === "in_stock_unbounded" ? "● พร้อมจัดส่ง" : "● พร้อมส่ง"}
      </span>
    );
  }
  if (isSupplier) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold text-[#0879BD] shadow-sm">
        ✦ สั่งจอง / สอบถามสต็อก
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 shadow-sm">
      ✦ สั่งผลิต
    </span>
  );
}

export function HolePatternIcon({
  pattern,
  active = false,
}: {
  pattern: "none" | "5" | "6" | "8" | "multi" | "custom";
  active?: boolean;
}) {
  if (pattern === "custom") {
    return (
      <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
        <rect
          x="3"
          y="3"
          width="26"
          height="26"
          rx="8"
          fill={active ? "#E0F2FE" : "#F0F9FF"}
          stroke={active ? "#0C3C63" : "#0879BD"}
          strokeWidth="1.6"
        />
        <path
          d="M10 11.5h12M10 16h12M10 20.5h8"
          stroke={active ? "#0C3C63" : "#0879BD"}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <circle cx="21.5" cy="20.5" r="2.2" fill={active ? "#0C3C63" : "#1696F4"} />
      </svg>
    );
  }

  const ringDots = (count: number, r: number, dotR = 1.6) =>
    Array.from({ length: count }, (_, idx) => {
      const angle = (idx * 2 * Math.PI) / count - Math.PI / 2;
      return {
        cx: 16 + r * Math.cos(angle),
        cy: 16 + r * Math.sin(angle),
        r: dotR,
      };
    });

  const dots =
    pattern === "none"
      ? []
      : pattern === "5"
        ? ringDots(5, 8.2, 1.7)
        : pattern === "6"
          ? ringDots(6, 8.4, 1.6)
          : pattern === "8"
            ? ringDots(8, 8.6, 1.5)
            : [{ cx: 16, cy: 16, r: 1.7 }, ...ringDots(6, 5.4, 1.2), ...ringDots(10, 9.8, 1.25)];

  return (
    <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
      <circle
        cx="16"
        cy="16"
        r="13.5"
        fill={active ? "#FEF3C7" : "#FDE68A"}
        stroke={active ? "#0C3C63" : "#D97706"}
        strokeWidth="1.5"
      />
      {dots.map((d, i) => (
        <circle key={i} cx={d.cx} cy={d.cy} r={d.r} fill={active ? "#0C3C63" : "#78350F"} />
      ))}
    </svg>
  );
}

/**
 * Interactive visual-first product group showcase (white storefront theme).
 * Powers all 76+ catalog groups dynamically while keeping all SKU links and
 * guide/FAQ content in initial SSR HTML.
 */
export default function GroupShowcase({
  group,
  products,
  showcase,
  orgPhone,
  guideSlot,
}: {
  group: SGroup;
  products: SProduct[];
  showcase: GroupShowcaseConfig;
  orgPhone?: string | null;
  guideSlot?: ReactNode;
}) {
  const { add } = useCartActions();
  const variants = useMemo(() => sortShowcaseVariants(products, group.id), [products, group.id]);
  const matrix = useMemo(
    () => buildShowcaseMatrix(variants, showcase.gritStages),
    [variants, showcase.gritStages],
  );

  const defaultVariant = variants[0];
  const initialOptionPicker = defaultVariant
    ? resolveProductOptionPicker(defaultVariant.product, showcase.holeOptions)
    : null;
  const [selectedSize, setSelectedSize] = useState<string>(defaultVariant?.size ?? matrix.sizes[0] ?? "มาตรฐาน");
  const [selectedRowKey, setSelectedRowKey] = useState<string>(defaultVariant?.rowKey ?? "");
  const [selectedHoleId, setSelectedHoleId] = useState<string>(
    initialOptionPicker?.options[0]?.id ?? "",
  );
  const [activeSlideIndex, setActiveSlideIndex] = useState<number>(0);
  const [activeLayerIndex, setActiveLayerIndex] = useState<number>(0);
  const [stageFilterId, setStageFilterId] = useState<string | null>(null);
  const [matrixMode, setMatrixMode] = useState<MatrixMode>("compact");
  const [qty, setQty] = useState<number>(defaultVariant?.product.min_order_qty ?? 1);
  const [addedHero, setAddedHero] = useState<boolean>(false);
  const [addedRowSku, setAddedRowSku] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState<boolean>(false);
  const [tableQuery, setTableQuery] = useState<string>("");
  const [gritFilter, setGritFilter] = useState<string>("ALL");
  const [onlyInStock, setOnlyInStock] = useState<boolean>(false);
  const [showAllRows, setShowAllRows] = useState<boolean>(false);

  const useFullWidthTableLayout = shouldUseFullWidthGroupLayout(
    group.id,
    matrix.sizes.length,
    products.map((item) => item.category_slug),
  );

  const sizeVariants = useMemo(
    () => variants.filter((v) => v.size === selectedSize),
    [variants, selectedSize],
  );

  const activeVariant: ParsedGroupVariant = useMemo(() => {
    return (
      sizeVariants.find((v) => v.rowKey === selectedRowKey) ??
      sizeVariants[0] ??
      variants[0]
    );
  }, [sizeVariants, selectedRowKey, variants]);

  const groupShowInfographic = shouldShowShowcaseInfographic(showcase, products[0]);

  const slides: GallerySlide[] = useMemo(() => {
    const out: GallerySlide[] = [];
    const seenSrc = new Set<string>();
    const selectedLabel = matrix.sizeLabels[selectedSize] ?? selectedSize;

    const primarySizeRep =
      activeVariant?.product.images?.[0]
        ? activeVariant
        : variants.find((v) => v.size === selectedSize && v.product.images?.[0]);
    if (primarySizeRep?.product.images?.[0]) {
      const src = primarySizeRep.product.images[0];
      seenSrc.add(src);
      const repBrand = primarySizeRep.product.brand?.trim();
      const seoPrefix = `${group.name}${repBrand ? ` (${repBrand})` : ""}`;
      out.push({
        id: `size-${selectedSize}`,
        label: matrix.sizes.length > 1 ? selectedLabel : "รูปสินค้าหลัก",
        title:
          matrix.sizes.length > 1
            ? useFullWidthTableLayout
              ? `รูปสินค้าจริง ${selectedLabel}`
              : `รูปสินค้าจริงขนาด ${selectedLabel}`
            : `รูปสินค้าจริง ${group.name}`,
        alt:
          matrix.sizes.length > 1
            ? `${seoPrefix} — ${selectedLabel} มุมที่ 1`
            : `${seoPrefix} — มุมที่ 1`,
        source: primarySizeRep.product.spec?.is_supplier_item === true ? "ภาพสินค้าจากผู้ผลิต" : "ภาพจริงจากคลัง JNAC",
        src,
        variant: primarySizeRep.product.card_image,
      });
    }

    if (groupShowInfographic) {
      out.push({
        id: "infographic",
        label: "อินโฟกราฟิก",
        title: showcase.infographicCaption,
        alt: showcase.infographicAlt || `ภาพสเปกสินค้า ${group.name} — J-NaC Online`,
        source: showcase.infographicSourceLabel,
        src: showcase.infographicSrc,
      });
      seenSrc.add(showcase.infographicSrc);
    }

    for (const sz of matrix.sizes) {
      if (sz === selectedSize) continue;
      const rep = variants.find((v) => v.size === sz && v.product.images?.[0]);
      const src = rep?.product.images?.[0];
      const lbl = matrix.sizeLabels[sz] ?? sz;
      if (rep && src && !seenSrc.has(src)) {
        seenSrc.add(src);
        const repBrand = rep.product.brand?.trim();
        const seoPrefix = `${group.name}${repBrand ? ` (${repBrand})` : ""}`;
        out.push({
          id: `size-${sz}`,
          label: lbl,
          title: useFullWidthTableLayout ? `รูปสินค้าจริง ${lbl}` : `รูปสินค้าจริงขนาด ${lbl}`,
          alt: `${seoPrefix} — ${lbl}`,
          source: rep.product.spec?.is_supplier_item === true ? "ภาพสินค้าจากผู้ผลิต" : "ภาพจริงจากคลัง JNAC",
          src,
          variant: rep.product.card_image,
        });
      }
      if (out.length >= 4) break;
    }

    let detailCount = 0;
    for (const v of variants) {
      for (const img of v.product.images ?? []) {
        if (seenSrc.has(img)) continue;
        seenSrc.add(img);
        detailCount += 1;
        const vBrand = v.product.brand?.trim();
        const seoPrefix = `${group.name}${vBrand ? ` (${vBrand})` : ""}`;
        out.push({
          id: `detail-${detailCount}`,
          label: `มุมที่ ${detailCount + 1}`,
          title: `${seoPrefix} — มุมที่ ${detailCount + 1}`,
          alt: `${seoPrefix} — มุมที่ ${detailCount + 1}`,
          source: v.product.spec?.is_supplier_item === true ? "ภาพสินค้าจากผู้ผลิต" : "ภาพประกอบจากคลัง JNAC",
          src: img,
        });
        if (detailCount >= 3 || out.length >= 6) break;
      }
      if (detailCount >= 3 || out.length >= 6) break;
    }

    return out;
  }, [variants, matrix.sizes, matrix.sizeLabels, selectedSize, activeVariant, showcase, group.name, groupShowInfographic, useFullWidthTableLayout]);

  if (!activeVariant) return null;

  const p = activeVariant.product;
  const activeOptionPicker = resolveProductOptionPicker(p, showcase.holeOptions);
  const effectiveHole = activeOptionPicker
    ? activeOptionPicker.options.find((h) => h.id === selectedHoleId) ?? activeOptionPicker.options[0]
    : null;
  const skuBullets = extractProductBullets(p.description_th, p.name_th);
  const liveWeightKg = Number(p.weight_kg);
  const hasWeight = Number.isFinite(liveWeightKg) && liveWeightKg > 0;
  const unit = p.unit ?? "ชิ้น";
  const effPrice = effectivePrice(p);
  const listPrice = Number(p.price || 0);
  const hasDiscount = effPrice < listPrice && listPrice > 0;
  const savePct = hasDiscount ? Math.round(((listPrice - effPrice) / listPrice) * 100) : 0;
  const moq = p.min_order_qty ?? 1;
  const qtyStep = moq >= 100 ? 100 : moq >= 10 ? 10 : 1;
  const effectiveQty = Math.max(moq, qty);
  const activeStage = stageForVariant(showcase.gritStages, activeVariant);
  const currentSlide = slides[activeSlideIndex] ?? slides[0];
  const activeLayer = showcase.layers[activeLayerIndex] ?? showcase.layers[0];
  const skuHref = `/p/${encodeURIComponent(p.sku.trim())}`;
  const activeSizeMeta = showcase.sizeSpecs.find((s) => s.size === activeVariant.size);

  const activeStageObj = stageFilterId
    ? showcase.gritStages.find((s) => s.id === stageFilterId) ?? null
    : null;

  const filteredMatrixRows = activeStageObj
    ? matrix.rows.filter((r) => r.hasGrit && r.grit >= activeStageObj.range[0] && r.grit <= activeStageObj.range[1])
    : matrix.rows;

  const filteredDetailedVariants = activeStageObj
    ? variants.filter((v) => v.hasGrit && v.grit >= activeStageObj.range[0] && v.grit <= activeStageObj.range[1])
    : variants;

  const availableNumericGrits = Array.from(
    new Set(variants.filter((v) => v.hasGrit).map((v) => v.grit)),
  ).sort((a, b) => a - b);

  const filteredTableVariants = useFullWidthTableLayout
    ? filteredDetailedVariants.filter((v) => {
        if (gritFilter !== "ALL") {
          const targetGrit = Number(gritFilter);
          if (!v.hasGrit || v.grit !== targetGrit) return false;
        }
        const item = v.product;
        if (onlyInStock) {
          const stockNum = typeof item.stock_qty === "number" ? item.stock_qty : item.in_stock ? 1 : 0;
          if (!item.in_stock || stockNum <= 0 || item.spec?.supplier_stock_mode === "backorder") {
            return false;
          }
        }
        const q = tableQuery.trim().toLowerCase();
        if (q) {
          const rawSpec = item.spec as Record<string, unknown> | null | undefined;
          const mfg = typeof rawSpec?.manufacturer_sku === "string" ? rawSpec.manufacturer_sku : "";
          const hay = `${item.sku} ${mfg} ${v.sizeLabel} ${v.rowLabel} ${item.name_th} ${item.name_en ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
    : filteredDetailedVariants;

  const visibleTableVariants = showAllRows
    ? filteredTableVariants
    : filteredTableVariants.slice(0, INITIAL_VISIBLE_TABLE_ROWS);

  const hasMultiSizes = matrix.sizes.length > 1;
  const stepTwoNum = hasMultiSizes ? "2." : "1.";
  const stepThreeNum = hasMultiSizes ? "3." : "2.";
  const sizeSummaryText = matrix.sizes
    .slice(0, 6)
    .map((s) => matrix.sizeLabels[s] ?? s)
    .join(", ") + (matrix.sizes.length > 6 ? ` (+${matrix.sizes.length - 6} ขนาด)` : "");

  const showSizeComparison = showcase.sizeSpecs.length >= 2 && showcase.sizeSpecs.length <= 3;

  function handleSelectSize(nextSize: string) {
    setSelectedSize(nextSize);
    setActiveSlideIndex(0);
    const candidate =
      variants.find((v) => v.size === nextSize && v.rowKey === selectedRowKey) ??
      variants.find((v) => v.size === nextSize && v.hasGrit && activeVariant.hasGrit && v.grit === activeVariant.grit) ??
      variants.find((v) => v.size === nextSize);
    if (candidate) {
      setSelectedRowKey(candidate.rowKey);
      setQty((prev) => Math.max(candidate.product.min_order_qty ?? 1, prev));
    }
  }

  function handleSelectRow(nextRowKey: string) {
    setSelectedRowKey(nextRowKey);
    setActiveSlideIndex(0);
    const candidate = variants.find((v) => v.size === selectedSize && v.rowKey === nextRowKey);
    if (candidate) {
      setQty((prev) => Math.max(candidate.product.min_order_qty ?? 1, prev));
    }
  }

  function handleAddHero() {
    add(
      {
        sku: p.sku,
        name: p.name_th,
        price: effPrice,
        listPrice,
        unit: p.unit,
        image: p.images?.[0] ?? null,
        moq,
        ...(effectiveHole ? { note: effectiveHole.label } : {}),
      },
      effectiveQty,
    );
    setAddedHero(true);
    setTimeout(() => setAddedHero(false), 1600);
  }

  function handleAddQuickSku(target: SProduct) {
    const targetMoq = target.min_order_qty ?? 1;
    const targetPicker = resolveProductOptionPicker(target, showcase.holeOptions);
    const chosenHole = targetPicker
      ? targetPicker.options.find((h) => h.id === selectedHoleId) ?? targetPicker.options[0]
      : null;
    add(
      {
        sku: target.sku,
        name: target.name_th,
        price: effectivePrice(target),
        listPrice: Number(target.price || 0),
        unit: target.unit,
        image: target.images?.[0] ?? null,
        moq: targetMoq,
        ...(chosenHole ? { note: chosenHole.label } : {}),
      },
      targetMoq,
    );
    setAddedRowSku(target.sku);
    setTimeout(() => setAddedRowSku((prev) => (prev === target.sku ? null : prev)), 1400);
  }

  function handleFilterStage(stageId: string) {
    setStageFilterId((prev) => (prev === stageId ? null : stageId));
    document.getElementById("sku-overview-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="mt-8 space-y-10">
      {/* SECTION 1: HERO VISUAL GALLERY + VARIANT QUICK-ORDER PANEL */}
      <section
        className={
          useFullWidthTableLayout
            ? "grid md:grid-cols-12 gap-6 lg:gap-8 items-start"
            : "grid lg:grid-cols-12 gap-6 lg:gap-10 items-start"
        }
      >
        {/* Left: Visual Gallery */}
        <div
          className={
            useFullWidthTableLayout
              ? "md:col-span-5 space-y-3 min-w-0 w-full"
              : "lg:col-span-6 space-y-3 min-w-0"
          }
        >
          <div
            className={`relative rounded-2xl border border-neutral-200 bg-white overflow-hidden flex items-center justify-center shadow-xs ${
              useFullWidthTableLayout ? "aspect-[5/4]" : "aspect-square"
            }`}
          >
            {currentSlide ? (
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                aria-label={`ขยายภาพ ${currentSlide.title}`}
                className={
                  useFullWidthTableLayout
                    ? "w-full h-full flex items-center justify-center cursor-zoom-in p-2 sm:p-4"
                    : "w-full h-full flex items-center justify-center cursor-zoom-in p-3 sm:p-5"
                }
              >
                <CatalogImage
                  src={currentSlide.src}
                  alt={currentSlide.alt}
                  variant={currentSlide.variant}
                  priority
                  sizes="(min-width: 1024px) 580px, 100vw"
                  className="w-full h-full object-contain"
                />
              </button>
            ) : (
              <span className="text-neutral-400 text-sm">ไม่มีรูปสินค้า</span>
            )}

            <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap gap-2">
              {activeVariant.sizeLabel !== "มาตรฐาน" && (
                <span className="rounded-full bg-[#0C3C63] text-white px-3 py-1 text-xs font-bold shadow">
                  {activeSizeMeta
                    ? `ขนาด ${activeSizeMeta.label} (${activeSizeMeta.mmLabel})`
                    : `${useFullWidthTableLayout ? "รุ่น" : "ขนาด"} ${activeVariant.sizeLabel}`}
                </span>
              )}
              <VariantStockBadge inStock={p.in_stock} stockQty={p.stock_qty} spec={p.spec} />
            </div>

            {currentSlide && (
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                className="absolute bottom-3 right-3 rounded-xl bg-neutral-900/80 text-white px-3 py-1.5 text-xs font-semibold hover:bg-neutral-900 transition"
              >
                ขยายภาพใหญ่
              </button>
            )}
          </div>

          {currentSlide && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-white px-3.5 py-2.5 text-xs">
              <span className="font-semibold text-neutral-900">{currentSlide.title}</span>
              <span className="text-neutral-500">{currentSlide.source}</span>
            </div>
          )}

          {slides.length > 1 && (
            <div
              className={
                useFullWidthTableLayout
                  ? "grid grid-cols-2 sm:grid-cols-4 gap-2.5"
                  : "grid grid-cols-3 sm:grid-cols-6 gap-2.5"
              }
            >
              {slides.map((slide, idx) => {
                const active = idx === activeSlideIndex;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => setActiveSlideIndex(idx)}
                    className={`flex flex-col h-full w-full rounded-xl border p-1.5 bg-white text-center transition ${
                      active
                        ? "border-[#1696F4] ring-2 ring-[#1696F4]/30"
                        : "border-neutral-200 opacity-85 hover:opacity-100"
                    }`}
                  >
                    <div className="w-full aspect-square overflow-hidden rounded-lg flex items-center justify-center bg-neutral-50">
                      <CatalogImage
                        src={slide.src}
                        alt={slide.alt}
                        variant={slide.variant}
                        sizes="120px"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="mt-1 text-xs font-bold text-neutral-800 truncate">{slide.label}</div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Quick-Order Decision Panel */}
        <div
          className={
            useFullWidthTableLayout
              ? "md:col-span-7 space-y-4 min-w-0"
              : "lg:col-span-6 space-y-5 min-w-0"
          }
        >
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="rounded-md bg-[#0C3C63] px-2.5 py-1 text-xs font-bold text-white tracking-wide">
                {showcase.brandBadge}
              </span>
              <span className="rounded-md bg-sky-50 border border-sky-200 px-2.5 py-1 text-xs font-bold text-[#0879BD]">
                {showcase.highlightBadge}
              </span>
              <span className="rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs font-mono font-semibold text-neutral-700">
                SKU: {p.sku}
              </span>
              <Link
                href={skuHref}
                className="text-xs font-bold text-[#0879BD] underline underline-offset-4 hover:text-[#0C3C63]"
              >
                หน้าสินค้าเดี่ยว ↗
              </Link>
            </div>

            <h2 className="text-xl sm:text-2xl font-extrabold text-neutral-900 tracking-tight leading-snug">
              {isBkkModelDropdownPilot(group.id) ? formatGroupVariantHeading(p.name_th) : p.name_th}
            </h2>
            <p className="mt-1 text-xs text-neutral-500">
              {p.name_en ? `${p.name_en} · ` : ""}
              {showcase.subtitleNote}
            </p>
          </div>

          {/* Dynamic Price + Box Summary Card */}
          <div className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <span className="text-3xl font-extrabold text-[#1696F4] tabular-nums">
                  {formatTHB(effPrice)}
                </span>
                {p.unit && <span className="text-sm text-neutral-500">/ {p.unit}</span>}
                {hasDiscount && (
                  <>
                    <span className="text-base text-neutral-400 line-through tabular-nums">
                      {formatTHB(listPrice)}
                    </span>
                    <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                      ประหยัด {savePct}%
                    </span>
                  </>
                )}
              </div>
              <span className="text-xs text-neutral-500">ยังไม่รวมภาษีมูลค่าเพิ่ม 7%</span>
            </div>

            <p className="text-xs font-medium">
              {p.spec?.supplier_stock_mode === "inquire_only" ? (
                <span className="text-[#0879BD]">
                  ✦ สอบถามสต็อก (ยืนยันราคาและกำหนดส่งในใบเสนอราคา)
                </span>
              ) : p.in_stock && p.stock_qty > 0 ? (
                <span className="text-green-700">
                  {isSupplierStockHidden(p.spec)
                    ? "● พร้อมจัดส่ง"
                    : `● พร้อมขาย ${p.stock_qty.toLocaleString("en-US")} ${unit}`}
                </span>
              ) : p.spec?.is_supplier_item === true ? (
                <span className="text-[#0879BD]">
                  ✦ สั่งจอง / สอบถามสต็อก (ยืนยันราคาและกำหนดส่งในใบเสนอราคา)
                </span>
              ) : (
                <span className="text-amber-700">
                  ✦ สั่งผลิต (ยืนยันราคาและกำหนดส่งในใบเสนอราคา)
                </span>
              )}
            </p>

            <TierPrice product={p} price={effPrice} />

            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-neutral-100 text-xs">
              <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-2.5">
                {showcase.boxQty > 1 ? (
                  <>
                    <div className="text-neutral-500">ยกกล่อง ({showcase.boxQty} {unit})</div>
                    <div className="font-extrabold text-neutral-900 text-sm mt-0.5 tabular-nums">
                      {formatTHB(effPrice * showcase.boxQty)}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-neutral-500">หน่วยจำหน่าย</div>
                    <div className="font-extrabold text-neutral-900 text-sm mt-0.5">
                      1 {unit} (ปลีก/ส่ง)
                    </div>
                  </>
                )}
              </div>
              <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-2.5">
                <div className="text-neutral-500">สั่งขั้นต่ำ (MOQ)</div>
                <div className="font-extrabold text-neutral-900 text-sm mt-0.5">
                  {moq.toLocaleString("en-US")} {unit}
                </div>
              </div>
              <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-2.5">
                {showcase.cartonQty > 1 ? (
                  <>
                    <div className="text-neutral-500">บรรจุลัง / น้ำหนัก</div>
                    <div className="font-extrabold text-neutral-900 text-sm mt-0.5">
                      {showcase.cartonQty} {unit}/ลัง
                      {hasWeight ? ` · ${liveWeightKg} กก.` : ""}
                    </div>
                  </>
                ) : hasWeight ? (
                  <>
                    <div className="text-neutral-500">น้ำหนัก / ตัวเลือก</div>
                    <div className="font-extrabold text-neutral-900 text-sm mt-0.5">
                      {liveWeightKg} กก. · {variants.length} SKU
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-neutral-500">ตัวเลือกทั้งหมด</div>
                    <div className="font-extrabold text-neutral-900 text-sm mt-0.5">
                      {variants.length} SKU
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {useFullWidthTableLayout ? (
            <div className="rounded-2xl border border-neutral-200 bg-white p-3.5 sm:p-4 space-y-2.5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-neutral-800">
                  เลือกด่วนด้านขวา ({showcase.primaryDimLabel} &amp; {showcase.secondaryDimLabel})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    document
                      .getElementById("sku-overview-section")
                      ?.scrollIntoView({ behavior: "smooth", block: "start" })
                  }
                  className="font-bold text-[#0879BD] hover:text-[#0C3C63] underline underline-offset-2"
                >
                  ดูตารางครบทุก SKU ด้านล่าง ({variants.length}) ↓
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                <div className="sm:col-span-7">
                  <select
                    aria-label={showcase.primaryDimLabel}
                    value={selectedSize}
                    onChange={(e) => handleSelectSize(e.target.value)}
                    className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs font-bold text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#1696F4]"
                  >
                    {matrix.sizes.map((sz) => {
                      const sample = variants.find((v) => v.size === sz);
                      const szMeta = showcase.sizeSpecs.find((s) => s.size === sz);
                      const label = szMeta
                        ? `${szMeta.label} (${szMeta.mmLabel})`
                        : (matrix.sizeLabels[sz] ?? sz);
                      const priceTag = sample ? ` · ${formatTHB(effectivePrice(sample.product))}` : "";
                      return (
                        <option key={sz} value={sz}>
                          {label}
                          {priceTag}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div className="sm:col-span-5 flex flex-wrap gap-1.5">
                  {sizeVariants.map((v) => {
                    const active = v.rowKey === activeVariant.rowKey;
                    return (
                      <button
                        key={v.product.sku}
                        type="button"
                        onClick={() => handleSelectRow(v.rowKey)}
                        className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                          active
                            ? "border-[#0C3C63] bg-[#0C3C63] text-white"
                            : "border-neutral-200 bg-neutral-50 text-neutral-800 hover:border-[#1696F4]"
                        }`}
                      >
                        {v.rowLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <>
          {/* Step 1: Size Picker OR Single-Size Spec Pill */}
          {hasMultiSizes ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold uppercase tracking-wider text-neutral-600">
                  1. {showcase.primaryDimLabel}
                </span>
                <span className="text-neutral-500">มีทั้งหมด {matrix.sizes.length} ขนาด</span>
              </div>
              <div
                className={`grid gap-2.5 ${
                  matrix.sizes.length <= 2
                    ? "grid-cols-2"
                    : matrix.sizes.length <= 4
                      ? "grid-cols-2"
                      : "grid-cols-2 sm:grid-cols-3"
                }`}
              >
                {matrix.sizes.map((sz) => {
                  const sample = variants.find((v) => v.size === sz);
                  const szMeta = showcase.sizeSpecs.find((s) => s.size === sz);
                  const samplePrice = sample ? effectivePrice(sample.product) : 0;
                  const active = sz === selectedSize;
                  const displayLabel = szMeta
                    ? `${szMeta.label} (${szMeta.mmLabel})`
                    : (matrix.sizeLabels[sz] ?? sz);
                  return (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => handleSelectSize(sz)}
                      className={`rounded-xl border p-3 text-left transition ${
                        active
                          ? "border-[#1696F4] bg-sky-50 ring-2 ring-[#1696F4]/25"
                          : "border-neutral-200 bg-white hover:border-[#1696F4]/60"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-extrabold text-neutral-900 truncate">
                          {displayLabel}
                        </span>
                        {sample && (
                          <span className="text-xs font-bold text-[#0879BD] tabular-nums shrink-0">
                            {formatTHB(samplePrice)}
                          </span>
                        )}
                      </div>
                      {sample && showcase.boxQty > 1 && (
                        <div className="mt-1 text-xs text-neutral-500 tabular-nums">
                          ยกกล่อง ({showcase.boxQty} {sample.product.unit ?? "ชิ้น"}): {formatTHB(samplePrice * showcase.boxQty)}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            activeVariant.sizeLabel !== "มาตรฐาน" && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-neutral-600">{showcase.primaryDimLabel}:</span>
                  <span className="rounded-md bg-white border border-neutral-200 px-2.5 py-0.5 font-extrabold text-[#0C3C63]">
                    {activeSizeMeta
                      ? `${activeSizeMeta.label} (${activeSizeMeta.mmLabel})`
                      : activeVariant.sizeLabel}
                  </span>
                </div>
                <span className="text-neutral-500">ครบ {variants.length} รายการในกลุ่มนี้</span>
              </div>
            )
          )}

          {/* Step 2: Numeric Grit / Density Picker */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold uppercase tracking-wider text-neutral-600">
                {stepTwoNum} {showcase.secondaryDimLabel} ({showcase.gritRangeLabel})
              </span>
              {activeStage && (
                <span className="font-semibold text-[#0879BD]">
                  {activeStage.label} · {activeStage.title}
                </span>
              )}
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-6 gap-2">
              {sizeVariants.map((v) => {
                const active = v.rowKey === activeVariant.rowKey;
                const st = stageForVariant(showcase.gritStages, v);
                return (
                  <button
                    key={v.product.sku}
                    type="button"
                    onClick={() => handleSelectRow(v.rowKey)}
                    className={`rounded-xl border py-2 px-2 text-center transition ${
                      active
                        ? "border-[#0C3C63] bg-[#0C3C63] text-white font-extrabold shadow-sm"
                        : "border-neutral-200 bg-white text-neutral-800 font-semibold hover:border-[#1696F4] hover:bg-sky-50/40"
                    }`}
                  >
                    <div className="text-sm leading-tight">{v.rowLabel}</div>
                    <div className={`text-[11px] mt-0.5 truncate ${active ? "text-sky-100" : "text-neutral-500"}`}>
                      {v.rowSubLabel ?? st?.shortLabel ?? "ทั่วไป"}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
            </>
          )}

          {/* Step 3: Configurable Special Option Picker (per-SKU override or family default) */}
          {activeOptionPicker && effectiveHole && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold uppercase tracking-wider text-neutral-600">
                  {stepThreeNum} {activeOptionPicker.label} (แสดงในวงเล็บต่อท้ายรายการ)
                </span>
                <span className="font-semibold text-[#0879BD]">
                  ที่เลือก: {effectiveHole.label}
                </span>
              </div>
              <div
                className={`grid gap-2 ${
                  activeOptionPicker.options.length <= 2
                    ? "grid-cols-2"
                    : activeOptionPicker.options.length === 3
                      ? "grid-cols-2 sm:grid-cols-3"
                      : activeOptionPicker.options.length === 4
                        ? "grid-cols-2 sm:grid-cols-4"
                        : "grid-cols-2 sm:grid-cols-5"
                }`}
              >
                {activeOptionPicker.options.map((hole) => {
                  const active = hole.id === effectiveHole.id;
                  return (
                    <button
                      key={hole.id}
                      type="button"
                      onClick={() => setSelectedHoleId(hole.id)}
                      className={`rounded-xl border p-2.5 text-left flex sm:flex-col items-center sm:items-start gap-2 transition ${
                        active
                          ? "border-[#0C3C63] bg-sky-50 ring-2 ring-[#1696F4]/30"
                          : "border-neutral-200 bg-white hover:border-[#1696F4]/60"
                      }`}
                    >
                      <HolePatternIcon pattern={hole.pattern} active={active} />
                      <div className="min-w-0">
                        <div className={`text-xs font-extrabold ${active ? "text-[#0C3C63]" : "text-neutral-900"}`}>
                          {hole.label}
                        </div>
                        <div className="text-[11px] text-neutral-500 leading-tight mt-0.5">
                          {hole.recommendedFor}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-xs text-neutral-700">
                <strong>ตัวเลือกที่จะต่อท้ายชื่อสินค้าในใบเสนอราคา:</strong> ({effectiveHole.label}) — {effectiveHole.desc}
              </div>
            </div>
          )}

          {/* Key 4-card Quick Specs (100% dynamic per product family) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            {showcase.quickSpecs.map((qs) => (
              <div key={qs.label} className="rounded-xl border border-neutral-200 bg-white p-2.5">
                <div className="text-neutral-500">{qs.label}</div>
                <div className="font-bold text-neutral-900 mt-0.5">{qs.value}</div>
              </div>
            ))}
          </div>

          {/* Quantity + Real Cart Action */}
          <div className="rounded-2xl border border-neutral-200 bg-white p-4 flex flex-wrap items-center gap-3 shadow-xs">
            <div className="flex items-center gap-2">
              <label htmlFor="showcase-qty" className="text-xs font-semibold text-neutral-600">
                จำนวน:
              </label>
              <div className="inline-flex items-center rounded-xl border border-neutral-300 bg-neutral-50">
                <button
                  type="button"
                  aria-label="ลดจำนวน"
                  onClick={() => setQty((prev) => Math.max(moq, prev - qtyStep))}
                  className="px-3 py-2 text-sm font-bold text-neutral-800 hover:bg-neutral-200 rounded-l-xl"
                >
                  −
                </button>
                <input
                  id="showcase-qty"
                  type="number"
                  min={moq}
                  step={qtyStep}
                  value={effectiveQty}
                  onChange={(e) => setQty(Math.max(moq, Number(e.target.value) || moq))}
                  className="w-20 bg-transparent text-center text-sm font-bold text-neutral-900 focus:outline-none tabular-nums"
                />
                <button
                  type="button"
                  aria-label="เพิ่มจำนวน"
                  onClick={() => setQty((prev) => Math.max(moq, prev) + qtyStep)}
                  className="px-3 py-2 text-sm font-bold text-neutral-800 hover:bg-neutral-200 rounded-r-xl"
                >
                  +
                </button>
              </div>
              <span className="text-xs text-neutral-500">{unit}</span>
            </div>

            <button
              type="button"
              onClick={handleAddHero}
              style={{ background: addedHero ? "#16a34a" : "#0C3C63" }}
              className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-bold text-white hover:brightness-110 active:scale-[0.99] transition shadow-sm"
            >
              {addedHero ? "เพิ่มลงตะกร้าแล้ว ✓" : "+ หยิบใส่ตะกร้าใบเสนอราคา"}
            </button>

            {orgPhone && (
              <a
                href={`tel:${orgPhone.replace(/\s+/g, "")}`}
                className="rounded-xl border border-neutral-300 bg-white px-4 py-3 text-xs font-bold text-neutral-700 hover:bg-neutral-100 transition whitespace-nowrap"
              >
                โทร {orgPhone}
              </a>
            )}
          </div>

          {/* Live CoreBiz Center SKU Description Bullets */}
          {skuBullets.length > 0 && (
            <div className="rounded-2xl border border-neutral-200 bg-white p-4 space-y-2.5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0C3C63]">
                  รายละเอียดสินค้าจากคลัง (SKU ปัจจุบัน)
                </h3>
                <span className="text-[11px] font-mono text-neutral-500">{p.sku}</span>
              </div>
              <ul className="space-y-1.5 text-xs sm:text-sm text-neutral-700">
                {skuBullets.map((line, i) => (
                  <li key={i} className="flex items-start gap-2 leading-relaxed">
                    <span
                      className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#1696F4] shrink-0"
                      aria-hidden="true"
                    />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      {/* FULL-WIDTH MULTI-VARIANT TABLE IMMEDIATELY BELOW HERO (Option 1 Piloted Groups) */}
      {useFullWidthTableLayout && (
        <section
          id="sku-overview-section"
          className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-6 space-y-4 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold text-neutral-900">
                ตารางเลือกรุ่น / ขนาด {group.name} (ครบ {variants.length} SKU)
              </h2>
              <p className="text-xs text-neutral-500 mt-0.5">
                คลิกที่แถวเพื่อสลับดูรูปภาพและรายละเอียดด้านบนทันที หรือกด + ใส่ตะกร้าจากแถวที่ต้องการได้ทันที
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {stageFilterId && (
                <button
                  type="button"
                  onClick={() => setStageFilterId(null)}
                  className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-[#0879BD] hover:bg-sky-100"
                >
                  ล้างตัวกรองช่วงเบอร์ ✕
                </button>
              )}
              <span className="rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1 text-xs font-bold text-neutral-700 tabular-nums">
                แสดง {visibleTableVariants.length} จาก {filteredTableVariants.length} รายการ
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-neutral-200">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <input
                type="search"
                value={tableQuery}
                onChange={(e) => setTableQuery(e.target.value)}
                placeholder="ค้นหารุ่น หรือ รหัส SKU เช่น BF-601, #200..."
                className="flex-1 min-w-[200px] max-w-sm rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#1696F4]"
              />
              {availableNumericGrits.length >= 2 && availableNumericGrits.length <= 14 ? (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setGritFilter("ALL")}
                    className={`px-3 py-1.5 rounded-xl font-bold border transition ${
                      gritFilter === "ALL"
                        ? "bg-[#0C3C63] text-white border-[#0C3C63]"
                        : "bg-neutral-50 text-neutral-700 border-neutral-200 hover:bg-neutral-100"
                    }`}
                  >
                    ทุกเบอร์
                  </button>
                  {availableNumericGrits.map((g) => {
                    const key = String(g);
                    const active = gritFilter === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setGritFilter(key)}
                        className={`px-3 py-1.5 rounded-xl font-bold border transition ${
                          active
                            ? "bg-[#0C3C63] text-white border-[#0C3C63]"
                            : "bg-neutral-50 text-neutral-700 border-neutral-200 hover:bg-neutral-100"
                        }`}
                      >
                        #{g}
                      </button>
                    );
                  })}
                </div>
              ) : availableNumericGrits.length > 14 ? (
                <select
                  aria-label="กรองตามเบอร์"
                  value={gritFilter}
                  onChange={(e) => setGritFilter(e.target.value)}
                  className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs font-bold text-neutral-800"
                >
                  <option value="ALL">ทุกเบอร์ ({availableNumericGrits.length})</option>
                  {availableNumericGrits.map((g) => (
                    <option key={g} value={String(g)}>
                      #{g}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>

            <label className="inline-flex items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs font-semibold text-neutral-800 cursor-pointer select-none hover:bg-neutral-100">
              <input
                type="checkbox"
                checked={onlyInStock}
                onChange={(e) => setOnlyInStock(e.target.checked)}
                className="accent-[#1696F4]"
              />
              <span>เฉพาะพร้อมจัดส่ง</span>
            </label>
          </div>

          {visibleTableVariants.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border border-neutral-200">
              <table className="min-w-full divide-y divide-neutral-200 text-xs sm:text-sm">
                <thead className="bg-neutral-50">
                  <tr className="text-left text-xs uppercase text-neutral-600">
                    <th className="px-3 py-3 font-bold whitespace-nowrap">รุ่น / ขนาด</th>
                    <th className="px-3 py-3 font-bold whitespace-nowrap">เบอร์ / ตัวเลือก</th>
                    <th className="px-3 py-3 font-bold whitespace-nowrap">รหัส SKU</th>
                    <th className="px-3 py-3 font-bold whitespace-nowrap">สถานะ</th>
                    <th className="px-3 py-3 font-bold text-right whitespace-nowrap">ราคา/{unit}</th>
                    <th className="px-3 py-3 font-bold text-right whitespace-nowrap">สั่งซื้อ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 bg-white">
                  {visibleTableVariants.map((v) => {
                    const item = v.product;
                    const isSelected = item.sku === p.sku;
                    const isAdded = addedRowSku === item.sku;
                    const itemEff = effectivePrice(item);
                    const itemList = Number(item.price || 0);
                    const itemHasDisc = itemEff < itemList && itemList > 0;
                    const itemDiscPct = itemHasDisc
                      ? Math.round(((itemList - itemEff) / itemList) * 100)
                      : 0;
                    return (
                      <tr
                        key={item.sku}
                        onClick={() => {
                          setSelectedSize(v.size);
                          setSelectedRowKey(v.rowKey);
                          setActiveSlideIndex(0);
                          setQty((prev) => Math.max(item.min_order_qty ?? 1, prev));
                        }}
                        className={`cursor-pointer transition ${
                          isSelected
                            ? "bg-sky-50 border-l-2 border-l-[#1696F4]"
                            : "hover:bg-neutral-50"
                        }`}
                      >
                        <td className="px-3 py-2.5 font-bold text-neutral-900 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-block h-2 w-2 rounded-full ${
                                isSelected ? "bg-[#1696F4]" : "bg-transparent"
                              }`}
                              aria-hidden="true"
                            />
                            <span>{v.sizeLabel}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-extrabold text-[#0879BD] whitespace-nowrap">
                          {v.rowLabel}
                          {v.rowSubLabel && (
                            <span className="ml-1.5 text-[11px] font-medium text-neutral-500">
                              ({v.rowSubLabel})
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <Link
                            href={`/p/${encodeURIComponent(item.sku.trim())}`}
                            onClick={(e) => e.stopPropagation()}
                            className="font-mono text-xs font-semibold text-neutral-800 hover:text-[#0879BD] underline underline-offset-2"
                          >
                            {item.sku}
                          </Link>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <VariantStockBadge
                            inStock={item.in_stock}
                            stockQty={item.stock_qty}
                            spec={item.spec}
                          />
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
                          <div className="inline-flex items-baseline gap-1.5">
                            {itemHasDisc && (
                              <>
                                <span className="text-xs text-neutral-400 line-through">
                                  {formatTHB(itemList)}
                                </span>
                                <span className="rounded bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[11px] font-bold text-rose-700">
                                  -{itemDiscPct}%
                                </span>
                              </>
                            )}
                            <span className="font-extrabold text-[#0879BD]">
                              {formatTHB(itemEff)}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAddQuickSku(item);
                            }}
                            style={{ background: isAdded ? "#16a34a" : "#0C3C63" }}
                            className="rounded-lg px-2.5 py-1.5 text-xs font-bold text-white hover:brightness-110 transition"
                          >
                            {isAdded ? "เพิ่มแล้ว ✓" : "+ ใส่ตะกร้า"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-xl border border-neutral-200 bg-neutral-50 py-8 text-center space-y-2 text-xs text-neutral-500">
              <p>ไม่พบรายการ SKU ที่ตรงกับเงื่อนไขการค้นหา</p>
              <button
                type="button"
                onClick={() => {
                  setTableQuery("");
                  setGritFilter("ALL");
                  setOnlyInStock(false);
                  setStageFilterId(null);
                }}
                className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 font-bold text-neutral-800 hover:bg-neutral-100"
              >
                ล้างตัวกรองทั้งหมด
              </button>
            </div>
          )}

          {filteredTableVariants.length > INITIAL_VISIBLE_TABLE_ROWS && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-xs text-neutral-500">
                แสดง {visibleTableVariants.length} จาก {filteredTableVariants.length} รายการ
              </span>
              <button
                type="button"
                onClick={() => setShowAllRows((prev) => !prev)}
                className="rounded-xl border border-neutral-300 bg-white hover:border-[#1696F4] hover:bg-sky-50/40 px-4 py-2 text-xs font-bold text-neutral-900 transition"
              >
                {showAllRows
                  ? `ย่อเหลือ ${INITIAL_VISIBLE_TABLE_ROWS} แถว`
                  : `แสดงทั้งหมด (${filteredTableVariants.length} รายการ)`}
              </button>
            </div>
          )}
        </section>
      )}

      {/* SECTION 2: VISUAL SPEC INFOGRAPHICS (guarded for non-sandpaper items) */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#0879BD]">
              TECHNICAL OVERVIEW · {groupShowInfographic ? "สเปกเชิงภาพเข้าใจง่าย" : "ข้อมูลการใช้งานและคำแนะนำ"}
            </p>
            <h2 className="text-xl sm:text-2xl font-extrabold text-neutral-900 mt-1">
              {groupShowInfographic
                ? `โครงสร้างและวิธีเลือกใช้ ${group.name}`
                : `ลักษณะงานที่รองรับและคำแนะนำ ${group.name}`}
            </h2>
          </div>
          {groupShowInfographic && (
            <span className="text-xs text-neutral-500">คลิกแต่ละส่วนเพื่อดูรายละเอียด</span>
          )}
        </div>

        {groupShowInfographic && (
          <div className="grid lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-2xl border border-neutral-200 bg-white p-5 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-neutral-900">{showcase.cutawayTitle}</h3>
                <p className="text-xs text-neutral-500">{showcase.cutawaySubtitle}</p>
              </div>
              <span className="rounded-full bg-sky-50 border border-sky-200 px-3 py-1 text-xs font-bold text-[#0879BD]">
                4-Layer Structure
              </span>
            </div>

            <div className="grid sm:grid-cols-12 gap-4 items-center">
              <div className="sm:col-span-6">
                <svg
                  viewBox="0 0 320 265"
                  className="w-full max-w-[320px] mx-auto select-none"
                  role="img"
                  aria-label={`แผนภาพผ่าโครงสร้าง 4 ชั้น ${group.name}`}
                >
                  {showcase.layers.map((layer, i) => {
                    const cy = 48 + i * 57;
                    const active = i === activeLayerIndex;
                    const fills = ["#1696F4", "#F59E0B", "#D97706", "#0C3C63"];
                    const strokes = ["#1696F4", "#D97706", "#B45309", "#0C3C63"];
                    const textFills = ["#0C3C63", "#78350F", "#78350F", "#0C3C63"];
                    return (
                      <g key={layer.title} className="cursor-pointer" onClick={() => setActiveLayerIndex(i)}>
                        <ellipse
                          cx="160"
                          cy={cy}
                          rx="115"
                          ry="28"
                          fill={fills[i] ?? "#1696F4"}
                          fillOpacity={active ? 0.4 : 0.16}
                          stroke={strokes[i] ?? "#0C3C63"}
                          strokeWidth={active ? 3.5 : 2}
                        />
                        <text
                          x="160"
                          y={cy + 4}
                          textAnchor="middle"
                          fill={textFills[i] ?? "#171717"}
                          fontSize="12.5"
                          fontWeight="700"
                        >
                          {layer.shortSvgLabel}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              <div className="sm:col-span-6 space-y-2">
                {showcase.layers.map((layer, i) => {
                  const active = i === activeLayerIndex;
                  return (
                    <button
                      key={layer.title}
                      type="button"
                      onClick={() => setActiveLayerIndex(i)}
                      className={`w-full text-left rounded-xl border px-3 py-2 text-xs transition ${
                        active
                          ? "border-[#1696F4] bg-sky-50 font-bold text-[#0C3C63]"
                          : "border-neutral-200 bg-neutral-50 text-neutral-800 hover:border-[#1696F4]/50"
                      }`}
                    >
                      <div>{layer.title}</div>
                      <div className="text-neutral-500 font-normal">{layer.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {activeLayer && (
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 text-sm text-neutral-800 leading-relaxed">
                <strong>
                  {activeLayer.title} ({activeLayer.sub}):
                </strong>{" "}
                {activeLayer.desc}
              </div>
            )}
          </div>

          {/* Visual Infographic Graphic */}
          <div className="lg:col-span-5 rounded-2xl border border-neutral-200 bg-white p-5 flex flex-col justify-between gap-4 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-neutral-900">อินโฟกราฟิกสรุปจุดเด่นสินค้า</h3>
                <p className="text-xs text-neutral-500">{showcase.infographicSourceLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const infoIdx = slides.findIndex((s) => s.id === "infographic");
                  if (infoIdx >= 0) setActiveSlideIndex(infoIdx);
                  setLightboxOpen(true);
                }}
                className="rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs font-bold text-neutral-800 hover:bg-neutral-100 transition whitespace-nowrap"
              >
                ขยายภาพ ↗
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                const infoIdx = slides.findIndex((s) => s.id === "infographic");
                if (infoIdx >= 0) setActiveSlideIndex(infoIdx);
                setLightboxOpen(true);
              }}
              className="rounded-xl overflow-hidden border border-neutral-200 bg-white cursor-zoom-in block w-full"
            >
              <CatalogImage
                src={showcase.infographicSrc}
                alt={showcase.infographicAlt}
                sizes="(min-width: 1024px) 460px, 100vw"
                className="w-full h-auto object-contain"
              />
            </button>
          </div>
          </div>
        )}

        {/* Grit Spectrum Filter Cards */}
        {showcase.gritStages.length > 1 && (
          <div className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-neutral-900">
                  เลือกช่วงเบอร์ตามขั้นตอนงานขัด (คลิกเพื่อกรองตารางด้านล่าง)
                </h3>
                <p className="text-xs text-neutral-500">ช่วงเบอร์ในกลุ่มนี้: {showcase.gritRangeLabel}</p>
              </div>
              {stageFilterId && (
                <button
                  type="button"
                  onClick={() => setStageFilterId(null)}
                  className="text-xs font-bold text-[#0879BD] hover:underline"
                >
                  แสดงครบทุกเบอร์ ({showcase.gritRangeLabel})
                </button>
              )}
            </div>

            <div className={`grid sm:grid-cols-2 ${showcase.gritStages.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4"} gap-3`}>
              {showcase.gritStages.map((st) => {
                const active = stageFilterId === st.id;
                const matchCount = variants.filter(
                  (v) => v.hasGrit && v.grit >= st.range[0] && v.grit <= st.range[1],
                ).length;
                return (
                  <button
                    key={st.id}
                    type="button"
                    disabled={matchCount === 0}
                    onClick={() => matchCount > 0 && handleFilterStage(st.id)}
                    className={`text-left rounded-xl border p-4 space-y-2 transition ${
                      active
                        ? "border-[#1696F4] bg-sky-50 ring-2 ring-[#1696F4]/30"
                        : matchCount === 0
                          ? "border-neutral-200 bg-neutral-50/50 opacity-65 cursor-default"
                          : "border-neutral-200 bg-neutral-50 hover:border-[#1696F4]/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`rounded-md px-2 py-0.5 text-xs font-extrabold ${st.badgeClass}`}>
                        {st.label}
                      </span>
                      <span className="text-xs font-bold text-[#0879BD]">
                        {active
                          ? "กำลังกรอง ✓"
                          : matchCount > 0
                            ? `ดู ${matchCount} SKU ↓`
                            : "ช่วงอ้างอิง"}
                      </span>
                    </div>
                    <div className="font-bold text-sm text-neutral-900">{st.title}</div>
                    <p className="text-xs text-neutral-600 leading-relaxed">{st.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Substrates Grid + Dynamic Size Comparison OR Application Tips */}
        <div className="grid lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-2xl border border-neutral-200 bg-white p-5 space-y-4 shadow-xs">
            <div>
              <h3 className="text-base font-extrabold text-neutral-900">วัสดุและงานที่รองรับ</h3>
              <p className="text-xs text-neutral-500">สรุปประเภทชิ้นงานที่ใช้งานได้จริงกับสินค้ากลุ่มนี้</p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              {showcase.substrates.map((sub) => (
                <div
                  key={sub.title}
                  className={`rounded-xl border p-3.5 space-y-1.5 ${
                    sub.accent ? "border-sky-200 bg-sky-50/70" : "border-neutral-200 bg-neutral-50"
                  }`}
                >
                  <div className="text-xl" aria-hidden="true">
                    {sub.icon}
                  </div>
                  <div className={`font-bold text-sm ${sub.accent ? "text-[#0C3C63]" : "text-neutral-900"}`}>
                    {sub.title}
                  </div>
                  <div className="text-neutral-600 leading-relaxed">{sub.desc}</div>
                </div>
              ))}
            </div>
          </div>

          {showSizeComparison ? (
            <div className="lg:col-span-5 rounded-2xl border border-neutral-200 bg-white p-5 space-y-4 shadow-xs">
              <div>
                <h3 className="text-base font-extrabold text-neutral-900">
                  เทียบขนาดจริง {showcase.sizeSpecs.map((s) => s.label).join(" vs ")}
                </h3>
                <p className="text-xs text-neutral-500">คลิกที่วงกลมเพื่อสลับขนาดในช่องสั่งซื้อด้านบน</p>
              </div>
              <div className="flex items-center justify-around gap-4 py-2">
                {showcase.sizeSpecs.map((spec, idx) => {
                  const rep = variants.find((v) => v.size === spec.size);
                  const active = selectedSize === spec.size;
                  const radius = idx === showcase.sizeSpecs.length - 1 ? 54 : 44;
                  return (
                    <button
                      key={spec.size}
                      type="button"
                      onClick={() => handleSelectSize(spec.size)}
                      className={`flex flex-col items-center gap-2 p-3 rounded-2xl border transition ${
                        active
                          ? "border-[#1696F4] bg-sky-50/70 ring-2 ring-[#1696F4]/25"
                          : "border-neutral-200 bg-neutral-50/50 hover:border-[#1696F4]"
                      }`}
                    >
                      <svg width="116" height="116" viewBox="0 0 128 128" role="img" aria-label={`ขนาด ${spec.label}`}>
                        <circle
                          cx="64"
                          cy="64"
                          r={radius}
                          fill="#1696F4"
                          fillOpacity={idx === showcase.sizeSpecs.length - 1 ? 0.25 : 0.16}
                          stroke={idx === showcase.sizeSpecs.length - 1 ? "#0C3C63" : "#0879BD"}
                          strokeWidth="3"
                        />
                        <text x="64" y="60" textAnchor="middle" fill="#171717" fontSize="16" fontWeight="800">
                          {spec.size}&quot;
                        </text>
                        <text x="64" y="78" textAnchor="middle" fill="#525252" fontSize="12" fontWeight="600">
                          {spec.mmLabel}
                        </text>
                      </svg>
                      {rep && (
                        <span className="text-sm font-extrabold text-[#1696F4] tabular-nums">
                          {formatTHB(effectivePrice(rep.product))} / {rep.product.unit ?? "ชิ้น"}
                        </span>
                      )}
                      <span className="text-xs text-neutral-500 text-center">{spec.hint}</span>
                    </button>
                  );
                })}
              </div>
              {showcase.sizeComparisonNote && (
                <div className="rounded-xl bg-neutral-50 border border-neutral-100 px-3.5 py-2.5 text-xs text-neutral-600">
                  {showcase.sizeComparisonNote}
                </div>
              )}
            </div>
          ) : (
            <div className="lg:col-span-5 rounded-2xl border border-neutral-200 bg-white p-5 space-y-4 shadow-xs">
              <div>
                <h3 className="text-base font-extrabold text-neutral-900">
                  ข้อแนะนำการใช้งานและจุดเด่นเชิงช่าง
                </h3>
                <p className="text-xs text-neutral-500">แนวทางเลือกและใช้งานจริงให้ได้ผิวสวยและอายุใบนานที่สุด</p>
              </div>
              <div className="space-y-2.5">
                {showcase.applicationTips.map((tip, idx) => (
                  <div
                    key={tip.title}
                    className="rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 space-y-1"
                  >
                    <div className="flex items-center gap-2 text-sm font-bold text-[#0C3C63]">
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0C3C63] text-[11px] font-extrabold text-white">
                        {idx + 1}
                      </span>
                      <span>{tip.title}</span>
                    </div>
                    <p className="text-xs text-neutral-600 leading-relaxed pl-7">{tip.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* SECTION 3: COMPACT SKU OVERVIEW MATRIX (SSR VISIBLE, ALL N SKU LINKS) */}
      {!useFullWidthTableLayout && (
      <section
        id="sku-overview-section"
        className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-6 space-y-4 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-extrabold text-neutral-900">
              ตารางรหัสสินค้า {group.name} (ครบ {variants.length} SKU)
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              {hasMultiSizes ? `ขนาด ${sizeSummaryText} · ` : ""}
              เรียงตาม {showcase.gritRangeLabel} · กดที่รหัสเพื่อเปิดหน้า SKU เดี่ยว หรือกด + เพื่อใส่ตะกร้าทันที
              {effectiveHole ? ` · แนบต่อท้ายชื่อรายการอัตโนมัติ: (${effectiveHole.label})` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {stageFilterId && (
              <button
                type="button"
                onClick={() => setStageFilterId(null)}
                className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-[#0879BD] hover:bg-sky-100"
              >
                ล้างตัวกรองช่วงเบอร์ ✕
              </button>
            )}
            {hasMultiSizes && (
              <div className="inline-flex rounded-xl border border-neutral-200 bg-neutral-100 p-1">
                <button
                  type="button"
                  onClick={() => setMatrixMode("compact")}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                    matrixMode === "compact" ? "bg-[#0C3C63] text-white" : "text-neutral-600 hover:text-neutral-900"
                  }`}
                >
                  ภาพรวมกะทัดรัด ({filteredMatrixRows.length} แถว)
                </button>
                <button
                  type="button"
                  onClick={() => setMatrixMode("detailed")}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                    matrixMode === "detailed" ? "bg-[#0C3C63] text-white" : "text-neutral-600 hover:text-neutral-900"
                  }`}
                >
                  แยกราย SKU ({filteredDetailedVariants.length})
                </button>
              </div>
            )}
          </div>
        </div>

        {hasMultiSizes && matrixMode === "compact" ? (
          <div className="overflow-x-auto rounded-xl border border-neutral-200">
            <table className="min-w-full divide-y divide-neutral-200 text-xs sm:text-sm">
              <thead className="bg-neutral-50">
                <tr className="text-left text-xs uppercase text-neutral-600">
                  <th className="px-3 py-3 font-bold whitespace-nowrap">เบอร์ / ตัวเลือก</th>
                  <th className="px-3 py-3 font-bold">งานที่เหมาะสม</th>
                  {matrix.sizes.map((sz) => {
                    const spec = showcase.sizeSpecs.find((s) => s.size === sz);
                    const sample = variants.find((v) => v.size === sz);
                    const lbl = spec ? `${spec.label} (${spec.mmLabel})` : (matrix.sizeLabels[sz] ?? sz);
                    return (
                      <th key={sz} className="px-3 py-3 font-bold whitespace-nowrap">
                        {lbl}
                        {sample ? ` · ${formatTHB(effectivePrice(sample.product))}` : ""}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 bg-white">
                {filteredMatrixRows.map((row) => (
                  <tr key={row.rowKey} className="hover:bg-neutral-50">
                    <td className="px-3 py-2.5 font-extrabold text-[#0879BD] whitespace-nowrap">
                      {row.rowLabel}
                      {row.rowSubLabel && (
                        <span className="ml-1.5 text-[11px] font-medium text-neutral-500">
                          ({row.rowSubLabel})
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-neutral-600 whitespace-nowrap">
                      {row.stage?.title ?? "งานขัดทั่วไป"}
                    </td>
                    {matrix.sizes.map((sz) => {
                      const entry = row.bySize[sz];
                      if (!entry) {
                        return (
                          <td key={sz} className="px-3 py-2.5 text-neutral-400">
                            —
                          </td>
                        );
                      }
                      const item = entry.product;
                      const isAdded = addedRowSku === item.sku;
                      return (
                        <td key={sz} className="px-3 py-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <Link
                              href={`/p/${encodeURIComponent(item.sku.trim())}`}
                              className="font-mono text-xs font-semibold text-neutral-800 hover:text-[#0879BD] underline underline-offset-2"
                            >
                              {item.sku}
                            </Link>
                            <span className="text-xs text-neutral-500 tabular-nums">
                              {formatTHB(effectivePrice(item))}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleAddQuickSku(item)}
                              aria-label={`เพิ่ม ${item.name_th} ใส่ตะกร้า`}
                              style={{ background: isAdded ? "#16a34a" : "#0C3C63" }}
                              className="rounded-md px-2 py-1 text-xs font-bold text-white hover:brightness-110 transition"
                            >
                              {isAdded ? "✓" : "+"}
                            </button>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-neutral-200">
            <table className="min-w-full divide-y divide-neutral-200 text-xs sm:text-sm">
              <thead className="bg-neutral-50">
                <tr className="text-left text-xs uppercase text-neutral-600">
                  {hasMultiSizes && <th className="px-3 py-3 font-bold">ขนาด</th>}
                  <th className="px-3 py-3 font-bold">เบอร์ / ตัวเลือก</th>
                  <th className="px-3 py-3 font-bold">รหัส SKU</th>
                  <th className="px-3 py-3 font-bold">งานที่เหมาะสม</th>
                  <th className="px-3 py-3 font-bold text-right">ราคา/{unit}</th>
                  <th className="px-3 py-3 font-bold text-center">MOQ</th>
                  <th className="px-3 py-3 font-bold text-right">สั่งซื้อ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 bg-white">
                {filteredDetailedVariants.map((v) => {
                  const item = v.product;
                  const st = stageForVariant(showcase.gritStages, v);
                  const isAdded = addedRowSku === item.sku;
                  return (
                    <tr key={item.sku} className="hover:bg-neutral-50">
                      {hasMultiSizes && (
                        <td className="px-3 py-2.5 font-bold text-neutral-900 whitespace-nowrap">
                          {v.sizeLabel}
                        </td>
                      )}
                      <td className="px-3 py-2.5 font-extrabold text-[#0879BD] whitespace-nowrap">
                        {v.rowLabel}
                        {v.rowSubLabel && (
                          <span className="ml-1.5 text-[11px] font-medium text-neutral-500">
                            ({v.rowSubLabel})
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <Link
                          href={`/p/${encodeURIComponent(item.sku.trim())}`}
                          className="font-mono font-semibold text-neutral-800 hover:text-[#0879BD] underline underline-offset-2"
                        >
                          {item.sku}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-neutral-600">{st?.title ?? "งานขัดทั่วไป"}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-neutral-900 whitespace-nowrap tabular-nums">
                        {formatTHB(effectivePrice(item))}
                      </td>
                      <td className="px-3 py-2.5 text-center text-neutral-700 whitespace-nowrap">
                        {item.min_order_qty ?? 1}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleAddQuickSku(item)}
                          style={{ background: isAdded ? "#16a34a" : "#0C3C63" }}
                          className="rounded-lg px-2.5 py-1.5 text-xs font-bold text-white hover:brightness-110 transition"
                        >
                          {isAdded ? "เพิ่มแล้ว ✓" : "+ ใส่ตะกร้า"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}

      {/* SECTION 4: TECHNICAL SPECIFICATIONS TABLE (ALWAYS VISIBLE IN SSR HTML) */}
      <section className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-6 space-y-4 shadow-xs">
        <h2 className="text-lg sm:text-xl font-extrabold text-neutral-900">
          ข้อมูลจำเพาะเชิงเทคนิค (Technical Specifications)
        </h2>
        <div className="overflow-x-auto rounded-xl border border-neutral-200">
          <table className="min-w-full divide-y divide-neutral-200 text-sm">
            <tbody className="divide-y divide-neutral-200">
              {showcase.specRows.map((row) => (
                <tr key={row.label}>
                  <td className="py-3 px-4 font-bold bg-neutral-50 text-neutral-900 w-1/3 align-top">
                    {row.label}
                  </td>
                  <td className="py-3 px-4 text-neutral-700">{row.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* SECTION 5: COLLAPSIBLE FAQ & SEO/GEO COLLECTION GUIDE (IN SSR DOM WITHOUT CLUTTER) */}
      <section className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-6 space-y-3 shadow-xs">
        <h2 className="text-lg sm:text-xl font-extrabold text-neutral-900">คำถามที่พบบ่อย (FAQ)</h2>
        {showcase.faqs.map((f, i) => (
          <details
            key={f.q}
            open={i === 0}
            className="rounded-xl border border-neutral-200 bg-neutral-50 p-4"
          >
            <summary className="cursor-pointer font-bold text-sm text-neutral-900 flex items-center justify-between gap-3">
              <span>{f.q}</span>
              <span className="text-xs text-[#0879BD] shrink-0">เปิด/พับ</span>
            </summary>
            <p className="mt-2.5 text-sm text-neutral-600 leading-relaxed">{f.a}</p>
          </details>
        ))}

        {guideSlot && (
          <details className="rounded-xl border border-neutral-200 bg-neutral-50 p-4">
            <summary className="cursor-pointer font-bold text-sm text-neutral-900 flex items-center justify-between gap-3">
              <span>คู่มือเจาะลึกและการเลือกซื้อ {group.name}</span>
              <span className="text-xs text-[#0879BD] shrink-0">อ่านบทความเต็ม ▾</span>
            </summary>
            <div className="mt-4 [&>section]:mt-0">{guideSlot}</div>
          </details>
        )}
      </section>

      {/* LIGHTBOX MODAL */}
      {lightboxOpen && currentSlide && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightboxOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={currentSlide.title}
        >
          <div
            className="relative max-w-2xl w-full bg-white rounded-2xl p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 text-neutral-900">
              <span className="text-sm font-bold">{currentSlide.title}</span>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                className="rounded-lg bg-neutral-100 px-3 py-1.5 text-xs font-bold text-neutral-800 hover:bg-neutral-200"
              >
                ปิด ✕
              </button>
            </div>
            <div className="max-h-[75vh] overflow-hidden flex items-center justify-center">
              <CatalogImage
                src={currentSlide.src}
                alt={currentSlide.alt}
                sizes="(min-width: 768px) 672px, 95vw"
                className="max-h-[75vh] w-auto object-contain mx-auto"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
