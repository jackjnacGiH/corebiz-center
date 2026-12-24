import { cloneElement } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { imagesOf, collectionArticle, type SCategory, type SGroup, type SProduct } from "@/lib/products";
import { ld, itemListLd, breadcrumbLd, SHOP, categoryUrl, type OrgInfo } from "@/lib/seo";
import CollectionArticle from "@/components/CollectionArticle";
import { effectivePrice } from "@/lib/format";
import { ProductCard, GroupCard, Breadcrumb } from "@/components/ui";
import SearchBox from "@/components/SearchBox";

export const CATEGORY_PAGE_SIZE = 30;

export interface CategoryCatalogData {
  products: SProduct[];
  categories: SCategory[];
  groups: SGroup[];
  org: OrgInfo;
}

export function pageHref(slug: string, page: number): string {
  const base = `/c/${encodeURIComponent(slug)}`;
  return page <= 1 ? base : `${base}/page/${page}`;
}

export function getDescendantCategorySlugs(
  cat: SCategory,
  categories: SCategory[],
): Set<string> {
  const slugs = new Set<string>([cat.slug]);
  if (!cat.id) return slugs;
  const queue = [cat.id];
  const seenIds = new Set<string>([cat.id]);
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

export default function CategoryCatalogView({
  slug,
  currentPage,
  catalog,
}: {
  slug: string;
  currentPage: number;
  catalog: CategoryCatalogData;
}) {
  const cat = catalog.categories.find((c) => c.slug === slug);
  if (!cat) notFound();

  const { groups, org, categories } = catalog;
  const parentCat = cat.parent_id
    ? categories.find((c) => c.id && c.id === cat.parent_id) ?? null
    : null;
  const directChildren = cat.id
    ? categories.filter((c) => c.parent_id === cat.id)
    : [];
  const siblingCategories = parentCat?.id
    ? categories.filter((c) => c.parent_id === parentCat.id)
    : [];

  const includedSlugs = getDescendantCategorySlugs(cat, categories);
  const products = catalog.products.filter(
    (p) => p.category_slug && includedSlugs.has(p.category_slug),
  );

  // Build subcategory cards (for parent pages) and sibling counts (for child pages).
  const statsBySlug = new Map<
    string,
    { skuCount: number; groupIds: Set<string>; image: string | null }
  >();
  for (const p of catalog.products) {
    if (!p.category_slug) continue;
    let st = statsBySlug.get(p.category_slug);
    if (!st) {
      st = { skuCount: 0, groupIds: new Set<string>(), image: null };
      statsBySlug.set(p.category_slug, st);
    }
    st.skuCount += 1;
    if (p.group_id) st.groupIds.add(p.group_id);
    if (!st.image) {
      const img = imagesOf(p)[0];
      if (img) st.image = img;
    }
  }

  const childCards = directChildren
    .map((child) => {
      const descSlugs = getDescendantCategorySlugs(child, categories);
      let skuCount = 0;
      const groupIds = new Set<string>();
      let image: string | null = null;
      for (const s of descSlugs) {
        const st = statsBySlug.get(s);
        if (!st) continue;
        skuCount += st.skuCount;
        for (const gid of st.groupIds) groupIds.add(gid);
        if (!image && st.image) image = st.image;
      }
      return {
        category: child,
        skuCount,
        groupCount: groupIds.size,
        image,
      };
    })
    .filter((card) => card.skuCount > 0);

  const visibleSiblings = siblingCategories.filter(
    (sib) => sib.slug === cat.slug || (statsBySlug.get(sib.slug)?.skuCount ?? 0) > 0,
  );

  // Group-card merge (scoped to this category + its descendants) — same UX as the catalog page.
  const counts = new Map<string, number>();
  const coverFallback = new Map<string, string>();
  const priceMin = new Map<string, number>();
  const priceMax = new Map<string, number>();
  const anyStock = new Map<string, boolean>();
  const anyInquireOnly = new Map<string, boolean>();
  for (const p of products) {
    if (!p.group_id) continue;
    counts.set(p.group_id, (counts.get(p.group_id) ?? 0) + 1);
    if (!coverFallback.has(p.group_id)) {
      const img = imagesOf(p)[0];
      if (img) coverFallback.set(p.group_id, img);
    }
    const eff = effectivePrice(p);
    priceMin.set(p.group_id, Math.min(priceMin.get(p.group_id) ?? Infinity, eff));
    priceMax.set(p.group_id, Math.max(priceMax.get(p.group_id) ?? -Infinity, eff));
    anyStock.set(p.group_id, (anyStock.get(p.group_id) ?? false) || p.in_stock);
    if (p.spec?.supplier_stock_mode === "inquire_only") {
      anyInquireOnly.set(p.group_id, true);
    }
  }
  const visibleGroups = groups.filter((g) => (counts.get(g.id) ?? 0) > 0);
  const ungrouped = products.filter((p) => !p.group_id);

  const entries: { key: string; sort: string; el: React.ReactElement<{ priority?: boolean; eager?: boolean }> }[] = [
    ...visibleGroups.map((g) => ({
      key: `g-${g.id}`,
      sort: g.name,
      el: (
        <GroupCard
          key={`g-${g.id}`}
          id={g.id}
          name={g.name}
          cover={g.cover_image || coverFallback.get(g.id) || null}
          count={counts.get(g.id) ?? 0}
          priceMin={priceMin.get(g.id) ?? null}
          priceMax={priceMax.get(g.id) ?? null}
          inStock={anyStock.get(g.id) ?? false}
          inquireOnly={!(anyStock.get(g.id) ?? false) && (anyInquireOnly.get(g.id) ?? false)}
        />
      ),
    })),
    ...ungrouped.map((p) => ({
      key: `p-${p.id}`,
      sort: p.name_th,
      el: <ProductCard key={`p-${p.id}`} p={p} />,
    })),
  ];
  entries.sort((a, b) => a.sort.localeCompare(b.sort, "th"));
  const pageCount = Math.max(1, Math.ceil(entries.length / CATEGORY_PAGE_SIZE));
  if (currentPage < 1 || currentPage > pageCount) notFound();
  const visibleEntries = entries.slice(
    (currentPage - 1) * CATEGORY_PAGE_SIZE,
    currentPage * CATEGORY_PAGE_SIZE,
  );

  const breadcrumbItems = [
    { name: "หน้าแรก", href: "/" },
    ...(parentCat ? [{ name: parentCat.name_th, href: `/c/${encodeURIComponent(parentCat.slug)}` }] : []),
    { name: cat.name_th },
  ];
  const breadcrumbLdItems = [
    { name: "หน้าแรก", url: SHOP },
    ...(parentCat ? [{ name: parentCat.name_th, url: categoryUrl(parentCat.slug) }] : []),
    { name: cat.name_th, url: categoryUrl(slug) },
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={ld(itemListLd(products))} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld(breadcrumbLd(breadcrumbLdItems))}
      />
      <main id="main-content" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
        <Breadcrumb items={breadcrumbItems} />
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-neutral-900">
          {cat.name_th}
          {currentPage > 1 ? ` — หน้า ${currentPage}` : ""}
        </h1>
        <p className="mt-3 max-w-3xl text-neutral-600">
          รวมสินค้าหมวด {cat.name_th} จาก {org.business_name} ทั้งหมด {products.length} รายการ
          เลือกดูราคา สเปก และสถานะพร้อมส่ง/สั่งจอง พร้อมขอใบเสนอราคาได้ทันที
        </p>
        <div className="mt-6 max-w-xl">
          <SearchBox variant="page" />
        </div>

        {parentCat && visibleSiblings.length > 0 && (
          <nav className="mt-6 flex flex-wrap items-center gap-2" aria-label="หมวดหมู่ย่อยที่เกี่ยวข้อง">
            <Link
              href={`/c/${encodeURIComponent(parentCat.slug)}`}
              className="rounded-full border border-sky-200 bg-sky-50 px-3.5 py-1.5 text-xs font-bold text-[#0C3C63] hover:bg-sky-100 transition"
            >
              ← ดูทั้งหมดใน {parentCat.name_th}
            </Link>
            {visibleSiblings.map((sib) => {
              const isCurrent = sib.slug === cat.slug;
              const cnt = statsBySlug.get(sib.slug)?.skuCount ?? 0;
              return (
                <Link
                  key={sib.slug}
                  href={`/c/${encodeURIComponent(sib.slug)}`}
                  aria-current={isCurrent ? "page" : undefined}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                    isCurrent
                      ? "border-[#0C3C63] bg-[#0C3C63] text-white"
                      : "border-neutral-200 bg-white text-neutral-700 hover:border-[#1696F4] hover:text-[#0879BD]"
                  }`}
                >
                  {sib.name_th}
                  {cnt > 0 ? ` (${cnt})` : ""}
                </Link>
              );
            })}
          </nav>
        )}

        {currentPage === 1 && childCards.length > 0 && (
          <section className="mt-8" aria-labelledby="subcategories-heading">
            <div className="flex items-baseline justify-between gap-2 mb-3">
              <h2 id="subcategories-heading" className="text-base sm:text-lg font-extrabold text-[#0C3C63]">
                หมวดหมู่ย่อยใน {cat.name_th}
              </h2>
              <span className="text-xs text-neutral-500">{childCards.length} หมวดย่อย</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
              {childCards.map(({ category: child, skuCount, groupCount, image }) => (
                <Link
                  key={child.slug}
                  href={`/c/${encodeURIComponent(child.slug)}`}
                  className="group flex items-center gap-3 rounded-xl border border-neutral-200 bg-white p-3 hover:border-[#1696F4] hover:shadow-md transition"
                >
                  <div className="w-14 h-14 flex-shrink-0 rounded-lg bg-neutral-50 border border-neutral-100 grid place-items-center overflow-hidden">
                    {image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={image}
                        alt={child.name_th}
                        width={56}
                        height={56}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-contain p-1 group-hover:scale-105 transition duration-300"
                      />
                    ) : (
                      <span className="text-lg font-bold text-[#0C3C63]">{child.icon || "⚙️"}</span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-neutral-900 group-hover:text-[#0879BD] line-clamp-2 leading-snug">
                      {child.name_th}
                    </div>
                    <div className="mt-0.5 text-[11px] text-neutral-500">
                      {groupCount > 0 ? `${groupCount} กลุ่ม · ` : ""}
                      {skuCount.toLocaleString("en-US")} รายการ
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        <div className="mt-8 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {visibleEntries.map((entry, index) => cloneElement(entry.el, { priority: index === 0, eager: index === 1 }))}
        </div>
        {pageCount > 1 && (
          <nav className="mt-8 flex items-center justify-center gap-3" aria-label="หน้ารายการสินค้า">
            {currentPage > 1 ? (
              <Link
                href={pageHref(slug, currentPage - 1)}
                className="rounded-full border border-neutral-300 bg-white px-5 py-2.5 text-sm font-semibold text-neutral-700 hover:border-[#0879BD] hover:text-[#0879BD]"
              >
                ← หน้าก่อน
              </Link>
            ) : <span />}
            <span className="text-sm text-neutral-500">หน้า {currentPage} จาก {pageCount}</span>
            {currentPage < pageCount ? (
              <Link
                href={pageHref(slug, currentPage + 1)}
                className="rounded-full border border-neutral-300 bg-white px-5 py-2.5 text-sm font-semibold text-neutral-700 hover:border-[#0879BD] hover:text-[#0879BD]"
              >
                หน้าถัดไป →
              </Link>
            ) : <span />}
          </nav>
        )}
        {products.length === 0 && (
          <p className="mt-10 text-center text-neutral-400">ยังไม่มีสินค้าในหมวดนี้</p>
        )}

        {products.length > 0 && (
          <CollectionArticle
            title={cat.name_th}
            article={collectionArticle(cat.name_th, "category", products, org)}
            url={categoryUrl(slug)}
            orgName={org.business_name}
            logoUrl={org.logo_url}
          />
        )}
      </main>
    </>
  );
}
