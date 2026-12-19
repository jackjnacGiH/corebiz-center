import type { Metadata } from "next";
import Link from "next/link";
import {
  OFFICIAL_ADDRESS,
  OFFICIAL_EMAIL,
  OFFICIAL_PHONES_DISPLAY,
  OFFICIAL_TAX_ID,
  SHOP,
  SITE,
  breadcrumbLd,
  compactSeoTitle,
  DEFAULT_OG_IMAGE,
  getOrg,
  ld,
  pageOpenGraph,
} from "@/lib/seo";
import { Breadcrumb } from "@/components/ui";
import OpenChatButton from "@/components/OpenChatButton";

export const revalidate = 3600;

const NAVY = "#0C3C63";
const BRAND = "#0879BD";

const ABOUT_TITLE = compactSeoTitle("เกี่ยวกับ บริษัท เจ แนค (ประเทศไทย) จำกัด (JNAC)");
const ABOUT_DESC =
  "รู้จัก บจก. เจ แนค (ประเทศไทย) ผู้นำเข้าและจัดจำหน่ายวัสดุงานขัด ตัด เจียร MIRKA KLINGSPOR SA331 เครื่องมือ พลาสติกวิศวกรรม และบริการงาน CNC ครบวงจร";

export const metadata: Metadata = {
  title: ABOUT_TITLE,
  description: ABOUT_DESC,
  alternates: { canonical: "/about" },
  openGraph: pageOpenGraph({ title: ABOUT_TITLE, description: ABOUT_DESC, url: "/about" }),
  twitter: { card: "summary_large_image", title: ABOUT_TITLE, description: ABOUT_DESC, images: [DEFAULT_OG_IMAGE] },
};

const HIGHLIGHTS = [
  ["คัดสรรสเปกตรงหน้างาน", "ครอบคลุมวัสดุงานขัดระดับอุตสาหกรรม ตั้งแต่จานทรายซ้อน กระดาษทรายกลมหลังสักหลาด ใยขัดสก๊อตไบร์ท ขนแกะขัดเงา ไปจนถึงพลาสติกวิศวกรรมและงาน CNC"],
  ["รองรับจัดซื้อองค์กร B2B", "แสดงรหัส SKU ราคา หน่วยขาย และสถานะสินค้าชัดเจน พร้อมออกใบเสนอราคาและใบกำกับภาษีเต็มรูปแบบ (VAT 7%)"],
  ["มีทีมผู้เชี่ยวชาญช่วยเทียบสเปก", "ช่วยแนะนำเบอร์ขัด ชนิดเม็ดขัด Backing และรอบเครื่องมือให้เหมาะกับเหล็ก สแตนเลส อะลูมิเนียม ไม้ และพลาสติก"],
  ["จัดส่งทั่วประเทศไทย", "บริการจัดส่งสินค้าพร้อมขายและสินค้าสั่งผลิตครอบคลุมโรงงานอุตสาหกรรมและช่างทั่วประเทศ"],
] as const;

export default async function AboutPage() {
  const org = await getOrg();
  const url = `${SHOP}/about`;
  const address = org.address || OFFICIAL_ADDRESS;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld({
          "@context": "https://schema.org",
          "@type": "AboutPage",
          name: `เกี่ยวกับ ${org.business_name}`,
          url,
          inLanguage: "th-TH",
          mainEntity: { "@id": `${SITE}/#organization` },
        })}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld(
          breadcrumbLd([
            { name: "หน้าแรก", url: SHOP },
            { name: "เกี่ยวกับเรา", url },
          ]),
        )}
      />

      <main id="main-content" className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <Breadcrumb items={[{ name: "หน้าแรก", href: "/" }, { name: "เกี่ยวกับเรา" }]} />

        <header className="max-w-4xl">
          <p className="text-sm font-bold uppercase tracking-wide text-[#0879BD]">Company Profile &amp; Trust</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl" style={{ color: NAVY }}>
            เกี่ยวกับ {org.business_name} (JNAC)
          </h1>
          <p className="mt-4 text-base leading-relaxed text-neutral-700">
            <strong>{org.business_name}</strong> (J NAC (Thailand) Co., Ltd.) เป็นผู้นำเข้าและจัดจำหน่ายวัสดุงานขัด ตัด เจียร
            เครื่องมือโรงงาน พลาสติกวิศวกรรม และผู้ให้บริการผลิตชิ้นงานตามแบบด้วยเครื่องจักร <strong>CNC ครบวงจร</strong>
            พร้อมศูนย์รวมแคตตาล็อกและขอใบเสนอราคาออนไลน์ที่ <span className="font-semibold">www.jnac.online</span>
          </p>
        </header>

        <section className="mt-10 rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm">
          <h2 className="text-xl font-bold" style={{ color: NAVY }}>
            ข้อมูลนิติบุคคลและที่ตั้งสำนักงาน
          </h2>
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="font-semibold text-neutral-500">ชื่อนิติบุคคล</dt>
              <dd className="mt-1 font-medium text-neutral-900">{org.business_name}</dd>
            </div>
            <div>
              <dt className="font-semibold text-neutral-500">เลขประจำตัวผู้เสียภาษี</dt>
              <dd className="mt-1 font-mono font-semibold text-neutral-900">{org.tax_id || OFFICIAL_TAX_ID}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="font-semibold text-neutral-500">ที่อยู่</dt>
              <dd className="mt-1 text-neutral-800">{address}</dd>
            </div>
            <div>
              <dt className="font-semibold text-neutral-500">โทรศัพท์</dt>
              <dd className="mt-1 text-neutral-800">{OFFICIAL_PHONES_DISPLAY.join(", ")}</dd>
            </div>
            <div>
              <dt className="font-semibold text-neutral-500">LINE OA / อีเมล</dt>
              <dd className="mt-1 text-neutral-800">
                LINE @jnac · {OFFICIAL_EMAIL}
              </dd>
            </div>
          </dl>
        </section>

        <section className="mt-10">
          <h2 className="text-2xl font-bold" style={{ color: NAVY }}>จุดแข็งบริการสำหรับโรงงานและจัดซื้อ B2B</h2>
          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            {HIGHLIGHTS.map(([title, desc]) => (
              <div key={title} className="rounded-2xl border border-neutral-200 bg-white p-6">
                <h3 className="text-lg font-bold" style={{ color: NAVY }}>{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-neutral-600">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-10 rounded-2xl border border-sky-100 bg-sky-50 p-6 sm:p-8">
          <h2 className="text-xl font-bold" style={{ color: NAVY }}>เริ่มต้นใช้งานและเลือกซื้อกับ JNAC</h2>
          <p className="mt-2 text-sm leading-relaxed text-neutral-700">
            ดูรายการสินค้าพร้อมราคาและสต็อก ศึกษาคู่มือเทคนิค หรือสอบถามทีมผู้เชี่ยวชาญสำหรับงานผลิตและใบเสนอราคา
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link href="/products" className="inline-flex min-h-11 items-center rounded-xl px-5 py-3 text-sm font-semibold text-white" style={{ background: BRAND }}>
              ดูแคตตาล็อกสินค้า
            </Link>
            <Link href="/cnc-service" className="inline-flex min-h-11 items-center rounded-xl border border-neutral-300 bg-white px-5 py-3 text-sm font-semibold text-[#0C3C63] hover:bg-neutral-50">
              บริการงาน CNC ครบวงจร
            </Link>
            <Link href="/knowledge" className="inline-flex min-h-11 items-center rounded-xl border border-neutral-300 bg-white px-5 py-3 text-sm font-semibold text-[#0C3C63] hover:bg-neutral-50">
              ศูนย์ความรู้และคู่มือ
            </Link>
            <OpenChatButton className="inline-flex min-h-11 items-center rounded-xl border border-[#0879BD] bg-white px-5 py-3 text-sm font-semibold text-[#0879BD] hover:bg-sky-100">
              สอบถามผู้เชี่ยวชาญ
            </OpenChatButton>
          </div>
        </section>
      </main>
    </>
  );
}
