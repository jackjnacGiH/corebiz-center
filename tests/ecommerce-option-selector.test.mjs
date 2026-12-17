import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

function loadTsModule(relPath, deps = {}) {
  const exports = {};
  const code = ts.transpileModule(read(relPath), {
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
    Boolean,
    require: (key) => {
      if (key in deps) return deps[key];
      throw new Error(`Unexpected runtime import: ${key}`);
    },
  });
  return exports;
}

const toPlain = (val) => JSON.parse(JSON.stringify(val));

function loadSelectorLib() {
  const storefrontOptions = loadTsModule('frontend/src/lib/storefrontOptions.ts');
  return loadTsModule('frontend/src/lib/ecommerceCatalogSelector.ts', {
    './storefrontOptions': storefrontOptions,
  });
}

test('resolveEcommerceOptionPicker handles auto Velcro discs >= 4", mini discs, PSA, custom, and hidden', () => {
  const { resolveEcommerceOptionPicker } = loadSelectorLib();

  // Auto mode: MIRKA GOLD 5" / 6" -> 5 standard hole patterns
  const mirka = resolveEcommerceOptionPicker(
    { name_th: 'กระดาษทรายกลมสักหลาด MIRKA GOLD 6" #180', brand: 'MIRKA', spec: {} },
    'กระดาษทรายกลมสักหลาด MIRKA GOLD [5",6"] #80-#500',
  );
  assert.ok(mirka);
  assert.deepEqual(
    toPlain(mirka.options.map((o) => o.label)),
    ['ไม่มีรู', '5 รู', '6 รู', '8 รู', 'Multi-hole'],
  );

  // Auto mode: DEERFOS SA331 5" -> enabled
  const sa331_5 = resolveEcommerceOptionPicker({
    name_th: 'กระดาษทรายกลมหลังสักหลาด DEERFOS SA331 5" #120',
    brand: 'DEERFOS',
    spec: {},
  });
  assert.ok(sa331_5);
  assert.equal(sa331_5.options.length, 5);

  // Auto mode: DEERFOS SA331 2" / 3" -> hidden (< 4")
  assert.equal(
    resolveEcommerceOptionPicker({
      name_th: 'กระดาษทรายกลมหลังสักหลาด DEERFOS SA331 2" #120',
      brand: 'DEERFOS',
      spec: {},
    }),
    null,
  );
  assert.equal(
    resolveEcommerceOptionPicker({
      name_th: 'กระดาษทรายกลมหลังสักหลาด DEERFOS SA331 3" #320',
      brand: 'DEERFOS',
      spec: {},
    }),
    null,
  );

  // Auto mode: PSA backing & non-disc belt -> hidden
  assert.equal(
    resolveEcommerceOptionPicker({
      name_th: 'กระดาษทรายกลมหลังกาว PSA MT CC41P 10" #240',
      brand: 'MT',
      spec: {},
    }),
    null,
  );
  assert.equal(
    resolveEcommerceOptionPicker({
      name_th: 'สายพานกระดาษทราย KLINGSPOR CS310X 4"x24" #80',
      brand: 'KLINGSPOR',
      spec: {},
    }),
    null,
  );

  // Custom subset + custom label + extra custom choice
  const custom = resolveEcommerceOptionPicker({
    name_th: 'กระดาษทรายกลมสักหลาด DEERFOS SA331 5" #240',
    brand: 'DEERFOS',
    spec: {
      storefront_options: {
        enabled: true,
        label: 'เลือกแบบเจาะรูพิเศษ',
        hole_patterns: ['none', '5'],
        custom_choices: ['7 รูพิเศษ'],
      },
    },
  });
  assert.ok(custom);
  assert.equal(custom.label, 'เลือกแบบเจาะรูพิเศษ');
  assert.deepEqual(
    toPlain(custom.options.map((o) => o.label)),
    ['ไม่มีรู', '5 รู', '7 รูพิเศษ'],
  );

  // Explicit hidden override
  assert.equal(
    resolveEcommerceOptionPicker({
      name_th: 'กระดาษทรายกลมสักหลาด MIRKA GOLD 6" #180',
      brand: 'MIRKA',
      spec: { storefront_options: { enabled: false } },
    }),
    null,
  );
});

test('parseEcommerceGroupVariants sorts sizes and numeric grits cleanly with zero collisions', () => {
  const { parseEcommerceGroupVariants } = loadSelectorLib();

  // 1. MIRKA GOLD 5" & 6" numeric grit sort (#80 before #100 before #500)
  const mirkaMembers = [
    { id: 'm1', sku: 'S1', name_th: 'กระดาษทรายกลมสักหลาด MIRKA GOLD 6" #500', price: 18, total_quantity: 0 },
    { id: 'm2', sku: 'S2', name_th: 'กระดาษทรายกลมสักหลาด MIRKA GOLD 5" #100', price: 15, total_quantity: 50 },
    { id: 'm3', sku: 'S3', name_th: 'กระดาษทรายกลมสักหลาด MIRKA GOLD 6" #80', price: 18, total_quantity: 120 },
    { id: 'm4', sku: 'S4', name_th: 'กระดาษทรายกลมสักหลาด MIRKA GOLD 5" #80', price: 15, total_quantity: 20 },
  ];
  const mirkaModel = parseEcommerceGroupVariants(
    mirkaMembers,
    'กระดาษทรายกลมสักหลาด MIRKA GOLD [5",6"] #80-#500',
  );
  assert.deepEqual(toPlain(mirkaModel.sizes.map((s) => s.size)), ['5', '6']);
  assert.deepEqual(toPlain(mirkaModel.variantsBySize['5'].map((v) => v.rowLabel)), ['#80', '#100']);
  assert.deepEqual(toPlain(mirkaModel.variantsBySize['6'].map((v) => v.rowLabel)), ['#80', '#500']);
  assert.equal(mirkaModel.variants.length, 4);

  // 2. SHARK wood scale including #0 (must not treat 0 as falsy!)
  const sharkMembers = [
    { id: 'sh2', sku: 'SH2', name_th: 'กระดาษทรายตราฉลาม #2', price: 12, total_quantity: 10 },
    { id: 'sh0', sku: 'SH0', name_th: 'กระดาษทรายตราฉลาม #0', price: 12, total_quantity: 10 },
    { id: 'sh5', sku: 'SH5', name_th: 'กระดาษทรายตราฉลาม #5', price: 12, total_quantity: 10 },
  ];
  const sharkModel = parseEcommerceGroupVariants(sharkMembers, 'กระดาษทรายขัดไม้ SHARK #0-#5');
  assert.deepEqual(toPlain(sharkModel.variants.map((v) => v.rowLabel)), ['#0', '#2', '#5']);
  assert.equal(sharkModel.variants[0].hasGrit, true);
  assert.equal(sharkModel.variants[0].grit, 0);

  // 3. Collision safety when two members share size & grit
  const dupMembers = [
    { id: 'd1', sku: 'SKU-A', name_th: 'แผ่นขัดใยสังเคราะห์ 4" #180 หลังแข็ง', price: 20, total_quantity: 5 },
    { id: 'd2', sku: 'SKU-B', name_th: 'แผ่นขัดใยสังเคราะห์ 4" #180 หลังอ่อน', price: 22, total_quantity: 5 },
  ];
  const dupModel = parseEcommerceGroupVariants(dupMembers, 'แผ่นขัดใยสังเคราะห์ 4"');
  assert.equal(dupModel.variants.length, 2);
  assert.notEqual(
    `${dupModel.variants[0].size}::${dupModel.variants[0].rowKey}`,
    `${dupModel.variants[1].size}::${dupModel.variants[1].rowKey}`,
  );
});

test('formatCartProductName and cartLineKey format MTO + option notes cleanly', () => {
  const { formatCartProductName, cartLineKey } = loadSelectorLib();

  assert.equal(
    formatCartProductName('กระดาษทรายกลมสักหลาด MIRKA GOLD 6" #180', {
      optionNote: '5 รู',
    }),
    'กระดาษทรายกลมสักหลาด MIRKA GOLD 6" #180 (5 รู)',
  );

  assert.equal(
    formatCartProductName('กระดาษทรายกลมสักหลาด MIRKA GOLD 6" #180', {
      madeToOrder: true,
      optionNote: '6 รู',
    }),
    '[สั่งผลิต] กระดาษทรายกลมสักหลาด MIRKA GOLD 6" #180 (6 รู)',
  );

  // Idempotent when already formatted
  assert.equal(
    formatCartProductName('[สั่งผลิต] กระดาษทรายกลมสักหลาด MIRKA GOLD 6" #180 (6 รู)', {
      madeToOrder: true,
      optionNote: '6 รู',
    }),
    '[สั่งผลิต] กระดาษทรายกลมสักหลาด MIRKA GOLD 6" #180 (6 รู)',
  );

  // Distinct line keys for same SKU with different hole options
  assert.notEqual(
    cartLineKey('prod-1', false, '5 รู'),
    cartLineKey('prod-1', false, 'Multi-hole'),
  );
  assert.notEqual(
    cartLineKey('prod-1', false, '5 รู'),
    cartLineKey('prod-1', true, '5 รู'),
  );
});
