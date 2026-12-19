import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { notFound } from "next/navigation";
import OpenChatButton from "@/components/OpenChatButton";
import { Breadcrumb, GroupCard, ProductCard } from "@/components/ui";
import {
  BRAND_INDUSTRY_PAGES,
  filterBrandIndustryProducts,
  getBrandIndustryPage,
} from "@/lib/brandIndustryPages";
import { getCategoryCatalog } from "@/lib/categoryCatalog";
import { effectivePrice } from "@/lib/format";
import { imagesOf } from "@/lib/products";
import {
  SHOP,
  DEFAULT_OG_IMAGE,
  breadcrumbLd,
  compactSeoTitle,
  faqLd,
  itemListLd,
  ld,
  pageOpenGraph,
} from "@/lib/seo";

export const revalidate = 1800;
export const dynamicParams = false;

const readCatalog = cache(getCategoryCatalog);

export function generateStaticParams() {
  return BRAND_INDUSTRY_PAGES.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const page = getBrandIndustryPage(slug);
  if (!page) return { title: "ไม่พบหน้าแบรนด์และโซลูชัน" };

  return {
    title: compactSeoTitle(page.shortTitle),
    description: page.description,
    alternates: { canonical: `/brands/${page.slug}` },
    openGraph: pageOpenGraph({
      type: "website",
      url: `/brands/${page.slug}`,
      title: `${page.title} | JNAC`,
      description: page.description,
    }),
    twitter: {
      card: "summary_large_image",
      title: `${page.title} | JNAC`,
      description: page.description,
      images: [DEFAULT_OG_IMAGE],
    },
  };
}

export default async function BrandIndustryDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const page = getBrandIndustryPage(slug);
  if (!page) notFound();

  const catalog = await readCatalog();
  const { groups, org } = catalog;
  const matchedProducts = filterBrandIndustryProducts(page, catalog.products);

  // Merge grouped products neatly (same group-first UX as catalog/category).
  const groupCounts = new Map<string, number>();
  const coverFallback = new Map<string, string>();
  const priceMin = new Map<string, number>();
  const priceMax = new Map<string, number>();
  const anyStock = new Map<string, boolean>();
  const anyInquireOnly = new Map<string, boolean>();
  for (const p of matchedProducts) {
    if (!p.group_id) continue;
    groupCounts.set(p.group_id, (groupCounts.get(p.group_id) ?? 0) + 1);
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
  const matchedGroups = groups.filter((g) => (groupCounts.get(g.id) ?? 0) > 0);
  const ungrouped = matchedProducts.filter((p) => !p.group_id);
  const url = `${SHOP}/brands/${page.slug}`;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld({
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: page.title,
          description: page.description,
          url,
          inLanguage: "th-TH",
          publisher: { "@type": "Organization", name: org.business_name },
        })}
      />
      {matchedProducts.length > 0 && (
        <script type="application/ld+json" dangerouslySetInnerHTML={ld(itemListLd(matchedProducts))} />
      )}
      <script type="application/ld+json" dangerouslySetInnerHTML={ld(faqLd(page.faqs))} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld(
          breadcrumbLd([
            { name: "หน้าแรก", url: SHOP },
            { name: "แบรนด์และโซลูชัน", url: `${SHOP}/brands` },
            { name: page.name, url },
          ]),
        )}
      />

      <main id="main-content" className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <Breadcrumb
          items={[
            { name: "หน้าแรก", href: "/" },
            { name: "แบรนด์และโซลูชัน", href: "/brands" },
            { name: page.name },
          ]}
        />

        <header className="max-w-4xl">
          <p className="text-sm font-bold uppercase tracking-wide text-[#0879BD]">
            {page.kind === "brand" ? "Industrial Brand Hub" : "Industry Solution Hub"}
          </p>
          <h1 className="mt-2 text-3xl font-extrabold leading-tight tracking-tight text-[#0C3C63] sm:text-4xl">
            {page.title}
          </h1>
          <div className="mt-6 rounded-2xl border-l-4 border-[#0879BD] bg-sky-50 p-5 sm:p-6">
            <h2 className="text-lg font-bold text-[#0C3C63]">ภาพรวมสเปกและจุดเด่น</h2>
            <p className="mt-2 leading-relaxed text-neutral-800">{page.answer}</p>
          </div>
        </header>

        <section className="mt-10" aria-labelledby="brand-table-heading">
          <h2 id="brand-table-heading" className="text-2xl font-bold text-[#0C3C63]">{page.tableTitle}</h2>
          <div className="mt-4 overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-sm">
            <table className="min-w-[640px] w-full border-collapse text-left text-sm">
              <thead className="bg-[#0C3C63] text-white">
                <tr>
                  {page.columns.map((col) => (
                    <th key={col} scope="col" className="px-5 py-4 font-semibold">{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {page.rows.map((row) => (
                  <tr key={row[0]} className="align-top">
                    <th scope="row" className="bg-neutral-50 px-5 py-4 font-semibold text-neutral-900">{row[0]}</th>
                    {row.slice(1).map((cell, idx) => (
                      <td key={`${row[0]}-${idx}`} className="px-5 py-4 leading-relaxed text-neutral-700">{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {(matchedGroups.length > 0 || ungrouped.length > 0) ? (
          <section className="mt-12" aria-labelledby="matched-catalog-heading">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="matched-catalog-heading" className="text-2xl font-bold text-[#0C3C63]">
                กลุ่มสินค้าและรายการที่เกี่ยวข้อง ({matchedProducts.length} SKU)
              </h2>
              <Link href="/products" className="text-sm font-semibold text-[#0879BD] hover:underline">
                ดูแคตตาล็อกทั้งหมด →
              </Link>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {matchedGroups.slice(0, 12).map((g, idx) => (
                <GroupCard
                  key={g.id}
                  id={g.id}
                  name={g.name}
                  cover={g.cover_image || coverFallback.get(g.id) || null}
                  count={groupCounts.get(g.id) ?? 0}
                  priceMin={priceMin.get(g.id) ?? null}
                  priceMax={priceMax.get(g.id) ?? null}
                  inStock={anyStock.get(g.id) ?? false}
                  inquireOnly={!(anyStock.get(g.id) ?? false) && (anyInquireOnly.get(g.id) ?? false)}
                  priority={idx === 0}
                  eager={idx === 1}
                />
              ))}
              {ungrouped.slice(0, Math.max(0, 24 - matchedGroups.slice(0, 12).length)).map((p, idx) => (
                <ProductCard key={p.id} p={p} priority={matchedGroups.length === 0 && idx === 0} eager={matchedGroups.length === 0 && idx === 1} />
              ))}
            </div>
          </section>
        ) : (
          <section className="mt-12 rounded-2xl border border-sky-200 bg-white p-6">
            <h2 className="text-xl font-bold text-[#0C3C63]">บริการจัดหาและสั่งผลิตตามแบบ Drawing</h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-700">
              สำหรับชิ้นส่วนพลาสติกวิศวกรรม (POM, MC Nylon, PTFE, UHMW-PE, Bakelite) และงานกลึง-กัด CNC ทาง {org.business_name} ผลิตและคัดวัสดุตามแบบเฉพาะงาน กรุณาส่งขนาดหรือ Drawing เพื่อประเมินราคาทันที
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link href="/cnc-service" className="inline-flex min-h-11 items-center rounded-xl bg-[#0879BD] px-5 py-3 text-sm font-semibold text-white">
                ดูบริการงาน CNC ครบวงจร →
              </Link>
              <Link href="/contact" className="inline-flex min-h-11 items-center rounded-xl border border-neutral-300 px-5 py-3 text-sm font-semibold text-[#0C3C63]">
                ส่งแบบทาง LINE @jnac / ติดต่อฝ่ายขาย
              </Link>
            </div>
          </section>
        )}

        <section className="mt-12 max-w-4xl" aria-labelledby="brand-faq">
          <h2 id="brand-faq" className="text-2xl font-bold text-[#0C3C63]">คำถามที่พบบ่อย</h2>
          <div className="mt-4 space-y-3">
            {page.faqs.map((f) => (
              <div key={f.q} className="rounded-xl border border-neutral-200 bg-white p-5">
                <h3 className="font-semibold text-neutral-900">{f.q}</h3>
                <p className="mt-2 text-sm leading-relaxed text-neutral-700">{f.a}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-10 rounded-2xl border border-sky-100 bg-sky-50 p-6">
          <h2 className="text-xl font-bold text-[#0C3C63]">คู่มือเทคนิคและการเลือกใช้ที่เกี่ยวข้อง</h2>
          <div className="mt-4 flex flex-wrap gap-3">
            {page.relatedLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="inline-flex min-h-11 items-center rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-[#0C3C63] shadow-sm ring-1 ring-sky-200 hover:bg-sky-100"
              >
                {link.label} →
              </Link>
            ))}
            <OpenChatButton className="inline-flex min-h-11 items-center rounded-xl bg-[#0C3C63] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#082F4D]">
              ปรึกษาผู้เชี่ยวชาญ JNAC
            </OpenChatButton>
          </div>
        </section>
      </main>
    </>
  );
}
