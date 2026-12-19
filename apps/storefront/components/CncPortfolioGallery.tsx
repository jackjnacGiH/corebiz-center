"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  CNC_PORTFOLIO_CATEGORIES,
  CNC_PORTFOLIO_ITEMS,
  type CncCategoryId,
  type CncWorkType,
} from "@/lib/cncPortfolio";

const NAVY = "#0C3C63";

const WORK_TYPE_BADGE_CLASS: Record<CncWorkType, string> = {
  งานชิ้นเดียว: "bg-sky-50 text-[#0879BD] border-sky-200",
  งานแมสจำนวนมาก: "bg-emerald-50 text-emerald-700 border-emerald-200",
  งานโปรเจกต์: "bg-amber-50 text-amber-800 border-amber-200",
};

interface CncPortfolioGalleryProps {
  shopBasePath?: string;
}

export default function CncPortfolioGallery({ shopBasePath = "" }: CncPortfolioGalleryProps) {
  const [activeCategory, setActiveCategory] = useState<"all" | CncCategoryId>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const categoryCounts = useMemo(() => {
    const counts: Record<CncCategoryId, number> = {
      machining: 0,
      lathe: 0,
      "jig-fixture": 0,
      "ict-tester": 0,
    };
    for (const item of CNC_PORTFOLIO_ITEMS) {
      counts[item.categoryId] += 1;
    }
    return counts;
  }, []);

  const filteredItems = useMemo(() => {
    if (activeCategory === "all") return CNC_PORTFOLIO_ITEMS;
    return CNC_PORTFOLIO_ITEMS.filter((item) => item.categoryId === activeCategory);
  }, [activeCategory]);

  const activeIndex = useMemo(() => {
    if (!selectedId) return -1;
    return filteredItems.findIndex((item) => item.id === selectedId);
  }, [filteredItems, selectedId]);

  const activeItem = activeIndex >= 0 ? filteredItems[activeIndex] : null;

  useEffect(() => {
    if (!activeItem) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSelectedId(null);
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        const prevIndex = (activeIndex - 1 + filteredItems.length) % filteredItems.length;
        setSelectedId(filteredItems[prevIndex]?.id ?? null);
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        const nextIndex = (activeIndex + 1) % filteredItems.length;
        setSelectedId(filteredItems[nextIndex]?.id ?? null);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeItem, activeIndex, filteredItems]);

  function handleCategoryChange(nextCategory: "all" | CncCategoryId) {
    setActiveCategory(nextCategory);
    setSelectedId(null);
  }

  function showPrev() {
    if (filteredItems.length === 0 || activeIndex < 0) return;
    const prevIndex = (activeIndex - 1 + filteredItems.length) % filteredItems.length;
    setSelectedId(filteredItems[prevIndex]?.id ?? null);
  }

  function showNext() {
    if (filteredItems.length === 0 || activeIndex < 0) return;
    const nextIndex = (activeIndex + 1) % filteredItems.length;
    setSelectedId(filteredItems[nextIndex]?.id ?? null);
  }

  return (
    <div>
      {/* Category filter tabs */}
      <div className="mt-6 flex flex-wrap gap-2" role="tablist" aria-label="หมวดหมู่ตัวอย่างผลงาน CNC">
        <button
          type="button"
          role="tab"
          aria-selected={activeCategory === "all"}
          onClick={() => handleCategoryChange("all")}
          className={`rounded-full px-4 py-2 text-sm font-semibold transition cursor-pointer ${
            activeCategory === "all"
              ? "bg-[#0C3C63] text-white shadow-sm"
              : "border border-neutral-200 bg-white text-neutral-700 hover:border-[#1696F4] hover:text-[#0C3C63]"
          }`}
        >
          ทั้งหมด ({CNC_PORTFOLIO_ITEMS.length})
        </button>

        {CNC_PORTFOLIO_CATEGORIES.map((category) => {
          const isSelected = activeCategory === category.id;
          return (
            <button
              key={category.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => handleCategoryChange(category.id)}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition cursor-pointer ${
                isSelected
                  ? "bg-[#0C3C63] text-white shadow-sm"
                  : "border border-neutral-200 bg-white text-neutral-700 hover:border-[#1696F4] hover:text-[#0C3C63]"
              }`}
            >
              {category.shortLabel} ({categoryCounts[category.id]})
            </button>
          );
        })}
      </div>

      {/* Portfolio card grid */}
      <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSelectedId(item.id)}
            className="group flex flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white text-left shadow-sm transition hover:border-[#1696F4] hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0879BD] cursor-pointer"
          >
            <div className="aspect-[4/3] w-full overflow-hidden bg-neutral-100">
              <Image
                src={`${shopBasePath}${item.imageSrc}`}
                alt={item.imageAlt}
                width={1200}
                height={900}
                className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
              />
            </div>
            <div className="p-5">
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${WORK_TYPE_BADGE_CLASS[item.workType]}`}
              >
                {item.workType}
              </span>
              <h3 className="mt-2.5 line-clamp-1 text-base font-bold" style={{ color: NAVY }}>
                {item.title}
              </h3>
              <p className="mt-1 line-clamp-1 text-sm text-neutral-600">{item.description}</p>
            </div>
          </button>
        ))}
      </div>

      {/* Lightbox modal */}
      {activeItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
          onClick={() => setSelectedId(null)}
          role="dialog"
          aria-modal="true"
          aria-label={activeItem.title}
        >
          <div
            className="relative w-full max-w-3xl overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-3">
              <span className="text-sm font-semibold text-neutral-600">
                {activeIndex + 1} / {filteredItems.length}
              </span>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label="ปิดหน้าต่าง"
                className="grid h-8 w-8 place-items-center rounded-full text-xl font-semibold text-neutral-600 transition hover:bg-neutral-100 hover:text-neutral-900 cursor-pointer"
              >
                ×
              </button>
            </div>

            <div className="relative aspect-[4/3] w-full bg-neutral-100">
              <Image
                src={`${shopBasePath}${activeItem.imageSrc}`}
                alt={activeItem.imageAlt}
                width={1200}
                height={900}
                className="h-full w-full object-cover"
              />

              <button
                type="button"
                onClick={showPrev}
                aria-label="ภาพก่อนหน้า"
                className="absolute left-3 top-1/2 -translate-y-1/2 grid h-10 w-10 place-items-center rounded-full bg-white/90 text-[#0C3C63] shadow-md transition hover:bg-white cursor-pointer"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                </svg>
              </button>

              <button
                type="button"
                onClick={showNext}
                aria-label="ภาพถัดไป"
                className="absolute right-3 top-1/2 -translate-y-1/2 grid h-10 w-10 place-items-center rounded-full bg-white/90 text-[#0C3C63] shadow-md transition hover:bg-white cursor-pointer"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </button>
            </div>

            <div className="p-5 sm:p-6">
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${WORK_TYPE_BADGE_CLASS[activeItem.workType]}`}
              >
                {activeItem.workType}
              </span>
              <h3 className="mt-2.5 text-lg font-bold" style={{ color: NAVY }}>
                {activeItem.title}
              </h3>
              <p className="mt-1 text-sm text-neutral-600">{activeItem.description}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
