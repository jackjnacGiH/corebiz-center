import type { Metadata } from "next";
import CatalogImage from "@/components/CatalogImage";
import { catalogImageVariant } from "@/lib/catalogImages";
import { notFound, permanentRedirect } from "next/navigation";
import { getCatalogProductBySku as getProductBySku } from "@/lib/catalogPages";
import { getPrerenderProductParams } from "@/lib/buildCatalog";
import {
  normalizeSku,
  imagesOf,
  productSummary,
  detailBullets,
  specRows,
  faqOf,
  seoKeywords,
  productArticle,
} from "@/lib/products";
import {
  buildProductImageAlt,
  compactSeoText,
  compactSeoTitle,
  getOrg,
  ld,
  normalizeBrandName,
  pageOpenGraph,
  productLd,
  faqLd,
  breadcrumbLd,
  productUrl,
  categoryUrl,
  groupUrl,
  SHOP,
} from "@/lib/seo";
import { Breadcrumb } from "@/components/ui";
import ProductShowcaseDetails from "@/components/ProductShowcaseDetails";
import SearchBox from "@/components/SearchBox";
import Link from "next/link";
import { findComparisonsForText } from "@/lib/comparisons";
import { getProductCrossSiteGuide } from "@/lib/crossSiteGuides";
import { getProductShowcase, shouldShowShowcaseInfographic } from "@/lib/groupShowcase";

export const revalidate = 1800;
export const dynamicParams = true;

export function generateStaticParams() {
  // Build known SKUs from a shared bulk snapshot; new SKUs still use ISR.
  return getPrerenderProductParams();
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ sku: string }>;
}): Promise<Metadata> {
  const { sku } = await params;
  const [p, org] = await Promise.all([getProductBySku(decodeURIComponent(sku)), getOrg()]);
  if (!p) return { title: "ไม่พบสินค้า" };
  const desc = compactSeoText(productSummary(p, org.business_name), 155);
  const displayBrand = normalizeBrandName(p.brand);
  const title = compactSeoTitle(`${p.name_th}${displayBrand ? ` (${displayBrand})` : ""}`);
  const imgs = imagesOf(p);
  const showcase = getProductShowcase(p);
  const infographicUrl = shouldShowShowcaseInfographic(showcase, p) ? `${SHOP}${showcase.infographicSrc}` : null;
  const ogImages = Array.from(
    new Set(
      [imgs[0], infographicUrl].filter(
        (x): x is string => typeof x === "string" && x.trim().length > 0,
      ),
    ),
  );
  const canonicalSku = normalizeSku(p.sku);
  const canonicalPath = `/p/${encodeURIComponent(canonicalSku)}`;
  const ogImageObjects = ogImages.map((url, idx) => ({
    url,
    alt: url === infographicUrl ? buildProductImageAlt(p, idx, "infographic") : buildProductImageAlt(p, idx),
  }));
  return {
    title,
    description: desc,
    keywords: seoKeywords(p),
    alternates: { canonical: canonicalPath },
    openGraph: pageOpenGraph({
      title,
      description: desc,
      url: productUrl(p.sku),
      images: ogImageObjects,
    }),
    twitter: {
      card: "summary_large_image",
      title,
      description: desc,
      ...(ogImages.length ? { images: ogImages } : {}),
    },
  };
}

function buildProductImageSlides(imgs: string[], seoImageTitle: string) {
  const isSpecUrl = (src: string) => /-spec\.webp(?:[?#]|$)/i.test(src);
  let realPhotoCount = 0;
  let prevWasSpec = false;
  return imgs.map((src) => {
    const isSpec = isSpecUrl(src);
    let alt: string;
    if (isSpec) {
      prevWasSpec = true;
      alt = `ภาพหน้าปก J-NaC ${seoImageTitle}`;
    } else {
      realPhotoCount += 1;
      const firstRealAfterSpec = prevWasSpec && realPhotoCount === 1;
      prevWasSpec = false;
      alt = firstRealAfterSpec
        ? `${seoImageTitle} — รูปสินค้าจริง`
        : `${seoImageTitle} — มุมที่ ${realPhotoCount}`;
    }
    return {
      src,
      variant: catalogImageVariant(src),
      alt,
    };
  });
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ sku: string }>;
}) {
  const { sku } = await params;
  const decodedSku = decodeURIComponent(sku);
  const [p, org] = await Promise.all([getProductBySku(decodeURIComponent(sku)), getOrg()]);
  if (!p) notFound();
  const cleanSku = normalizeSku(p.sku);
  if (cleanSku && decodedSku !== cleanSku) {
    permanentRedirect(`/p/${encodeURIComponent(cleanSku)}`);
  }

  const imgs = imagesOf(p);
  const trimmedBrand = p.brand?.trim() ?? "";
  const hasBrandInName =
    Boolean(trimmedBrand) &&
    (p.name_th || "").toLowerCase().includes(`(${trimmedBrand.toLowerCase()})`);
  const seoImageTitle = `${p.name_th}${trimmedBrand && !hasBrandInName ? ` (${trimmedBrand})` : ""}`;
  const imageSlides = buildProductImageSlides(imgs, seoImageTitle);
  const heroImageNode = imgs[0] ? (
    <CatalogImage
      src={imgs[0]}
      alt={imageSlides[0]?.alt ?? buildProductImageAlt(p, 0)}
      variant={catalogImageVariant(imgs[0])}
      priority
      sizes="(min-width: 1024px) 600px, 100vw"
      className="object-contain w-full h-full p-4 sm:p-6"
    />
  ) : null;
  const originalImageLink = imgs[0] ? (
    <a
      href={imgs[0]}
      target="_blank"
      rel="noopener noreferrer"
      className="font-semibold text-[#0879BD] underline underline-offset-4 hover:text-[#0C3C63]"
    >
      เปิดรูปต้นฉบับ ↗
    </a>
  ) : null;
  const showcase = getProductShowcase(p);
  const summary = productSummary(p, org.business_name);
  const details = detailBullets(p);
  const specs = specRows(p);
  const faqs = faqOf(p, org);
  const article = productArticle(p, org);
  const articleBody = article.flatMap((s) => [s.h, ...s.body]).join(" ");
  const relatedComparisons = findComparisonsForText(
    [
      p.name_th,
      p.name_en,
      p.description_th,
      p.description_en,
      p.category_name_th,
      p.group_name,
      ...(p.tags ?? []),
      ...(p.feature_tags ?? []),
    ]
      .filter(Boolean)
      .join(" "),
  );
  const crossSiteGuide = getProductCrossSiteGuide(
    [p.name_th, p.name_en, p.category_name_th, p.group_name, ...(p.tags ?? [])]
      .filter(Boolean)
      .join(" "),
  );

  // Prefer the product group for the breadcrumb (matches the shop's group-first
  // navigation), falling back to the category.
  const parent =
    p.group_id && p.group_name
      ? { name: p.group_name, href: `/g/${p.group_id}`, url: groupUrl(p.group_id) }
      : p.category_slug && p.category_name_th
        ? { name: p.category_name_th, href: `/c/${p.category_slug}`, url: categoryUrl(p.category_slug) }
        : null;

  const crumbItems = [
    { name: "หน้าแรก", href: "/" },
    ...(parent ? [{ name: parent.name, href: parent.href }] : []),
    { name: p.name_th },
  ];
  const crumbLdItems = [
    { name: "หน้าแรก", url: SHOP },
    ...(parent ? [{ name: parent.name, url: parent.url }] : []),
    { name: p.name_th, url: productUrl(p.sku) },
  ];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld(
          productLd(
            p,
            org,
            specs,
            shouldShowShowcaseInfographic(showcase, p) ? [`${SHOP}${showcase.infographicSrc}`] : [],
          ),
        )}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={ld(faqLd(faqs))} />
      <script type="application/ld+json" dangerouslySetInnerHTML={ld(breadcrumbLd(crumbLdItems))} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld({
          "@context": "https://schema.org",
          "@type": "Article",
          headline: `${p.name_th}: คู่มือการเลือกและใช้งาน`,
          about: p.name_th,
          inLanguage: "th-TH",
          articleBody,
          author: { "@type": "Organization", name: org.business_name },
          ...(p.updated_at ? { dateModified: p.updated_at } : {}),
          publisher: {
            "@type": "Organization",
            name: org.business_name,
            ...(org.logo_url ? { logo: { "@type": "ImageObject", url: org.logo_url } } : {}),
          },
          mainEntityOfPage: productUrl(p.sku),
        })}
      />

      <main id="main-content" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
        <Breadcrumb items={crumbItems} />

        <div className="mb-8 max-w-xl">
          <SearchBox variant="page" />
        </div>

        <ProductShowcaseDetails
          product={p}
          images={imageSlides}
          heroImageNode={heroImageNode}
          originalImageLink={originalImageLink}
          showcase={showcase}
          summary={summary}
          details={details}
          specs={specs}
          orgPhone={org.phone}
        />

        {/* FAQ (AEO: FAQPage schema) */}
        <section className="mt-16">
          <h2 className="text-2xl font-bold text-neutral-900 mb-6">คำถามที่พบบ่อย (FAQ)</h2>
          <div className="space-y-4">
            {faqs.map((f, i) => (
              <div key={i} className="rounded-xl border border-neutral-200 bg-white p-5">
                <h3 className="font-semibold text-neutral-900">{f.q}</h3>
                <p className="mt-2 text-sm text-neutral-600 leading-relaxed">{f.a}</p>
              </div>
            ))}
          </div>
        </section>

        {/* In-depth article (SEO / AEO) — auto-composed from product data */}
        <section className="mt-16 max-w-3xl">
          <h2 className="text-2xl font-bold text-neutral-900 mb-6">
            เจาะลึก {p.name_th}: ความรู้และการใช้งาน
          </h2>
          <article className="space-y-6">
            {article.map((s, i) => (
              <div key={i}>
                <h3 className="text-lg font-bold text-neutral-900 mb-2">{s.h}</h3>
                {s.body.map((para, j) => (
                  <p key={j} className="text-sm text-neutral-600 leading-relaxed mb-2">
                    {para}
                  </p>
                ))}
              </div>
            ))}
          </article>
        </section>

        {crossSiteGuide && (
          <section
            className="mt-16 max-w-4xl rounded-2xl border border-sky-200 bg-white p-6 shadow-sm sm:p-8"
            aria-labelledby="jnac-knowledge-guide"
          >
            <p className="text-xs font-bold uppercase tracking-wide text-[#0879BD]">
              {crossSiteGuide.eyebrow}
            </p>
            <h2 id="jnac-knowledge-guide" className="mt-2 text-2xl font-bold text-[#0C3C63]">
              {crossSiteGuide.title}
            </h2>
            <p className="mt-3 max-w-3xl leading-relaxed text-neutral-700">
              {crossSiteGuide.description}
            </p>
            <Link
              href={crossSiteGuide.href}
              className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-[#0C3C63] px-5 py-3 font-semibold text-white transition hover:bg-[#082F4D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0879BD]"
            >
              {crossSiteGuide.cta} →
            </Link>
          </section>
        )}

        {relatedComparisons.length > 0 && (
          <section className="mt-16 max-w-4xl rounded-2xl border border-sky-100 bg-sky-50 p-6 sm:p-8" aria-labelledby="related-comparisons">
            <h2 id="related-comparisons" className="text-2xl font-bold text-[#0C3C63]">
              คู่มือเปรียบเทียบที่เกี่ยวข้อง
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-700">
              ใช้คู่มือเหล่านี้ช่วยเทียบประเภทวัสดุขัดก่อนยืนยันขนาด เบอร์ และสเปกของสินค้ารุ่นจริง
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              {relatedComparisons.map((comparison) => (
                <Link
                  key={comparison.slug}
                  href={`/compare/${comparison.slug}`}
                  className="inline-flex min-h-11 items-center rounded-lg bg-white px-4 py-3 font-semibold text-[#0C3C63] shadow-sm ring-1 ring-sky-200 transition hover:bg-sky-100"
                >
                  {comparison.shortTitle} →
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>
    </>
  );
}
