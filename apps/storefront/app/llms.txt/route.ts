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

export const revalidate = 3600;

export async function GET() {
  let orgName = "บริษัท เจ แนค (ประเทศไทย) จำกัด";
  let orgAddress = OFFICIAL_ADDRESS;
  let productCount = 0;
  let groupCount = 0;
  let topGroupLines: string[] = [];

  try {
    const catalog = await getCategoryCatalog();
    orgName = catalog.org.business_name || orgName;
    orgAddress = catalog.org.address || orgAddress;
    productCount = catalog.products.length;

    const counts = new Map<string, number>();
    for (const p of catalog.products) {
      if (p.group_id) counts.set(p.group_id, (counts.get(p.group_id) ?? 0) + 1);
    }
    const activeGroups = catalog.groups
      .filter((g) => (counts.get(g.id) ?? 0) > 0)
      .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0));
    groupCount = activeGroups.length;
    topGroupLines = activeGroups
      .slice(0, 20)
      .map((g) => `- [${g.name.replace(/\s+/g, " ").trim()}](${groupUrl(g.id)}): ${counts.get(g.id)} รายการ`);
  } catch {
    // Serve static company and guide metadata cleanly if database read fails.
  }

  const lines: string[] = [
    `# J NAC (Thailand) Co., Ltd. (JNAC) — ${orgName}`,
    "",
    `> Official industrial product catalog, technical buyer guides, and CNC manufacturing service hub of ${orgName} on ${SITE}. Covers abrasives (sandpaper, flap discs, fiber discs, non-woven wheels, polishing wool), industrial tools, engineering plastics, and custom CNC machining across Thailand.`,
    "",
    "## Company & Contact",
    `- Legal Entity: ${orgName} (J NAC (Thailand) Co., Ltd.)`,
    `- Tax ID: ${OFFICIAL_TAX_ID}`,
    `- Address: ${orgAddress}`,
    `- Phone: ${OFFICIAL_PHONES_DISPLAY.join(", ")}`,
    `- LINE Official Account: @jnac (https://line.me/R/ti/p/@jnac)`,
    `- Email: ${OFFICIAL_EMAIL}`,
    `- Ordering: Online quote request cart without registration (${SITE}/how-to-order), full VAT 7% tax invoice, nationwide shipping in Thailand.`,
    ...(productCount > 0 ? [`- Live Catalog Scale: ${productCount} SKUs across ${groupCount} product groups.`] : []),
    "",
    "## Core Storefront Pages",
    `- [Home](${SITE}): Overview of industrial abrasives, tools, engineering plastics, and CNC machining services.`,
    `- [Full Product Catalog](${SITE}/products): Searchable B2B catalog with prices, stock status, and instant quote cart.`,
    `- [Abrasives Category](${SITE}/c/abrasives): Main industrial abrasives collection (MIRKA, KLINGSPOR, SA331, TOA, Shark, non-woven wheels).`,
    `- [CNC Machining Service](${SITE}/cnc-service): Custom CNC turning, milling, molds, jigs, fixtures, and engineering plastic parts.`,
    `- [How to Order](${SITE}/how-to-order): 6-step online ordering & quotation workflow.`,
    `- [Knowledge Center](${SITE}/knowledge): Deep technical buyer guides in Thai.`,
    `- [Comparison Guides](${SITE}/compare): Structured Answer-first abrasive comparison tables.`,
    `- [About JNAC](${SITE}/about): Company profile, industrial brands, and B2B procurement policies.`,
    `- [Contact Us](${SITE}/contact): Official phone numbers, LINE @jnac, email, and Samut Prakan factory map.`,
    "",
    "## Brand & Industry Solutions",
    ...BRAND_INDUSTRY_PAGES.map((b) => `- [${b.title}](${SITE}/brands/${b.slug}): ${b.description}`),
    "",
    "## Technical Guides",
    ...KNOWLEDGE_GUIDES.map((g) => `- [${g.title}](${SITE}/knowledge/${g.slug}): ${g.description}`),
    "",
    "## Comparison Guides",
    ...COMPARISONS.map((c) => `- [${c.title}](${SITE}/compare/${c.slug}): ${c.description}`),
    ...(topGroupLines.length ? ["", "## Top Active Product Groups", ...topGroupLines] : []),
    "",
    "## Sitemaps & Full Catalog Index",
    `- [XML Sitemap](${SITE}/sitemap.xml): Complete index of products, groups, categories, brands, guides, and comparisons.`,
    `- [Google Image Sitemap](${SITE}/image-sitemap.xml): Product and group image index.`,
    `- [Full Markdown Catalog & Technical Reference](${SITE}/llms-full.txt): Complete product group directory with price ranges, stock counts, and Answer-first technical summaries.`,
    "",
  ];

  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
