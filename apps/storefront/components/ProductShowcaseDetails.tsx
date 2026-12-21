"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import CatalogImage from "@/components/CatalogImage";
import { HolePatternIcon } from "@/components/GroupShowcase";
import TierPrice from "@/components/TierPrice";
import AddToCartButton from "@/components/cart/AddToCartButton";
import { isSupplierStockHidden, StockBadge } from "@/components/ui";
import type { CatalogImageVariant } from "@/lib/catalogImages";
import { effectivePrice, formatTHB } from "@/lib/format";
import {
  resolveProductOptionPicker,
  shouldShowShowcaseInfographic,
  type GroupShowcaseConfig,
} from "@/lib/groupShowcase";
import type { SProduct } from "@/lib/products";

const BRAND = "#1696F4";

type ProductSlide = {
  id: string;
  label: string;
  title: string;
  alt: string;
  source: string;
  src: string;
  variant?: CatalogImageVariant;
};

export interface ProductImageSlideInput {
  src: string;
  variant?: CatalogImageVariant;
  alt?: string;
}

/**
 * Crisp white-theme Visual-First client island for individual `/p/[sku]` pages
 * across all 880 active SKUs (including ungrouped specialty items).
 */
export default function ProductShowcaseDetails({
  product,
  images,
  heroImageNode,
  originalImageLink,
  showcase,
  summary,
  details,
  specs,
  orgPhone,
}: {
  product: SProduct;
  images: ProductImageSlideInput[];
  heroImageNode?: ReactNode;
  originalImageLink?: ReactNode;
  showcase: GroupShowcaseConfig;
  summary: string;
  details: string[];
  specs: [string, string][];
  orgPhone?: string | null;
}) {
  const activeOptionPicker = useMemo(
    () => resolveProductOptionPicker(product, showcase.holeOptions),
    [product, showcase.holeOptions],
  );
  const holeOptions = activeOptionPicker?.options ?? [];
  const [activeSlideIndex, setActiveSlideIndex] = useState<number>(0);
  const [activeLayerIndex, setActiveLayerIndex] = useState<number>(0);
  const [selectedHoleId, setSelectedHoleId] = useState<string>(holeOptions[0]?.id ?? "");
  const [lightboxOpen, setLightboxOpen] = useState<boolean>(false);
  const isSupplierItem = product.spec?.is_supplier_item === true;
  const isInquireOnly = product.spec?.supplier_stock_mode === "inquire_only";
  const hideSupplierQty = isSupplierStockHidden(product.spec);
  const showInfographic = shouldShowShowcaseInfographic(showcase, product);
  const imageSourceLabel = isSupplierItem ? "ภาพสินค้าจากผู้ผลิต" : "ภาพจริงจากคลัง JNAC";

  const slides: ProductSlide[] = useMemo(() => {
    const out: ProductSlide[] = [];
    const seen = new Set<string>();
    const trimmedBrand = product.brand?.trim() ?? "";
    const hasBrandInName =
      Boolean(trimmedBrand) &&
      (product.name_th || "").toLowerCase().includes(`(${trimmedBrand.toLowerCase()})`);
    const brandSuffix = trimmedBrand && !hasBrandInName ? ` (${trimmedBrand})` : "";
    const seoName = `${product.name_th}${brandSuffix}`;
    const isSpecCoverUrl = (src: string) => /-spec\.webp(?:[?#]|$)/i.test(src);

    let realPhotoIndex = 0;
    let prevWasSpecCover = false;

    if (images[0]?.src) {
      seen.add(images[0].src);
      const heroIsSpec = isSpecCoverUrl(images[0].src);
      if (heroIsSpec) {
        prevWasSpecCover = true;
      } else {
        realPhotoIndex = 1;
      }
      out.push({
        id: "hero-0",
        label: heroIsSpec ? "ภาพหน้าปก J-NaC" : "รูปสินค้าจริง",
        title: heroIsSpec ? `${seoName} — ภาพหน้าปก J-NaC` : `${seoName} — มุมที่ 1`,
        alt: images[0].alt || (heroIsSpec ? `ภาพหน้าปก J-NaC ${seoName}` : `${seoName} — มุมที่ 1`),
        source: heroIsSpec ? "ภาพหน้าปก J-NaC Online" : imageSourceLabel,
        src: images[0].src,
        variant: images[0].variant,
      });
    }

    if (showInfographic) {
      out.push({
        id: "infographic",
        label: "อินโฟกราฟิก",
        title: showcase.infographicCaption,
        alt: showcase.infographicAlt || `ภาพสเปกสินค้า ${product.name_th} — J-NaC Online`,
        source: showcase.infographicSourceLabel,
        src: showcase.infographicSrc,
      });
      seen.add(showcase.infographicSrc);
    }

    images.slice(1).forEach((img, idx) => {
      if (!img.src || seen.has(img.src)) return;
      seen.add(img.src);
      const isSpec = isSpecCoverUrl(img.src);
      if (isSpec) {
        prevWasSpecCover = true;
        out.push({
          id: `img-${idx + 1}`,
          label: "ภาพหน้าปก J-NaC",
          title: `${seoName} — ภาพหน้าปก J-NaC`,
          alt: img.alt || `ภาพหน้าปก J-NaC ${seoName}`,
          source: "ภาพหน้าปก J-NaC Online",
          src: img.src,
          variant: img.variant,
        });
        return;
      }

      realPhotoIndex += 1;
      const isFirstRealAfterSpec = prevWasSpecCover && realPhotoIndex === 1;
      prevWasSpecCover = false;
      const label = isFirstRealAfterSpec ? "รูปสินค้าจริง" : `มุมที่ ${realPhotoIndex}`;
      const viewLabel = isFirstRealAfterSpec ? "รูปสินค้าจริง" : `มุมที่ ${realPhotoIndex}`;
      out.push({
        id: `img-${idx + 1}`,
        label,
        title: `${seoName} — ${viewLabel}`,
        alt: img.alt || `${seoName} — ${viewLabel}`,
        source: imageSourceLabel,
        src: img.src,
        variant: img.variant,
      });
    });

    return out.slice(0, 6);
  }, [
    images,
    imageSourceLabel,
    product.brand,
    product.name_th,
    showInfographic,
    showcase.infographicAlt,
    showcase.infographicCaption,
    showcase.infographicSourceLabel,
    showcase.infographicSrc,
  ]);

  const currentSlide = slides[activeSlideIndex] ?? slides[0];
  const activeLayer = showcase.layers[activeLayerIndex] ?? showcase.layers[0];
  const chosenHole = holeOptions.length > 0
    ? holeOptions.find((h) => h.id === selectedHoleId) ?? holeOptions[0]
    : null;

  const effPrice = effectivePrice(product);
  const listPrice = Number(product.price || 0);
  const hasDiscount = effPrice < listPrice && listPrice > 0;
  const savePct = hasDiscount ? Math.round(((listPrice - effPrice) / listPrice) * 100) : 0;
  const unit = product.unit ?? "ชิ้น";
  const moq = product.min_order_qty ?? 1;

  // Merge live SKU specs + family technical specs without duplicating labels
  const mergedSpecs = useMemo(() => {
    const out: Array<[string, string]> = [...specs];
    const seenKeys = new Set(specs.map(([k]) => k.toLowerCase()));
    for (const row of showcase.specRows) {
      const low = row.label.toLowerCase();
      if (
        seenKeys.has(low) ||
        low.includes("ช่วงเบอร์") ||
        low.includes("ขนาดจำหน่าย") ||
        low.includes("ขนาดกลุ่ม") ||
        low.includes("ขนาดในกลุ่ม")
      ) {
        continue;
      }
      seenKeys.add(low);
      out.push([row.label, row.value]);
    }
    return out;
  }, [specs, showcase.specRows]);

  return (
    <div className="space-y-12">
      {/* SECTION 1: HERO GALLERY + BUYER DECISION PANEL */}
      <div className="lg:grid lg:grid-cols-12 lg:gap-10 xl:gap-12 items-start">
        {/* Left: Interactive Gallery */}
        <div className="lg:col-span-6 flex flex-col gap-3 min-w-0">
          <div className="aspect-square bg-white rounded-2xl border border-neutral-200 overflow-hidden flex items-center justify-center relative shadow-xs">
            {currentSlide ? (
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                aria-label={`ขยายภาพ ${currentSlide.title}`}
                className={
                  currentSlide.id === "hero-0" && heroImageNode
                    ? "w-full h-full flex items-center justify-center cursor-zoom-in"
                    : "w-full h-full flex items-center justify-center cursor-zoom-in p-4 sm:p-6"
                }
              >
                {currentSlide.id === "hero-0" && heroImageNode ? (
                  heroImageNode
                ) : (
                  <CatalogImage
                    src={currentSlide.src}
                    alt={currentSlide.alt}
                    variant={currentSlide.variant}
                    priority
                    sizes="(min-width: 1024px) 580px, 100vw"
                    className="object-contain w-full h-full"
                  />
                )}
              </button>
            ) : (
              <span className="text-neutral-300">ไม่มีรูปสินค้า</span>
            )}
            <span className="pointer-events-none absolute top-4 left-4">
              <StockBadge inStock={product.in_stock} stockQty={product.stock_qty} spec={product.spec} />
            </span>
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
              <span className="font-semibold text-neutral-900 truncate">{currentSlide.title}</span>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-neutral-500">{currentSlide.source}</span>
                {originalImageLink ??
                  (images[0]?.src ? (
                    <a
                      href={images[0].src}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-[#0879BD] underline underline-offset-4 hover:text-[#0C3C63]"
                    >
                      เปิดรูปต้นฉบับ ↗
                    </a>
                  ) : null)}
              </div>
            </div>
          )}

          {slides.length > 1 && (
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
              {slides.map((slide, idx) => {
                const active = idx === activeSlideIndex;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => setActiveSlideIndex(idx)}
                    className={`rounded-xl border p-1.5 bg-white text-center transition ${
                      active
                        ? "border-[#1696F4] ring-2 ring-[#1696F4]/30"
                        : "border-neutral-200 opacity-85 hover:opacity-100"
                    }`}
                  >
                    <div className="aspect-square overflow-hidden rounded-lg flex items-center justify-center bg-neutral-50">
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

        {/* Right: Single H1, Price, Optional 5-Hole Picker, Cart, Quick Specs */}
        <div className="mt-8 lg:mt-0 lg:col-span-6 space-y-5 min-w-0">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-2.5">
              <span className="rounded-md bg-[#0C3C63] px-2.5 py-1 text-xs font-bold text-white tracking-wide">
                {showcase.brandBadge}
              </span>
              <span className="rounded-md bg-sky-50 border border-sky-200 px-2.5 py-1 text-xs font-bold text-[#0879BD]">
                {showcase.highlightBadge}
              </span>
              <span className="inline-flex items-center rounded-md border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-xs font-mono font-semibold text-neutral-700">
                SKU: {product.sku}
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-neutral-900 leading-snug">
              {product.name_th}
            </h1>
            {product.name_en && <p className="mt-1 text-sm text-neutral-500">{product.name_en}</p>}

            {product.group_id && product.group_name && (
              <div className="mt-2.5">
                <Link
                  href={`/g/${encodeURIComponent(product.group_id)}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-1.5 text-xs font-bold text-[#0C3C63] hover:bg-sky-100 transition"
                >
                  ดูตารางเทียบทุกเบอร์และขนาดในกลุ่ม: {product.group_name} →
                </Link>
              </div>
            )}
          </div>

          {/* Live Price + MOQ Card */}
          <div className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <span className="text-3xl font-extrabold tabular-nums" style={{ color: BRAND }}>
                  {formatTHB(effPrice)}
                </span>
                {product.unit && <span className="text-sm text-neutral-500">/ {product.unit}</span>}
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

            <p className="text-sm font-medium">
              {isInquireOnly ? (
                <span className="text-[#0879BD]">✦ สอบถามสต็อก (ยืนยันสต็อกและกำหนดส่งในใบเสนอราคา)</span>
              ) : product.in_stock && product.stock_qty > 0 ? (
                <span className="text-green-700">
                  {hideSupplierQty
                    ? "● พร้อมจัดส่ง"
                    : `● พร้อมขาย ${product.stock_qty.toLocaleString("en-US")} ${unit}`}
                </span>
              ) : isSupplierItem ? (
                <span className="text-[#0879BD]">✦ สั่งจอง / สอบถามสต็อก (ยืนยันกำหนดส่งในใบเสนอราคา)</span>
              ) : (
                <span className="text-amber-700">✦ สั่งผลิต (ผลิตตามคำสั่งซื้อ)</span>
              )}
            </p>

            {/* Member price by customer tier (client-side; guests see nothing) */}
            <TierPrice product={product} price={effPrice} />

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
                <div className="text-neutral-500">สั่งซื้อขั้นต่ำ (MOQ)</div>
                <div className="font-extrabold text-neutral-900 text-sm mt-0.5">
                  สั่งซื้อขั้นต่ำ {moq.toLocaleString("en-US")} {unit}
                </div>
              </div>
              <div className="rounded-lg bg-neutral-50 border border-neutral-100 p-2.5">
                {showcase.cartonQty > 1 ? (
                  <>
                    <div className="text-neutral-500">บรรจุลัง</div>
                    <div className="font-extrabold text-neutral-900 text-sm mt-0.5">
                      {showcase.cartonQty} {unit}/ลัง
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-neutral-500">น้ำหนัก / แบรนด์</div>
                    <div className="font-extrabold text-neutral-900 text-sm mt-0.5 truncate">
                      {product.weight_kg ? `${product.weight_kg} กก.` : product.brand || "JNAC"}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Configurable Step 3 Special Option Picker */}
          {activeOptionPicker && chosenHole && holeOptions.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold uppercase tracking-wider text-neutral-600">
                  {activeOptionPicker.label} (แสดงในวงเล็บต่อท้ายรายการใบเสนอราคา)
                </span>
                <span className="font-semibold text-[#0879BD]">ที่เลือก: {chosenHole.label}</span>
              </div>
              <div
                className={`grid gap-2 ${
                  holeOptions.length <= 2
                    ? "grid-cols-2"
                    : holeOptions.length === 3
                      ? "grid-cols-2 sm:grid-cols-3"
                      : holeOptions.length === 4
                        ? "grid-cols-2 sm:grid-cols-4"
                        : "grid-cols-2 sm:grid-cols-5"
                }`}
              >
                {holeOptions.map((hole) => {
                  const active = hole.id === chosenHole.id;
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
                <strong>ตัวเลือกที่จะต่อท้ายชื่อสินค้าในใบเสนอราคา:</strong> ({chosenHole.label}) — {chosenHole.desc}
              </div>
            </div>
          )}

          {/* Key 4-card Quick Specs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            {showcase.quickSpecs.map((qs) => (
              <div key={qs.label} className="rounded-xl border border-neutral-200 bg-white p-2.5">
                <div className="text-neutral-500">{qs.label}</div>
                <div className="font-bold text-neutral-900 mt-0.5">{qs.value}</div>
              </div>
            ))}
          </div>

          {/* Cart CTA + Phone */}
          <div className="flex flex-wrap gap-3">
            <AddToCartButton
              sku={product.sku}
              name={product.name_th}
              price={effPrice}
              listPrice={listPrice}
              unit={product.unit}
              image={images[0]?.src ?? null}
              moq={moq}
              note={chosenHole?.label}
            />
            {orgPhone && (
              <a
                href={`tel:${orgPhone.replace(/\s+/g, "")}`}
                className="rounded-lg border border-neutral-300 bg-white py-3.5 px-5 font-semibold text-neutral-700 hover:bg-neutral-50 transition"
              >
                โทร {orgPhone}
              </a>
            )}
          </div>

          {/* Answer-first (AEO) */}
          <div
            className="border-l-4 pl-4 py-3 pr-4 rounded-r-lg"
            style={{ borderColor: BRAND, background: "rgba(22,150,244,0.06)" }}
          >
            <h2 className="text-sm font-bold text-neutral-900 mb-1">{product.name_th} คืออะไร?</h2>
            <p className="text-sm text-neutral-700 leading-relaxed">{summary}</p>
          </div>

          {details.length > 0 && (
            <div className="border-t border-neutral-200 pt-6">
              <h2 className="text-base font-bold text-neutral-900 mb-3">รายละเอียดสินค้า</h2>
              <ul className="space-y-2.5 text-sm text-neutral-600">
                {details.map((f, i) => (
                  <li key={i} className="flex gap-2.5">
                    <svg
                      className="h-5 w-5 flex-shrink-0"
                      style={{ color: BRAND }}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {/* SECTION 2: INTERACTIVE 4-LAYER CUTAWAY + STUDIO INFOGRAPHIC (guarded for non-sandpaper items) */}
      <section className="space-y-5">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#0879BD]">
            TECHNICAL OVERVIEW · {showInfographic ? "โครงสร้างและสเปกเชิงภาพ" : "ข้อมูลการใช้งานและคำแนะนำ"}
          </p>
          <h2 className="text-xl sm:text-2xl font-extrabold text-neutral-900 mt-1">
            {showInfographic
              ? `โครงสร้าง 4 ชั้นและการใช้งาน ${product.name_th}`
              : `ลักษณะงานที่รองรับและคำแนะนำ ${product.name_th}`}
          </h2>
        </div>

        {showInfographic && (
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
                  aria-label={`แผนภาพผ่าโครงสร้าง 4 ชั้น ${product.name_th}`}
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

        {/* Substrates + Application Tips */}
        <div className="grid lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-2xl border border-neutral-200 bg-white p-5 space-y-4 shadow-xs">
            <div>
              <h3 className="text-base font-extrabold text-neutral-900">วัสดุและงานที่รองรับ</h3>
              <p className="text-xs text-neutral-500">ประเภทชิ้นงานที่แนะนำสำหรับสินค้ารุ่นนี้</p>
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

          <div className="lg:col-span-5 rounded-2xl border border-neutral-200 bg-white p-5 space-y-4 shadow-xs">
            <div>
              <h3 className="text-base font-extrabold text-neutral-900">ข้อแนะนำการใช้งานเชิงช่าง</h3>
              <p className="text-xs text-neutral-500">เคล็ดลับการใช้งานจริงให้คมทนและได้ผิวสวย</p>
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
        </div>
      </section>

      {/* SECTION 3: TECHNICAL SPECIFICATIONS TABLE (MERGED LIVE SKU + FAMILY SPECS) */}
      <section>
        <h2 className="text-2xl font-bold text-neutral-900 mb-6">
          ข้อมูลจำเพาะ (Technical Specifications)
        </h2>
        <div className="overflow-hidden bg-white border border-neutral-200 rounded-xl shadow-xs">
          <table className="min-w-full divide-y divide-neutral-200 text-sm">
            <tbody className="divide-y divide-neutral-200">
              {mergedSpecs.map(([k, v], i) => (
                <tr key={i}>
                  <td className="py-3.5 px-6 font-medium text-neutral-900 bg-neutral-50 w-1/3 align-top">
                    {k}
                  </td>
                  <td className="py-3.5 px-6 text-neutral-600">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
