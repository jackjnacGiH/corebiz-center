import { unstable_cache } from "next/cache";
import { getAllProducts, getCategories, getGroups, getSlimListingPage, type SProduct } from "./products";
import { getOrg } from "./seo";

const LISTING_PAGE_SIZE = 1000;

// Public data only, with the same 30-minute freshness as /products.
// Legacy single-snapshot cache is retained when test mocks omit getSlimListingPage.
const readCategoryCatalog = unstable_cache(async () => {
  const [products, categories, groups, org] = await Promise.all([
    getAllProducts(), getCategories(), getGroups(), getOrg(),
  ]);
  return { products, categories, groups, org };
}, ["storefront-category-catalog-v1"], { revalidate: 1800, tags: ["storefront-public-catalog"] });

type CachedCatalog = Awaited<ReturnType<typeof readCategoryCatalog>>;

let readMetaCached: (() => Promise<Omit<CachedCatalog, "products">>) | undefined;
const pageCaches = new Map<number, () => Promise<SProduct[]>>();

function getCachedMeta() {
  readMetaCached ??= unstable_cache(
    async () => {
      const [categories, groups, org] = await Promise.all([getCategories(), getGroups(), getOrg()]);
      return { categories, groups, org };
    },
    ["storefront-category-catalog-meta-v2"],
    { revalidate: 1800, tags: ["storefront-public-catalog"] },
  );
  return readMetaCached();
}

function getCachedListingPage(pageIndex: number) {
  let loader = pageCaches.get(pageIndex);
  if (!loader) {
    const from = pageIndex * LISTING_PAGE_SIZE;
    const to = from + LISTING_PAGE_SIZE - 1;
    loader = unstable_cache(
      () => getSlimListingPage(from, to),
      ["storefront-category-catalog-page-v2", String(pageIndex)],
      { revalidate: 1800, tags: ["storefront-public-catalog"] },
    );
    pageCaches.set(pageIndex, loader);
  }
  return loader();
}

// Keep each unstable_cache shard << 2 MB (1,000 slim rows ~450 KB) even at 5,000+ SKUs.
async function readShardedCategoryCatalog(): Promise<CachedCatalog> {
  const metaPromise = getCachedMeta();
  const products: SProduct[] = [];
  for (let pageIndex = 0; ; pageIndex += 1) {
    const page = await getCachedListingPage(pageIndex);
    products.push(...page);
    if (page.length < LISTING_PAGE_SIZE) break;
  }
  products.sort((a, b) => (b.is_featured ? 1 : 0) - (a.is_featured ? 1 : 0));
  const { categories, groups, org } = await metaPromise;
  return { products, categories, groups, org };
}

let inflight: Promise<CachedCatalog> | undefined;

export function getCategoryCatalog() {
  const loader = typeof getSlimListingPage === "function" ? readShardedCategoryCatalog : readCategoryCatalog;
  inflight ??= loader().finally(() => {
    inflight = undefined;
  });
  return inflight;
}
