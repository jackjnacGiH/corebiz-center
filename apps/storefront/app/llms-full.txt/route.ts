import {
  OFFICIAL_ADDRESS,
  OFFICIAL_EMAIL,
  OFFICIAL_PHONES_DISPLAY,
  OFFICIAL_TAX_ID,
  SITE,
  groupUrl,
} from "@/lib/seo";
import { getCategoryCatalog } from "@/lib/categoryCatalog";
import { KNOWLEDGE_GUIDES } from "@/lib/knowledgeGuides";
import { COMPARISONS } from "@/lib/comparisons";
import { BRAND_INDUSTRY_PAGES } from "@/lib/brandIndustryPages";
import { effectivePrice } from "@/lib/format";

export const revalidate = 3600;

export async function GET() {
  let orgName = "บริษัท เจ แนค (ประเทศไทย) จำกัด";
  let orgAddress = OFFICIAL_ADDRESS;
  const brandCounts = new Map<string, number>();
  const groupStats = new Map<
    string,
    { count: number; inStock: number; minPrice: number; maxPrice: number; sampleSkus: string[] }
  >();
  let totalProducts = 0;
  let allGroupLines: string[] = [];

  try {
    const catalog = await getCategoryCatalog();
    orgName = catalog.org.business_name || orgName;
    orgAddress = catalog.org.address || orgAddress;
    totalProducts = catalog.products.length;

    for (const p of catalog.products) {
      if (p.brand) {
        const b = p.brand.trim();
        brandCounts.set(b, (brandCounts.get(b) ?? 0) + 1);
      }
      if (p.group_id) {
        const prev = groupStats.get(p.group_id) ?? {
          count: 0,
          inStock: 0,
          minPrice: Infinity,
          maxPrice: -Infinity,
          sampleSkus: [],
        };
        const price = effectivePrice(p);
        prev.count += 1;
        if (p.in_stock) prev.inStock += 1;
        if (price > 0) {
          prev.minPrice = Math.min(prev.minPrice, price);
          prev.maxPrice = Math.max(prev.maxPrice, price);
        }
        if (prev.sampleSkus.length < 3) prev.sampleSkus.push(p.sku.trim());
        groupStats.set(p.group_id, prev);
      }
    }

    const activeGroups = catalog.groups
      .filter((g) => (groupStats.get(g.id)?.count ?? 0) > 0)
      .sort((a, b) => (groupStats.get(b.id)?.count ?? 0) - (groupStats.get(a.id)?.count ?? 0));

    allGroupLines = activeGroups.map((g) => {
      const st = groupStats.get(g.id)!;
      const priceText =
        Number.isFinite(st.minPrice) && Number.isFinite(st.maxPrice)
          ? st.minPrice === st.maxPrice
            ? `${st.minPrice} THB`
            : `${st.minPrice}-${st.maxPrice} THB`
          : "Quote on request";
      return `- [${g.name.replace(/\s+/g, " ").trim()}](${groupUrl(g.id)}) | SKUs: ${st.count} | Ready-stock: ${st.inStock} | Price (ex-VAT): ${priceText} | Sample SKU: ${st.sampleSkus.join(", ")}`;
    });
  } catch {
    // Graceful fallback if DB snapshot is unavailable.
  }

  const topBrands = [...brandCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([b, c]) => `- ${b}: ${c} SKUs`);

  const lines: string[] = [
    `# Full Reference: ${orgName} (${SITE})`,
    "",
    "## Corporate Entity & Commercial Terms",
    `- Name: ${orgName} / J NAC (Thailand) Co., Ltd.`,
    `- Tax ID: ${OFFICIAL_TAX_ID}`,
    `- Address: ${orgAddress}`,
    `- Phones: ${OFFICIAL_PHONES_DISPLAY.join(", ")}`,
    `- LINE Official: @jnac (https://line.me/R/ti/p/@jnac)`,
    `- Email: ${OFFICIAL_EMAIL}`,
    `- Sitemap: ${SITE}/sitemap.xml`,
    `- Image Sitemap: ${SITE}/image-sitemap.xml`,
    `- Map: https://goo.gl/maps/yBSsrexnAi42`,
    `- VAT & Tax Invoice: Prices shown are before 7% VAT; full Thai Tax Invoices issued for corporate buyers.`,
    `- Service Coverage: Nationwide shipping in Thailand; ready-stock dispatch + made-to-order production.`,
    ...(totalProducts > 0 ? [`- Active Catalog Size: ${totalProducts} SKUs`] : []),
    "",
    "## Brand & Industry Solution Hubs",
    ...BRAND_INDUSTRY_PAGES.flatMap((b) => [
      `### ${b.title}`,
      `- URL: ${SITE}/brands/${b.slug}`,
      `- Overview: ${b.answer}`,
      ...b.faqs.map((f) => `- FAQ — ${f.q}: ${f.a}`),
      "",
    ]),
    "## Technical Buyer Guides (Full Summaries)",
    ...KNOWLEDGE_GUIDES.flatMap((g) => [
      `### ${g.title}`,
      `- URL: ${SITE}/knowledge/${g.slug}`,
      `- Short Answer: ${g.answer}`,
      ...g.faqs.map((f) => `- FAQ — ${f.q}: ${f.a}`),
      "",
    ]),
    "## Product Comparison Guides (Answer-First Summaries)",
    ...COMPARISONS.flatMap((c) => [
      `### ${c.title}`,
      `- URL: ${SITE}/compare/${c.slug}`,
      `- Short Answer: ${c.answer}`,
      "",
    ]),
    ...(topBrands.length ? ["## Active Brands in Catalog", ...topBrands, ""] : []),
    ...(allGroupLines.length ? ["## Complete Active Product Group Directory", ...allGroupLines, ""] : []),
  ];

  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
