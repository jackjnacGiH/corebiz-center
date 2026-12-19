import { getAllProducts, getGroups, imagesOf, type SGroup, type SProduct } from "@/lib/products";
import { buildGroupImageAlt, buildProductImageAlt, groupUrl, productUrl, SHOP } from "@/lib/seo";

export const revalidate = 3600;

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function toAbsoluteImageUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("/")) return `${SHOP}${trimmed}`;
  return null;
}

export function buildImageSitemapXml(products: SProduct[], groups: SGroup[]): string {
  const groupCounts = new Map<string, number>();
  for (const p of products) {
    if (p.group_id) {
      groupCounts.set(p.group_id, (groupCounts.get(p.group_id) ?? 0) + 1);
    }
  }
  const visibleGroups = groups.filter((g) => (groupCounts.get(g.id) ?? 0) > 0);

  const entries: string[] = [];

  for (const g of visibleGroups) {
    const cover = g.cover_image ? toAbsoluteImageUrl(g.cover_image) : null;
    if (!cover) continue;
    const title = buildGroupImageAlt(g.name);
    entries.push(
      [
        "  <url>",
        `    <loc>${escapeXml(groupUrl(g.id))}</loc>`,
        "    <image:image>",
        `      <image:loc>${escapeXml(cover)}</image:loc>`,
        `      <image:title>${escapeXml(title)}</image:title>`,
        "    </image:image>",
        "  </url>",
      ].join("\n"),
    );
  }

  for (const p of products) {
    const rawImages = imagesOf(p);
    if (rawImages.length === 0) continue;
    const seen = new Set<string>();
    const imageNodes: string[] = [];
    for (let i = 0; i < rawImages.length; i += 1) {
      const absUrl = toAbsoluteImageUrl(rawImages[i]);
      if (!absUrl || seen.has(absUrl)) continue;
      seen.add(absUrl);
      const title = buildProductImageAlt(p, i);
      imageNodes.push(
        [
          "    <image:image>",
          `      <image:loc>${escapeXml(absUrl)}</image:loc>`,
          `      <image:title>${escapeXml(title)}</image:title>`,
          "    </image:image>",
        ].join("\n"),
      );
    }
    if (imageNodes.length === 0) continue;
    entries.push(
      [
        "  <url>",
        `    <loc>${escapeXml(productUrl(p.sku))}</loc>`,
        ...imageNodes,
        "  </url>",
      ].join("\n"),
    );
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...entries,
    "</urlset>",
    "",
  ].join("\n");
}

export async function GET(): Promise<Response> {
  const [products, groups] = await Promise.all([getAllProducts(), getGroups()]);
  const xml = buildImageSitemapXml(products, groups);
  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
