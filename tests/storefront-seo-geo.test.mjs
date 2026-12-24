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
    encodeURIComponent,
    ...globals,
    require: (key) => {
      if (key in imports) return imports[key];
      throw new Error(`Unexpected import: ${key}`);
    },
  });
  return exports;
}

test('organizationLd and localBusinessLd include sameAs, taxID, alternateName, knowsAbout, and 3 phones', () => {
  const seo = load('apps/storefront/lib/seo.ts', {
    './supabase': { supabase: {} },
    './format': { effectivePrice: (p) => Number(p.price || 0) },
    './products': { normalizeSku: (s) => s.trim() },
    react: { cache: (fn) => fn },
    'next/cache': { unstable_cache: (fn) => fn },
  });

  const org = {
    business_name: 'บริษัท เจ แนค (ประเทศไทย) จำกัด',
    address: '84 หมู่ 2 สมุทรปราการ',
    tax_id: '0115561012346',
    phone: '08 0016 1700',
    email: 'info@jnac.co.th',
    website: 'https://www.jnac.online',
    logo_url: 'https://www.jnac.online/logo.png',
  };

  const ldOrg = JSON.parse(JSON.stringify(seo.organizationLd(org)));
  assert.equal(ldOrg['@type'], 'Organization');
  assert.equal(ldOrg.taxID, '0115561012346');
  assert.ok(ldOrg.alternateName.includes('JNAC'));
  assert.ok(ldOrg.sameAs.includes('https://www.jnac.co.th'));
  assert.ok(ldOrg.sameAs.includes('https://line.me/R/ti/p/@jnac'));
  assert.ok(ldOrg.knowsAbout.length >= 6);
  assert.equal(ldOrg.contactPoint.length, 3);
  assert.deepEqual(
    ldOrg.contactPoint.map((c) => c.telephone),
    ['+66-2-101-5587', '+66-80-016-1700', '+66-81-144-2000'],
  );

  const ldStore = JSON.parse(JSON.stringify(seo.localBusinessLd(org)));
  assert.equal(ldStore.taxID, '0115561012346');
  assert.ok(ldStore.sameAs.includes('https://www.jnac.co.th'));
});

test('productLd emits additionalProperty specs, url, and eligibleQuantity MOQ; productGroupLd/howToLd/serviceLd emit valid schema', () => {
  const seo = load('apps/storefront/lib/seo.ts', {
    './supabase': { supabase: {} },
    './format': { effectivePrice: (p) => Number(p.price || 0) },
    './products': { normalizeSku: (s) => s.trim() },
    react: { cache: (fn) => fn },
    'next/cache': { unstable_cache: (fn) => fn },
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

  const p = {
    sku: ' 2020003334 ',
    name_th: 'กระดาษทรายกลมหลังกาว PSA 5" #120',
    description_th: 'รายละเอียดสินค้า',
    brand: 'MIRKA',
    category_name_th: 'ขัด ตัด เจียร',
    images: ['https://www.jnac.online/img.webp'],
    price: 25,
    unit: 'แผ่น',
    in_stock: true,
    min_order_qty: 10,
  };

  const prodLd = JSON.parse(
    JSON.stringify(
      seo.productLd(p, org, [
        ['รหัสสินค้า (SKU)', '2020003334'],
        ['ขนาด', '5 นิ้ว'],
        ['เบอร์', '#120'],
      ]),
    ),
  );
  assert.equal(prodLd.url, 'https://www.jnac.online/p/2020003334');
  assert.deepEqual(prodLd.additionalProperty, [
    { '@type': 'PropertyValue', name: 'ขนาด', value: '5 นิ้ว' },
    { '@type': 'PropertyValue', name: 'เบอร์', value: '#120' },
  ]);
  assert.deepEqual(prodLd.offers.eligibleQuantity, {
    '@type': 'QuantitativeValue',
    minValue: 10,
    unitText: 'แผ่น',
  });

  const pgLd = JSON.parse(
    JSON.stringify(
      seo.productGroupLd(
        { id: 'grp-1', name: 'CS310X 4"', cover_image: null, description: null },
        [p, { ...p, sku: '2020003335', price: 35, in_stock: false }],
        org,
      ),
    ),
  );
  assert.equal(pgLd['@type'], 'ProductGroup');
  assert.equal(pgLd.offers['@type'], 'AggregateOffer');
  assert.equal(pgLd.offers.lowPrice, '25');
  assert.equal(pgLd.offers.highPrice, '35');
  assert.equal(pgLd.offers.offerCount, 2);
  assert.equal(pgLd.hasVariant.length, 2);

  const how = seo.howToLd({
    name: 'วิธีสั่งซื้อ',
    description: 'คำอธิบาย',
    url: 'https://www.jnac.online/how-to-order',
    steps: [['ขั้น 1', 'ทำ 1'], ['ขั้น 2', 'ทำ 2']],
  });
  assert.equal(how['@type'], 'HowTo');
  assert.equal(how.step.length, 2);

  const svc = seo.serviceLd({
    name: 'บริการ CNC',
    description: 'กลึง กัด',
    url: 'https://www.jnac.online/cnc-service',
    serviceType: ['CNC Turning'],
    org,
  });
  assert.equal(svc['@type'], 'Service');
  assert.equal(svc.areaServed, 'TH');
});

test('crossSiteGuides and brandIndustryPages stay strictly internal with 15 guides and 6 brand/industry hubs', () => {
  const guidesSource = read('apps/storefront/lib/crossSiteGuides.ts');
  assert.ok(!guidesSource.includes('jnac.co.th'), 'Must not leak outbound guide authority to jnac.co.th');
  const kgSource = read('apps/storefront/lib/knowledgeGuides.ts');
  assert.ok(!kgSource.includes('jnac.co.th'), 'knowledgeGuides must not contain jnac.co.th links');

  const kg = load('apps/storefront/lib/knowledgeGuides.ts');
  const cs = load('apps/storefront/lib/crossSiteGuides.ts', {
    './knowledgeGuides': kg,
  });
  const validHrefs = new Set(kg.KNOWLEDGE_GUIDE_SLUGS.map((s) => `/knowledge/${s}`));
  assert.equal(validHrefs.size, 15);
  assert.ok(cs.ABRASIVES_TOPIC_GUIDES.every((g) => validHrefs.has(g.href)));
  assert.ok(cs.getGroupCrossSiteGuide('64e1a9b0-97cd-4579-b418-eb56076dbb5d')?.href === '/knowledge/flap-disc-guide');

  const biSource = read('apps/storefront/lib/brandIndustryPages.ts');
  assert.ok(!biSource.includes('jnac.co.th'), 'brandIndustryPages must not contain jnac.co.th links');
  const bi = load('apps/storefront/lib/brandIndustryPages.ts');
  assert.equal(new Set(bi.BRAND_INDUSTRY_SLUGS).size, 6);

  const sampleProducts = [
    { id: '1', sku: 'S1', name_th: 'MIRKA GOLD 5" #120', brand: 'Mirka', category_slug: 'abrasives' },
    { id: '2', sku: 'S2', name_th: 'จานทราย CS310X 4" #80', brand: 'Klingspor', category_slug: 'abrasives' },
    { id: '3', sku: 'S3', name_th: 'SA331 5" #400', brand: 'DEERFOS', category_slug: 'abrasives' },
  ];
  assert.equal(bi.filterBrandIndustryProducts(bi.getBrandIndustryPage('mirka'), sampleProducts).length, 1);
  assert.equal(bi.filterBrandIndustryProducts(bi.getBrandIndustryPage('klingspor'), sampleProducts).length, 1);
  assert.equal(bi.filterBrandIndustryProducts(bi.getBrandIndustryPage('deerfos'), sampleProducts).length, 1);
});

test('robots.ts allows major AI crawlers and blocks private paths /account, /api/, /center', () => {
  const mod = load('apps/storefront/app/robots.ts', {
    '@/lib/seo': { SHOP: 'https://www.jnac.online' },
  });
  const cfg = JSON.parse(JSON.stringify(mod.default()));
  assert.deepEqual(cfg.sitemap, [
    'https://www.jnac.online/sitemap.xml',
    'https://www.jnac.online/image-sitemap.xml',
  ]);
  const aiRule = cfg.rules.find((r) => Array.isArray(r.userAgent));
  for (const bot of ['GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Google-Extended']) {
    assert.ok(aiRule.userAgent.includes(bot), `Missing AI bot ${bot}`);
  }
  assert.deepEqual(aiRule.disallow, ['/account', '/api/', '/center']);
  assert.deepEqual(cfg.rules[0].disallow, ['/account', '/api/', '/center']);
});

test('category page route omits searchParams and exports ISR revalidate = 1800', () => {
  const cSlugCode = read('apps/storefront/app/c/[slug]/page.tsx');
  assert.ok(!cSlugCode.includes('searchParams'));
  assert.ok(cSlugCode.includes('export const revalidate = 1800'));
  const cPageCode = read('apps/storefront/app/c/[slug]/page/[page]/page.tsx');
  assert.ok(cPageCode.includes('export const dynamic = "force-static"'));
  assert.ok(cPageCode.includes('export const revalidate = 1800'));
});

test('P0+P1 seo.ts helpers normalize brands, use E.164 Store telephone, strip internal keys, emit mpn/variesBy, and truncate on boundaries', () => {
  const seo = load('apps/storefront/lib/seo.ts', {
    './supabase': { supabase: {} },
    './format': { effectivePrice: (p) => Number(p.price || 0) },
    './products': { normalizeSku: (s) => s.trim() },
    react: { cache: (fn) => fn },
    'next/cache': { unstable_cache: (fn) => fn },
  });
  assert.equal(seo.normalizeBrandName('jnac'), 'JNAC');
  assert.equal(seo.normalizeBrandName('Boride'), 'BORIDE');
  assert.equal(seo.normalizeBrandName('\u0E3ABest Diamond'), 'Best Diamond');
  assert.equal(seo.localBusinessLd({ business_name: 'JNAC', address: null, tax_id: null, phone: '02-101-5587, 08-1144-2000', email: null, website: null, logo_url: null }).telephone, '+66811442000');

  const truncated = seo.compactSeoText('Flap Disc CS310X 4 inch #80 Stainless Steel', 25);
  assert.ok(truncated.endsWith('…'));
  assert.ok(!truncated.includes('Stain…'));

  const prod = seo.productLd(
    {
      sku: 'SR-16077566',
      name_th: 'หินขัด Boride T2 #1000',
      description_th: 'บรรทัด 1\n\n  บรรทัด 2',
      brand: 'Boride',
      category_name_th: 'หินขัด',
      images: ['https://www.jnac.online/a.webp'],
      price: 100,
      unit: 'แท่ง',
      in_stock: true,
      spec: { manufacturer_sku: 'T2-1000', supplier_group_key: 'internal-1' },
    },
    { business_name: 'JNAC', address: null, tax_id: null, phone: null, email: null, website: null, logo_url: null },
    [['supplier_group_key', 'internal-1'], ['manufacturer_sku', 'T2-1000'], ['เบอร์', '#1000']],
  );
  assert.equal(prod.brand.name, 'BORIDE');
  assert.equal(prod.mpn, 'T2-1000');
  assert.equal(prod.description, 'บรรทัด 1 บรรทัด 2');
  assert.deepEqual(JSON.parse(JSON.stringify(prod.additionalProperty)), [{ '@type': 'PropertyValue', name: 'เบอร์', value: '#1000' }]);

  const pg = seo.productGroupLd(
    { id: 'g1', name: 'Boride T2  Series', cover_image: null, description: null },
    [
      { sku: 'A1', name_th: 'หินขัด 4" #80', brand: 'Boride', price: 100, in_stock: true, images: [] },
      { sku: 'A2', name_th: 'หินขัด 5" #120', brand: 'BORIDE', price: 150, in_stock: true, images: [] },
    ],
    { business_name: 'JNAC', address: null, tax_id: null, phone: null, email: null, website: null, logo_url: null },
  );
  assert.equal(pg.name, 'Boride T2 Series');
  assert.equal(pg.brand.name, 'BORIDE');
  assert.deepEqual(JSON.parse(JSON.stringify(pg.variesBy)), ['https://schema.org/size', 'https://schema.org/pattern']);
});
