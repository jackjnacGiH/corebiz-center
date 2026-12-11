import { unstable_cache } from "next/cache";
import { getAllProducts, getCategories, getGroups } from "./products";
import { getOrg } from "./seo";

// Public data only, with the same five-minute freshness as /products.
// Share one successful snapshot across categories and pagination requests, and
// coalesce concurrent cold refreshes in-flight so parallel routes do not
// stampede Supabase; failed refreshes throw and clear inflight so Next can retry.
const readCategoryCatalog = unstable_cache(async () => {
  const [products, categories, groups, org] = await Promise.all([
    getAllProducts(), getCategories(), getGroups(), getOrg(),
  ]);
  return { products, categories, groups, org };
}, ["storefront-category-catalog-v1"], { revalidate: 300, tags: ["storefront-public-catalog"] });

let inflight: ReturnType<typeof readCategoryCatalog> | undefined;

export function getCategoryCatalog() {
  inflight ??= readCategoryCatalog().finally(() => {
    inflight = undefined;
  });
  return inflight;
}
