import type { MetadataRoute } from "next";
import { getCategoryCatalog } from "@/lib/categoryCatalog";
import { SHOP, productUrl, categoryUrl, groupUrl } from "@/lib/seo";
import { COMPARISON_SLUGS } from "@/lib/comparisons";
import { KNOWLEDGE_GUIDE_SLUGS } from "@/lib/knowledgeGuides";
import { BRAND_INDUSTRY_SLUGS } from "@/lib/brandIndustryPages";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { products, categories, groups } = await getCategoryCatalog();

  // Only list groups and categories that actually have active products.
  const groupCounts = new Map<string, number>();
  const categoryCounts = new Map<string, number>();
  const groupLastMod = new Map<string, number>();
  const categoryLastMod = new Map<string, number>();
  let catalogLastModMs = 0;
  for (const p of products) {
    if (p.group_id) groupCounts.set(p.group_id, (groupCounts.get(p.group_id) ?? 0) + 1);
    if (p.category_slug) categoryCounts.set(p.category_slug, (categoryCounts.get(p.category_slug) ?? 0) + 1);
    const ts = p.updated_at ? Date.parse(p.updated_at) : NaN;
    if (Number.isFinite(ts) && ts > 0) {
      if (ts > catalogLastModMs) catalogLastModMs = ts;
      if (p.group_id && ts > (groupLastMod.get(p.group_id) ?? 0)) groupLastMod.set(p.group_id, ts);
      if (p.category_slug && ts > (categoryLastMod.get(p.category_slug) ?? 0)) categoryLastMod.set(p.category_slug, ts);
    }
  }
  const visibleGroups = groups.filter((g) => (groupCounts.get(g.id) ?? 0) > 0);
  const categoryById = new Map(categories.filter((c) => c.id).map((c) => [c.id!, c]));
  const totalCategoryCounts = new Map(categoryCounts);
  const totalCategoryLastMod = new Map(categoryLastMod);
  for (const c of categories) {
    const direct = categoryCounts.get(c.slug) ?? 0;
    if (direct === 0) continue;
    const directTs = categoryLastMod.get(c.slug) ?? 0;
    let cur = c.parent_id ? categoryById.get(c.parent_id) : undefined;
    const seen = new Set<string>([c.slug]);
    while (cur && !seen.has(cur.slug)) {
      seen.add(cur.slug);
      totalCategoryCounts.set(cur.slug, (totalCategoryCounts.get(cur.slug) ?? 0) + direct);
      if (directTs > (totalCategoryLastMod.get(cur.slug) ?? 0)) totalCategoryLastMod.set(cur.slug, directTs);
      cur = cur.parent_id ? categoryById.get(cur.parent_id) : undefined;
    }
  }
  const visibleCategories = categories.filter((c) => (totalCategoryCounts.get(c.slug) ?? 0) > 0);
  const catalogLastModified = catalogLastModMs > 0 ? new Date(catalogLastModMs) : undefined;

  return [
    { url: SHOP, changeFrequency: "daily", priority: 1, ...(catalogLastModified ? { lastModified: catalogLastModified } : {}) },
    { url: `${SHOP}/products`, changeFrequency: "daily", priority: 0.9, ...(catalogLastModified ? { lastModified: catalogLastModified } : {}) },
    { url: `${SHOP}/cnc-service`, changeFrequency: "monthly", priority: 0.85 },
    { url: `${SHOP}/about`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SHOP}/contact`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SHOP}/how-to-order`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SHOP}/knowledge`, changeFrequency: "weekly", priority: 0.8 },
    ...KNOWLEDGE_GUIDE_SLUGS.map((slug) => ({
      url: `${SHOP}/knowledge/${slug}`,
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
    { url: `${SHOP}/brands`, changeFrequency: "weekly", priority: 0.8 },
    ...BRAND_INDUSTRY_SLUGS.map((slug) => ({
      url: `${SHOP}/brands/${slug}`,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    { url: `${SHOP}/compare`, changeFrequency: "monthly", priority: 0.8 },
    ...COMPARISON_SLUGS.map((slug) => ({
      url: `${SHOP}/compare/${slug}`,
      changeFrequency: "monthly" as const,
      priority: 0.75,
    })),
    ...visibleGroups.map((g) => ({
      url: groupUrl(g.id),
      changeFrequency: "weekly" as const,
      priority: 0.7,
      ...(groupLastMod.get(g.id) ? { lastModified: new Date(groupLastMod.get(g.id)!) } : {}),
    })),
    ...visibleCategories.map((c) => ({
      url: categoryUrl(c.slug),
      changeFrequency: "weekly" as const,
      priority: 0.7,
      ...(totalCategoryLastMod.get(c.slug) ? { lastModified: new Date(totalCategoryLastMod.get(c.slug)!) } : {}),
    })),
    ...products.map((p) => ({
      url: productUrl(p.sku),
      changeFrequency: "weekly" as const,
      priority: 0.8,
      lastModified: p.updated_at ? new Date(p.updated_at) : undefined,
    })),
  ];
}
