import type { Metadata } from "next";
import { cache } from "react";
import { getCategories, keywordsFromProducts } from "@/lib/products";
import { getCategoryCatalog } from "@/lib/categoryCatalog";
import { compactSeoTitle, pageOpenGraph, DEFAULT_OG_IMAGE } from "@/lib/seo";
import CategoryCatalogView, { getDescendantCategorySlugs } from "@/components/CategoryCatalogView";

export const revalidate = 1800;
export const dynamicParams = true;

const readCatalog = cache(getCategoryCatalog);

export async function generateStaticParams() {
  try {
    const categories = await getCategories();
    return categories.map((c) => ({ slug: c.slug }));
  } catch {
    return [];
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const catalog = await readCatalog();
  const cat = catalog.categories.find((c) => c.slug === slug);
  if (!cat) return { title: "ไม่พบหมวดหมู่" };
  const includedSlugs = getDescendantCategorySlugs(cat, catalog.categories);
  const products = catalog.products.filter((p) => p.category_slug && includedSlugs.has(p.category_slug));
  const title = compactSeoTitle(`${cat.name_th} – สินค้า`);
  const description = `รวมสินค้าหมวด ${cat.name_th} จาก JNAC ${products.length} รายการ พร้อมราคา สเปก และสถานะพร้อมส่ง/สั่งผลิต — ขอใบเสนอราคาได้ทันที`;
  const canonical = `/c/${encodeURIComponent(slug)}`;
  return {
    title,
    description,
    keywords: keywordsFromProducts(products, [cat.name_th, cat.name_en || ""]),
    alternates: { canonical },
    openGraph: pageOpenGraph({ title, description, url: canonical }),
    twitter: { card: "summary_large_image", title, description, images: [DEFAULT_OG_IMAGE] },
  };
}

export default async function CategoryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const catalog = await readCatalog();
  return <CategoryCatalogView slug={slug} currentPage={1} catalog={catalog} />;
}
