import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { getOrg, ld, faqLd, breadcrumbLd, compactSeoTitle, pageOpenGraph, serviceLd, SHOP } from "@/lib/seo";
import { Breadcrumb } from "@/components/ui";
import OpenChatButton from "@/components/OpenChatButton";
import CncPortfolioGallery from "@/components/CncPortfolioGallery";
import { CNC_PORTFOLIO_CATEGORIES } from "@/lib/cncPortfolio";

export const revalidate = 3600;

const NAVY = "#0C3C63";
const BRAND = "#0879BD";
const ACCENT = "#1696F4";
const SHOP_BASE_PATH = process.env.NEXT_PUBLIC_SHOP_BASE_PATH ?? "";

const CNC_OG_IMAGE = `${SHOP}${CNC_PORTFOLIO_CATEGORIES[0].coverSrc}`;

export const metadata: Metadata = {
  title: compactSeoTitle("บริการงาน CNC ครบวงจร — กลึง กัด โมลด์ จิ๊ก และ ICT"),
  description:
    "JNAC รับผลิตงาน CNC ครบวงจร งานกลึง กัด Double Column, Swiss Type CNC 5 Axis, โมลด์ แม่พิมพ์ จิ๊ก ฟิกซ์เจอร์ (CF), ชุดทดสอบ ICT/Function Test และอะไหล่เครื่องจักรตามแบบ",
  alternates: { canonical: "/cnc-service" },
  openGraph: pageOpenGraph({
    type: "website",
    url: "/cnc-service",
    title: "บริการงาน CNC ครบวงจร — JNAC",
    description:
      "รับผลิตชิ้นส่วนเครื่องจักรตามแบบด้วยเครื่อง CNC Machining Center, CNC Lathe, Swiss Type 5 Axis, จิ๊ก ฟิกซ์เจอร์ และ ICT Tester",
    images: [{ url: CNC_OG_IMAGE, alt: "บริการงาน CNC ครบวงจร — JNAC" }],
  }),
  twitter: {
    card: "summary_large_image",
    title: "บริการงาน CNC ครบวงจร — JNAC",
    description:
      "รับผลิตชิ้นส่วนเครื่องจักรตามแบบด้วยเครื่อง CNC Machining Center, CNC Lathe, Swiss Type 5 Axis, จิ๊ก ฟิกซ์เจอร์ และ ICT Tester",
    images: [CNC_OG_IMAGE],
  },
};

const SERVICES = [
  {
    code: "01",
    title: "CNC Machining Center",
    desc: "งานกัด CNC ขึ้นรูปชิ้นส่วนเครื่องจักร โมลด์ แม่พิมพ์ และชิ้นงานความแม่นยำสูง รองรับชิ้นงานขนาดใหญ่ด้วยเครื่อง Double Column",
    coverSrc: CNC_PORTFOLIO_CATEGORIES[0].coverSrc,
    imageAlt: "ตัวอย่างงานบริการ CNC Machining Center",
  },
  {
    code: "02",
    title: "CNC Lathe & Spare Parts",
    desc: "งานกลึง CNC และงานกลึงความละเอียดสูง (Swiss Type 5 Axis) สำหรับเพลา บูช หน้าแปลน สลัก และอะไหล่เครื่องจักรตามแบบ",
    coverSrc: CNC_PORTFOLIO_CATEGORIES[1].coverSrc,
    imageAlt: "ตัวอย่างงานบริการ CNC Lathe และอะไหล่เครื่องจักร",
  },
  {
    code: "03",
    title: "Jig, Fixture & Checking Fixture (CF)",
    desc: "ออกแบบและผลิตจิ๊ก ฟิกซ์เจอร์ อุปกรณ์จับยึดชิ้นงาน และ Checking Fixture สำหรับสายการผลิตและงานตรวจสอบคุณภาพ",
    coverSrc: CNC_PORTFOLIO_CATEGORIES[2].coverSrc,
    imageAlt: "ตัวอย่างงานบริการ Jig, Fixture และ Checking Fixture (CF)",
  },
  {
    code: "04",
    title: "ICT Tester & Function Test Automation",
    desc: "ออกแบบและผลิตชุดทดสอบบอร์ดอิเล็กทรอนิกส์ ICT Tester, Function Test Fixture และชุดอุปกรณ์ช่วยงาน Automation",
    coverSrc: CNC_PORTFOLIO_CATEGORIES[3].coverSrc,
    imageAlt: "ตัวอย่างงานบริการชุดทดสอบ ICT Tester และ Function Test Automation",
  },
] as const;

const MACHINE_GROUPS = [
  {
    group: "Double Column Machining Center",
    count: "3 เครื่อง",
    summary: "รองรับงานกัดชิ้นส่วนโครงสร้าง แม่พิมพ์ และเบสเครื่องจักรขนาดใหญ่",
    machines: [
      { model: "VTEC", spec: "2500 × 1200 × 1000 mm" },
      { model: "CHEVALIER", spec: "1900 × 900 × 800 mm" },
      { model: "AWEA", spec: "1200 × 600 × 600 mm" },
    ],
  },
  {
    group: "CNC Machining Center",
    count: "3 เครื่อง",
    summary: "รองรับงานกัดชิ้นส่วนอุตสาหกรรม จิ๊ก ฟิกซ์เจอร์ และชิ้นงานวิศวกรรมตามแบบ",
    machines: [
      { model: "Kraft", spec: "1300 × 600 × 500 mm" },
      { model: "AMS", spec: "850 × 400 × 400 mm" },
      { model: "EXCEL", spec: "700 × 400 × 300 mm" },
    ],
  },
  {
    group: "CNC Lathe",
    count: "4 เครื่อง",
    summary: "รองรับงานกลึงเพลา บูช ข้อต่อ หน้าแปลน และอะไหล่เครื่องจักรทุกประเภท",
    machines: [
      { model: "JINN FA", spec: 'Chuck 8"' },
      { model: "MIYANO", spec: 'Chuck 8"' },
      { model: "MIYANO", spec: 'Chuck 6"' },
      { model: "MIYANO", spec: 'Chuck 5"' },
    ],
  },
  {
    group: "Swiss Type CNC 5 Axis",
    count: "4 เครื่อง",
    summary: "รองรับงานกลึงซับซ้อนความละเอียดสูง 5 แกน สำหรับชิ้นส่วนขนาดเล็กและงานปริมาณมาก",
    machines: [
      { model: "Citizen Cincom A32", spec: "5-Axis Swiss Type" },
      { model: "Citizen Cincom L25", spec: "5-Axis Swiss Type" },
      { model: "Citizen Cincom M20", spec: "5-Axis Swiss Type" },
      { model: "Citizen Cincom A20", spec: "5-Axis Swiss Type" },
    ],
  },
] as const;

const PROCESS_STEPS: [string, string][] = [
  [
    "ส่งแบบ Drawing หรือชิ้นงานตัวอย่าง",
    "ส่งแบบ Drawing 2D/3D (เช่น PDF, DWG, DXF, STEP) หรือรูปถ่าย/ชิ้นงานตัวอย่าง พร้อมระบุชนิดวัสดุและจำนวน",
  ],
  [
    "ประเมินงานและเสนอราคา",
    "ทีมงานประเมินความเหมาะสมของเครื่องจักร กระบวนการผลิต ระยะเวลา และจัดทำใบเสนอราคา",
  ],
  [
    "ยืนยันสั่งผลิตและตรวจเช็กขนาด",
    "ยืนยันคำสั่งผลิต ดำเนินการกลึง/กัด/ประกอบชิ้นงานและตรวจสอบขนาดตามแบบที่กำหนด",
  ],
  [
    "ส่งมอบชิ้นงานทั่วประเทศ",
    "ส่งมอบชิ้นงานตามนัดหมาย พร้อมบริการจัดส่งทั่วประเทศ",
  ],
];

const FAQS = [
  {
    q: "รับผลิตขั้นต่ำกี่ชิ้น?",
    a: "รองรับทั้งงานต้นแบบ ชิ้นงานสั่งทำเฉพาะแบบ และงานผลิตตามจำนวน ขึ้นอยู่กับลักษณะชิ้นงาน สามารถส่งแบบให้ทีมงานประเมินได้",
  },
  {
    q: "ต้องเตรียมไฟล์อะไรบ้างในการขอใบเสนอราคา?",
    a: "ส่งไฟล์แบบ Drawing 2D/3D เช่น PDF, DWG, DXF, STEP หรือชิ้นงานตัวอย่าง พร้อมระบุวัสดุและจำนวน",
  },
  {
    q: "รองรับขนาดชิ้นงานใหญ่สุดเท่าไร?",
    a: "เครื่อง Double Column Machining Center รองรับขนาดการทำงานสูงสุด 2500 × 1200 × 1000 mm และมีเครื่อง Swiss Type CNC 5 Axis สำหรับชิ้นงานกลึงขนาดเล็กความละเอียดสูง",
  },
  {
    q: "ดูตัวอย่างผลงานและรายละเอียดบริษัทเพิ่มเติมได้ที่ไหน?",
    a: "สามารถดาวน์โหลดเอกสาร Company Profile (PDF) ได้ทันทีจากปุ่มด้านบนหรือเมนู Download ที่ฟุตเตอร์",
  },
];

export default async function CncServicePage() {
  const org = await getOrg();
  const cncServiceLd = serviceLd({
    name: "บริการงาน CNC ครบวงจร",
    description:
      "รับผลิตงานกลึง กัด โมลด์ จิ๊ก ฟิกซ์เจอร์ (CF) ชุดทดสอบ ICT Tester / Function Test และชิ้นส่วนเครื่องจักรตามแบบ",
    url: `${SHOP}/cnc-service`,
    serviceType: ["CNC Machining & Custom Parts Manufacturing"],
    org,
  });

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={ld(cncServiceLd)} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld(
          breadcrumbLd([
            { name: "หน้าแรก", url: SHOP },
            { name: "บริการงาน CNC ครบวงจร", url: `${SHOP}/cnc-service` },
          ]),
        )}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={ld(faqLd(FAQS))} />

      <main id="main-content" className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
        <Breadcrumb items={[{ name: "หน้าแรก", href: "/" }, { name: "บริการงาน CNC ครบวงจร" }]} />

        {/* Hero */}
        <section
          className="rounded-3xl p-6 sm:p-10 text-white shadow-lg"
          style={{ background: `linear-gradient(135deg, ${NAVY} 0%, #072844 100%)` }}
        >
          <p className="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#54B8FF]">
            บริการผลิตชิ้นงานตามสั่ง · {org.business_name}
          </p>
          <h1 className="mt-2 text-2xl sm:text-4xl font-extrabold leading-tight">
            บริการงาน CNC ครบวงจร
          </h1>
          <p className="mt-4 max-w-3xl text-sm sm:text-base text-white/85 leading-relaxed">
            รับผลิตงานกลึง กัด โมลด์ แม่พิมพ์ จิ๊ก ฟิกซ์เจอร์ Checking Fixture (CF) ชุดทดสอบ ICT Tester / Function Test
            ชิ้นส่วนเครื่องจักร และอะไหล่แต่งตามสั่ง ด้วยทีมวิศวกรและเครื่องจักร CNC ที่รองรับตั้งแต่งานละเอียด 5 แกนไปจนถึงงานโครงสร้างขนาดใหญ่
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <OpenChatButton
              className="rounded-full px-6 py-3 text-sm sm:text-base font-semibold text-white shadow-md transition hover:-translate-y-0.5 cursor-pointer"
              style={{ background: BRAND }}
            >
              ส่งแบบสอบถาม / ขอใบเสนอราคา
            </OpenChatButton>
            <a
              href={`${SHOP_BASE_PATH}/downloads/jnac_Company_Profile.pdf`}
              download="jnac_Company_Profile.pdf"
              className="inline-flex items-center gap-2 rounded-full border border-white/40 px-6 py-3 text-sm sm:text-base font-semibold text-white transition hover:bg-white hover:text-[#0C3C63]"
            >
              ดาวน์โหลด Company Profile (PDF)
            </a>
          </div>
        </section>

        {/* 4 Core Services */}
        <section className="mt-12" aria-labelledby="services-heading">
          <h2 id="services-heading" className="text-xl sm:text-2xl font-extrabold" style={{ color: NAVY }}>
            ขอบเขตบริการหลัก 4 ด้าน
          </h2>
          <p className="mt-2 text-sm sm:text-base text-neutral-600">
            ครอบคลุมงานกัด งานกลึง ออกแบบจิ๊กฟิกซ์เจอร์ และชุดทดสอบงานผลิตสำหรับโรงงานอุตสาหกรรม
          </p>
          <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-5">
            {SERVICES.map((svc, idx) => (
              <div
                key={svc.code}
                className="flex flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm transition hover:border-[#1696F4] hover:shadow-md"
              >
                <div className="aspect-[4/3] w-full overflow-hidden bg-neutral-100">
                  <Image
                    src={`${SHOP_BASE_PATH}${svc.coverSrc}`}
                    alt={svc.imageAlt}
                    width={1200}
                    height={900}
                    loading={idx === 0 ? "eager" : "lazy"}
                    fetchPriority={idx === 0 ? "high" : "auto"}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="flex flex-1 flex-col p-6">
                  <div>
                    <span
                      className="inline-flex items-center rounded-full px-3 py-1 text-xs font-bold text-white"
                      style={{ background: NAVY }}
                    >
                      SERVICE {svc.code}
                    </span>
                    <h3 className="mt-3 text-lg font-bold" style={{ color: NAVY }}>
                      {svc.title}
                    </h3>
                    <p className="mt-2 text-sm text-neutral-600 leading-relaxed">{svc.desc}</p>
                  </div>
                  <div className="mt-auto pt-4">
                    <a
                      href="#portfolio-gallery"
                      className="inline-flex items-center text-sm font-semibold text-[#0879BD] hover:underline"
                    >
                      ดูตัวอย่างผลงานด้านล่าง ↓
                    </a>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Portfolio Gallery */}
        <section id="portfolio-gallery" className="mt-12 scroll-mt-20" aria-labelledby="portfolio-heading">
          <h2 id="portfolio-heading" className="text-xl sm:text-2xl font-extrabold" style={{ color: NAVY }}>
            ตัวอย่างผลงานจริงแยกตามประเภทงาน
          </h2>
          <p className="mt-2 text-sm sm:text-base text-neutral-600">
            รวมตัวอย่างชิ้นงานจริงครบทั้ง 4 สายงาน ตั้งแต่งานชิ้นเดียว งานแมสจำนวนมาก ไปจนถึงงานโปรเจกต์ประกอบครบชุด
          </p>
          <CncPortfolioGallery shopBasePath={SHOP_BASE_PATH} />
        </section>

        {/* Machine Capabilities */}
        <section className="mt-12" aria-labelledby="machines-heading">
          <h2 id="machines-heading" className="text-xl sm:text-2xl font-extrabold" style={{ color: NAVY }}>
            เครื่องจักรที่ให้บริการ
          </h2>
          <p className="mt-2 text-sm sm:text-base text-neutral-600">
            รายการเครื่องจักร CNC พร้อมขีดความสามารถในการรองรับขนาดชิ้นงานตาม Company Profile ของ JNAC
          </p>
          <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-5">
            {MACHINE_GROUPS.map((grp) => (
              <div key={grp.group} className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-bold" style={{ color: NAVY }}>
                    {grp.group}
                  </h3>
                  <span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-[#0879BD]">
                    {grp.count}
                  </span>
                </div>
                <p className="mt-2 text-sm text-neutral-600">{grp.summary}</p>
                <div className="mt-4 overflow-hidden rounded-xl border border-neutral-200">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-neutral-50 text-xs font-semibold uppercase text-neutral-600">
                      <tr>
                        <th className="px-4 py-2.5">รุ่นเครื่องจักร</th>
                        <th className="px-4 py-2.5">ขนาด / ขีดความสามารถ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200">
                      {grp.machines.map((m, idx) => (
                        <tr key={`${m.model}-${idx}`} className="bg-white">
                          <td className="px-4 py-2.5 font-semibold" style={{ color: NAVY }}>
                            {m.model}
                          </td>
                          <td className="px-4 py-2.5 text-neutral-700">{m.spec}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Ordering Steps */}
        <section className="mt-12" aria-labelledby="process-heading">
          <h2 id="process-heading" className="text-xl sm:text-2xl font-extrabold" style={{ color: NAVY }}>
            ขั้นตอนการส่งแบบและสั่งผลิต
          </h2>
          <ol className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
            {PROCESS_STEPS.map(([title, desc], i) => (
              <li key={title} className="flex gap-4 rounded-2xl border border-neutral-200 bg-white p-5">
                <span
                  className="flex-shrink-0 grid place-items-center h-9 w-9 rounded-full text-white font-bold"
                  style={{ background: ACCENT }}
                >
                  {i + 1}
                </span>
                <div>
                  <h3 className="font-bold" style={{ color: NAVY }}>
                    {title}
                  </h3>
                  <p className="mt-1 text-sm text-neutral-600 leading-relaxed">{desc}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* Contact & CTA */}
        <section
          className="mt-12 rounded-3xl border border-sky-100 bg-sky-50 p-6 sm:p-8"
          aria-labelledby="cnc-contact-heading"
        >
          <h2 id="cnc-contact-heading" className="text-xl font-extrabold" style={{ color: NAVY }}>
            ส่งแบบหรือปรึกษางาน CNC กับทีมวิศวกร JNAC
          </h2>
          <p className="mt-2 text-sm sm:text-base text-neutral-700">
            ติดต่อส่งแบบ Drawing, ชิ้นงานตัวอย่าง หรือสอบถามคิวการผลิตได้โดยตรงผ่านช่องทางด้านล่าง
          </p>
          <ul className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm text-neutral-800">
            <li className="rounded-xl bg-white p-3.5 border border-sky-100">
              <div className="font-semibold" style={{ color: NAVY }}>โทรศัพท์</div>
              <div className="mt-1">
                <a href="tel:+66811442000" className="hover:underline">08-1144-2000</a> (ติดต่อคุณแจ็คโดยตรง)
              </div>
            </li>
            <li className="rounded-xl bg-white p-3.5 border border-sky-100">
              <div className="font-semibold" style={{ color: NAVY }}>LINE Official Account</div>
              <div className="mt-1">
                <a href="https://line.me/R/ti/p/@jnac" target="_blank" rel="noopener noreferrer" className="hover:underline">LINE OA: @jnac</a>
              </div>
            </li>
            <li className="rounded-xl bg-white p-3.5 border border-sky-100">
              <div className="font-semibold" style={{ color: NAVY }}>อีเมลส่งแบบ</div>
              <div className="mt-1 break-all">info@jnac.co.th, jnac.co.th@gmail.com</div>
            </li>
          </ul>
          <div className="mt-6 flex flex-wrap gap-3">
            <OpenChatButton
              className="rounded-full px-6 py-3 text-sm sm:text-base font-semibold text-white shadow-md transition hover:-translate-y-0.5 cursor-pointer"
              style={{ background: BRAND }}
            >
              แชทส่งแบบกับทีมงาน
            </OpenChatButton>
            <Link
              href="/c/engineering-plastics"
              className="rounded-full border-2 px-6 py-3 text-sm sm:text-base font-semibold transition hover:bg-white"
              style={{ borderColor: NAVY, color: NAVY }}
            >
              ดูพลาสติกวิศวกรรม
            </Link>
            <Link
              href="/products"
              className="rounded-full border border-neutral-300 bg-white px-6 py-3 text-sm sm:text-base font-semibold text-neutral-700 transition hover:border-[#0C3C63] hover:text-[#0C3C63]"
            >
              ดูสินค้าทั้งหมด
            </Link>
          </div>
        </section>

        {/* FAQ */}
        <section className="mt-12" aria-labelledby="faq-heading">
          <h2 id="faq-heading" className="text-xl font-bold" style={{ color: NAVY }}>
            คำถามที่พบบ่อยเกี่ยวกับบริการ CNC
          </h2>
          <div className="mt-4 space-y-3">
            {FAQS.map((f) => (
              <div key={f.q} className="rounded-xl border border-neutral-200 bg-white p-4">
                <div className="font-semibold" style={{ color: NAVY }}>
                  ถาม: {f.q}
                </div>
                <p className="mt-1.5 text-sm text-neutral-600 leading-relaxed">ตอบ: {f.a}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}
