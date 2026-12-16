import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

function loadGroupShowcase() {
  const exports = {};
  const code = ts.transpileModule(read('apps/storefront/lib/groupShowcase.ts'), {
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
    RegExp,
    require: (key) => {
      throw new Error(`Unexpected runtime import: ${key}`);
    },
  });
  return exports;
}

test('getGroupShowcase enables pilot exclusively for MIRKA GOLD group ID and returns null for others', () => {
  const gs = loadGroupShowcase();
  const mirka = gs.getGroupShowcase(gs.MIRKA_GOLD_GROUP_ID);
  assert.ok(mirka, 'MIRKA GOLD group showcase config must exist');
  assert.equal(mirka.infographicSrc, '/showcase/mirka-gold-infographic.jpg');
  assert.equal(mirka.layers.length, 4);
  assert.equal(mirka.gritStages.length, 4);
  assert.equal(mirka.faqs.length, 3);
  assert.deepEqual(
    [...mirka.holeOptions].map((h) => h.label),
    ['ไม่มีรู', '5 รู', '6 รู', '8 รู', 'Multi-hole'],
  );

  assert.equal(gs.getGroupShowcase('other-group-id'), null);
  assert.equal(gs.getGroupShowcase('2febfdcc-1dc9-43a9-9c3f-03bc38d75b94'), null);
});

test('sortShowcaseVariants and buildShowcaseMatrix order numerically #80 before #100 across 5" and 6"', () => {
  const gs = loadGroupShowcase();
  const grits = [100, 120, 150, 180, 220, 240, 280, 320, 400, 500, 80];
  const mockProducts = [
    ...grits.map((g, i) => ({
      id: `6-${g}`,
      sku: `2020006${600 + i}`,
      name_th: `กระดาษทรายกลมสักหลาด MIRKA GOLD 6" #${g}`,
      name_en: `MIRKA GOLD 6" #${g}`,
      price: 18,
    })),
    ...grits.map((g, i) => ({
      id: `5-${g}`,
      sku: `2020003${600 + i}`,
      name_th: `กระดาษทรายกลมสักหลาด MIRKA GOLD 5" #${g}`,
      name_en: `MIRKA GOLD 5" #${g}`,
      price: 16,
    })),
  ];

  const sorted = gs.sortShowcaseVariants(mockProducts);
  assert.equal(sorted.length, 22);
  assert.equal(sorted[0].size, '5');
  assert.equal(sorted[0].grit, 80);
  assert.equal(sorted[1].grit, 100);
  assert.equal(sorted[10].size, '5');
  assert.equal(sorted[10].grit, 500);
  assert.equal(sorted[11].size, '6');
  assert.equal(sorted[11].grit, 80);

  const cfg = gs.getGroupShowcase(gs.MIRKA_GOLD_GROUP_ID);
  const matrix = gs.buildShowcaseMatrix(sorted, cfg.gritStages);
  assert.deepEqual([...matrix.sizes], ['5', '6']);
  assert.equal(matrix.rows.length, 11);
  assert.deepEqual(
    [...matrix.rows].map((r) => r.grit),
    [80, 100, 120, 150, 180, 220, 240, 280, 320, 400, 500],
  );
  assert.ok(matrix.rows[0].bySize['5'] && matrix.rows[0].bySize['6']);
});

test('static infographic asset and group page SEO/fallback hooks remain intact', () => {
  const imgUrl = new URL('../apps/storefront/public/showcase/mirka-gold-infographic.jpg', import.meta.url);
  assert.ok(existsSync(imgUrl), 'mirka-gold-infographic.jpg must exist');
  const sizeBytes = statSync(imgUrl).size;
  assert.ok(sizeBytes > 10_000 && sizeBytes < 300_000, `Expected compact JPEG infographic, got ${sizeBytes} bytes`);

  const groupPageSrc = read('apps/storefront/app/g/[id]/page.tsx');
  assert.ok(groupPageSrc.includes('getGroupShowcase(group.id)'));
  assert.ok(groupPageSrc.includes('productGroupLd('));
  assert.ok(groupPageSrc.includes('itemListLd('));
  assert.ok(groupPageSrc.includes('breadcrumbLd('));
  assert.ok(groupPageSrc.includes('faqLd('));
  assert.ok(groupPageSrc.includes('openGraph:'));
  assert.ok(groupPageSrc.includes('<GroupShowcase'));
  assert.ok(groupPageSrc.includes('<ProductViews'));
  assert.ok(groupPageSrc.includes('<CollectionArticle'));

  const cartProviderSrc = read('apps/storefront/components/cart/CartProvider.tsx');
  assert.ok(cartProviderSrc.includes('note?: string'));
  assert.ok(cartProviderSrc.includes('mergeCartNote'));

  const cartDrawerSrc = read('apps/storefront/components/cart/CartDrawer.tsx');
  assert.ok(!cartDrawerSrc.includes('[ตัวเลือกเพิ่มเติม]'));
  assert.ok(cartDrawerSrc.includes('i.note?.trim() ? { note: i.note.trim() }'));

  const edgeQuoteSrc = read('supabase/functions/storefront-quote/index.ts');
  assert.ok(edgeQuoteSrc.includes('parseItemNotes'));
  assert.ok(edgeQuoteSrc.includes('${String(p.name_th ?? "")} (${noteText})'));
});
