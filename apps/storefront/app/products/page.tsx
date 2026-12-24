import type { Metadata } from "next";
import { imagesOf } from "@/lib/products";
import { getCategoryCatalog } from "@/lib/categoryCatalog";
import { catalogImageVariant } from "@/lib/catalogImages";
import { ld, itemListLd, breadcrumbLd, pageOpenGraph, SHOP, DEFAULT_OG_IMAGE } from "@/lib/seo";
import { effectivePrice } from "@/lib/format";
import { Breadcrumb } from "@/components/ui";
import SearchBox from "@/components/SearchBox";
import ProductsCatalogClient, { type CatalogEntryItem } from "@/components/ProductsCatalogClient";

export const revalidate = 1800;
export const metadata: Metadata = {
  title: "สินค้าทั้งหมด – แคตตาล็อก JNAC",
  description:
    "แคตตาล็อกสินค้า JNAC สำหรับงานขัด ตัด เจียร เครื่องมือ และพลาสติกวิศวกรรม พร้อมราคา สเปก สถานะสินค้า และช่องทางขอใบเสนอราคา",
  keywords:
    "กระดาษทราย, จานทรายซ้อน, ใบตัด, ใบเจียร, ล้อขัด, ใยขัดสังเคราะห์, สก๊อตไบร์ท, หินเจียร, MIRKA, KLINGSPOR, งานขัด ตัด เจียร, เครื่องมือช่าง, Tool, พลาสติกวิศวกรรม, JNAC, ราคาส่ง, สินค้าอุตสาหกรรม",
  alternates: { canonical: "/products" },
  openGraph: pageOpenGraph({
    title: "สินค้าทั้งหมด – แคตตาล็อก JNAC",
    description:
      "แคตตาล็อกสินค้า JNAC สำหรับงานขัด ตัด เจียร เครื่องมือ และพลาสติกวิศวกรรม พร้อมราคา สเปก สถานะสินค้า และช่องทางขอใบเสนอราคา",
    url: "/products",
  }),
  twitter: {
    card: "summary_large_image",
    title: "สินค้าทั้งหมด – แคตตาล็อก JNAC",
    description:
      "แคตตาล็อกสินค้า JNAC สำหรับงานขัด ตัด เจียร เครื่องมือ และพลาสติกวิศวกรรม พร้อมราคา สเปก สถานะสินค้า และช่องทางขอใบเสนอราคา",
    images: [DEFAULT_OG_IMAGE],
  },
};

export default async function ProductsCatalog() {
  const { groups, products, categories, org } = await getCategoryCatalog();

  const counts = new Map<string, number>();
  const coverFallback = new Map<string, string>();
  const priceMin = new Map<string, number>();
  const priceMax = new Map<string, number>();
  const anyStock = new Map<string, boolean>();
  const anyInquireOnly = new Map<string, boolean>();
  const groupCategorySlugs = new Map<string, Set<string>>();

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
    if (p.category_slug) {
      let slugs = groupCategorySlugs.get(p.group_id);
      if (!slugs) {
        slugs = new Set<string>();
        groupCategorySlugs.set(p.group_id, slugs);
      }
      slugs.add(p.category_slug);
    }
  }
  const visibleGroups = groups.filter((g) => (counts.get(g.id) ?? 0) > 0);
  const ungrouped = products.filter((p) => !p.group_id);

  const entries: CatalogEntryItem[] = [
    ...visibleGroups.map((g): CatalogEntryItem => {
      const cover = g.cover_image || coverFallback.get(g.id) || null;
      return {
        kind: "group",
        key: `g-${g.id}`,
        id: g.id,
        name: g.name,
        cover,
        cardImage: catalogImageVariant(cover),
        count: counts.get(g.id) ?? 0,
        priceMin: priceMin.get(g.id) ?? null,
        priceMax: priceMax.get(g.id) ?? null,
        inStock: anyStock.get(g.id) ?? false,
        inquireOnly: !(anyStock.get(g.id) ?? false) && (anyInquireOnly.get(g.id) ?? false),
        categorySlugs: Array.from(groupCategorySlugs.get(g.id) ?? []),
      };
    }),
    ...ungrouped.map((p): CatalogEntryItem => {
      const img = imagesOf(p)[0] ?? null;
      return {
        kind: "product",
        key: `p-${p.id}`,
        id: p.id,
        sku: p.sku,
        name: p.name_th,
        image: img,
        cardImage: catalogImageVariant(img),
        price: effectivePrice(p),
        listPrice: Number(p.price || 0),
        unit: p.unit,
        inStock: p.in_stock,
        stockQty: p.stock_qty,
        isSupplierItem: p.spec?.is_supplier_item === true,
        supplierStockMode:
          typeof p.spec?.supplier_stock_mode === "string" ? p.spec.supplier_stock_mode : undefined,
        moq: p.min_order_qty ?? 1,
        categorySlug: p.category_slug,
      };
    }),
  ];
  entries.sort((a, b) => a.name.localeCompare(b.name, "th"));

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={ld(itemListLd(products))} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld(
          breadcrumbLd([
            { name: "หน้าแรก", url: SHOP },
            { name: "สินค้าทั้งหมด", url: `${SHOP}/products` },
          ]),
        )}
      />

      <main id="main-content" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
        <Breadcrumb items={[{ name: "หน้าแรก", href: "/" }, { name: "สินค้าทั้งหมด" }]} />
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-neutral-900">
          สินค้าทั้งหมด
        </h1>
        <p className="mt-2 text-neutral-600">
          {org.business_name} — งานขัด ตัด เจียร, เครื่องมือช่าง และพลาสติกวิศวกรรม
        </p>

        <div className="mt-6 max-w-xl">
          <SearchBox variant="page" />
        </div>

        <ProductsCatalogClient entries={entries} categories={categories} />
      </main>
    </>
  );
}
