import type { Metadata } from "next";
import { cache } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import { keywordsFromProducts } from "@/lib/products";
import { getCategoryCatalog } from "@/lib/categoryCatalog";
import { compactSeoTitle, pageOpenGraph, DEFAULT_OG_IMAGE } from "@/lib/seo";
import CategoryCatalogView, { getDescendantCategorySlugs } from "@/components/CategoryCatalogView";

export const dynamic = "force-static";
export const revalidate = 1800;
export const dynamicParams = true;

export function generateStaticParams() {
  return [];
}

const readCatalog = cache(getCategoryCatalog);

function parsePositivePage(raw: string): number {
  if (!/^\d+$/.test(raw)) return 0;
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; page: string }>;
}): Promise<Metadata> {
  const { slug, page } = await params;
  const currentPage = parsePositivePage(page);
  if (currentPage < 1) return { title: "ไม่พบหน้าหมวดหมู่" };
  const catalog = await readCatalog();
  const cat = catalog.categories.find((c) => c.slug === slug);
  if (!cat) return { title: "ไม่พบหมวดหมู่" };
  const includedSlugs = getDescendantCategorySlugs(cat, catalog.categories);
  const products = catalog.products.filter((p) => p.category_slug && includedSlugs.has(p.category_slug));
  const title = compactSeoTitle(`${cat.name_th} – สินค้า หน้า ${currentPage}`);
  const description = `รวมสินค้าหมวด ${cat.name_th} (หน้า ${currentPage}) จาก JNAC ${products.length} รายการ พร้อมราคา สเปก และสถานะพร้อมส่ง/สั่งผลิต`;
  const canonical = `/c/${encodeURIComponent(slug)}/page/${currentPage}`;
  return {
    title,
    description,
    keywords: keywordsFromProducts(products, [cat.name_th, cat.name_en || ""]),
    alternates: { canonical },
    openGraph: pageOpenGraph({ title, description, url: canonical }),
    twitter: { card: "summary_large_image", title, description, images: [DEFAULT_OG_IMAGE] },
  };
}

export default async function CategoryPaginatedPage({
  params,
}: {
  params: Promise<{ slug: string; page: string }>;
}) {
  const { slug, page } = await params;
  const currentPage = parsePositivePage(page);
  if (currentPage < 1) notFound();
  if (currentPage === 1) permanentRedirect(`/c/${encodeURIComponent(slug)}`);
  const catalog = await readCatalog();
  return <CategoryCatalogView slug={slug} currentPage={currentPage} catalog={catalog} />;
}
