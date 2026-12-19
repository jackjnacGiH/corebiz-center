import { imagesOf, type SGroup, type SProduct } from "@/lib/products";
import { groupUrl, productUrl, SHOP } from "@/lib/seo";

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
    // Emit direct Storage URLs (Track C migrates them to clean SEO slugs) to avoid
    // doubling Vercel proxy bandwidth across every catalog image.
    const cover = g.cover_image ? toAbsoluteImageUrl(g.cover_image) : null;
    if (!cover) continue;
    entries.push(
      [
        "  <url>",
        `    <loc>${escapeXml(groupUrl(g.id))}</loc>`,
        "    <image:image>",
        `      <image:loc>${escapeXml(cover)}</image:loc>`,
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
      imageNodes.push(
        [
          "    <image:image>",
          `      <image:loc>${escapeXml(absUrl)}</image:loc>`,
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
