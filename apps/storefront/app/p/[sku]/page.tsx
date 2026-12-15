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
  compactSeoTitle,
  getOrg,
  ld,
  productLd,
  faqLd,
  breadcrumbLd,
  productUrl,
  categoryUrl,
  groupUrl,
  SHOP,
} from "@/lib/seo";
import { effectivePrice, formatTHB } from "@/lib/format";
import { Breadcrumb, StockBadge } from "@/components/ui";
import AddToCartButton from "@/components/cart/AddToCartButton";
import SearchBox from "@/components/SearchBox";
import TierPrice from "@/components/TierPrice";
import Link from "next/link";
import { findComparisonsForText } from "@/lib/comparisons";
import { getProductCrossSiteGuide } from "@/lib/crossSiteGuides";

export const revalidate = 1800;
export const dynamicParams = true;

const BRAND = "#1696F4";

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
  const desc = productSummary(p, org.business_name).slice(0, 155);
  const title = compactSeoTitle(`${p.name_th}${p.brand ? ` (${p.brand})` : ""}`);
  const imgs = imagesOf(p);
  return {
    title,
    description: desc,
    keywords: seoKeywords(p),
    alternates: { canonical: `/p/${encodeURIComponent(p.sku.trim())}` },
    openGraph: {
      title,
      description: desc,
      url: productUrl(p.sku),
      type: "website",
      images: imgs.slice(0, 1),
    },
  };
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
      <script type="application/ld+json" dangerouslySetInnerHTML={ld(productLd(p, org, specs))} />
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

        <div className="lg:grid lg:grid-cols-2 lg:gap-x-12 xl:gap-x-16">
          {/* Images */}
          <div className="flex flex-col gap-4">
            <div className="aspect-square bg-white rounded-2xl border border-neutral-200 overflow-hidden flex items-center justify-center relative">
              {imgs[0] ? (
                <CatalogImage src={imgs[0]} alt={p.name_th} variant={catalogImageVariant(imgs[0])} priority sizes="(min-width: 1024px) 600px, 100vw" className="object-contain w-full h-full p-8" />
              ) : (
                <span className="text-neutral-300">ไม่มีรูปสินค้า</span>
              )}
              <span className="absolute top-4 left-4">
                <StockBadge inStock={p.in_stock} />
              </span>
            </div>
            {imgs[0] && <a href={imgs[0]} target="_blank" rel="noopener noreferrer" className="self-start text-sm font-semibold text-[#0879BD] underline underline-offset-4">เปิดรูปต้นฉบับ ↗</a>}
            {imgs.length > 1 && (
              <div className="grid grid-cols-4 gap-3">
                {imgs.slice(0, 4).map((src, i) => (
                  <div
                    key={i}
                    className="aspect-square bg-white rounded-lg border border-neutral-200 p-2"
                  >
                    <a href={src} target="_blank" rel="noopener noreferrer" className="block h-full w-full">
                      <CatalogImage src={src} alt={`${p.name_th} รูปที่ ${i + 1}`} variant={catalogImageVariant(src)} sizes="(min-width: 1024px) 150px, 25vw" className="w-full h-full object-contain" />
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Details */}
          <div className="mt-10 lg:mt-0">
            <div className="mb-2">
              <span className="inline-flex items-center rounded-md bg-neutral-100 px-2.5 py-1 text-sm sm:text-base font-mono font-semibold text-neutral-700">
                SKU: {p.sku}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-neutral-900">
              {p.name_th}
            </h1>
            {p.name_en && <p className="mt-1 text-sm text-neutral-500">{p.name_en}</p>}

            <div className="mt-4 flex items-baseline gap-3">
              <span className="text-3xl font-extrabold" style={{ color: BRAND }}>
                {formatTHB(effectivePrice(p))}
              </span>
              {effectivePrice(p) < Number(p.price || 0) && (
                <span className="text-lg text-neutral-400 line-through">
                  {formatTHB(Number(p.price))}
                </span>
              )}
              {p.unit && <span className="text-sm text-neutral-400">/ {p.unit}</span>}
            </div>
            <p className="mt-1 text-xs text-neutral-400">ยังไม่รวมภาษีมูลค่าเพิ่ม 7%</p>
            <p className="mt-2 text-sm font-medium">
              {p.in_stock ? (
                <span className="text-green-700">
                  ● พร้อมขาย {p.stock_qty.toLocaleString("en-US")} {p.unit ?? "ชิ้น"}
                </span>
              ) : (
                <span className="text-amber-700">✦ สั่งผลิต (ผลิตตามคำสั่งซื้อ)</span>
              )}
            </p>

            {/* Member price by customer tier (client-side; guests see nothing) */}
            <TierPrice price={effectivePrice(p)} />

            {/* Answer-first (AEO) */}
            <div
              className="mt-6 border-l-4 pl-4 py-3 pr-4 rounded-r-lg"
              style={{ borderColor: BRAND, background: "rgba(22,150,244,0.06)" }}
            >
              <h2 className="text-sm font-bold text-neutral-900 mb-1">{p.name_th} คืออะไร?</h2>
              <p className="text-sm text-neutral-700 leading-relaxed">{summary}</p>
            </div>

            <div className="mt-8 flex flex-wrap gap-3">
              <AddToCartButton
                sku={p.sku}
                name={p.name_th}
                price={effectivePrice(p)}
                unit={p.unit}
                image={imgs[0] ?? null}
                moq={p.min_order_qty ?? 1}
              />
              {org.phone && (
                <a
                  href={`tel:${org.phone.replace(/\s+/g, "")}`}
                  className="rounded-lg border border-neutral-300 py-3.5 px-5 font-semibold text-neutral-700 hover:bg-neutral-50 transition"
                >
                  โทร {org.phone}
                </a>
              )}
            </div>

            {details.length > 0 && (
              <div className="mt-10 border-t border-neutral-200 pt-8">
                <h2 className="text-lg font-bold text-neutral-900 mb-4">รายละเอียดสินค้า</h2>
                <ul className="space-y-3 text-sm text-neutral-600">
                  {details.map((f, i) => (
                    <li key={i} className="flex gap-3">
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

        {/* Specs table (AEO: tables are highly extractable) */}
        <section className="mt-16">
          <h2 className="text-2xl font-bold text-neutral-900 mb-6">
            ข้อมูลจำเพาะ (Technical Specifications)
          </h2>
          <div className="overflow-hidden bg-white border border-neutral-200 rounded-xl">
            <table className="min-w-full divide-y divide-neutral-200 text-sm">
              <tbody className="divide-y divide-neutral-200">
                {specs.map(([k, v], i) => (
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
