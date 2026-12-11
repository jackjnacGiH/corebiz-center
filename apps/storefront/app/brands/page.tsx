import type { Metadata } from "next";
import Link from "next/link";
import { BRAND_INDUSTRY_PAGES } from "@/lib/brandIndustryPages";
import { SHOP, breadcrumbLd, compactSeoTitle, getOrg, ld } from "@/lib/seo";
import { Breadcrumb } from "@/components/ui";

export const revalidate = 3600;

const NAVY = "#0C3C63";

export const metadata: Metadata = {
  title: compactSeoTitle("แบรนด์สินค้าและโซลูชันตามกลุ่มอุตสาหกรรม"),
  description:
    "รวมหน้ารวมแบรนด์วัสดุขัดอุตสาหกรรม (MIRKA, KLINGSPOR, DEERFOS SA331) และโซลูชันเฉพาะทาง (งานขัดสแตนเลสแฮร์ไลน์, อู่สีรถยนต์, พลาสติกวิศวกรรม & CNC) จาก JNAC",
  alternates: { canonical: "/brands" },
};

export default async function BrandsHubPage() {
  const org = await getOrg();
  const url = `${SHOP}/brands`;
  const brands = BRAND_INDUSTRY_PAGES.filter((p) => p.kind === "brand");
  const industries = BRAND_INDUSTRY_PAGES.filter((p) => p.kind === "industry");

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld({
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: "แบรนด์และโซลูชันอุตสาหกรรม JNAC",
          url,
          inLanguage: "th-TH",
          publisher: { "@type": "Organization", name: org.business_name },
        })}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld(
          breadcrumbLd([
            { name: "หน้าแรก", url: SHOP },
            { name: "แบรนด์และโซลูชัน", url },
          ]),
        )}
      />

      <main id="main-content" className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <Breadcrumb items={[{ name: "หน้าแรก", href: "/" }, { name: "แบรนด์และโซลูชัน" }]} />

        <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl" style={{ color: NAVY }}>
          แบรนด์สินค้าและโซลูชันตามอุตสาหกรรม
        </h1>
        <p className="mt-3 max-w-3xl text-neutral-600 leading-relaxed">
          เลือกดูรายการสินค้าและคู่มือคัดสเปกแยกตามแบรนด์ชั้นนำและประเภทงานโรงงานของ {org.business_name}
        </p>

        <section className="mt-10">
          <h2 className="text-2xl font-bold" style={{ color: NAVY }}>แบรนด์วัสดุขัดหลัก</h2>
          <div className="mt-4 grid gap-5 sm:grid-cols-3">
            {brands.map((item) => (
              <Link
                key={item.slug}
                href={`/brands/${item.slug}`}
                className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm transition hover:border-[#0879BD] hover:shadow-md"
              >
                <p className="text-xs font-bold uppercase tracking-wide text-[#0879BD]">Brand Hub</p>
                <h3 className="mt-2 text-lg font-bold" style={{ color: NAVY }}>{item.name}</h3>
                <p className="mt-2 text-sm leading-relaxed text-neutral-600">{item.description}</p>
                <span className="mt-4 inline-block text-sm font-semibold text-[#0879BD]">ดูสินค้าและสเปก →</span>
              </Link>
            ))}
          </div>
        </section>

        <section className="mt-12">
          <h2 className="text-2xl font-bold" style={{ color: NAVY }}>โซลูชันตามประเภทงานและอุตสาหกรรม</h2>
          <div className="mt-4 grid gap-5 sm:grid-cols-3">
            {industries.map((item) => (
              <Link
                key={item.slug}
                href={`/brands/${item.slug}`}
                className="rounded-2xl border border-sky-200 bg-sky-50/50 p-6 shadow-sm transition hover:border-[#0879BD] hover:bg-white hover:shadow-md"
              >
                <p className="text-xs font-bold uppercase tracking-wide text-[#0879BD]">Industry Solution</p>
                <h3 className="mt-2 text-lg font-bold" style={{ color: NAVY }}>{item.name}</h3>
                <p className="mt-2 text-sm leading-relaxed text-neutral-700">{item.description}</p>
                <span className="mt-4 inline-block text-sm font-semibold text-[#0879BD]">ดูแนวทางและรายการสินค้า →</span>
              </Link>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}
