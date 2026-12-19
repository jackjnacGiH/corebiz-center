import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { keywordsFromProducts, collectionArticle } from "@/lib/products";
import { getCatalogGroupById as getGroupById, getCatalogProductsByGroup as getProductsByGroup } from "@/lib/catalogPages";
import { getPrerenderGroupParams } from "@/lib/buildCatalog";
import { buildGroupImageAlt, compactSeoText, compactSeoTitle, getOrg, ld, itemListLd, pageOpenGraph, productGroupLd, breadcrumbLd, faqLd, SHOP, groupUrl } from "@/lib/seo";
import CollectionArticle from "@/components/CollectionArticle";
import { Breadcrumb } from "@/components/ui";
import ProductViews from "@/components/ProductViews";
import GroupShowcase from "@/components/GroupShowcase";
import SearchBox from "@/components/SearchBox";
import { getGroupCrossSiteGuide } from "@/lib/crossSiteGuides";
import { getGroupShowcase, shouldShowShowcaseInfographic } from "@/lib/groupShowcase";
import { catalogImageVariant } from "@/lib/catalogImages";

export const revalidate = 1800;
export const dynamicParams = true;

export function generateStaticParams() {
  return getPrerenderGroupParams();
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const groupId = decodeURIComponent(id);
  const [group, products] = await Promise.all([getGroupById(groupId), getProductsByGroup(groupId)]);
  if (!group) return { title: "ไม่พบกลุ่มสินค้า" };
  const desc = compactSeoText(
    (group.description && group.description.trim()) ||
      `รวมสินค้ากลุ่ม ${group.name} จาก JNAC ${products.length} รายการ พร้อมราคา สเปก และสถานะพร้อมส่ง/สั่งผลิต — ขอใบเสนอราคาได้ทันที`,
    155,
  );
  const title = compactSeoTitle(`${group.name} – กลุ่มสินค้า`);
  const showcase = products.length > 0 ? getGroupShowcase(group, products) : null;
  const showInfographic = showcase ? shouldShowShowcaseInfographic(showcase, products[0]) : false;
  const ogImages = Array.from(
    new Set(
      [
        showInfographic && showcase ? `${SHOP}${showcase.infographicSrc}` : null,
        group.cover_image,
        ...products.flatMap((p) => (Array.isArray(p.images) ? p.images : [])),
      ].filter((x): x is string => typeof x === "string" && x.trim().length > 0),
    ),
  ).slice(0, 4);
  return {
    title,
    description: desc,
    keywords: keywordsFromProducts(products, [group.name]),
    alternates: { canonical: `/g/${encodeURIComponent(group.id)}` },
    openGraph: pageOpenGraph({
      title,
      description: desc,
      url: groupUrl(group.id),
      images: ogImages.map((url) => ({ url, alt: buildGroupImageAlt(group.name) })),
    }),
    twitter: {
      card: "summary_large_image",
      title,
      description: desc,
      ...(ogImages.length ? { images: ogImages } : {}),
    },
  };
}

export default async function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const groupId = decodeURIComponent(id);
  const [group, products, org] = await Promise.all([getGroupById(groupId), getProductsByGroup(groupId), getOrg()]);
  if (!group) notFound();
  const crossSiteGuide = getGroupCrossSiteGuide(group.id, group.name);
  const showcase = products.length > 0 ? getGroupShowcase(group, products) : null;
  const productsWithCardImages = products.map((product) => ({
    ...product,
    card_image: catalogImageVariant(product.images?.[0]),
  }));
  const articleNode =
    products.length > 0 ? (
      <CollectionArticle
        title={group.name}
        article={collectionArticle(group.name, "group", products, org)}
        url={groupUrl(group.id)}
        orgName={org.business_name}
        logoUrl={org.logo_url}
      />
    ) : null;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld(
          productGroupLd(
            group,
            products,
            org,
            showcase && shouldShowShowcaseInfographic(showcase, products[0])
              ? [`${SHOP}${showcase.infographicSrc}`]
              : [],
          ),
        )}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={ld(itemListLd(products))} />
      {showcase && <script type="application/ld+json" dangerouslySetInnerHTML={ld(faqLd(showcase.faqs))} />}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld(
          breadcrumbLd([
            { name: "หน้าแรก", url: SHOP },
            { name: group.name, url: groupUrl(group.id) },
          ]),
        )}
      />
      <main id="main-content" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
        <Breadcrumb items={[{ name: "หน้าแรก", href: "/" }, { name: group.name }]} />
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-neutral-900">
          {group.name}
        </h1>
        <p className="mt-3 max-w-3xl text-neutral-600">
          {group.description && group.description.trim()
            ? group.description
            : `รวมสินค้ากลุ่ม ${group.name} จาก ${org.business_name} ทั้งหมด ${products.length} รายการ เลือกดูราคา สเปก และสถานะพร้อมส่ง/สั่งผลิต พร้อมขอใบเสนอราคาได้ทันที`}
        </p>
        {crossSiteGuide && (
          <section
            className="mt-6 max-w-5xl rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-5 shadow-sm sm:p-6"
            aria-labelledby="cross-site-guide-title"
          >
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="max-w-2xl">
                <p className="text-xs font-bold uppercase tracking-wide text-[#0879BD]">
                  {crossSiteGuide.eyebrow}
                </p>
                <h2
                  id="cross-site-guide-title"
                  className="mt-2 text-xl font-bold leading-snug text-[#0C3C63] sm:text-2xl"
                >
                  {crossSiteGuide.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-neutral-700 sm:text-base">
                  {crossSiteGuide.description}
                </p>
              </div>
              <Link
                href={crossSiteGuide.href}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0C3C63] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#082F4D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0879BD]"
              >
                {crossSiteGuide.cta}
                <span aria-hidden="true">→</span>
              </Link>
            </div>
          </section>
        )}
        <div className="mt-6 max-w-xl">
          <SearchBox variant="page" />
        </div>
        {products.length > 0 && showcase && (
          <GroupShowcase
            group={group}
            products={productsWithCardImages}
            showcase={showcase}
            orgPhone={org.phone}
            guideSlot={articleNode}
          />
        )}
        {products.length > 0 && !showcase && (
          <>
            <div className="mt-8">
              <ProductViews products={productsWithCardImages} />
            </div>
            {articleNode}
          </>
        )}
        {products.length === 0 && (
          <p className="mt-10 text-center text-neutral-400">ยังไม่มีสินค้าในกลุ่มนี้</p>
        )}
      </main>
    </>
  );
}
