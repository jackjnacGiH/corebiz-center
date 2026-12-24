import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const root = new URL('../', import.meta.url);
const readSource = (relPath) => readFileSync(new URL(relPath, root), 'utf8');

function loadTs(relPath, imports = {}) {
  const exports = {};
  const code = ts.transpileModule(readSource(relPath), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  runInNewContext(code, {
    exports,
    URL,
    require: (name) => {
      if (name in imports) return imports[name];
      throw new Error(`Unexpected import ${name}`);
    },
  });
  return exports;
}

const seoImage = loadTs('apps/storefront/lib/seoImageSlug.ts');
const {
  SITE_ORIGIN,
  MAX_SEO_IMAGE_SLUG_LENGTH,
  buildSeoImageSlug,
  buildSeoImageUrl,
  isAllowedSupabaseImageUrl,
  shortHashForImageUrl,
  parseSeoImageRouteSlug,
} = seoImage;

const VALID_PRODUCT_URL =
  'https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/11111111-2222-3333-4444-555555555555/1700000000000-abc123.webp';
const VALID_GROUP_URL =
  'https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/product-groups/group-cover-1700000000000.png';

test('buildSeoImageSlug handles English names, brands, dimensions, grits, and special chars', () => {
  const slug = buildSeoImageSlug({
    brand: 'Klingspor',
    name_en: 'CS310X Flap Disc 4" #80 (Metal / Stainless)',
    name_th: 'แผ่นเจียรหลังอ่อน',
    sku: 'KL-CS310X-80',
  });
  assert.equal(slug, 'klingspor-cs310x-flap-disc-4in-80-metal-stainless');
  assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.ok(!slug.includes('"'));
  assert.ok(!slug.includes('#'));
  assert.ok(!slug.includes('/'));
});

test('buildSeoImageSlug handles duplicate brand prefix in name_en cleanly', () => {
  const slug = buildSeoImageSlug({
    brand: 'Klingspor',
    name_en: 'Klingspor CS310X Flap Disc 4" #80',
    sku: '',
  });
  assert.equal(slug, 'klingspor-cs310x-flap-disc-4in-80');
});

test('buildSeoImageSlug handles Thai-only names by preserving ASCII codes and SKU', () => {
  const slug = buildSeoImageSlug({
    brand: 'Deerfos',
    name_en: '',
    name_th: 'กระดาษทรายกลม 5 นิ้ว #120 สำหรับขัดไม้',
    sku: 'DF-SA331-5IN-120',
  });
  assert.equal(slug, 'deerfos-5in-120-df-sa331');
  assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
});

test('buildSeoImageSlug preserves CTC SKU codes like be-kz-obs-814 and missing brand', () => {
  const slug = buildSeoImageSlug({
    brand: null,
    name_en: '',
    name_th: 'สายพานกระดาษทราย',
    sku: 'BE-KZ-OBS-814',
  });
  assert.equal(slug, 'be-kz-obs-814');
});

test('buildSeoImageSlug falls back to jnac-product when all metadata is Thai-only or empty', () => {
  assert.equal(
    buildSeoImageSlug({ brand: '', name_en: '', name_th: 'ใบขัดเหล็กอย่างดี', sku: '' }),
    'jnac-product',
  );
  assert.equal(buildSeoImageSlug({}), 'jnac-product');
});

test('buildSeoImageSlug caps length cleanly and supports gallery index suffix', () => {
  const longSlug = buildSeoImageSlug({
    brand: 'Extremely Long Industrial Abrasives Manufacturer Brand Name',
    name_en: 'Super Heavy Duty Ceramic Alumina Sanding Belt 100x610mm Grit #36 #60 #80 #120',
    sku: 'LONG-SKU-CODE-99999-EXTRA-LONG',
    index: 2,
  });
  assert.ok(longSlug.length <= MAX_SEO_IMAGE_SLUG_LENGTH);
  assert.ok(longSlug.endsWith('-3'));
  assert.ok(!longSlug.includes('--'));
  assert.match(longSlug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
});

test('buildSeoImageSlug keeps hero index 0 clean without trailing index', () => {
  const slug = buildSeoImageSlug({
    brand: 'Mirka',
    name_en: 'Gold Sanding Disc 6" #180',
    index: 0,
  });
  assert.equal(slug, 'mirka-gold-sanding-disc-6in-180');
});

test('shortHashForImageUrl is deterministic 10-char lowercase hex and distinguishes URLs', () => {
  const h1 = shortHashForImageUrl(VALID_PRODUCT_URL);
  const h2 = shortHashForImageUrl(VALID_PRODUCT_URL);
  const h3 = shortHashForImageUrl(VALID_GROUP_URL);
  assert.equal(h1, h2);
  assert.match(h1, /^[a-f0-9]{10}$/);
  assert.match(h3, /^[a-f0-9]{10}$/);
  assert.notEqual(h1, h3);
});

test('buildSeoImageUrl converts Supabase Storage URLs and handles local paths cleanly', () => {
  const seoUrl = buildSeoImageUrl(VALID_PRODUCT_URL, {
    brand: 'Klingspor',
    name_en: 'CS310X Flap Disc 4" #80',
  });
  const hash = shortHashForImageUrl(VALID_PRODUCT_URL);
  assert.equal(seoUrl, `${SITE_ORIGIN}/images/products/klingspor-cs310x-flap-disc-4in-80-${hash}.webp`);

  const groupUrl = buildSeoImageUrl(VALID_GROUP_URL, { name_en: 'Sanding Discs' });
  assert.match(groupUrl, /^https:\/\/www\.jnac\.online\/images\/products\/sanding-discs-[a-f0-9]{10}\.png$/);

  assert.equal(
    buildSeoImageUrl('/catalog-images/abcdef123456789012345678-640.webp'),
    `${SITE_ORIGIN}/catalog-images/abcdef123456789012345678-640.webp`,
  );
  assert.equal(
    buildSeoImageUrl('/showcase/hero-disc.webp'),
    `${SITE_ORIGIN}/showcase/hero-disc.webp`,
  );
  assert.equal(buildSeoImageUrl(''), '');
});

test('isAllowedSupabaseImageUrl strictly blocks SSRF / open-proxy bypass attempts', () => {
  assert.equal(isAllowedSupabaseImageUrl(VALID_PRODUCT_URL), true);
  assert.equal(isAllowedSupabaseImageUrl(VALID_GROUP_URL), true);

  const blocked = [
    'http://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/a.webp',
    'https://evil.example.com/storage/v1/object/public/products/a.webp',
    'https://owoedccmuqnzdtxvywgt.supabase.co.evil.com/storage/v1/object/public/products/a.webp',
    'https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/chat-private-attachments/a.webp',
    'https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/../chat-private-attachments/a.webp',
    'https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/%2e%2e/secret.webp',
    'https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/a.webp?token=123',
    'https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/a.webp#frag',
    'https://user:pass@owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/a.webp',
    'https://169.254.169.254/latest/meta-data/',
    'javascript:alert(1)',
  ];
  for (const url of blocked) {
    assert.equal(isAllowedSupabaseImageUrl(url), false, `should block: ${url}`);
    assert.equal(buildSeoImageUrl(url, { name_en: 'Test' }), url);
  }
});

test('parseSeoImageRouteSlug validates route slug strictly', () => {
  const hash = shortHashForImageUrl(VALID_PRODUCT_URL);
  const parsed = parseSeoImageRouteSlug(`klingspor-cs310x-${hash}.webp`);
  assert.deepEqual({ ...parsed }, {
    slug: 'klingspor-cs310x',
    hash,
    ext: 'webp',
  });

  assert.equal(parseSeoImageRouteSlug(`../evil-${hash}.webp`), null);
  assert.equal(parseSeoImageRouteSlug(`bad-slug-${hash}.svg`), null);
  assert.equal(parseSeoImageRouteSlug(`short-hash-12345.webp`), null);
  assert.equal(parseSeoImageRouteSlug(`klingspor-cs310x-${hash}.webp?url=https://evil.com`), null);
  assert.equal(parseSeoImageRouteSlug(`${'a'.repeat(125)}-${hash}.webp`), null);
});

test('proxy route source enforces allowlist, manual redirects, immutable cache, and no query-param SSRF', () => {
  const routeSource = readSource('apps/storefront/app/images/products/[slug]/route.ts');
  assert.ok(routeSource.includes('isAllowedSupabaseImageUrl'));
  assert.ok(routeSource.includes('parseSeoImageRouteSlug'));
  assert.ok(routeSource.includes('redirect: "manual"'));
  assert.ok(routeSource.includes('public, max-age=31536000, immutable'));
  assert.ok(routeSource.includes('X-Content-Type-Options'));
  assert.ok(routeSource.includes('storefront_products'));
  assert.ok(routeSource.includes('.range('));
  assert.ok(!routeSource.includes('searchParams.get'));
});

test('unified frontend seo-upload-path avoids .blob extensions and builds deterministic ASCII paths', () => {
  const helper = loadTs('frontend/src/lib/seo-upload-path.ts');
  assert.equal(helper.resolveImageExtension({ name: 'blob', type: 'image/webp' }), 'webp');
  assert.equal(helper.resolveImageExtension({ name: 'photo', type: 'image/jpeg' }), 'jpg');
  const p = helper.buildSeoUploadPath({
    folder: 'seo',
    brand: 'Deerfos',
    nameEn: 'SA331 Film Disc 5" #400',
    sku: '2020001070',
    index: 1,
    ext: 'webp',
    uniqueId: '1700000000-ab12',
  });
  assert.equal(p, 'seo/deerfos-sa331-film-disc-5in-400-2020001070-2-1700000000-ab12.webp');
  assert.ok(!p.includes('..'));
  assert.ok(!p.includes('.blob'));
});
