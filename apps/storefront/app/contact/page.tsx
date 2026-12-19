import type { Metadata } from "next";
import Link from "next/link";
import {
  OFFICIAL_ADDRESS,
  OFFICIAL_ALT_EMAIL,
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
import { Breadcrumb, MAP_URL } from "@/components/ui";
import OpenChatButton from "@/components/OpenChatButton";

export const revalidate = 3600;

const NAVY = "#0C3C63";
const BRAND = "#0879BD";

const CONTACT_TITLE = compactSeoTitle("ติดต่อเรา บริษัท เจ แนค (ประเทศไทย) จำกัด");
const CONTACT_DESC =
  "ช่องทางติดต่อ บจก. เจ แนค (ประเทศไทย) โทร 02-101-5587, 08-0016-1700, 08-1144-2000 LINE OA @jnac อีเมล info@jnac.co.th แผนที่สมุทรปราการ และขอใบเสนอราคาออนไลน์";

export const metadata: Metadata = {
  title: CONTACT_TITLE,
  description: CONTACT_DESC,
  alternates: { canonical: "/contact" },
  openGraph: pageOpenGraph({ title: CONTACT_TITLE, description: CONTACT_DESC, url: "/contact" }),
  twitter: { card: "summary_large_image", title: CONTACT_TITLE, description: CONTACT_DESC, images: [DEFAULT_OG_IMAGE] },
};

export default async function ContactPage() {
  const org = await getOrg();
  const url = `${SHOP}/contact`;
  const address = org.address || OFFICIAL_ADDRESS;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld({
          "@context": "https://schema.org",
          "@type": "ContactPage",
          name: `ติดต่อ ${org.business_name}`,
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
            { name: "ติดต่อเรา", url },
          ]),
        )}
      />

      <main id="main-content" className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <Breadcrumb items={[{ name: "หน้าแรก", href: "/" }, { name: "ติดต่อเรา" }]} />

        <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl" style={{ color: NAVY }}>
          ติดต่อ {org.business_name}
        </h1>
        <p className="mt-3 max-w-3xl text-base leading-relaxed text-neutral-600">
          สอบถามสต็อกสินค้า ขอคำแนะนำเทคนิคงานขัด ตัด เจียร ส่งแบบ Drawing งาน CNC หรือขอใบเสนอราคาได้ทุกช่องทางด้านล่าง
        </p>

        <div className="mt-8 grid gap-6 md:grid-cols-2">
          <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm">
            <h2 className="text-xl font-bold" style={{ color: NAVY }}>ช่องทางติดต่อฝ่ายขายและเทคนิค</h2>
            <ul className="mt-4 space-y-3 text-sm text-neutral-700">
              <li>
                <span className="font-semibold text-neutral-900">โทรศัพท์: </span>
                <span className="inline-flex flex-wrap gap-x-3 gap-y-1">
                  {OFFICIAL_PHONES_DISPLAY.map((phone) => (
                    <a key={phone} href={`tel:${phone.replace(/-/g, "")}`} className="font-semibold text-[#0879BD] hover:underline">
                      {phone}
                    </a>
                  ))}
                </span>
              </li>
              <li>
                <span className="font-semibold text-neutral-900">LINE Official Account: </span>
                <a
                  href="https://line.me/R/ti/p/@jnac"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#0879BD] hover:underline"
                >
                  @jnac (คลิกเพื่อเพิ่มเพื่อน ↗)
                </a>
              </li>
              <li>
                <span className="font-semibold text-neutral-900">อีเมล: </span>
                <a href={`mailto:${OFFICIAL_EMAIL}`} className="text-[#0879BD] hover:underline">{OFFICIAL_EMAIL}</a>
                {", "}
                <a href={`mailto:${OFFICIAL_ALT_EMAIL}`} className="text-[#0879BD] hover:underline">{OFFICIAL_ALT_EMAIL}</a>
              </li>
              <li>
                <span className="font-semibold text-neutral-900">เลขประจำตัวผู้เสียภาษี: </span>
                <span className="font-mono">{org.tax_id || OFFICIAL_TAX_ID}</span>
              </li>
            </ul>

            <div className="mt-6 flex flex-wrap gap-3">
              <OpenChatButton className="inline-flex min-h-11 items-center rounded-xl px-5 py-3 text-sm font-semibold text-white" style={{ background: BRAND }}>
                แชทสอบถามผู้ช่วย AI / ทีมงาน
              </OpenChatButton>
              <Link href="/how-to-order" className="inline-flex min-h-11 items-center rounded-xl border border-neutral-300 bg-white px-5 py-3 text-sm font-semibold text-[#0C3C63] hover:bg-neutral-50">
                วิธีขอใบเสนอราคา 6 ขั้นตอน
              </Link>
            </div>
          </section>

          <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm">
            <h2 className="text-xl font-bold" style={{ color: NAVY }}>ที่ตั้งบริษัท &amp; แผนที่</h2>
            <p className="mt-3 text-sm leading-relaxed text-neutral-700">{address}</p>
            <div className="mt-5 flex flex-wrap items-center gap-4">
              <a
                href={MAP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center rounded-xl bg-[#0C3C63] px-5 py-3 text-sm font-semibold text-white hover:bg-[#082F4D]"
              >
                เปิดแผนที่ Google Maps ↗
              </a>
              <div className="inline-flex items-center gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-2.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/line-qr.jpg" alt="QR Code LINE @jnac" width={62} height={59} className="block h-[59px] w-[62px] object-contain" />
                <div className="text-xs text-neutral-600">
                  <div className="font-bold text-neutral-900">สแกน LINE @jnac</div>
                  <div>ส่งรูปชิ้นงาน / Drawing</div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
