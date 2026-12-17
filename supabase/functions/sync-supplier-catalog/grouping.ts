import { sanitizeSupplierText } from "./pricing.ts";

export interface GroupCandidateItem {
  sku: string;
  nameTh: string;
  brand: string | null;
  categorySlug: string;
  primaryImageHash: string | null;
  coverImageUrl: string | null;
}

export interface ProductGroupPlan {
  groupKey: string;
  name: string;
  coverImage: string | null;
  skus: string[];
}

export function buildSupplierGroupKey(params: {
  supplierCode: string;
  categorySlug: string;
  primaryImageHash: string | null;
  brand: string | null;
}): string | null {
  if (!params.primaryImageHash) return null;
  const brandNorm = (params.brand ?? "").trim().toLowerCase() || "generic";
  const catNorm = (params.categorySlug ?? "").trim().toLowerCase() || "uncategorized";
  return `${params.supplierCode}|${catNorm}|${params.primaryImageHash}|${brandNorm}`;
}

function stripTrailingVariantTokens(title: string): string {
  return title
    .replace(/\s*\([^)]*\d+[^)]*\)\s*$/u, "")
    .replace(/\s+\d+(?:\.\d+)?\s*[x×*]\s*\d+(?:\.\d+)?(?:\s*[x×*]\s*\d+(?:\.\d+)?)?(?:\s*mm)?\b.*$/iu, "")
    .replace(/\s+#\d+\b.*$/u, "")
    .replace(/\s+(?:grit|เบอร์)\s*\d+\b.*$/iu, "")
    .replace(/[\s\-–—,/]+$/u, "")
    .trim();
}

export function deriveFamilyTitle(titles: string[], brand: string | null): string {
  const cleaned = titles
    .map((t) => sanitizeSupplierText(t).replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (cleaned.length === 0) return brand ? `${brand} Series` : "Product Group";

  if (cleaned.length >= 2) {
    const tokenLists = cleaned.map((t) => t.split(" ").filter(Boolean));
    const minLen = Math.min(...tokenLists.map((l) => l.length));
    const common: string[] = [];
    for (let i = 0; i < minLen; i++) {
      const tok = tokenLists[0][i];
      if (tokenLists.every((l) => l[i] === tok)) {
        common.push(tok);
      } else {
        break;
      }
    }
    const prefixTitle = stripTrailingVariantTokens(common.join(" "));
    if (prefixTitle.length >= 8) {
      return prefixTitle.slice(0, 140);
    }
  }

  const stripped = stripTrailingVariantTokens(cleaned[0]);
  const base = stripped.length >= 6 ? stripped : cleaned[0];
  return base.slice(0, 140);
}

/**
 * Deterministically groups SKUs sharing `(supplierCode, categorySlug, primaryImageHash, brand)`.
 * Only families with >= 2 SKUs (or already linked to an existing group) become `product_groups`
 * so singletons remain clean individual ProductCards.
 */
export function buildProductGroupPlans(
  supplierCode: string,
  items: GroupCandidateItem[],
  existingKeyCount?: Map<string, number>,
): ProductGroupPlan[] {
  const buckets = new Map<string, GroupCandidateItem[]>();

  for (const item of items) {
    const key = buildSupplierGroupKey({
      supplierCode,
      categorySlug: item.categorySlug,
      primaryImageHash: item.primaryImageHash,
      brand: item.brand,
    });
    if (!key) continue;
    const list = buckets.get(key) ?? [];
    list.push(item);
    buckets.set(key, list);
  }

  const plans: ProductGroupPlan[] = [];
  for (const [groupKey, groupItems] of buckets.entries()) {
    const totalCount = Math.max(groupItems.length, existingKeyCount?.get(groupKey) ?? 0);
    if (totalCount < 2) continue;

    const sorted = [...groupItems].sort((a, b) => a.sku.localeCompare(b.sku));
    const name = deriveFamilyTitle(
      sorted.map((i) => i.nameTh),
      sorted[0]?.brand ?? null,
    );
    const coverImage = sorted.find((i) => i.coverImageUrl)?.coverImageUrl ?? null;

    plans.push({
      groupKey,
      name,
      coverImage,
      skus: sorted.map((i) => i.sku),
    });
  }

  plans.sort((a, b) => a.groupKey.localeCompare(b.groupKey));
  return plans;
}
