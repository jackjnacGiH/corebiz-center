import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import OpenChatButton from "@/components/OpenChatButton";
import { Breadcrumb } from "@/components/ui";
import { KNOWLEDGE_GUIDES, getKnowledgeGuide } from "@/lib/knowledgeGuides";
import { SHOP, DEFAULT_OG_IMAGE, breadcrumbLd, faqLd, getOrg, ld, pageOpenGraph } from "@/lib/seo";

export const dynamicParams = false;

const DATE_PUBLISHED = "2026-12-08";
const DATE_MODIFIED = "2026-12-08";
const AUTHOR = "ทีมเนื้อหา J NAC";
const REVIEWER = "ทีมเทคนิคผลิตภัณฑ์ J NAC";

export function generateStaticParams() {
  return KNOWLEDGE_GUIDES.map((guide) => ({ slug: guide.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const guide = getKnowledgeGuide(slug);
  if (!guide) return { title: "ไม่พบบทความความรู้" };

  return {
    title: guide.shortTitle,
    description: guide.description,
    alternates: { canonical: `/knowledge/${guide.slug}` },
    openGraph: pageOpenGraph({
      type: "article",
      url: `/knowledge/${guide.slug}`,
      title: `${guide.title} | JNAC`,
      description: guide.description,
    }),
    twitter: { card: "summary_large_image", title: guide.title, description: guide.description, images: [DEFAULT_OG_IMAGE] },
  };
}

export default async function KnowledgeGuidePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const guide = getKnowledgeGuide(slug);
  if (!guide) notFound();
  const org = await getOrg();
  const url = `${SHOP}/knowledge/${guide.slug}`;

  const articleBody = [
    guide.answer,
    ...guide.rows.flat(),
    ...guide.sections.flatMap((s) => [s.heading, ...s.paragraphs]),
    ...guide.faqs.flatMap((f) => [f.q, f.a]),
  ].join(" ");

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={ld(faqLd(guide.faqs))} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld(
          breadcrumbLd([
            { name: "หน้าแรก", url: SHOP },
            { name: "ศูนย์ความรู้", url: `${SHOP}/knowledge` },
            { name: guide.shortTitle, url },
          ]),
        )}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld({
          "@context": "https://schema.org",
          "@type": "Article",
          headline: guide.title,
          description: guide.description,
          articleBody,
          inLanguage: "th-TH",
          mainEntityOfPage: url,
          datePublished: DATE_PUBLISHED,
          dateModified: DATE_MODIFIED,
          author: { "@type": "Organization", name: AUTHOR },
          reviewedBy: { "@type": "Organization", name: REVIEWER },
          publisher: {
            "@type": "Organization",
            name: org.business_name,
            ...(org.logo_url ? { logo: { "@type": "ImageObject", url: org.logo_url } } : {}),
          },
        })}
      />

      <main id="main-content" className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <Breadcrumb
          items={[
            { name: "หน้าแรก", href: "/" },
            { name: "ศูนย์ความรู้", href: "/knowledge" },
            { name: guide.shortTitle },
          ]}
        />

        <article>
          <header className="max-w-4xl">
            <p className="text-sm font-bold uppercase tracking-wide text-[#0879BD]">คู่มือเทคนิคงานอุตสาหกรรม JNAC</p>
            <h1 className="mt-2 text-3xl font-extrabold leading-tight tracking-tight text-[#0C3C63] sm:text-4xl">
              {guide.title}
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-neutral-600">
              จัดทำโดย {AUTHOR} · ตรวจทานโดย {REVIEWER} · เผยแพร่{" "}
              <time dateTime={DATE_PUBLISHED}>8 ธ.ค. 2569</time>
            </p>
            <div className="mt-6 rounded-2xl border-l-4 border-[#0879BD] bg-sky-50 p-5 sm:p-6">
              <h2 className="text-lg font-bold text-[#0C3C63]">สรุปคำตอบสั้น (Answer-First)</h2>
              <p className="mt-2 leading-relaxed text-neutral-800">{guide.answer}</p>
            </div>
          </header>

          <section className="mt-10" aria-labelledby="guide-table-heading">
            <h2 id="guide-table-heading" className="text-2xl font-bold text-[#0C3C63]">{guide.tableTitle}</h2>
            <div className="mt-4 overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-sm">
              <table className="min-w-[640px] w-full border-collapse text-left text-sm">
                <thead className="bg-[#0C3C63] text-white">
                  <tr>
                    {guide.columns.map((col) => (
                      <th key={col} scope="col" className="px-5 py-4 font-semibold">{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200">
                  {guide.rows.map((row) => (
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

          {guide.sections.map((section) => (
            <section key={section.heading} className="mt-10 max-w-4xl">
              <h2 className="text-2xl font-bold text-[#0C3C63]">{section.heading}</h2>
              <div className="mt-4 space-y-4 leading-relaxed text-neutral-700">
                {section.paragraphs.map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
            </section>
          ))}

          <section className="mt-12 max-w-4xl" aria-labelledby="guide-faq">
            <h2 id="guide-faq" className="text-2xl font-bold text-[#0C3C63]">คำถามที่พบบ่อย (FAQ)</h2>
            <div className="mt-4 space-y-4">
              {guide.faqs.map((f) => (
                <div key={f.q} className="rounded-xl border border-neutral-200 bg-white p-5">
                  <h3 className="font-semibold text-neutral-900">{f.q}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-neutral-700">{f.a}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="mt-12 max-w-4xl rounded-2xl border border-sky-200 bg-sky-50 p-6 sm:p-8">
            <h2 className="text-xl font-bold text-[#0C3C63]">กลุ่มสินค้าและคู่มือเปรียบเทียบที่เกี่ยวข้องบน jnac.online</h2>
            <div className="mt-4 flex flex-wrap gap-3">
              {guide.relatedLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="inline-flex min-h-11 items-center rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-[#0C3C63] shadow-sm ring-1 ring-sky-200 hover:bg-sky-100"
                >
                  {link.label} →
                </Link>
              ))}
            </div>
          </section>

          <section className="mt-12 rounded-2xl bg-[#0C3C63] p-6 text-white sm:p-8">
            <h2 className="text-2xl font-bold">ต้องการให้ทีมงาน JNAC ช่วยคัดสเปกหรือทำใบเสนอราคา?</h2>
            <p className="mt-2 max-w-3xl leading-relaxed text-white/90">
              แจ้งวัสดุชิ้นงาน ขนาด เครื่องมือ และจำนวนที่ต้องการ ทีมงานพร้อมแนะนำรุ่นที่คุ้มค่าและจัดส่งทั่วประเทศ
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link href="/products" className="inline-flex min-h-11 items-center rounded-xl bg-white px-5 py-3 font-semibold text-[#0C3C63] hover:bg-sky-50">
                เลือกดูสินค้าทั้งหมด
              </Link>
              <OpenChatButton className="inline-flex min-h-11 items-center rounded-xl border border-white/60 px-5 py-3 font-semibold text-white hover:bg-white/10">
                ปรึกษาผู้เชี่ยวชาญ / AI เอย
              </OpenChatButton>
            </div>
          </section>
        </article>
      </main>
    </>
  );
}
