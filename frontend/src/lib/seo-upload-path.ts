/**
 * Unified ASCII SEO-slug upload path generator for CoreBiz Center
 * (`products` and `product-groups` Supabase Storage buckets).
 */

const MAX_SLUG_LENGTH = 64;

const EXT_BY_MIME: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

const ALLOWED_EXTS = new Set(['webp', 'jpg', 'jpeg', 'png', 'gif', 'avif']);

export function resolveImageExtension(file: Pick<File, 'name' | 'type'>): string {
  const mimeExt = EXT_BY_MIME[(file.type || '').toLowerCase()];
  const match = (file.name || '').toLowerCase().match(/\.([a-z0-9]{2,5})$/);
  const nameExt = match && ALLOWED_EXTS.has(match[1]) ? match[1] : undefined;
  // Prefer MIME-derived extension when present so e.g. converted WebP or extensionless paste files
  // never end up with `.blob` or a mismatched extension.
  return mimeExt ?? nameExt ?? 'webp';
}

function toAsciiTokens(value: string | null | undefined): string[] {
  if (!value) return [];
  const normalized = value
    .normalize('NFKD')
    .replace(/(\d+(?:\.\d+)?)\s*(?:["″”]|inch(?:es)?|นิ้ว)(?=$|[^a-zA-Z0-9])/gi, '$1in')
    .toLowerCase()
    .replace(/['’`#]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return normalized ? normalized.split(/\s+/).filter(Boolean) : [];
}

function capSlug(slug: string, maxLength: number): string {
  if (slug.length <= maxLength) return slug;
  const sliced = slug.slice(0, maxLength);
  const lastHyphen = sliced.lastIndexOf('-');
  const trimmed = lastHyphen >= Math.floor(maxLength * 0.5) ? sliced.slice(0, lastHyphen) : sliced;
  return trimmed.replace(/-+$/g, '');
}

export function buildSeoSlug(
  parts: Array<string | null | undefined>,
  fallback = 'jnac-product',
  maxLength = MAX_SLUG_LENGTH,
): string {
  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    for (const token of toAsciiTokens(part)) {
      if (!seen.has(token)) {
        seen.add(token);
        tokens.push(token);
      }
    }
  }
  const base = tokens.length > 0 ? tokens.join('-') : fallback;
  return capSlug(base, maxLength).replace(/^-+|-+$/g, '') || fallback;
}

export interface SeoUploadPathOptions {
  folder?: string;
  brand?: string | null;
  nameEn?: string | null;
  nameTh?: string | null;
  sku?: string | null;
  filename?: string | null;
  fallback?: string;
  index?: number;
  ext: string;
  uniqueId?: string;
}

export function buildSeoUploadPath(options: SeoUploadPathOptions): string {
  const brandTokens = toAsciiTokens(options.brand);
  const nameEnTokens = toAsciiTokens(options.nameEn);
  const nameThTokens = toAsciiTokens(options.nameTh);
  const skuTokens = toAsciiTokens(options.sku);
  const fileBase = options.filename ? options.filename.replace(/\.[^.]+$/, '') : '';
  const fileTokens = toAsciiTokens(fileBase);

  const chosen: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (list: string[]) => {
    for (const token of list) {
      if (!seen.has(token)) {
        seen.add(token);
        chosen.push(token);
      }
    }
  };

  pushUnique(brandTokens);
  if (nameEnTokens.length > 0) {
    pushUnique(nameEnTokens);
    if (skuTokens.length > 0 && chosen.length < 8 && !chosen.join('-').includes(skuTokens.join('-'))) {
      pushUnique(skuTokens);
    }
  } else if (nameThTokens.length > 0 || skuTokens.length > 0) {
    pushUnique(nameThTokens);
    pushUnique(skuTokens);
  } else {
    pushUnique(fileTokens);
  }

  const indexSuffix =
    typeof options.index === 'number' && Number.isInteger(options.index) && options.index > 0
      ? `-${options.index + 1}`
      : '';
  const fallback = options.fallback ? buildSeoSlug([options.fallback], 'jnac-product', 40) : 'jnac-product';
  const maxBase = Math.max(16, MAX_SLUG_LENGTH - indexSuffix.length);
  const slugBase = chosen.length > 0 ? capSlug(chosen.join('-'), maxBase) : capSlug(fallback, maxBase);
  const safeExt = ALLOWED_EXTS.has(options.ext.toLowerCase()) ? options.ext.toLowerCase() : 'webp';
  const unique =
    options.uniqueId ??
    `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const folder = (options.folder || '').replace(/^\/+|\/+$/g, '');
  const filename = `${slugBase}${indexSuffix}-${unique}.${safeExt}`;
  return folder ? `${folder}/${filename}` : filename;
}
