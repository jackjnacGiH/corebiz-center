"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import CatalogImage from "@/components/CatalogImage";
import CardAddButton from "@/components/cart/CardAddButton";
import { StockBadge } from "@/components/ui";
import { useCatalogBatch } from "@/components/useCatalogBatch";
import type { CatalogImageVariant } from "@/lib/catalogImages";
import { formatTHB, normalizeSku } from "@/lib/format";
import type { SCategory } from "@/lib/products";

const BRAND = "#0879BD";

export type CatalogEntryItem =
  | {
      kind: "group";
      key: string;
      id: string;
      name: string;
      cover: string | null;
      cardImage?: CatalogImageVariant;
      count: number;
      priceMin: number | null;
      priceMax: number | null;
      inStock: boolean;
      inquireOnly?: boolean;
      categorySlugs: string[];
    }
  | {
      kind: "product";
      key: string;
      id: string;
      sku: string;
      name: string;
      image: string | null;
      cardImage?: CatalogImageVariant;
      price: number;
      listPrice: number;
      unit: string | null;
      inStock: boolean;
      stockQty: number;
      isSupplierItem: boolean;
      supplierStockMode?: string;
      moq: number;
      categorySlug: string | null;
    };

function collectDescendants(parent: SCategory, categories: SCategory[]): Set<string> {
  const slugs = new Set<string>([parent.slug]);
  if (!parent.id) return slugs;
  const queue = [parent.id];
  const seenIds = new Set<string>([parent.id]);
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const c of categories) {
      if (c.parent_id === id) {
        slugs.add(c.slug);
        if (c.id && !seenIds.has(c.id)) {
          seenIds.add(c.id);
          queue.push(c.id);
        }
      }
    }
  }
  return slugs;
}

export default function ProductsCatalogClient({
  entries,
  categories,
}: {
  entries: CatalogEntryItem[];
  categories: SCategory[];
}) {
  const [activeParentSlug, setActiveParentSlug] = useState<string>("all");
  const [activeChildSlug, setActiveChildSlug] = useState<string | null>(null);
  const { visibleCount, showMore } = useCatalogBatch();

  const parentCategories = useMemo(
    () => categories.filter((c) => !c.parent_id),
    [categories],
  );

  const descendantByParent = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const parent of parentCategories) {
      map.set(parent.slug, collectDescendants(parent, categories));
    }
    return map;
  }, [parentCategories, categories]);

  const slugItemCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of entries) {
      if (entry.kind === "group") {
        for (const s of entry.categorySlugs) {
          map.set(s, (map.get(s) ?? 0) + 1);
        }
      } else if (entry.categorySlug) {
        map.set(entry.categorySlug, (map.get(entry.categorySlug) ?? 0) + 1);
      }
    }
    return map;
  }, [entries]);

  const activeParent = useMemo(
    () => parentCategories.find((c) => c.slug === activeParentSlug) ?? null,
    [parentCategories, activeParentSlug],
  );

  const childCategories = useMemo(() => {
    if (!activeParent?.id) return [];
    return categories.filter(
      (c) => c.parent_id === activeParent.id && (slugItemCounts.get(c.slug) ?? 0) > 0,
    );
  }, [activeParent, categories, slugItemCounts]);

  const filteredEntries = useMemo(() => {
    if (activeParentSlug === "all") return entries;
    const allowedSlugs = activeChildSlug
      ? new Set([activeChildSlug])
      : descendantByParent.get(activeParentSlug) ?? new Set([activeParentSlug]);
    return entries.filter((entry) =>
      entry.kind === "group"
        ? entry.categorySlugs.some((s) => allowedSlugs.has(s))
        : Boolean(entry.categorySlug && allowedSlugs.has(entry.categorySlug)),
    );
  }, [entries, activeParentSlug, activeChildSlug, descendantByParent]);

  const visibleEntries = filteredEntries.slice(0, visibleCount);
  const activeCategoryLink = activeChildSlug
    ? categories.find((c) => c.slug === activeChildSlug) ?? activeParent
    : activeParent;

  return (
    <>
      {parentCategories.length > 0 && (
        <section className="mt-6 space-y-3" aria-label="ตัวกรองหมวดหมู่สินค้า">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveParentSlug("all");
                setActiveChildSlug(null);
              }}
              aria-pressed={activeParentSlug === "all"}
              className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
                activeParentSlug === "all"
                  ? "border-[#0C3C63] bg-[#0C3C63] text-white shadow-xs"
                  : "border-neutral-200 bg-white text-neutral-700 hover:border-[#1696F4] hover:text-[#0879BD]"
              }`}
            >
              ทั้งหมด ({entries.length})
            </button>
            {parentCategories.map((c) => {
              const allowed = descendantByParent.get(c.slug) ?? new Set([c.slug]);
              const count = entries.filter((entry) =>
                entry.kind === "group"
                  ? entry.categorySlugs.some((s) => allowed.has(s))
                  : Boolean(entry.categorySlug && allowed.has(entry.categorySlug)),
              ).length;
              const isActive = activeParentSlug === c.slug;
              return (
                <button
                  key={c.slug}
                  type="button"
                  onClick={() => {
                    setActiveParentSlug(c.slug);
                    setActiveChildSlug(null);
                  }}
                  aria-pressed={isActive}
                  className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
                    isActive
                      ? "border-[#0C3C63] bg-[#0C3C63] text-white shadow-xs"
                      : "border-neutral-200 bg-white text-neutral-700 hover:border-[#1696F4] hover:text-[#0879BD]"
                  }`}
                >
                  {c.name_th}
                  {count > 0 ? ` (${count})` : ""}
                </button>
              );
            })}
          </div>

          {activeParent && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-100 bg-sky-50/70 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {childCategories.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setActiveChildSlug(null)}
                      aria-pressed={activeChildSlug === null}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        activeChildSlug === null
                          ? "border-[#0879BD] bg-[#0879BD] text-white"
                          : "border-neutral-200 bg-white text-neutral-700 hover:border-[#0879BD] hover:text-[#0879BD]"
                      }`}
                    >
                      ทั้งหมดใน {activeParent.name_th}
                    </button>
                    {childCategories.map((child) => {
                      const isChildActive = activeChildSlug === child.slug;
                      const cnt = slugItemCounts.get(child.slug) ?? 0;
                      return (
                        <button
                          key={child.slug}
                          type="button"
                          onClick={() => setActiveChildSlug(isChildActive ? null : child.slug)}
                          aria-pressed={isChildActive}
                          className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                            isChildActive
                              ? "border-[#0879BD] bg-[#0879BD] text-white"
                              : "border-neutral-200 bg-white text-neutral-700 hover:border-[#0879BD] hover:text-[#0879BD]"
                          }`}
                        >
                          {child.name_th} ({cnt})
                        </button>
                      );
                    })}
                  </>
                )}
              </div>
              {activeCategoryLink && (
                <Link
                  href={`/c/${encodeURIComponent(activeCategoryLink.slug)}`}
                  className="text-xs font-bold text-[#0879BD] hover:text-[#0C3C63] hover:underline whitespace-nowrap"
                >
                  เปิดหน้าหมวด {activeCategoryLink.name_th} →
                </Link>
              )}
            </div>
          )}
        </section>
      )}

      <section className="mt-8">
        <h2 className="text-lg font-bold text-neutral-900 mb-4">
          รายการสินค้า{" "}
          <span className="text-sm font-normal text-neutral-400">({filteredEntries.length} รายการ)</span>
        </h2>

        {filteredEntries.length === 0 ? (
          <p className="py-10 text-center text-neutral-400">ยังไม่มีสินค้าในหมวดนี้</p>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
              {visibleEntries.map((entry, index) => {
                const priority = index === 0;
                const eager = index === 1;
                if (entry.kind === "group") {
                  const priceLabel =
                    entry.priceMin == null || entry.priceMax == null
                      ? null
                      : entry.priceMin === entry.priceMax
                        ? formatTHB(entry.priceMin)
                        : `${formatTHB(entry.priceMin)}-${formatTHB(entry.priceMax)}`;
                  return (
                    <Link
                      key={entry.key}
                      href={`/g/${encodeURIComponent(entry.id)}`}
                      className="group block rounded-xl border border-neutral-200 bg-white overflow-hidden hover:shadow-md transition"
                    >
                      <div className="aspect-square bg-neutral-50 grid place-items-center overflow-hidden relative">
                        {entry.cover ? (
                          <CatalogImage
                            src={entry.cover}
                            alt={entry.name}
                            variant={entry.cardImage}
                            priority={priority}
                            eager={eager}
                            className="w-full h-full object-contain p-3 group-hover:scale-105 transition duration-300"
                          />
                        ) : (
                          <span className="text-neutral-300 text-sm px-2 text-center">{entry.name}</span>
                        )}
                      </div>
                      <div className="p-3 space-y-1.5">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-full bg-sky-50 border border-sky-200 px-2 py-0.5 text-[10px] font-semibold text-[#0879BD]">
                            กลุ่มสินค้า
                          </span>
                        </div>
                        <h3 className="text-xs sm:text-sm text-neutral-800 leading-snug line-clamp-none sm:line-clamp-2 min-h-[2.25rem] sm:min-h-[2.5rem]">
                          {entry.name}
                        </h3>
                        {priceLabel && (
                          <div className="font-extrabold text-sm" style={{ color: BRAND }}>
                            {priceLabel}
                          </div>
                        )}
                        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                          <StockBadge
                            inStock={entry.inStock}
                            spec={
                              entry.inquireOnly
                                ? { is_supplier_item: true, supplier_stock_mode: "inquire_only" }
                                : undefined
                            }
                          />
                          <span className="text-[11px] text-neutral-400 whitespace-nowrap">{entry.count} รายการ</span>
                        </div>
                      </div>
                    </Link>
                  );
                }

                const discounted = entry.price < entry.listPrice && entry.listPrice > 0;
                const savePct = discounted
                  ? Math.round(((entry.listPrice - entry.price) / entry.listPrice) * 100)
                  : 0;
                const specForBadge = entry.isSupplierItem || entry.supplierStockMode
                  ? {
                      ...(entry.isSupplierItem ? { is_supplier_item: true } : {}),
                      ...(entry.supplierStockMode ? { supplier_stock_mode: entry.supplierStockMode } : {}),
                    }
                  : null;
                const hideQty =
                  entry.supplierStockMode === "in_stock_unbounded" ||
                  (entry.isSupplierItem && (entry.supplierStockMode === "exact" || !entry.supplierStockMode));

                return (
                  <div
                    key={entry.key}
                    className="group relative rounded-xl border border-neutral-200 bg-white overflow-hidden hover:shadow-md transition"
                  >
                    <Link href={`/p/${encodeURIComponent(normalizeSku(entry.sku))}`} className="block">
                      <div className="aspect-square bg-neutral-50 grid place-items-center overflow-hidden">
                        {entry.image ? (
                          <CatalogImage
                            src={entry.image}
                            alt={entry.name}
                            variant={entry.cardImage}
                            priority={priority}
                            eager={eager}
                            className="w-full h-full object-contain p-3 group-hover:scale-105 transition duration-300"
                          />
                        ) : (
                          <span className="text-neutral-300 text-sm">ไม่มีรูป</span>
                        )}
                      </div>
                      <div className="p-3 space-y-1.5">
                        <div className="text-[11px] text-neutral-400 font-mono">{entry.sku}</div>
                        <h3 className="text-xs sm:text-sm text-neutral-800 leading-snug line-clamp-none sm:line-clamp-2 min-h-[2.25rem] sm:min-h-[2.5rem]">
                          {entry.name}
                        </h3>
                        <div className="flex items-baseline gap-1.5 flex-wrap">
                          <span className="font-extrabold tabular-nums" style={{ color: BRAND }}>
                            {formatTHB(entry.price)}
                          </span>
                          {entry.unit && <span className="text-xs text-neutral-400">/ {entry.unit}</span>}
                          {discounted && (
                            <>
                              <span className="text-xs text-neutral-400 line-through tabular-nums">
                                {formatTHB(entry.listPrice)}
                              </span>
                              {savePct > 0 && (
                                <span className="rounded-full bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 leading-none">
                                  -{savePct}%
                                </span>
                              )}
                            </>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <StockBadge inStock={entry.inStock} stockQty={entry.stockQty} spec={specForBadge} />
                          {entry.inStock && entry.stockQty > 0 && !hideQty && (
                            <span className="text-[11px] text-neutral-500">
                              พร้อมขาย {entry.stockQty.toLocaleString("en-US")} {entry.unit ?? "ชิ้น"}
                            </span>
                          )}
                        </div>
                      </div>
                    </Link>
                    <CardAddButton
                      sku={entry.sku}
                      name={entry.name}
                      price={entry.price}
                      listPrice={entry.listPrice}
                      unit={entry.unit}
                      image={entry.image}
                      moq={entry.moq}
                    />
                  </div>
                );
              })}
            </div>

            {visibleCount < filteredEntries.length && (
              <div className="mt-6 text-center">
                <p className="mb-3 text-sm text-neutral-500" aria-live="polite">
                  แสดง {Math.min(visibleCount, filteredEntries.length)} จาก {filteredEntries.length} รายการ
                </p>
                <button
                  type="button"
                  onClick={showMore}
                  className="min-h-11 rounded-full border border-[#0879BD] bg-white px-6 py-2.5 font-semibold text-[#0879BD] hover:bg-sky-50"
                >
                  โหลดรายการเพิ่ม
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}
