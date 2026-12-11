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

  const { groups, org } = catalog;
  const products = catalog.products.filter((p) => p.category_slug === slug);

  // Group-card merge (scoped to this category) — same UX as the catalog page.
  const counts = new Map<string, number>();
  const coverFallback = new Map<string, string>();
  const priceMin = new Map<string, number>();
  const priceMax = new Map<string, number>();
  const anyStock = new Map<string, boolean>();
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
  }
  const visibleGroups = groups.filter((g) => (counts.get(g.id) ?? 0) > 0);
  const ungrouped = products.filter((p) => !p.group_id);

  const entries: { key: string; sort: string; el: React.ReactElement<{ priority?: boolean }> }[] = [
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

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={ld(itemListLd(products))} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld(
          breadcrumbLd([
            { name: "หน้าแรก", url: SHOP },
            { name: cat.name_th, url: categoryUrl(slug) },
          ]),
        )}
      />
      <main id="main-content" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
        <Breadcrumb items={[{ name: "หน้าแรก", href: "/" }, { name: cat.name_th }]} />
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-neutral-900">
          {cat.name_th}
          {currentPage > 1 ? ` — หน้า ${currentPage}` : ""}
        </h1>
        <p className="mt-3 max-w-3xl text-neutral-600">
          รวมสินค้าหมวด {cat.name_th} จาก {org.business_name} ทั้งหมด {products.length} รายการ
          เลือกดูราคา สเปก และสถานะพร้อมส่ง/สั่งผลิต พร้อมขอใบเสนอราคาได้ทันที
        </p>
        <div className="mt-6 max-w-xl">
          <SearchBox variant="page" />
        </div>
        <div className="mt-8 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {visibleEntries.map((entry, index) => cloneElement(entry.el, { priority: index < 2 }))}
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
