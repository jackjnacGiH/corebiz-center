export const SITE_ORIGIN = "https://www.jnac.online";
export const ALLOWED_SUPABASE_IMAGE_HOST = "owoedccmuqnzdtxvywgt.supabase.co";
export const ALLOWED_SUPABASE_IMAGE_PATH_RE =
  /^\/storage\/v1\/object\/public\/(?:products|product-groups)\/[A-Za-z0-9._\-/%]+$/;

export const MAX_SEO_IMAGE_SLUG_LENGTH = 72;
const SHORT_HASH_LENGTH = 10;
const ALLOWED_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "gif", "avif"]);
const SEO_IMAGE_ROUTE_RE =
  /^([a-z0-9]+(?:-[a-z0-9]+)*)-([a-f0-9]{10})\.(jpg|jpeg|png|webp|gif|avif)$/;

export interface SeoImageMeta {
  brand?: string | null;
  name_en?: string | null;
  name_th?: string | null;
  sku?: string | null;
  index?: number | null;
}

export interface ParsedSeoImageRoute {
  slug: string;
  hash: string;
  ext: string;
}

/**
 * Strictly allowlists public Supabase Storage URLs for the `products` and
 * `product-groups` buckets. Used both when building SEO URLs and inside the
 * `/images/products/[slug]` proxy route to prevent SSRF and open-proxy abuse.
 */
export function isAllowedSupabaseImageUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.hostname.toLowerCase() !== ALLOWED_SUPABASE_IMAGE_HOST) return false;
  if (parsed.username || parsed.password || parsed.port) return false;
  if (parsed.search || parsed.hash) return false;
  if (!ALLOWED_SUPABASE_IMAGE_PATH_RE.test(parsed.pathname)) return false;

  let decoded: string;
  try {
    decoded = decodeURIComponent(parsed.pathname);
  } catch {
    return false;
  }
  if (decoded.includes("..") || decoded.includes("\\") || /[\u0000-\u001f\u007f]/.test(decoded)) {
    return false;
  }
  return ALLOWED_SUPABASE_IMAGE_PATH_RE.test(decoded);
}

/**
 * Deterministic 10-character lowercase hex hash (two independent 32-bit mixes
 * inspired by FNV-1a) with no Node-only imports so it runs identically in
 * browser, Edge, Node, and test environments.
 */
export function shortHashForImageUrl(url: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < url.length; i++) {
    const ch = url.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  h1 ^= h1 >>> 16;
  h1 = Math.imul(h1, 0x7feb352d);
  h1 ^= h1 >>> 15;
  h2 ^= h2 >>> 13;
  h2 = Math.imul(h2, 0xc2b2ae35);
  h2 ^= h2 >>> 16;
  const part1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const part2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `${part1}${part2}`.slice(0, SHORT_HASH_LENGTH);
}

export function extractImageExtension(urlOrPath: string | null | undefined): string {
  if (!urlOrPath) return "webp";
  const clean = urlOrPath.split(/[?#]/, 1)[0] ?? "";
  const match = clean.toLowerCase().match(/\.([a-z0-9]{2,5})$/);
  if (match && ALLOWED_EXTENSIONS.has(match[1])) {
    return match[1];
  }
  return "webp";
}

function toAsciiTokens(value: string | null | undefined): string[] {
  if (!value) return [];
  const normalized = value
    .normalize("NFKD")
    .replace(/(\d+(?:\.\d+)?)\s*(?:["″”]|inch(?:es)?|นิ้ว)(?=$|[^a-zA-Z0-9])/gi, "$1in")
    .toLowerCase()
    .replace(/['’`#]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!normalized) return [];
  return normalized.split(/\s+/).filter(Boolean);
}

function capSlugLength(slug: string, maxLength = MAX_SEO_IMAGE_SLUG_LENGTH): string {
  if (slug.length <= maxLength) return slug;
  const sliced = slug.slice(0, maxLength);
  const lastHyphen = sliced.lastIndexOf("-");
  const trimmed = lastHyphen >= Math.floor(maxLength * 0.5) ? sliced.slice(0, lastHyphen) : sliced;
  return trimmed.replace(/-+$/g, "");
}

/**
 * Generates a lowercase ASCII hyphenated SEO image slug while preserving
 * brands, model codes, dimensions, grits, and CTC SKU codes like `be-kz-obs-814`.
 */
export function buildSeoImageSlug(meta: SeoImageMeta = {}): string {
  const brandTokens = toAsciiTokens(meta.brand);
  const nameEnTokens = toAsciiTokens(meta.name_en);
  const nameThAsciiTokens = toAsciiTokens(meta.name_th);
  const skuTokens = toAsciiTokens(meta.sku);

  const tokens: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (list: string[]) => {
    for (const token of list) {
      if (!seen.has(token)) {
        seen.add(token);
        tokens.push(token);
      }
    }
  };

  pushUnique(brandTokens);
  if (nameEnTokens.length > 0) {
    pushUnique(nameEnTokens);
    // Include SKU tokens only if none are already represented and slug is still concise.
    if (skuTokens.length > 0 && tokens.length < 8) {
      const skuJoined = skuTokens.join("-");
      const currentJoined = tokens.join("-");
      if (!currentJoined.includes(skuJoined)) {
        pushUnique(skuTokens);
      }
    }
  } else {
    // Thai-only product: keep ASCII fragments (model/size/grit) and SKU code.
    pushUnique(nameThAsciiTokens);
    pushUnique(skuTokens);
  }

  let base = tokens.length > 0 ? tokens.join("-") : "jnac-product";
  const indexSuffix =
    typeof meta.index === "number" && Number.isInteger(meta.index) && meta.index > 0
      ? `-${meta.index + 1}`
      : "";

  const baseMax = Math.max(16, MAX_SEO_IMAGE_SLUG_LENGTH - indexSuffix.length);
  base = capSlugLength(base, baseMax);
  if (!base) base = "jnac-product";

  return `${base}${indexSuffix}`;
}

/**
 * Returns a clean SEO image URL (`https://www.jnac.online/images/products/<slug>-<shortHash>.<ext>`)
 * for allowlisted Supabase Storage URLs, while preserving local `/showcase/...`
 * and `/catalog-images/...` paths cleanly.
 */
export function buildSeoImageUrl(
  originalUrl: string | null | undefined,
  meta: SeoImageMeta = {},
): string {
  if (!originalUrl || typeof originalUrl !== "string") return "";
  const trimmed = originalUrl.trim();
  if (!trimmed) return "";

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return `${SITE_ORIGIN}${trimmed}`;
  }

  if (isAllowedSupabaseImageUrl(trimmed)) {
    const slug = buildSeoImageSlug(meta);
    const hash = shortHashForImageUrl(trimmed);
    const ext = extractImageExtension(trimmed);
    return `${SITE_ORIGIN}/images/products/${slug}-${hash}.${ext}`;
  }

  return trimmed;
}

export function parseSeoImageRouteSlug(slugParam: string | null | undefined): ParsedSeoImageRoute | null {
  if (!slugParam || typeof slugParam !== "string") return null;
  if (slugParam.length > 120) return null;
  const match = slugParam.match(SEO_IMAGE_ROUTE_RE);
  if (!match) return null;
  return {
    slug: match[1],
    hash: match[2],
    ext: match[3],
  };
}
