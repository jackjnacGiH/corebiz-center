import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

function load(path, imports = {}, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(read(path), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  runInNewContext(code, {
    exports,
    Set,
    Map,
    Array,
    Number,
    Math,
    Object,
    String,
    Boolean,
    Promise,
    Response,
    encodeURIComponent,
    ...globals,
    require: (key) => {
      if (key in imports) return imports[key];
      throw new Error(`Unexpected import: ${key}`);
    },
  });
  return exports;
}

const seo = load('apps/storefront/lib/seo.ts', {
  './supabase': { supabase: {} },
  './format': { effectivePrice: (p) => Number(p.price || 0) },
  './products': { normalizeSku: (s) => s.trim() },
  react: { cache: (fn) => fn },
  'next/cache': { unstable_cache: (fn) => fn },
});

const imageSitemapLib = load('apps/storefront/lib/imageSitemap.ts', {
  '@/lib/products': {
    imagesOf: (p) => (Array.isArray(p.images) ? p.images.filter((x) => typeof x === 'string') : []),
  },
  '@/lib/seo': seo,
});

const route = load('apps/storefront/app/image-sitemap.xml/route.ts', {
  '@/lib/products': {
    getAllProducts: async () => [],
    getGroups: async () => [],
  },
  '@/lib/imageSitemap': imageSitemapLib,
});

const org = {
  business_name: 'บริษัท เจ แนค (ประเทศไทย) จำกัด',
  address: null,
  tax_id: '0115561012346',
  phone: null,
  email: null,
  website: 'https://www.jnac.online',
  logo_url: null,
};

test('seoImageObject, productLd, and productGroupLd emit ImageObject arrays with Thai captions', () => {
  const obj = seo.seoImageObject('https://www.jnac.online/a.webp', '  จานทรายซ้อน   KLINGSPOR CS310X  ');
  assert.deepEqual(JSON.parse(JSON.stringify(obj)), {
    '@type': 'ImageObject',
    url: 'https://www.jnac.online/a.webp',
    contentUrl: 'https://www.jnac.online/a.webp',
    name: 'จานทรายซ้อน KLINGSPOR CS310X',
    caption: 'จานทรายซ้อน KLINGSPOR CS310X',
  });

  const product = {
    sku: ' CS310X-4-80 ',
    name_th: 'จานทรายซ้อน 4" #80',
    name_en: 'Flap Disc CS310X 4" #80',
    description_th: 'จานทรายซ้อนสำหรับขัดเหล็กและสแตนเลส',
    brand: 'KLINGSPOR',
    category_name_th: 'ขัด ตัด เจียร',
    images: [
      'https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/1.webp',
      'https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/2.webp',
      'https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/3.webp',
    ],
    price: 45,
    unit: 'ใบ',
    in_stock: true,
    min_order_qty: 1,
  };

  const pLd = JSON.parse(JSON.stringify(seo.productLd(product, org)));
  assert.equal(Array.isArray(pLd.image), true);
  assert.equal(pLd.image.length, 3);
  assert.equal(pLd.image[0]['@type'], 'ImageObject');
  assert.equal(pLd.image[0].url, product.images[0]);
  assert.equal(pLd.image[0].contentUrl, product.images[0]);
  assert.ok(pLd.image[0].name.includes('Klingspor'));
  assert.ok(pLd.image[0].name.includes('ภาพสินค้าหลัก'));
  assert.ok(pLd.image[2].caption.includes('มุมมองที่ 3'));

  const pLdWithExtra = JSON.parse(
    JSON.stringify(seo.productLd(product, org, [], ['https://www.jnac.online/showcase/info.webp'])),
  );
  assert.ok(pLdWithExtra.image[3].caption.includes('อินโฟกราฟิก'));

  const gLd = JSON.parse(
    JSON.stringify(
      seo.productGroupLd(
        {
          id: 'grp-cs310x',
          name: 'จานทรายซ้อน CS310X',
          cover_image: 'https://www.jnac.online/group-cs310x.webp',
          description: null,
        },
        [product],
        org,
      ),
    ),
  );
  assert.equal(Array.isArray(gLd.image), true);
  assert.equal(gLd.image.length, 4);
  assert.equal(gLd.image[0]['@type'], 'ImageObject');
  assert.equal(gLd.image[0].url, 'https://www.jnac.online/group-cs310x.webp');
  assert.ok(gLd.image[0].caption.includes('จานทรายซ้อน CS310X'));
  assert.ok(gLd.image.every((img) => img['@type'] === 'ImageObject'));
});

test('buildImageSitemapXml emits valid Google Image Sitemap namespaces, escaping, and visible groups only', () => {
  assert.equal(route.revalidate, 3600);
  assert.equal(
    imageSitemapLib.escapeXml('5" & <A> \'B\''),
    '5&quot; &amp; &lt;A&gt; &apos;B&apos;',
  );

  const products = [
    {
      sku: 'SKU-1',
      name_th: 'กระดาษทรายกลม 5" & #120',
      name_en: 'Sanding Disc <5">',
      brand: 'MIRKA',
      group_id: 'g-visible',
      images: [
        'https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/a.webp?v=1&x=2',
        '/showcase/mirka-gold.webp',
        'https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/a.webp?v=1&x=2',
      ],
    },
    {
      sku: 'SKU-EMPTY',
      name_th: 'ไม่มีรูป',
      group_id: 'g-visible',
      images: [],
    },
  ];
  const groups = [
    {
      id: 'g-visible',
      name: 'กลุ่ม A & B',
      cover_image: 'https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/product-groups/a.webp',
    },
    {
      id: 'g-empty',
      name: 'กลุ่มว่าง',
      cover_image: 'https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/product-groups/empty.webp',
    },
  ];

  const xml = imageSitemapLib.buildImageSitemapXml(products, groups);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(xml.includes('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'));
  assert.ok(xml.includes('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"'));
  assert.ok(xml.includes('<loc>https://www.jnac.online/g/g-visible</loc>'));
  assert.ok(!xml.includes('g-empty'));
  assert.ok(xml.includes('<image:loc>https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/a.webp?v=1&amp;x=2</image:loc>'));
  assert.ok(xml.includes('<image:loc>https://www.jnac.online/showcase/mirka-gold.webp</image:loc>'));
  assert.ok(!xml.includes('<image:title>'), 'Deprecated <image:title> must be omitted');
  assert.equal(xml.match(/a\.webp\?v=1&amp;x=2/g)?.length, 1);
  assert.ok(!xml.includes('SKU-EMPTY'));
});

test('robots.ts includes both sitemap.xml and image-sitemap.xml', () => {
  const mod = load('apps/storefront/app/robots.ts', {
    '@/lib/seo': { SHOP: 'https://www.jnac.online' },
  });
  const cfg = JSON.parse(JSON.stringify(mod.default()));
  assert.deepEqual(cfg.sitemap, [
    'https://www.jnac.online/sitemap.xml',
    'https://www.jnac.online/image-sitemap.xml',
  ]);
});
