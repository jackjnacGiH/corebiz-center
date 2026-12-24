import { supabase } from "./supabase";
import { effectivePrice } from "./format";
import { normalizeSku, type SGroup, type SProduct } from "./products";
import { cache } from "react";
import { unstable_cache } from "next/cache";

export const SITE = "https://www.jnac.online";
// Storefront now lives at the site root (was /shop). Kept as a named export so
// all the URL builders below stay one-line.
export const SHOP = SITE;
export const DEFAULT_OG_IMAGE = `${SHOP}/hero.webp`;

export const OFFICIAL_TAX_ID = "0115561012346";
export const OFFICIAL_EMAIL = "info@jnac.co.th";
export const OFFICIAL_ALT_EMAIL = "jnac.co.th@gmail.com";
export const OFFICIAL_PHONES_DISPLAY = ["02-101-5587", "08-0016-1700", "08-1144-2000"] as const;
export const OFFICIAL_PHONES_E164 = ["+66-2-101-5587", "+66-80-016-1700", "+66-81-144-2000"] as const;
export const PRIMARY_PHONE_E164 = "+66811442000";
export const OFFICIAL_ADDRESS =
  "เลขที่ 84 หมู่ 2 ซ.สุนทรวิภาค ถ.บางพลี - ตำหรุ ต.แพรกษาใหม่ อ.เมือง จ.สมุทรปราการ 10280";

export const COMPANY_ALTERNATE_NAMES = [
  "JNAC",
  "J NAC",
  "J NAC (Thailand) Co., Ltd.",
  "J NAC (THAILAND) CO.,LTD.",
  "บจก. เจ แนค (ประเทศไทย)",
] as const;

export const SAME_AS_URLS = [
  "https://www.jnac.co.th",
  "https://line.me/R/ti/p/@jnac",
  "https://www.facebook.com/jnacthailand",
  "https://www.tiktok.com/@jnac",
  "https://www.youtube.com/@jnac",
  "https://www.instagram.com/jnac",
  "https://x.com/jnac",
  "https://goo.gl/maps/yBSsrexnAi42",
] as const;

export const KNOWS_ABOUT = [
  "วัสดุงานขัดอุตสาหกรรม",
  "จานทรายซ้อน Flap Disc",
  "กระดาษทรายกลมและแผ่น MIRKA และ KLINGSPOR",
  "กระดาษทรายกลมหลังไฟเบอร์ Fiber Disc",
  "ใยขัดสังเคราะห์สก๊อตไบร์ทและขนแกะขัดเงา",
  "หินเจียรไน",
  "หินถ้วย",
  "หินเพชรเรซินบอนด์",
  "หินเจียรคาร์ไบด์",
  "เพชรแต่งหิน",
  "เข็มเพชร",
  "ลูกยางขัดเงา",
  "เครื่องมือช่างและโรงงาน (Tools)",
  "พลาสติกวิศวกรรม (Engineering Plastics)",
  "บริการงานกลึง กัด โมลด์ จิ๊ก ฟิกซ์เจอร์ CNC ครบวงจร",
] as const;

const BRAND_DISPLAY_MAP = new Map<string, string>([
  ["jnac", "JNAC"],
  ["j nac", "JNAC"],
  ["boride", "BORIDE"],
  ["deerfos", "DEERFOS"],
  ["mirka", "Mirka"],
  ["klingspor", "Klingspor"],
  ["red phoenix", "Red Phoenix"],
  ["jida", "JIDA"],
  ["phonix", "Phoenix"],
  ["phoenix", "Phoenix"],
  ["best diamond", "Best Diamond"],
]);

/** Normalize brand display casing consistently across SEO metadata, alt text, and JSON-LD. */
export function normalizeBrandName(brand: string | null | undefined): string {
  const clean = (brand || "").replace(/\u0E3A/g, "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return BRAND_DISPLAY_MAP.get(clean.toLowerCase()) ?? clean;
}

/** Collapse whitespace / blank lines and truncate on a clean word or clause boundary. */
export function compactSeoText(value: string, maxLength: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLength) return clean;
  const budget = Math.max(1, maxLength - 1);
  const sliced = clean.slice(0, budget);
  const minBreak = Math.floor(budget * 0.6);
  let cut = -1;
  for (const sep of [" — ", " | ", " ", "·", ",", "،", "-", "/"]) {
    const idx = sliced.lastIndexOf(sep);
    if (idx >= minBreak && idx > cut) cut = idx;
  }
  const base = (cut >= minBreak ? sliced.slice(0, cut) : sliced).replace(/[\s—–\-·,|/]+$/u, "").trimEnd();
  return `${base || sliced.trimEnd()}…`;
}

/** Keep page titles concise enough to fit the global " | JNAC" suffix. */
export function compactSeoTitle(value: string, maxLength = 55): string {
  return compactSeoText(value, maxLength);
}

/** Build consistent OpenGraph metadata with exact canonical URL, Thai locale, and fallback image. */
export function pageOpenGraph({
  title,
  description,
  url,
  type = "website",
  images,
}: {
  title: string;
  description: string;
  url: string;
  type?: "website" | "article";
  images?: { url: string; alt: string }[];
}) {
  const resolvedUrl = /^https?:\/\//i.test(url) ? url : `${SHOP}${url.startsWith("/") ? url : `/${url}`}`;
  const resolvedImages =
    images && images.length > 0
      ? images
      : [{ url: DEFAULT_OG_IMAGE, alt: title }];
  return {
    type,
    locale: "th_TH" as const,
    siteName: "J NAC (Thailand) Co., Ltd.",
    url: resolvedUrl,
    title,
    description,
    images: resolvedImages,
  };
}

export interface OrgInfo {
  business_name: string;
  address: string | null;
  tax_id: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  logo_url: string | null;
}

const FALLBACK_ORG: OrgInfo = {
  business_name: "บริษัท เจ แนค (ประเทศไทย) จำกัด",
  address: OFFICIAL_ADDRESS,
  tax_id: OFFICIAL_TAX_ID,
  phone: OFFICIAL_PHONES_DISPLAY.join(", "),
  email: OFFICIAL_EMAIL,
  website: SITE,
  logo_url: null,
};

const readOrg = unstable_cache(async (): Promise<OrgInfo> => {
  const { data, error } = await supabase
    .from("org_settings")
    .select("business_name,address,tax_id,phone,email,website,logo_url")
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`org_unavailable: ${error.message}`);
  if (data) {
    const d = data as Partial<OrgInfo>;
    return {
      ...FALLBACK_ORG,
      ...d,
      business_name: d.business_name || FALLBACK_ORG.business_name,
    };
  }
  return FALLBACK_ORG;
}, ["storefront-org-v1"], { revalidate: 3600, tags: ["storefront-org"] });

export const getOrg = cache(async (): Promise<OrgInfo> => {
  try {
    return await readOrg();
  } catch {
    // A failed refresh must not replace the last-good shared cache entry with
    // a fallback identity. First-load outages retain the previous safe fallback.
    return FALLBACK_ORG;
  }
});

/** Wrap a JSON-LD object for dangerouslySetInnerHTML. */
export function ld(obj: unknown): { __html: string } {
  return { __html: JSON.stringify(obj).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029") };
}

export function productUrl(sku: string): string {
  return `${SHOP}/p/${encodeURIComponent(normalizeSku(sku))}`;
}

export function categoryUrl(slug: string): string {
  return `${SHOP}/c/${encodeURIComponent(slug)}`;
}

export function groupUrl(id: string): string {
  return `${SHOP}/g/${encodeURIComponent(id)}`;
}

function buildContactPoints(org: OrgInfo) {
  const email = org.email || OFFICIAL_EMAIL;
  return OFFICIAL_PHONES_E164.map((telephone, idx) => ({
    "@type": "ContactPoint",
    contactType: idx === 0 ? "customer service" : "sales",
    telephone,
    ...(idx === 0 ? { email } : {}),
    areaServed: "TH",
    availableLanguage: ["th", "en"],
  }));
}

function buildPostalAddress(org: OrgInfo) {
  return {
    "@type": "PostalAddress",
    streetAddress: org.address || OFFICIAL_ADDRESS,
    addressLocality: "อำเภอเมืองสมุทรปราการ",
    addressRegion: "สมุทรปราการ",
    postalCode: "10280",
    addressCountry: "TH",
  };
}

export function organizationLd(org: OrgInfo) {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${SITE}/#organization`,
    name: org.business_name,
    alternateName: [...COMPANY_ALTERNATE_NAMES],
    url: SITE,
    ...(org.logo_url ? { logo: org.logo_url } : {}),
    taxID: org.tax_id || OFFICIAL_TAX_ID,
    address: buildPostalAddress(org),
    sameAs: [...SAME_AS_URLS],
    knowsAbout: [...KNOWS_ABOUT],
    contactPoint: buildContactPoints(org),
  };
}

export function localBusinessLd(org: OrgInfo) {
  return {
    "@context": "https://schema.org",
    "@type": "Store",
    "@id": `${SHOP}/#store`,
    name: org.business_name,
    alternateName: [...COMPANY_ALTERNATE_NAMES],
    url: SHOP,
    ...(org.logo_url ? { image: org.logo_url } : {}),
    telephone: PRIMARY_PHONE_E164,
    email: org.email || OFFICIAL_EMAIL,
    address: buildPostalAddress(org),
    taxID: org.tax_id || OFFICIAL_TAX_ID,
    sameAs: [...SAME_AS_URLS],
  };
}

export function websiteLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${SITE}/#website`,
    name: "JNAC",
    alternateName: [...COMPANY_ALTERNATE_NAMES],
    url: SITE,
    inLanguage: "th-TH",
    publisher: { "@id": `${SITE}/#organization` },
    potentialAction: {
      "@type": "SearchAction",
      target: `${SITE}/search?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };
}

export interface SeoImageObject {
  "@type": "ImageObject";
  url: string;
  contentUrl: string;
  name: string;
  caption: string;
}

const INTERNAL_SPEC_KEYS = new Set([
  "supplier_group_key",
  "manufacturer_sku",
  "source_url",
  "source_key",
  "supplier_id",
  "supplier_name",
  "supplier_code",
  "is_supplier_item",
  "supplier_stock_mode",
  "import_hash",
  "synced_at",
]);

function isInternalSpecKey(key: string): boolean {
  const normalized = key.trim().toLowerCase();
  if (!normalized || INTERNAL_SPEC_KEYS.has(normalized)) return true;
  return /^(?:image[_-]?studio|internal(?:[_-]|$)|metadata|supplier[_-]|source[_-]|cost|margin|buy(?:ing)?[_-]?price|purchase[_-]?price|ต้นทุน|ราคาทุน|กำไร)/i.test(normalized);
}

const PRODUCT_IMAGE_ROLES = [
  "ภาพสินค้าหลัก",
  "ภาพรายละเอียดและมุมมองด้านข้าง",
  "ภาพรายละเอียดสินค้าเพิ่มเติมมุมมองที่ 3",
  "ภาพตัวอย่างขนาดและบรรจุภัณฑ์",
] as const;

/** Build a structured ImageObject for JSON-LD Product / ProductGroup schema. */
export function seoImageObject(url: string, caption: string): SeoImageObject {
  const cleanCaption = caption.replace(/\s+/g, " ").trim();
  return {
    "@type": "ImageObject",
    url,
    contentUrl: url,
    name: cleanCaption,
    caption: cleanCaption,
  };
}

/** Build descriptive Thai + brand/model alt text for a product gallery image. */
export function buildProductImageAlt(
  p: Pick<SProduct, "name_th" | "name_en" | "brand" | "sku">,
  index = 0,
  kind?: "infographic",
): string {
  const baseName = (p.name_th || p.name_en || p.sku || "สินค้าอุตสาหกรรม JNAC").replace(/\s+/g, " ").trim();
  const brand = normalizeBrandName(p.brand);
  const nameEn = (p.name_en || "").replace(/\s+/g, " ").trim();
  const parts = [baseName];
  if (brand && !baseName.toLowerCase().includes(brand.toLowerCase())) {
    parts.push(brand);
  }
  if (nameEn && nameEn.toLowerCase() !== baseName.toLowerCase() && !baseName.toLowerCase().includes(nameEn.toLowerCase())) {
    parts.push(`(${nameEn})`);
  }
  const role =
    kind === "infographic"
      ? "ภาพอินโฟกราฟิกสเปกและการใช้งาน"
      : PRODUCT_IMAGE_ROLES[index] ??
        `ภาพรายละเอียดสินค้าเพิ่มเติมมุมมองที่ ${index + 1}`;
  return compactSeoText(`${parts.join(" ")} — ${role}`, 220);
}

/** Build descriptive Thai alt text for a product group cover image. */
export function buildGroupImageAlt(groupName: string): string {
  const clean = groupName.replace(/\s+/g, " ").trim();
  return compactSeoText(`${clean} — ภาพรวมกลุ่มสินค้าอุตสาหกรรม JNAC`, 220);
}

function resolveProductMpn(p: SProduct): string | undefined {
  const rawMfg =
    p.spec && typeof p.spec === "object" && !Array.isArray(p.spec) && typeof p.spec.manufacturer_sku === "string"
      ? p.spec.manufacturer_sku.trim()
      : "";
  if (rawMfg && !/\s/.test(rawMfg) && rawMfg.length <= 64) return rawMfg;
  const cleanSku = normalizeSku(p.sku);
  if (cleanSku && /^[A-Za-z0-9._/-]{3,64}$/.test(cleanSku) && !/^\d{10,}$/.test(cleanSku)) {
    return cleanSku;
  }
  return undefined;
}

export function productLd(
  p: SProduct,
  org: OrgInfo,
  specs?: [string, string][],
  extraImages: string[] = [],
) {
  const price = effectivePrice(p);
  const url = productUrl(p.sku);
  const normalizedBrand = normalizeBrandName(p.brand);
  const baseImages = Array.isArray(p.images)
    ? p.images.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    : [];
  const baseImageSet = new Set(baseImages);
  const images = Array.from(
    new Set(
      [
        ...baseImages,
        ...extraImages,
      ].filter((x): x is string => typeof x === "string" && x.trim().length > 0),
    ),
  );
  const imageObjects = images.map((imgUrl, idx) =>
    seoImageObject(
      imgUrl,
      baseImageSet.has(imgUrl)
        ? buildProductImageAlt(p, idx)
        : buildProductImageAlt(p, idx, "infographic"),
    ),
  );
  const additionalProperty = (specs ?? [])
    .filter(([k, v]) => {
      const normalizedKey = k.trim().toLowerCase();
      if (k === "รหัสสินค้า (SKU)" || isInternalSpecKey(k) || v.trim() === "") return false;
      if (normalizedBrand && (normalizedKey === "brand" || normalizedKey === "แบรนด์")) return false;
      return true;
    })
    .map(([name, value]) => ({
      "@type": "PropertyValue",
      name: name.trim(),
      value: value.replace(/\s+/g, " ").trim(),
    }));
  const mpn = resolveProductMpn(p);
  const description = compactSeoText((p.description_th || p.name_th || "").replace(/\s+/g, " "), 500);

  return {
    "@context": "https://schema.org/",
    "@type": "Product",
    name: p.name_th,
    url,
    ...(imageObjects.length ? { image: imageObjects } : {}),
    description,
    sku: normalizeSku(p.sku),
    ...(mpn ? { mpn } : {}),
    ...(normalizedBrand ? { brand: { "@type": "Brand", name: normalizedBrand } } : {}),
    ...(p.category_name_th ? { category: p.category_name_th } : {}),
    ...(additionalProperty.length ? { additionalProperty } : {}),
    offers: {
      "@type": "Offer",
      url,
      priceCurrency: "THB",
      price: String(price),
      availability: p.in_stock
        ? "https://schema.org/InStock"
        : "https://schema.org/PreOrder",
      itemCondition: "https://schema.org/NewCondition",
      areaServed: "TH",
      ...(p.min_order_qty && p.min_order_qty > 1
        ? {
            eligibleQuantity: {
              "@type": "QuantitativeValue",
              minValue: p.min_order_qty,
              ...(p.unit ? { unitText: p.unit } : {}),
            },
          }
        : {}),
      seller: { "@type": "Organization", name: org.business_name, url: SITE },
    },
  };
}

function inferGroupVariesBy(products: SProduct[]): string[] {
  if (products.length < 2) return [];
  const names = products.map((p) => `${p.name_th ?? ""} ${p.name_en ?? ""}`);
  const variesBy: string[] = [];
  const sizes = new Set(names.map((n) => n.match(/(\d+(?:\.\d+)?(?:\s*[x×]\s*\d+(?:\.\d+)?){0,2}\s*(?:"|″|in|mm|มม\.?|นิ้ว))/i)?.[1]?.toLowerCase()).filter(Boolean));
  const grits = new Set(names.map((n) => n.match(/(?:#|P|เบอร์\s*)(\d{2,4})\b/i)?.[1]).filter(Boolean));
  if (sizes.size > 1) variesBy.push("https://schema.org/size");
  if (grits.size > 1) variesBy.push("https://schema.org/pattern");
  return variesBy;
}

export function productGroupLd(
  group: SGroup,
  products: SProduct[],
  org: OrgInfo,
  extraImages: string[] = [],
) {
  const url = groupUrl(group.id);
  const prices = products.map((p) => effectivePrice(p)).filter((n) => Number.isFinite(n) && n > 0);
  const brands = Array.from(new Set(products.map((p) => normalizeBrandName(p.brand)).filter(Boolean)));
  const anyInStock = products.some((p) => p.in_stock);
  const variesBy = inferGroupVariesBy(products);
  const groupImages = Array.from(
    new Set(
      [
        group.cover_image,
        ...extraImages,
        ...products.flatMap((p) => (Array.isArray(p.images) ? p.images : [])),
      ]
        .filter((x): x is string => typeof x === "string" && x.trim().length > 0),
    ),
  ).slice(0, 6);
  const groupImageObjects = groupImages.map((imgUrl, idx) =>
    seoImageObject(
      imgUrl,
      idx === 0 ? buildGroupImageAlt(group.name) : `${buildGroupImageAlt(group.name)} (${idx + 1})`,
    ),
  );

  return {
    "@context": "https://schema.org",
    "@type": "ProductGroup",
    name: group.name.replace(/\s+/g, " ").trim(),
    description: compactSeoText(
      (group.description && group.description.trim()) ||
        `รวมสินค้ากลุ่ม ${group.name} จาก ${org.business_name} จำนวน ${products.length} รายการ`,
      500,
    ),
    url,
    productGroupID: group.id,
    ...(groupImageObjects.length ? { image: groupImageObjects } : {}),
    ...(brands.length === 1 ? { brand: { "@type": "Brand", name: brands[0] } } : {}),
    ...(variesBy.length > 0 ? { variesBy } : {}),
    ...(prices.length > 0
      ? {
          offers: {
            "@type": "AggregateOffer",
            url,
            priceCurrency: "THB",
            lowPrice: String(Math.min(...prices)),
            highPrice: String(Math.max(...prices)),
            offerCount: products.length,
            availability: anyInStock ? "https://schema.org/InStock" : "https://schema.org/PreOrder",
            seller: { "@type": "Organization", name: org.business_name, url: SITE },
          },
        }
      : {}),
    hasVariant: products.slice(0, 50).map((p) => {
      const variantImages = Array.isArray(p.images)
        ? (p.images.filter((x) => typeof x === "string" && x.trim().length > 0) as string[])
        : [];
      return {
        "@type": "Product",
        sku: normalizeSku(p.sku),
        name: p.name_th,
        url: productUrl(p.sku),
        ...(variantImages.length
          ? { image: [seoImageObject(variantImages[0], buildProductImageAlt(p, 0))] }
          : {}),
      };
    }),
  };
}

export function howToLd({
  name,
  description,
  url,
  steps,
}: {
  name: string;
  description: string;
  url: string;
  steps: readonly [string, string][];
}) {
  return {
    "@context": "https://schema.org",
    "@type": "HowTo",
    name,
    description,
    url,
    inLanguage: "th-TH",
    step: steps.map(([stepName, text], idx) => ({
      "@type": "HowToStep",
      position: idx + 1,
      name: stepName,
      text,
    })),
  };
}

export function serviceLd({
  name,
  description,
  url,
  serviceType,
  org,
}: {
  name: string;
  description: string;
  url: string;
  serviceType: string[];
  org: OrgInfo;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Service",
    name,
    description,
    url,
    serviceType,
    areaServed: "TH",
    provider: {
      "@type": "Organization",
      "@id": `${SITE}/#organization`,
      name: org.business_name,
      url: SITE,
    },
  };
}

export function faqLd(faqs: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
}

export function breadcrumbLd(items: { name: string; url: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: it.url,
    })),
  };
}

export function itemListLd(products: SProduct[]) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: products.slice(0, 100).map((p, i) => ({
      "@type": "ListItem",
      position: i + 1,
      url: productUrl(p.sku),
      name: p.name_th,
    })),
  };
}
