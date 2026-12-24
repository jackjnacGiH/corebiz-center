import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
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

function loadGroupShowcase() {
  const families = loadTsModule('apps/storefront/lib/showcaseFamilies.ts');
  return loadTsModule('apps/storefront/lib/groupShowcase.ts', {
    './showcaseFamilies': families,
  });
}

function assertExistingCompactJpeg(infographicSrc) {
  assert.ok(infographicSrc.startsWith('/showcase/'), `Expected /showcase/ path, got ${infographicSrc}`);
  const imgUrl = new URL(`../apps/storefront/public${infographicSrc}`, import.meta.url);
  assert.ok(existsSync(imgUrl), `Infographic JPEG must exist on disk: ${infographicSrc}`);
  const sizeBytes = statSync(imgUrl).size;
  assert.ok(
    sizeBytes > 10_000 && sizeBytes < 250_000,
    `Expected compact JPEG (<250KB) for ${infographicSrc}, got ${sizeBytes} bytes`,
  );
}

test('backwards compatibility: getGroupShowcase(MIRKA_GOLD_GROUP_ID) and bare unknown string ID', () => {
  const gs = loadGroupShowcase();
  const mirka = gs.getGroupShowcase(gs.MIRKA_GOLD_GROUP_ID);
  assert.ok(mirka, 'MIRKA GOLD group showcase config must exist');
  assert.equal(mirka.familyId, 'mirka-gold-velcro');
  assert.equal(mirka.infographicSrc, '/showcase/mirka-gold-infographic.jpg');
  assert.equal(mirka.layers.length, 4);
  assert.equal(mirka.gritStages.length, 4);
  assert.equal(mirka.faqs.length, 3);
  assert.equal(mirka.quickSpecs.length, 4);
  assert.deepEqual(
    [...mirka.holeOptions].map((h) => h.label),
    ['ไม่มีรู', '5 รู', '6 รู', '8 รู', 'Multi-hole'],
  );

  // Bare unknown string ID without group metadata/products returns null
  assert.equal(gs.getGroupShowcase('other-group-id'), null);
});

test('all 15 product families + dynamic fallback resolve with compact JPEGs, accurate hole gating, and zero Mirka leaks', () => {
  const gs = loadGroupShowcase();

  const fixtures = [
    {
      expectedFamily: 'mirka-gold-velcro',
      expectHoles: true,
      allowMirka: true,
      group: { id: gs.MIRKA_GOLD_GROUP_ID, name: 'กระดาษทรายกลมสักหลาด MIRKA GOLD [5",6"] #80-#500', cover_image: null, description: null },
      products: [
        { id: '1', sku: '2020003698', name_th: 'กระดาษทรายกลมสักหลาด MIRKA GOLD 5" #80', name_en: 'MIRKA GOLD 5" #80', brand: 'Mirka', price: 16, min_order_qty: 100, unit: 'ชิ้น', description_th: 'Qty’ Box = 100 Pcs. CNT = 500 Pcs.' },
      ],
    },
    {
      expectedFamily: 'mirka-gold-psa',
      expectHoles: false,
      allowMirka: true,
      group: { id: '412d636f', name: 'กระดาษทรายกลมหลังกาว MIRKA GOLD 5" #80-#500', cover_image: null, description: null },
      products: [
        { id: '2', sku: '2020003034', name_th: 'กระดาษทรายกลมหลังกาว MIRKA GOLD 5" #100', name_en: 'MIRKA GOLD PSA 5" #100', brand: 'Mirka', price: 15, min_order_qty: 100, unit: 'ชิ้น', description_th: 'Qty’ Box = 100 Pcs. CNT = 500 Pcs.' },
      ],
    },
    {
      expectedFamily: 'deerfos-sa331',
      expectHoles: false, // 2" mini disc -> NO hole picker!
      allowMirka: false,
      group: { id: 'sa331-2', name: 'กระดาษทรายกลมสักหลาด SA331 2" #40 - #2000', cover_image: null, description: null },
      products: [
        { id: '3', sku: '2020000921', name_th: 'กระดาษทรายกลมสักหลาด SA331 2" #100', name_en: 'SA331 2" #100', brand: 'DEERFOS', price: 5, min_order_qty: 100, unit: 'ชิ้น', description_th: 'Qty’ Box = 100 Pcs. CNT = 500 Pcs.' },
      ],
    },
    {
      expectedFamily: 'deerfos-sa331',
      expectHoles: false, // 3" mini disc -> NO hole picker!
      allowMirka: false,
      group: { id: 'sa331-3', name: 'กระดาษทรายกลมสักหลาด SA331 3" #40 - #2000', cover_image: null, description: null },
      products: [
        { id: '4', sku: '2020000940', name_th: 'กระดาษทรายกลมสักหลาด SA331 3" #100', name_en: 'SA331 3" #100', brand: 'DEERFOS', price: 7, min_order_qty: 100, unit: 'ชิ้น', description_th: 'Qty’ Box = 100 Pcs. CNT = 500 Pcs.' },
      ],
    },
    {
      expectedFamily: 'deerfos-sa331',
      expectHoles: true, // 5" Velcro >= 4" -> 5 hole options!
      allowMirka: false,
      group: { id: 'sa331-5', name: 'กระดาษทรายกลมสักหลาด SA331 5" #40-#2000', cover_image: null, description: null },
      products: [
        { id: '5', sku: '2020000978', name_th: 'กระดาษทรายกลมสักหลาด SA331 5" #100', name_en: 'SA331 5" #100', brand: 'DEERFOS', price: 15, min_order_qty: 100, unit: 'ชิ้น', description_th: 'Qty’ Box = 100 Pcs. CNT = 500 Pcs.' },
      ],
    },
    {
      expectedFamily: 'klingspor-ps33',
      expectHoles: true,
      allowMirka: false,
      group: { id: 'ps33', name: 'กระดาษทรายกลมสักหลาด PS33 5" #40 - #600', cover_image: null, description: null },
      products: [
        { id: '6', sku: '2020006679', name_th: 'กระดาษทรายกลมสักหลาด PS33 5" #100', name_en: 'PS33 5" #100', brand: 'Klingspor', price: 12, min_order_qty: 100, unit: 'ชิ้น', description_th: 'Qty’ Box = 100 Pcs. CNT = 500 Pcs.' },
      ],
    },
    {
      expectedFamily: 'klingspor-ps36',
      expectHoles: true, // Velcro PS36 -> holes enabled
      allowMirka: false,
      group: { id: 'ps36-velcro', name: 'กระดาษทรายกลมสักหลาด PS36 5" #40-#220', cover_image: null, description: null },
      products: [
        { id: '7', sku: '2020002809', name_th: 'กระดาษทรายกลมสักหลาด PS36 5" #100', name_en: 'PS36 5" #100', brand: 'Klingspor', price: 13, min_order_qty: 100, unit: 'ชิ้น', description_th: 'Qty’ Box = 100 Pcs. CNT = 500 Pcs.' },
      ],
    },
    {
      expectedFamily: 'klingspor-ps36',
      expectHoles: false, // PSA PS36 -> NO holes!
      allowMirka: false,
      group: { id: 'ps36-psa', name: 'กระดาษทรายกลมหลังกาว PS36 5" #60-220', cover_image: null, description: null },
      products: [
        { id: '8', sku: '2020003336', name_th: 'กระดาษทรายกลมหลังกาว PS36 5" #100', name_en: 'PS36 PSA 5" #100', brand: 'Klingspor', price: 12, min_order_qty: 100, unit: 'ชิ้น', description_th: 'Qty’ Box = 100 Pcs. CNT = 500 Pcs.' },
      ],
    },
    {
      expectedFamily: 'pke51-velcro',
      expectHoles: true,
      allowMirka: false,
      group: { id: 'pke51', name: 'กระดาษทรายกลมสักหลาด PKE51 [4",5"] #80-#320', cover_image: null, description: null },
      products: [
        { id: '9', sku: '2020003786', name_th: 'กระดาษทรายกลมสักหลาด PKE51 4" #100', name_en: 'PKE51 4" #100', brand: 'jnac', price: 6, min_order_qty: 100, unit: 'ชิ้น', description_th: 'Qty’ Box = 100 Pcs. CNT = 500 Pcs.' },
      ],
    },
    {
      expectedFamily: 'flap-disc-4in',
      expectHoles: false,
      allowMirka: false,
      group: { id: 'flap-xa945', name: 'จานทรายหลังแข็ง XA945 4" #40-#400', cover_image: null, description: null },
      products: [
        { id: '10', sku: '2020003661', name_th: 'จานทรายหลังแข็ง XA945 4" 72P #100', name_en: 'XA945 4" #100', brand: 'jnac', price: 32, min_order_qty: 10, unit: 'ชิ้น', description_th: 'Qty’ Box = 10 Pcs. CNT = 100 Pcs.' },
      ],
    },
    {
      expectedFamily: 'mounted-flap-wheel',
      expectHoles: false,
      allowMirka: false,
      group: { id: 'mfw-3', name: 'ล้อทรายมีแกน 3 mm. #80-#600', cover_image: null, description: null },
      products: [
        { id: '11', sku: '2020004209', name_th: 'ล้อทรายมีแกน 3 mm. Size : 10x9x3mm #120', name_en: 'Mounted Flap Wheel 10x9x3mm #120', brand: 'jnac', price: 180, min_order_qty: 1, unit: 'แพ็ค', description_th: '(1แพ็ค มี10 ชิ้น)' },
      ],
    },
    {
      expectedFamily: 'interleaved-flap-wheel',
      expectHoles: false,
      allowMirka: false,
      group: { id: 'ifw-6', name: 'ล้อทรายผสมสก๊อตไบร์ทแกน 6 mm. สีแดง 40x25x6mm.', cover_image: null, description: null },
      products: [
        { id: '12', sku: '2020002117', name_th: 'ล้อทรายผสมสก๊อตไบร์ทแกน 6 mm. สีแดง 40x25x6mm. #100', name_en: 'Interleaved 40x25x6mm #100', brand: 'jnac', price: 45, min_order_qty: 10, unit: 'ชิ้น', description_th: '' },
      ],
    },
    {
      expectedFamily: 'unmounted-flap-wheel',
      expectHoles: false,
      allowMirka: false,
      group: { id: 'ufw-4', name: 'ล้อผ้าทรายตั้ง ล้อทรายตั้ง ขนาด 4"x1" #40 - #400', cover_image: null, description: null },
      products: [
        { id: '13', sku: '2020001352', name_th: 'ล้อผ้าทรายตั้ง ล้อทรายตั้ง ขนาด 4"x1" #100', name_en: 'Flap Wheel 4x1 #100', brand: 'jnac', price: 95, min_order_qty: 1, unit: 'ชิ้น', description_th: '' },
      ],
    },
    {
      expectedFamily: 'nonwoven-wheel',
      expectHoles: false,
      allowMirka: false,
      group: { id: 'nw-grey', name: 'จานขัดใยสังเคราะห์ สก๊อตไบร์ท สีเทา 4" 5P 7P 9P 12P', cover_image: null, description: null },
      products: [
        { id: '14a', sku: '2020002437', name_th: 'จานขัดใยสังเคราะห์ สก๊อตไบร์ท สีเทา 5P #180', name_en: 'Non-woven 5P #180', brand: 'jnac', price: 45, min_order_qty: 1, unit: 'ชิ้น', description_th: 'Qty’ Box = 10 Pcs.' },
        { id: '14b', sku: '2020002439', name_th: 'จานขัดใยสังเคราะห์ สก๊อตไบร์ท สีเทา 7P #180', name_en: 'Non-woven 7P #180', brand: 'jnac', price: 50, min_order_qty: 1, unit: 'ชิ้น', description_th: 'Qty’ Box = 10 Pcs.' },
        { id: '14c', sku: '2020002440', name_th: 'จานขัดใยสังเคราะห์ สก๊อตไบร์ท สีเทา 9P #180', name_en: 'Non-woven 9P #180', brand: 'jnac', price: 55, min_order_qty: 1, unit: 'ชิ้น', description_th: 'Qty’ Box = 10 Pcs.' },
        { id: '14d', sku: '2020002436', name_th: 'จานขัดใยสังเคราะห์ สก๊อตไบร์ท สีเทา 12P #180', name_en: 'Non-woven 12P #180', brand: 'jnac', price: 60, min_order_qty: 1, unit: 'ชิ้น', description_th: 'Qty’ Box = 10 Pcs.' },
      ],
    },
    {
      expectedFamily: 'cloth-roll-jb5',
      expectHoles: false,
      allowMirka: false,
      group: { id: 'jb5', name: 'ผ้าทรายม้วนนิ่ม JB-5 [2",3"]', cover_image: null, description: null },
      products: [
        { id: '15', sku: '2020004279', name_th: 'ผ้าทรายม้วนนิ่ม JB-5 2"x50Y. #100', name_en: 'JB-5 2"x50Y #100', brand: 'jnac', price: 420, min_order_qty: 1, unit: 'ม้วน', description_th: '' },
      ],
    },
    {
      expectedFamily: 'paco-sanding-belt',
      expectHoles: false,
      allowMirka: false,
      group: { id: 'paco-y966', name: 'ผ้าทรายสายพาน PACO รุ่น Y966 10x330mm. #60 - #120', cover_image: null, description: null },
      products: [
        { id: '16', sku: '2020000907', name_th: 'ผ้าทรายสายพาน PACO รุ่น Y966 10x330mm. #100', name_en: 'PACO Y966 10x330mm #100', brand: 'PACO', price: 22, min_order_qty: 10, unit: 'ชิ้น', description_th: "Qty' 10 Pcs./Pack" },
      ],
    },
    {
      expectedFamily: 'sandpaper-sheet',
      expectHoles: false,
      allowMirka: false,
      group: { id: 'shark', name: 'กระดาษทรายขัดไม้ตราฉลาม SHARK 9"x11" #0 - #5', cover_image: null, description: null },
      products: [
        { id: '17a', sku: '2020003440', name_th: 'กระดาษทรายขัดไม้ตราฉลาม SHARK 9"x11" #0', name_en: 'SHARK #0', brand: 'TOA - SHARK', price: 9, min_order_qty: 100, unit: 'ชิ้น', description_th: '' },
        { id: '17b', sku: '2020003445', name_th: 'กระดาษทรายขัดไม้ตราฉลาม SHARK 9"x11" #5', name_en: 'SHARK #5', brand: 'TOA - SHARK', price: 11, min_order_qty: 100, unit: 'ชิ้น', description_th: '' },
      ],
    },
    {
      expectedFamily: 'mt-cc41p-psa',
      expectHoles: false,
      allowMirka: false,
      group: { id: 'cc41p', name: 'กระดาษทรายกลมหลังกาว CC41P 10" #100-#2000', cover_image: null, description: null },
      products: [
        { id: '18', sku: '2020006110', name_th: 'กระดาษทรายกลมหลังกาว CC41P 10" #100', name_en: 'CC41P 10" #100', brand: 'MT', price: 35, min_order_qty: 100, unit: 'ชิ้น', description_th: 'Qty’ Box = 100 Pcs. CNT = 500 Pcs.' },
      ],
    },
    {
      expectedFamily: 'pva-spongy-disc',
      expectHoles: false,
      allowMirka: false,
      group: { id: 'pva', name: 'ใบขัดกระจก PVA SPONGY DISC 4นิ้ว #220 #400 #600', cover_image: null, description: null },
      products: [
        { id: '19', sku: '2020000915', name_th: 'ใบขัดกระจก PVA SPONGY DISC 4นิ้ว #220', name_en: 'PVA 4" #220', brand: 'jnac', price: 75, min_order_qty: 1, unit: 'ชิ้น', description_th: 'Qty’ Box = 10 Pcs. CNT = 100 Pcs.' },
      ],
    },
    {
      expectedFamily: 'strip-wool-specialty',
      expectHoles: false,
      allowMirka: false,
      group: { id: 'strip-ug', name: 'จานขัดสาหร่าย ลอกสนิม สีม่วง 4นิ้ว', cover_image: null, description: null },
      products: [
        { id: '20', sku: '2020003287', name_th: 'จานขัดสาหร่าย ลอกสนิม สีม่วง 4นิ้ว', name_en: 'Strip Disc Purple 4"', brand: 'jnac', price: 65, min_order_qty: 1, unit: 'ชิ้น', description_th: '' },
      ],
    },
    {
      expectedFamily: 'universal-abrasive',
      expectHoles: false,
      allowMirka: false,
      group: { id: 'future-77', name: 'หินเจียรเพชรสำหรับโรงงาน รุ่นอนาคต 77', cover_image: null, description: null },
      products: [
        { id: '21', sku: '9999999999', name_th: 'หินเจียรเพชร 6" #180', name_en: 'Diamond Wheel 6" #180', brand: 'JNAC', price: 890, min_order_qty: 1, unit: 'ชิ้น', description_th: '' },
      ],
    },
  ];

  for (const fx of fixtures) {
    const cfg = gs.getGroupShowcase(fx.group, fx.products);
    assert.ok(cfg, `Config missing for ${fx.group.name}`);
    assert.equal(cfg.familyId, fx.expectedFamily, `Wrong family for ${fx.group.name}`);
    assertExistingCompactJpeg(cfg.infographicSrc);
    assert.equal(cfg.layers.length, 4, `Expected 4 layers for ${fx.group.name}`);
    assert.equal(cfg.quickSpecs.length, 4, `Expected 4 quickSpecs for ${fx.group.name}`);
    assert.equal(Boolean(cfg.holeOptions?.length), fx.expectHoles, `Hole option mismatch for ${fx.group.name}`);

    if (!fx.allowMirka) {
      assert.ok(
        !/mirka/i.test(JSON.stringify(cfg)),
        `Mirka string leaked into non-Mirka family ${fx.expectedFamily} (${fx.group.name})`,
      );
    }

    // Individual product resolver parity
    const prodCfg = gs.getProductShowcase({ ...fx.products[0], group_id: fx.group.id, group_name: fx.group.name });
    assert.equal(prodCfg.familyId, fx.expectedFamily);
    assert.equal(Boolean(prodCfg.holeOptions?.length), fx.expectHoles);
  }
});

test('variant sorting & matrix: #0 grit, density-only 5P..12P, MIRKA #80..#500, and collision-proof disambiguation', () => {
  const gs = loadGroupShowcase();

  // 1) MIRKA GOLD 5" & 6" numeric ordering
  const grits = [100, 120, 150, 180, 220, 240, 280, 320, 400, 500, 80];
  const mirkaProds = [
    ...grits.map((g, i) => ({ id: `6-${g}`, sku: `2020006${600 + i}`, name_th: `กระดาษทรายกลมสักหลาด MIRKA GOLD 6" #${g}`, name_en: `MIRKA GOLD 6" #${g}`, price: 18 })),
    ...grits.map((g, i) => ({ id: `5-${g}`, sku: `2020003${600 + i}`, name_th: `กระดาษทรายกลมสักหลาด MIRKA GOLD 5" #${g}`, name_en: `MIRKA GOLD 5" #${g}`, price: 16 })),
  ];
  const sortedMirka = gs.sortShowcaseVariants(mirkaProds);
  assert.equal(sortedMirka.length, 22);
  assert.equal(sortedMirka[0].size, '5');
  assert.equal(sortedMirka[0].grit, 80);
  assert.equal(sortedMirka[11].size, '6');
  assert.equal(sortedMirka[11].grit, 80);
  const mirkaCfg = gs.getGroupShowcase(gs.MIRKA_GOLD_GROUP_ID);
  const mirkaMatrix = gs.buildShowcaseMatrix(sortedMirka, mirkaCfg.gritStages);
  assert.deepEqual([...mirkaMatrix.sizes], ['5', '6']);
  assert.deepEqual([...mirkaMatrix.rows].map((r) => r.grit), [80, 100, 120, 150, 180, 220, 240, 280, 320, 400, 500]);

  // 2) SHARK #0 must NOT be treated as falsy!
  const sharkProds = [5, 0, 3, 1, 4, 2].map((g) => ({
    id: `shark-${g}`,
    sku: `202000344${g}`,
    name_th: `กระดาษทรายขัดไม้ตราฉลาม SHARK 9"x11" #${g}`,
    name_en: `SHARK #${g}`,
    price: 10,
  }));
  const sortedShark = gs.sortShowcaseVariants(sharkProds);
  assert.deepEqual([...sortedShark].map((v) => v.grit), [0, 1, 2, 3, 4, 5]);
  assert.equal(sortedShark[0].rowLabel, '#0');
  assert.equal(sortedShark[0].rowSubLabel, '≈ #240');

  // 3) Density-only group (all #180 -> 5P, 7P, 9P, 12P sorted numerically!)
  const densityProds = ['12P', '5P', '9P', '7P'].map((d, i) => ({
    id: `nw-${d}`,
    sku: `202000243${i}`,
    name_th: `จานขัดใยสังเคราะห์ สก๊อตไบร์ท สีเทา ${d} #180`,
    name_en: `Non-woven ${d} #180`,
    group_name: 'จานขัดใยสังเคราะห์ สก๊อตไบร์ท สีเทา 4" 5P 7P 9P 12P',
    price: 50,
  }));
  const sortedDensity = gs.sortShowcaseVariants(densityProds);
  assert.deepEqual([...sortedDensity].map((v) => v.rowLabel), ['5P', '7P', '9P', '12P']);
  assert.equal(sortedDensity[0].size, '4');

  // 4) Colliding (size, grit) auto-disambiguation (ผสมผ้าทราย vs ล้วน)
  const collidingProds = [
    { id: 'c1', sku: '2020004136', name_th: 'ล้อขัดใยสังเคราะห์ สก๊อตไบร์ทผสมผ้าทราย. สีเขียว 6"x1" #180', name_en: '', price: 200 },
    { id: 'c2', sku: '2020004162', name_th: 'ล้อขัดใยสังเคราะห์ สก๊อตไบร์ทล้วน. สีเขียว 6"x1" #180', name_en: '', price: 180 },
    { id: 'c3', sku: '2020004137', name_th: 'ล้อขัดใยสังเคราะห์ สก๊อตไบร์ทผสมผ้าทราย. สีแดง 6"x1" #320', name_en: '', price: 200 },
    { id: 'c4', sku: '2020004163', name_th: 'ล้อขัดใยสังเคราะห์ สก๊อตไบร์ทล้วน. สีแดง 6"x1" #320', name_en: '', price: 180 },
  ];
  const sortedCol = gs.sortShowcaseVariants(collidingProds);
  const colMatrix = gs.buildShowcaseMatrix(sortedCol, mirkaCfg.gritStages);
  const placed = colMatrix.rows.reduce((sum, r) => sum + Object.values(r.bySize).filter(Boolean).length, 0);
  assert.equal(sortedCol.length, 4);
  assert.equal(placed, 4);
});

test('full live catalog snapshot audit (76 groups + 25 ungrouped SKUs) when snapshot is available locally', () => {
  const snapshotPath = 'C:/Users/USER/.gemini/antigravity/brain/e8f82211-80fd-433b-99b5-8062fc5c777b/scratch/all-groups-snapshot.json';
  if (!existsSync(snapshotPath)) {
    // Graceful skip in CI where local scratch directory does not exist
    return;
  }

  const gs = loadGroupShowcase();
  const snap = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  assert.equal(snap.groups.length, 76, 'Expected 76 live groups in snapshot');
  assert.equal(snap.ungrouped.length, 25, 'Expected 25 ungrouped SKUs in snapshot');

  let totalPlaced = 0;
  let totalGroupedSkus = 0;

  for (const g of snap.groups) {
    const prods = g.products.map((p) => ({
      ...p,
      description_th: p.desc_head || '',
      group_id: g.id,
      group_name: g.name,
      in_stock: true,
      stock_qty: 10,
    }));
    totalGroupedSkus += prods.length;

    const cfg = gs.getGroupShowcase(
      { id: g.id, name: g.name, cover_image: null, description: null },
      prods,
    );
    assert.ok(cfg, `Missing config for group ${g.name}`);
    assert.notEqual(cfg.familyId, 'universal-abrasive', `Live group should match an authentic family, not fallback: ${g.name}`);
    assertExistingCompactJpeg(cfg.infographicSrc);

    const variants = gs.sortShowcaseVariants(prods);
    const matrix = gs.buildShowcaseMatrix(variants, cfg.gritStages);
    const placed = matrix.rows.reduce((sum, r) => sum + Object.values(r.bySize).filter(Boolean).length, 0);
    totalPlaced += placed;

    assert.equal(variants.length, prods.length, `Variant count mismatch in ${g.name}`);
    assert.equal(placed, prods.length, `SKU collision detected in ${g.name}: placed ${placed} of ${prods.length}`);

    const isMirkaFamily =
      cfg.familyId === 'mirka-gold-velcro' ||
      cfg.familyId === 'mirka-gold-psa' ||
      /mirka|mirlon/i.test(`${g.name} ${(g.brands || []).join(' ')}`);
    if (!isMirkaFamily) {
      assert.ok(!/mirka/i.test(JSON.stringify(cfg)), `Mirka text leaked into group ${g.name}`);
    }

    const expectHoles =
      /กระดาษทรายกลมสักหลาด/.test(g.name) &&
      !/หลังกาว|\bpsa\b/i.test(g.name) &&
      !/\b[23]"/.test(g.name);
    assert.equal(
      Boolean(cfg.holeOptions?.length),
      expectHoles,
      `Hole options mismatch for group ${g.name}: expected ${expectHoles}`,
    );
  }

  assert.equal(totalPlaced, totalGroupedSkus);

  for (const p of snap.ungrouped) {
    const prod = {
      ...p,
      description_th: p.desc_head || '',
      group_id: null,
      group_name: null,
      in_stock: true,
      stock_qty: 10,
    };
    const cfg = gs.getProductShowcase(prod);
    assert.ok(cfg, `Missing config for ungrouped SKU ${p.sku}`);
    assertExistingCompactJpeg(cfg.infographicSrc);
    assert.equal(Boolean(cfg.holeOptions?.length), false, `Ungrouped SKU should not have hole picker: ${p.sku}`);
    const isMirlon = /mirlon|mirka/i.test(`${p.brand} ${p.name_th}`);
    if (!isMirlon) {
      assert.ok(!/mirka/i.test(JSON.stringify(cfg)), `Mirka text leaked into ungrouped SKU ${p.sku}`);
    }
  }
});

test('UI components have zero hardcoded Mirka strings and all SEO/cart/CoreBiz Center hooks remain intact', () => {
  const groupShowcaseComp = read('apps/storefront/components/GroupShowcase.tsx');
  assert.ok(!/mirka/i.test(groupShowcaseComp), 'GroupShowcase.tsx must not contain hardcoded Mirka strings');
  assert.ok(!groupShowcaseComp.includes('Aluminium Oxide'), 'GroupShowcase.tsx must not hardcode Aluminium Oxide');
  assert.ok(!groupShowcaseComp.includes('Semi-open Stearate'), 'GroupShowcase.tsx must not hardcode Semi-open Stearate');
  assert.ok(!groupShowcaseComp.includes('#80 → #500'), 'GroupShowcase.tsx must not hardcode #80 → #500');
  assert.ok(!/<h1\b/i.test(groupShowcaseComp), 'GroupShowcase.tsx must not emit a duplicate <h1>');

  const productShowcaseComp = read('apps/storefront/components/ProductShowcaseDetails.tsx');
  assert.ok(!/mirka/i.test(productShowcaseComp), 'ProductShowcaseDetails.tsx must not contain hardcoded Mirka strings');
  assert.ok(productShowcaseComp.includes('note={chosenHole?.label}'), 'ProductShowcaseDetails must pass hole note to AddToCartButton');

  const groupPageSrc = read('apps/storefront/app/g/[id]/page.tsx');
  assert.ok(groupPageSrc.includes('getGroupShowcase(group, products)'));
  assert.ok(groupPageSrc.includes('productGroupLd('));
  assert.ok(groupPageSrc.includes('itemListLd('));
  assert.ok(groupPageSrc.includes('breadcrumbLd('));
  assert.ok(groupPageSrc.includes('faqLd('));
  assert.ok(groupPageSrc.includes('<GroupShowcase'));
  assert.ok(groupPageSrc.includes('<ProductViews'));
  assert.ok(groupPageSrc.includes('<CollectionArticle'));

  const productPageSrc = read('apps/storefront/app/p/[sku]/page.tsx');
  assert.ok(productPageSrc.includes('getProductShowcase(p)'));
  assert.ok(productPageSrc.includes('<ProductShowcaseDetails'));
  assert.ok(productPageSrc.includes('showcase.infographicSrc'));
  assert.ok(productPageSrc.includes('productLd('));
  assert.ok(productPageSrc.includes('faqLd('));
  assert.ok(productPageSrc.includes('breadcrumbLd('));

  const addBtnSrc = read('apps/storefront/components/cart/AddToCartButton.tsx');
  assert.ok(addBtnSrc.includes('note?: string'));

  const cartProviderSrc = read('apps/storefront/components/cart/CartProvider.tsx');
  assert.ok(cartProviderSrc.includes('note?: string'));
  assert.ok(cartProviderSrc.includes('mergeCartNote'));

  const cartDrawerSrc = read('apps/storefront/components/cart/CartDrawer.tsx');
  assert.ok(!cartDrawerSrc.includes('[ตัวเลือกเพิ่มเติม]'));
  assert.ok(cartDrawerSrc.includes('i.note?.trim() ? { note: i.note.trim() }'));

  const edgeQuoteSrc = read('supabase/functions/storefront-quote/index.ts');
  assert.ok(edgeQuoteSrc.includes('parseItemNotes'));
  assert.ok(edgeQuoteSrc.includes('${String(p.name_th ?? "")} (${noteText})'));

  const ecomSrc = read('frontend/src/pages/Ecommerce.tsx');
  assert.ok(ecomSrc.includes('https://www.jnac.online/g/'));
  assert.ok(ecomSrc.includes('ดูหน้าเว็บ ↗'));

  const invSrc = read('frontend/src/pages/Inventory.tsx');
  assert.ok(invSrc.includes('https://www.jnac.online/g/'));
  assert.ok(invSrc.includes('ดูหน้าเว็บ ↗'));
  assert.ok(invSrc.includes('mergeStorefrontOptionsIntoSpec'));

  assert.ok(groupShowcaseComp.includes('รายละเอียดสินค้าจากคลัง (SKU ปัจจุบัน)'));
  assert.ok(groupShowcaseComp.includes('extractProductBullets'));
  assert.ok(groupShowcaseComp.includes('resolveProductOptionPicker'));
  assert.ok(groupShowcaseComp.includes('pattern === "custom"'));
  assert.ok(productShowcaseComp.includes('resolveProductOptionPicker'));
});

test('resolveProductOptionPicker & extractProductBullets handle custom subsets, overrides, disabled mode, and live SKU bullets', () => {
  const gs = loadGroupShowcase();
  const defaultHoles = gs.VELCRO_HOLE_OPTIONS;

  // 1) enabled: false hides Step 3 completely even on Velcro disc families
  const hidden = gs.resolveProductOptionPicker(
    { spec: { storefront_options: { enabled: false } } },
    defaultHoles,
  );
  assert.equal(hidden, null);

  // 2) subset ["5", "none", "5"] -> canonical order ["ไม่มีรู", "5 รู"] without duplicates
  const subset = gs.resolveProductOptionPicker(
    { spec: { storefront_options: { enabled: true, hole_patterns: ['5', 'none', '5'] } } },
    defaultHoles,
  );
  assert.ok(subset);
  assert.equal(subset.label, 'เลือกรูปแบบรูดูดฝุ่น');
  assert.deepEqual([...subset.options].map((o) => o.label), ['ไม่มีรู', '5 รู']);
  assert.deepEqual([...subset.options].map((o) => o.pattern), ['none', '5']);

  // 3) custom choices on a non-disc product (no family default) + custom heading
  const customOnly = gs.resolveProductOptionPicker(
    {
      spec: {
        storefront_options: {
          enabled: true,
          label: 'เลือกขนาดรูกลาง',
          custom_choices: ['  รูกลาง 16mm ', 'รูกลาง 22mm', 'รูกลาง 16mm', '   '],
        },
      },
    },
    undefined,
  );
  assert.ok(customOnly);
  assert.equal(customOnly.label, 'เลือกขนาดรูกลาง');
  assert.deepEqual([...customOnly.options].map((o) => o.label), ['รูกลาง 16mm', 'รูกลาง 22mm']);
  assert.deepEqual([...customOnly.options].map((o) => o.pattern), ['custom', 'custom']);
  assert.equal(customOnly.options[0].id, 'custom-0');
  assert.equal(customOnly.options[1].id, 'custom-1');

  // 4) combined standard hole patterns + custom choices
  const combined = gs.resolveProductOptionPicker(
    {
      spec: {
        storefront_options: {
          enabled: true,
          hole_patterns: ['multi', '6'],
          custom_choices: ['9 รู', '15 รู', '6 รู'],
        },
      },
    },
    defaultHoles,
  );
  assert.ok(combined);
  assert.deepEqual([...combined.options].map((o) => o.label), ['6 รู', 'Multi-hole', '9 รู', '15 รู']);

  // 5) fallback to family default when storefront_options is absent
  const fallback = gs.resolveProductOptionPicker({ spec: { size: '5"' } }, defaultHoles);
  assert.ok(fallback);
  assert.equal(fallback.label, 'เลือกรูปแบบรูดูดฝุ่น');
  assert.equal(fallback.options.length, 5);
  assert.equal(gs.resolveProductOptionPicker({ spec: null }, undefined), null);

  // 6) enabled: true with empty options returns null
  const emptyCustom = gs.resolveProductOptionPicker(
    { spec: { storefront_options: { enabled: true, hole_patterns: [], custom_choices: ['  '] } } },
    defaultHoles,
  );
  assert.equal(emptyCustom, null);

  // 7) extractProductBullets mirrors descriptionBullets cleanly on client
  const bullets = gs.extractProductBullets(
    'กระดาษทรายกลม 5" #120\n- เม็ดทรายคมทน\n• Qty Box = 100 Pcs.\n\n',
    'กระดาษทรายกลม 5" #120',
  );
  assert.deepEqual([...bullets], ['เม็ดทรายคมทน', 'Qty Box = 100 Pcs.']);
  assert.deepEqual([...gs.extractProductBullets(null, 'X')], []);
});

test('CoreBiz Center mergeStorefrontOptionsIntoSpec strictly preserves spec.image_studio and other keys without mutation', () => {
  const sf = loadTsModule('frontend/src/lib/storefrontOptions.ts');

  const originalSpec = {
    image_studio: { status: 'done', hero_url: 'https://cdn.example/img.webp', version: 2 },
    grit: '120',
    custom_meta: { keep: true },
  };
  const snapshotBefore = JSON.stringify(originalSpec);

  // 1) Custom mode preserves image_studio & other keys, orders hole_patterns canonically, trims/dedups custom_choices
  const mergedCustom = sf.mergeStorefrontOptionsIntoSpec(originalSpec, {
    mode: 'custom',
    label: '  เลือกรูดูดฝุ่นเฉพาะรุ่น  ',
    hole_patterns: ['8', 'none', '8'],
    custom_choices: [' 9 รู ', '15 รู', '9 รู', ''],
  });
  assert.equal(JSON.stringify(originalSpec), snapshotBefore, 'Must never mutate existingSpec in place');
  assert.deepEqual(JSON.parse(JSON.stringify(mergedCustom.image_studio)), originalSpec.image_studio);
  assert.equal(mergedCustom.grit, '120');
  assert.deepEqual(JSON.parse(JSON.stringify(mergedCustom.custom_meta)), { keep: true });
  assert.deepEqual(JSON.parse(JSON.stringify(mergedCustom.storefront_options)), {
    enabled: true,
    label: 'เลือกรูดูดฝุ่นเฉพาะรุ่น',
    hole_patterns: ['none', '8'],
    custom_choices: ['9 รู', '15 รู'],
  });

  // Round-trip parse & summary
  const parsedCustom = sf.parseStorefrontOptionsFromSpec(mergedCustom);
  assert.equal(parsedCustom.mode, 'custom');
  assert.equal(parsedCustom.label, 'เลือกรูดูดฝุ่นเฉพาะรุ่น');
  assert.deepEqual([...parsedCustom.hole_patterns], ['none', '8']);
  assert.deepEqual([...parsedCustom.custom_choices], ['9 รู', '15 รู']);
  const sumCustom = sf.summarizeStorefrontOptions(mergedCustom);
  assert.equal(sumCustom.kind, 'custom');
  assert.equal(sumCustom.count, 4);
  assert.equal(sumCustom.badgeText, 'ตัวเลือกเว็บ: 4 แบบ');

  // 2) Hidden mode sets { enabled: false } while preserving image_studio
  const mergedHidden = sf.mergeStorefrontOptionsIntoSpec(mergedCustom, {
    mode: 'hidden',
    label: '',
    hole_patterns: [],
    custom_choices: [],
  });
  assert.deepEqual(JSON.parse(JSON.stringify(mergedHidden.image_studio)), originalSpec.image_studio);
  assert.deepEqual(JSON.parse(JSON.stringify(mergedHidden.storefront_options)), { enabled: false });
  assert.equal(sf.parseStorefrontOptionsFromSpec(mergedHidden).mode, 'hidden');
  assert.equal(sf.summarizeStorefrontOptions(mergedHidden).badgeText, 'ปิดตัวเลือกเว็บ');

  // 3) Auto mode removes storefront_options while keeping image_studio & other keys intact
  const mergedAuto = sf.mergeStorefrontOptionsIntoSpec(mergedHidden, {
    mode: 'auto',
    label: '',
    hole_patterns: [],
    custom_choices: [],
  });
  assert.deepEqual(JSON.parse(JSON.stringify(mergedAuto.image_studio)), originalSpec.image_studio);
  assert.equal(mergedAuto.grit, '120');
  assert.equal('storefront_options' in mergedAuto, false);
  assert.equal(sf.parseStorefrontOptionsFromSpec(mergedAuto).mode, 'auto');
  assert.equal(sf.summarizeStorefrontOptions(mergedAuto).badgeText, null);
});

test('sanitizePublicProduct in apps/storefront/lib/products.ts preserves valid storefront_options while stripping private keys', async () => {
  const row = {
    id: 'p1',
    sku: 'SKU-OPT',
    name_th: 'กระดาษทราย 5" #120',
    images: [],
    spec: {
      size: '5"',
      image_studio: { prompt: 'secret' },
      cost: 10,
      storefront_options: {
        enabled: true,
        label: 'เลือกรูดูดฝุ่น',
        hole_patterns: ['none', '5', 'invalid-ignored'],
        custom_choices: [' 9 รู ', ''],
        secret_leak: 'must-be-stripped',
      },
    },
  };
  const db = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        maybeSingle: async () => ({ data: row, error: null }),
      };
    },
  };
  const products = loadTsModule('apps/storefront/lib/products.ts', {
    './supabase': { supabase: db },
    './format': {},
    './catalogImageRepairs': { resolveCatalogImageUrls: (images) => images },
  });

  const fetched = await products.getProductBySku('SKU-OPT');
  assert.equal(fetched.spec.size, '5"');
  assert.equal(fetched.spec.image_studio, undefined);
  assert.equal(fetched.spec.cost, undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(fetched.spec.storefront_options)), {
    enabled: true,
    label: 'เลือกรูดูดฝุ่น',
    hole_patterns: ['none', '5'],
    custom_choices: ['9 รู'],
  });
  // publicSpecEntries / specRows must NOT display storefront_options as a raw key/object row
  assert.equal(products.publicSpecEntries(fetched.spec).some(([k]) => k === 'storefront_options'), false);
  assert.ok(!products.featuresOf(fetched).some((v) => v.includes('[object Object]')));
});

test('Diamond File pilot gating, clean model labels, fractional/2D parsing, and Mirka compatibility', () => {
  const gs = loadGroupShowcase();

  // Pilot allowlist activates full-width layout only for the 9 Diamond File category groups
  const pilotIds = [
    '4d8ad341-5582-41b0-bf54-60572d097f70',
    'd63c2050-76f4-44ae-a204-95a16b457895',
    '6e82c0ea-5279-4c2e-88b4-6836fb8ccc9d',
    '7682e588-3daa-4ac6-af81-e2d854e32f51',
    '32e86158-63c7-4aad-89df-6b7fbb13fcde',
    '66dd9ceb-7856-4ef3-88fa-1c18c37657c1',
    'd25ca092-2e74-4c2a-bbe2-e64fe55a3e66',
    '14b94ecd-c2c4-4672-ba54-96b073c0ed56',
    'de326d50-ec6b-46b7-bce9-43d255f447e7',
  ];
  for (const id of pilotIds) {
    assert.equal(gs.shouldUseFullWidthGroupLayout(id, 2), true, `Expected pilot group ${id} enabled`);
  }
  const nineEnabledSlugs = [
    'grinding-wheels',
    'diamond-files',
    'polishing-stones',
    'abrasive-points',
    'grinding-wheel-dressers',
    'abrasive-sheets',
    'carbide-burrs',
    'abrasive-compounds',
    'ceramic-fiber-polishing-brush',
  ];
  for (const slug of nineEnabledSlugs) {
    assert.equal(gs.shouldUseFullWidthGroupLayout('arbitrary-group', 2, [slug]), true, `Expected category ${slug} enabled`);
  }
  assert.equal(gs.shouldUseFullWidthGroupLayout(gs.MIRKA_GOLD_GROUP_ID, 2), false);
  assert.equal(gs.shouldUseFullWidthGroupLayout('non-pilot-large-group', 8), false);
  assert.equal(gs.shouldUseFullWidthGroupLayout('non-pilot-large-group', 11), false);
  assert.equal(gs.shouldUseFullWidthGroupLayout('non-pilot-large-group', 30), false);
  assert.equal(gs.shouldUseFullWidthGroupLayout('non-pilot-large-group', 30, ['sandpaper']), false);
  assert.equal(gs.shouldUseFullWidthGroupLayout('non-pilot-large-group', 30, ['abrasives']), false);
  assert.equal(gs.shouldUseFullWidthGroupLayout('non-pilot-large-group', 30, ['tools']), false);
  assert.equal(gs.shouldUseFullWidthGroupLayout('non-pilot-large-group', 30, [null]), false);

  // 1) Diamond Bent File (72-SKU pattern: BF-600..BF-602, BF-800) -> zero "มาตรฐาน (-" & compact quickSpecs
  const bentProducts = [
    { id: 'b1', sku: 'SR-16BF-600', name_th: 'ตะไบเพชร Diamond Bent File BF-600 #150 (5pcs./set)', brand: 'SRT', price: 1710, unit: 'ชิ้น', in_stock: true, stock_qty: 1, spec: { manufacturer_sku: '16BF-600' } },
    { id: 'b2', sku: 'SR-16BF-600F', name_th: 'ตะไบเพชร Diamond Bent File BF-600F #200 (5pcs./set)', brand: 'SRT', price: 1710, unit: 'ชิ้น', in_stock: true, stock_qty: 1, spec: { manufacturer_sku: '16BF-600F' } },
    { id: 'b3', sku: 'SR-16BF-601', name_th: 'ตะไบเพชร Diamond Bent File BF-601 #150', brand: 'SRT', price: 360, unit: 'ชิ้น', in_stock: true, stock_qty: 1, spec: { manufacturer_sku: '16BF-601' } },
    { id: 'b4', sku: 'SR-16BF-602F', name_th: 'ตะไบเพชร Diamond Bent File BF-602F #200', brand: 'SRT', price: 360, unit: 'ชิ้น', in_stock: false, stock_qty: 0, spec: { manufacturer_sku: '16BF-602F', supplier_stock_mode: 'backorder' } },
    { id: 'b5', sku: 'SR-16BF-800', name_th: 'ตะไบเพชร Diamond Bent File BF-800 #200 (6pcs./set)', brand: 'SRT', price: 5220, unit: 'ชิ้น', in_stock: true, stock_qty: 1, spec: { manufacturer_sku: '16BF-800' } },
  ];
  const bentVariants = gs.sortShowcaseVariants(bentProducts);
  assert.equal(bentVariants.length, 5);
  assert.ok(bentVariants.every((v) => !v.sizeLabel.includes('มาตรฐาน (-')), 'Must never emit มาตรฐาน (-...)');
  assert.ok(bentVariants.some((v) => v.sizeLabel === 'BF-600 (5 ชิ้น/ชุด)'));
  assert.ok(bentVariants.some((v) => v.sizeLabel === 'BF-601'));
  const bentShowcase = gs.getGroupShowcase(
    { id: 'd63c2050-76f4-44ae-a204-95a16b457895', name: 'ตะไบเพชร Diamond Bent File', cover_image: null, description: null },
    bentProducts,
  );
  const bentSizeSpec = bentShowcase.quickSpecs.find((q) => q.label.includes('รุ่น'));
  assert.ok(bentSizeSpec && bentSizeSpec.value.startsWith('ครบ '), `Expected concise size spec, got ${bentSizeSpec?.value}`);
  const bentGritSpec = bentShowcase.quickSpecs.find((q) => q.label === 'ช่วงเบอร์');
  assert.ok(bentGritSpec && bentGritSpec.value === '#150 → #200', `Expected ช่วงเบอร์ #150 → #200, got ${JSON.stringify(bentGritSpec)}`);
  const bent400Showcase = gs.getGroupShowcase(
    { id: 'd63c2050-76f4-44ae-a204-95a16b457895', name: 'ตะไบเพชร Diamond Bent File', cover_image: null, description: null },
    [
      ...bentProducts,
      { id: 'b6', sku: 'SR-16BF-800-400', name_th: 'ตะไบเพชร Diamond Bent File BF-800 #400', brand: 'SRT', price: 5220, unit: 'ชิ้น' },
    ],
  );
  const bent400GritSpec = bent400Showcase.quickSpecs.find((q) => q.label === 'ช่วงเบอร์');
  assert.ok(bent400GritSpec && bent400GritSpec.value === '#150 → #400', `Expected ช่วงเบอร์ #150 → #400, got ${JSON.stringify(bent400GritSpec)}`);

  // 2) Diamond Tapered File (PTF-12F..PTF-16X) & Machine File (MBF-600..MBF-900F)
  const taperedVariants = gs.sortShowcaseVariants([
    { id: 't1', sku: 'SR-16PTF-12F', name_th: 'ตะไบเพชร Diamond Tapered File PTF-12F #200', brand: 'SRT', price: 420, unit: 'ชิ้น' },
    { id: 't2', sku: 'SR-16PTF-14V', name_th: 'ตะไบเพชร Diamond Tapered File PTF-14V #400', brand: 'SRT', price: 420, unit: 'ชิ้น' },
  ]);
  assert.ok(taperedVariants.some((v) => v.sizeLabel === 'PTF-12F'));
  assert.ok(taperedVariants.every((v) => !v.sizeLabel.includes('มาตรฐาน')));

  const machineVariants = gs.sortShowcaseVariants([
    { id: 'm1', sku: 'SR-16MBF-600', name_th: 'ตะไบเพชร Diamond Machine File MBF-600 #150 (5pcs/set)', brand: 'SRT', price: 1500, unit: 'ชิ้น' },
    { id: 'm2', sku: 'SR-16MBF-601', name_th: 'ตะไบเพชร Diamond Machine File MBF-601 #150', brand: 'SRT', price: 320, unit: 'ชิ้น' },
  ]);
  assert.ok(machineVariants.some((v) => v.sizeLabel === 'MBF-600 (5 ชิ้น/ชุด)'));
  assert.ok(machineVariants.some((v) => v.sizeLabel === 'MBF-601'));

  // 3) Unitless 2D (5.5x1.5) + collision disambiguation via model code (PF-101 vs PF-101L)
  const flatFileVariants = gs.sortShowcaseVariants([
    { id: 'f1', sku: 'SR-16PF-100L', name_th: 'ตะไบเพชร Diamond File PF-100L #120 (10pcs/set)', brand: 'SRT', price: 2500, unit: 'ชิ้น' },
    { id: 'f2', sku: 'SR-16PF-101', name_th: 'ตะไบเพชร Diamond File PF-101 #120 5.5×1.5', brand: 'SRT', price: 260, unit: 'ชิ้น' },
    { id: 'f3', sku: 'SR-16PF-101L', name_th: 'ตะไบเพชร Diamond File PF-101L #120 5.5×1.5', brand: 'SRT', price: 310, unit: 'ชิ้น' },
  ]);
  assert.equal(flatFileVariants.length, 3);
  assert.ok(flatFileVariants.some((v) => v.sizeLabel === '5.5×1.5 (PF-101)'));
  assert.ok(flatFileVariants.some((v) => v.sizeLabel === '5.5×1.5 (PF-101L)'));

  // 4) BORIDE fractional 3D dimensions (1/16x1/4x6, 5/32x5/32x6)
  const borideVariants = gs.sortShowcaseVariants([
    { id: 'r1', sku: 'SR-16023210', name_th: 'หินขัดแม่พิมพ์ BORIDE Polishing Stone AM-2 #100 1/16×1/4×6', brand: 'BORIDE', price: 150, unit: 'แท่ง' },
    { id: 'r2', sku: 'SR-16023270', name_th: 'หินขัดแม่พิมพ์ BORIDE Polishing Stone AM-2 #100 5/32×5/32×6', brand: 'BORIDE', price: 180, unit: 'แท่ง' },
  ]);
  assert.ok(borideVariants.some((v) => v.size === '1/16x1/4x6' && v.sizeLabel === '1/16×1/4×6'));
  assert.ok(borideVariants.some((v) => v.size === '5/32x5/32x6' && v.sizeLabel === '5/32×5/32×6'));

  // 5) Classic Mirka Gold [5", 6"] small group preserves sizeSpecs & classic layout unchanged
  const mirkaShowcase = gs.getGroupShowcase(
    { id: gs.MIRKA_GOLD_GROUP_ID, name: 'กระดาษทรายกลมสักหลาด MIRKA GOLD [5",6"] #80-#500', cover_image: null, description: null },
    [
      { id: 'mg1', sku: '2020003698', name_th: 'กระดาษทรายกลมสักหลาด MIRKA GOLD 5" #80', brand: 'Mirka', price: 16, unit: 'ชิ้น' },
      { id: 'mg2', sku: '2020003699', name_th: 'กระดาษทรายกลมสักหลาด MIRKA GOLD 6" #80', brand: 'Mirka', price: 19, unit: 'ชิ้น' },
    ],
  );
  assert.deepEqual([...mirkaShowcase.sizeSpecs.map((s) => s.size)], ['5', '6']);
  assert.equal(mirkaShowcase.quickSpecs[0].label, 'เม็ดทราย');

  // 6) Small universal fallback (<=4 sizes) preserves "ช่วงขนาด" list rather than "ครบ N รุ่น / ขนาด"
  const smallFallback = gs.getGroupShowcase(
    { id: 'small-universal', name: 'เครื่องมือขัดรุ่นทดลอง', cover_image: null, description: null },
    [
      { id: 'su1', sku: 'SU-1', name_th: 'หินเจียรแกน 3mm #120', brand: 'SRT', price: 50, unit: 'ชิ้น' },
      { id: 'su2', sku: 'SU-2', name_th: 'หินเจียรแกน 6mm #120', brand: 'SRT', price: 60, unit: 'ชิ้น' },
    ],
  );
  const smallSizeSpec = smallFallback.quickSpecs.find((q) => q.label === 'ช่วงขนาด');
  assert.ok(smallSizeSpec && smallSizeSpec.value.includes('3 มม.'), `Expected small list, got ${smallSizeSpec?.value}`);
});

test('BKK pilot group (a3cb5791) labels size+model dropdown and preserves accurate grit; non-pilot keeps legacy parsing (zero drift)', () => {
  const gs = loadGroupShowcase();
  const PILOT_ID = 'a3cb5791-b9df-4110-8b0f-96d10ef25b31';

  assert.equal(gs.isBkkModelDropdownPilot(PILOT_ID), true);
  assert.equal(gs.isBkkModelDropdownPilot('other-group'), false);
  assert.equal(gs.isBkkModelDropdownPilot(null), false);

  const wProducts = [
    {
      id: 'w46',
      sku: 'BKK-9-2552531-W-46',
      name_th: '10นิ้ว 255x25x31.75 เบอร์ 46-80 หินเจียรราบ สีขาว',
      name_en: 'Grinding Wheels Phoenix 255x25x31.75 #46 9-2552531-W-46',
      brand: 'Phoenix',
      price: 1100,
      unit: 'ชิ้น',
      category_slug: 'grinding-wheels',
      spec: { attributes: { 'ความละเอียด(เบอร์)': '46' } },
    },
    {
      id: 'w60',
      sku: 'BKK-9-2552531-W-60',
      name_th: '10นิ้ว 255x25x31.75 เบอร์ 46-80 หินเจียรราบ สีขาว เบอร์ 60',
      name_en: 'Grinding Wheels Phoenix 255x25x31.75 #60 9-2552531-W-60',
      brand: 'Phoenix',
      price: 1100,
      unit: 'ชิ้น',
      category_slug: 'grinding-wheels',
      spec: { attributes: { 'ความละเอียด(เบอร์)': '60' } },
    },
    {
      id: 'w80',
      sku: 'BKK-9-2552531-W-80',
      name_th: '10นิ้ว 255x25x31.75 เบอร์ 46-80 หินเจียรราบ สีขาว',
      name_en: 'Grinding Wheels Phoenix 255x25x31.75 #80 9-2552531-W-80',
      brand: 'Phoenix',
      price: 1100,
      unit: 'ชิ้น',
      category_slug: 'grinding-wheels',
      spec: { attributes: { 'ความละเอียด(เบอร์)': '80' } },
    },
  ];

  // Pilot group promotes W-46 / W-60 / W-80 into sizeLabel while keeping true #46 / #60 / #80 grit rows
  const pilotSorted = gs.sortShowcaseVariants(wProducts, PILOT_ID);
  assert.equal(pilotSorted.length, 3);
  assert.deepEqual(
    pilotSorted.map((v) => [v.product.sku, v.sizeLabel, v.rowLabel, v.grit]),
    [
      ['BKK-9-2552531-W-46', '10" (W-46)', '#46', 46],
      ['BKK-9-2552531-W-60', '10" (W-60)', '#60', 60],
      ['BKK-9-2552531-W-80', '10" (W-80)', '#80', 80],
    ],
  );

  const wGroupShowcase = gs.getGroupShowcase(
    { id: PILOT_ID, name: '10นิ้ว 255x25x31.75 เบอร์ 46-80 หินเจียรราบ สีขาว', cover_image: null, description: null },
    wProducts,
  );
  const wGritSpec = wGroupShowcase.quickSpecs.find((q) => q.label === 'ช่วงเบอร์');
  assert.ok(wGritSpec && wGritSpec.value === '#46 → #80', `Expected ช่วงเบอร์ #46 → #80, got ${JSON.stringify(wGritSpec)}`);
  const wSizeSpec = wGroupShowcase.quickSpecs.find((q) => q.label === 'ช่วงขนาด');
  assert.ok(
    wSizeSpec &&
      wSizeSpec.value.includes('10" (W-46)') &&
      wSizeSpec.value.includes('10" (W-60)') &&
      wSizeSpec.value.includes('10" (W-80)'),
    `Expected ช่วงขนาด with 10" (W-46/60/80), got ${JSON.stringify(wSizeSpec)}`,
  );

  // Non-pilot group preserves legacy pre-50976d7 parsing behavior (zero drift on other 316 groups)
  const nonPilotLegacy = gs.sortShowcaseVariants(
    [
      {
        id: 'np1',
        sku: 'BKK-LEGACY-1',
        name_th: 'แผ่นเจียร 4 นิ้ว เบอร์ 60',
        name_en: 'Grinding Disc 4" #60',
        brand: 'Phoenix',
        price: 100,
        unit: 'ใบ',
        spec: { attributes: { 'ความละเอียด(เบอร์)': '80' } }, // should NOT override name_th on non-pilot
      },
      {
        id: 'np2',
        sku: 'BKK-LEGACY-2',
        name_th: 'แผ่นเจียร 4 นิ้ว เบอร์ 120',
        name_en: 'Grinding Disc 4" #120',
        brand: 'Phoenix',
        price: 100,
        unit: 'ใบ',
        spec: { attributes: { 'ความละเอียด(เบอร์)': '120' } },
      },
    ],
    'other-group',
  );
  assert.deepEqual(
    nonPilotLegacy.map((v) => [v.sizeLabel, v.grit, v.rowLabel]),
    [
      ['4"', 60, '#60'],
      ['4"', 120, '#120'],
    ],
  );

  // Alphanumeric bond suffixes inside name_th / spec.attributes under pilot mode
  const alphaVariants = gs.sortShowcaseVariants(
    [
      {
        id: 'a1',
        sku: 'BKK-9-4052515-G-80JK10',
        name_th: '16 นิ้ว 405x25x152.4 มิล. เบอร์60-120 หินเจียรราบ สีเขียว เบอร์ 80JK10',
        name_en: 'Grinding Wheels Phoenix 405x25x152.4 #80 9-4052515-G-80JK10',
        brand: 'Phoenix',
        price: 1000,
        unit: 'ชิ้น',
        spec: { attributes: { 'ความละเอียด(เบอร์)': '80JK10' } },
      },
      {
        id: 'a2',
        sku: 'BKK-9-1806431-DA-100k6',
        name_th: '7 นิ้ว 180x6.4x31.75 เบอร์46-120 หินเจียรราบ สีฟ้า เบอร์ 100k6',
        name_en: 'Grinding Wheels Phoenix 180x6.4x31.75 #100 9-1806431-DA-100k6',
        brand: 'Phoenix',
        price: 1000,
        unit: 'ชิ้น',
        spec: { attributes: { 'ความละเอียด(เบอร์)': '100k6' } },
      },
    ],
    PILOT_ID,
  );
  assert.equal(alphaVariants.find((v) => v.product.sku === 'BKK-9-4052515-G-80JK10')?.grit, 80);
  assert.equal(alphaVariants.find((v) => v.product.sku === 'BKK-9-1806431-DA-100k6')?.grit, 100);

  // Heading formatter strips range tokens AND trailing redundant single-grit suffix so W-46/60/80 match
  for (const product of wProducts) {
    assert.equal(
      gs.formatGroupVariantHeading(product.name_th),
      '10นิ้ว 255x25x31.75 หินเจียรราบ สีขาว',
    );
  }
  assert.equal(
    gs.formatGroupVariantHeading('14 นิ้ว 355x38x127 เบอร์46 และ 100 หินเจียรราบ สีฟ้า'),
    '14 นิ้ว 355x38x127 หินเจียรราบ สีฟ้า',
  );
  assert.equal(
    gs.formatGroupVariantHeading('กระดาษทรายกลม 5 นิ้ว เบอร์ 120', { stripTrailingSingleGrit: false }),
    'กระดาษทรายกลม 5 นิ้ว เบอร์ 120',
  );
});

test('BKK 95-group rollout: pilot set count, shorthand compound inch, and numeric multi-segment model sorting with non-pilot zero drift', () => {
  const gs = loadGroupShowcase();

  assert.equal(gs.PILOT_BKK_MODEL_DROPDOWN_GROUP_IDS.size, 130);
  assert.equal(gs.isBkkModelDropdownPilot('a3cb5791-b9df-4110-8b0f-96d10ef25b31'), true);
  assert.equal(gs.isBkkModelDropdownPilot('01a27e0c-b6b6-4d78-9953-c3d718a8b51d'), true);
  assert.equal(gs.isBkkModelDropdownPilot('252851a8-8cf3-4efa-ae02-52e5f2bf29b3'), true);
  assert.equal(gs.isBkkModelDropdownPilot('9eb6bf78-2504-4ba8-b4b5-d6e250e3ce55'), true);
  assert.equal(gs.isBkkModelDropdownPilot('144e6a51-c649-408d-a2c2-cb0d509b81c8'), true);
  assert.equal(gs.isBkkModelDropdownPilot('761d97ce-5170-4650-a35f-e660df9dccd3'), true);
  assert.equal(gs.isBkkModelDropdownPilot('9d32119d-3d28-4f88-90b7-67f9a0d0a27b'), false);
  assert.equal(gs.isBkkModelDropdownPilot('non-pilot-group'), false);

  // Shorthand compound inch (12x2นิ้ว) + numeric W-46..W-100 sorting
  const shorthandProducts = [
    {
      id: 's100',
      sku: 'BKK-9-3055012-W-100',
      name_th: '12x2นิ้ว 305x50x127 เบอร์46-100 หินเจียรสีขาวทรงราบ',
      name_en: 'Grinding Wheels Phoenix 305x50x127 #100 9-3055012-W-100',
      brand: 'Phoenix',
      price: 2500,
      unit: 'ชิ้น',
      spec: { attributes: { 'ความละเอียด(เบอร์)': '100' } },
    },
    {
      id: 's46',
      sku: 'BKK-9-3055012-W-46',
      name_th: '12x2นิ้ว 305x50x127 เบอร์46-100 หินเจียรสีขาวทรงราบ',
      name_en: 'Grinding Wheels Phoenix 305x50x127 #46 9-3055012-W-46',
      brand: 'Phoenix',
      price: 2500,
      unit: 'ชิ้น',
      spec: { attributes: { 'ความละเอียด(เบอร์)': '46' } },
    },
    {
      id: 's80',
      sku: 'BKK-9-3055012-W-80',
      name_th: '12x2นิ้ว 305x50x127 เบอร์46-100 หินเจียรสีขาวทรงราบ',
      name_en: 'Grinding Wheels Phoenix 305x50x127 #80 9-3055012-W-80',
      brand: 'Phoenix',
      price: 2500,
      unit: 'ชิ้น',
      spec: { attributes: { 'ความละเอียด(เบอร์)': '80' } },
    },
    {
      id: 's60',
      sku: 'BKK-9-3055012-W-60',
      name_th: '12x2นิ้ว 305x50x127 เบอร์46-100 หินเจียรสีขาวทรงราบ',
      name_en: 'Grinding Wheels Phoenix 305x50x127 #60 9-3055012-W-60',
      brand: 'Phoenix',
      price: 2500,
      unit: 'ชิ้น',
      spec: { attributes: { 'ความละเอียด(เบอร์)': '60' } },
    },
  ];

  const shorthandSorted = gs.sortShowcaseVariants(shorthandProducts, '01a27e0c-b6b6-4d78-9953-c3d718a8b51d');
  assert.deepEqual(
    shorthandSorted.map((v) => [v.product.sku, v.sizeLabel, v.grit, v.rowLabel]),
    [
      ['BKK-9-3055012-W-46', '12" × 2" (W-46)', 46, '#46'],
      ['BKK-9-3055012-W-60', '12" × 2" (W-60)', 60, '#60'],
      ['BKK-9-3055012-W-80', '12" × 2" (W-80)', 80, '#80'],
      ['BKK-9-3055012-W-100', '12" × 2" (W-100)', 100, '#100'],
    ],
  );

  // Non-pilot group with 12x2นิ้ว retains legacy Rule 6 extraction (zero drift)
  const nonPilotShorthand = gs.sortShowcaseVariants([shorthandProducts[1]], 'non-pilot-group');
  assert.equal(nonPilotShorthand[0].sizeLabel, '2"');

  // Multi-segment model token sorting: W-81-46/60/80
  const cupProducts = ['80', '46', '60'].map((grit) => ({
    id: `cup-${grit}`,
    sku: `BKK-W-81-${grit}`,
    name_th: '6x2" 150x50x31.75 เบอร์46-80 หินถ้วยสีขาว',
    name_en: `Cup Wheel 150x50x31.75 #${grit} W-81-${grit}`,
    brand: 'Phoenix',
    price: 900,
    unit: 'ชิ้น',
    spec: { attributes: { 'ความละเอียด(เบอร์)': grit } },
  }));
  const cupSorted = gs.sortShowcaseVariants(cupProducts, '1253a1c1-4129-4bff-b42b-0046b9570298');
  assert.deepEqual(
    cupSorted.map((v) => v.sizeLabel),
    ['6" × 2" (W-81-46)', '6" × 2" (W-81-60)', '6" × 2" (W-81-80)'],
  );

  // 3D metric multi-segment model token sorting: RT-2550150-W-80/100/400
  const stickProducts = ['400', '80', '100'].map((grit) => ({
    id: `stick-${grit}`,
    sku: `BKK-RT-${grit}`,
    name_th: 'หินแท่งสีขาว ขนาด 25x50x150 มิล. Phoenix',
    name_en: `White Polishing Stone 25x50x150mm #${grit} RT-2550150-W-${grit}`,
    brand: 'Phoenix',
    price: 350,
    unit: 'ชิ้น',
    spec: { attributes: { 'ความละเอียด(เบอร์)': grit } },
  }));
  const stickSorted = gs.sortShowcaseVariants(stickProducts, 'e5687569-552c-464e-843c-e4bba230d9f9');
  assert.deepEqual(
    stickSorted.map((v) => [v.sizeLabel, v.grit]),
    [
      ['25×50×150 (RT-2550150-W-80)', 80],
      ['25×50×150 (RT-2550150-W-100)', 100],
      ['25×50×150 (RT-2550150-W-400)', 400],
    ],
  );

  // G-100 vs G-100J5: zero collision & deterministic ascending order
  const g100Products = [
    {
      id: 'g100j5',
      sku: 'BKK-9-1251031-G-100J5',
      name_th: '5 นิ้ว 125x10x31.75 มิล. เบอร์ 80-100 หินเจียรราบ สีเขียว',
      name_en: 'Grinding Wheels 125x10x31.75 #100 9-1251031-G-100J5',
      brand: 'Phoenix',
      price: 450,
      unit: 'ชิ้น',
      spec: { attributes: { 'ความละเอียด(เบอร์)': '100J5' } },
    },
    {
      id: 'g100',
      sku: 'BKK-9-1251031-G-100',
      name_th: '5 นิ้ว 125x10x31.75 มิล. เบอร์ 80-100 หินเจียรราบ สีเขียว',
      name_en: 'Grinding Wheels 125x10x31.75 #100 9-1251031-G-100',
      brand: 'Phoenix',
      price: 450,
      unit: 'ชิ้น',
      spec: { attributes: { 'ความละเอียด(เบอร์)': '100' } },
    },
    {
      id: 'g80',
      sku: 'BKK-9-1251031-G-80',
      name_th: '5 นิ้ว 125x10x31.75 มิล. เบอร์ 80-100 หินเจียรราบ สีเขียว',
      name_en: 'Grinding Wheels 125x10x31.75 #80 9-1251031-G-80',
      brand: 'Phoenix',
      price: 450,
      unit: 'ชิ้น',
      spec: { attributes: { 'ความละเอียด(เบอร์)': '80' } },
    },
  ];
  const g100Sorted = gs.sortShowcaseVariants(g100Products, '207be33c-3721-43bd-84c1-b5f9bab64cb7');
  assert.deepEqual(
    g100Sorted.map((v) => [v.sizeLabel, v.grit, v.rowLabel]),
    [
      ['5" (G-80)', 80, '#80'],
      ['5" (G-100)', 100, '#100'],
      ['5" (G-100J5)', 100, '#100'],
    ],
  );
});

test('BKK Subgroup 1A (16 groups): digit/lowercase/Thai model tokens via extractPilotModelToken with zero collisions and non-111 zero drift', () => {
  const gs = loadGroupShowcase();

  // 252851a8: digit-prefix 38A-* with #60 collision (38A-60 vs 38A-60J6)
  const g2528 = [
    { sku: 'BKK-9-1801331-38A-80', grit: '80' },
    { sku: 'BKK-9-1801331-38A-60J6', grit: '60J6' },
    { sku: 'BKK-9-1801331-38A-60', grit: '60' },
    { sku: 'BKK-9-1801331-38A-46', grit: '46' },
  ].map((x, i) => ({
    id: `2528-${i}`,
    sku: x.sku,
    name_th: '7นิ้ว 180x13x31.75 มิล เบอร์ 46-80 หินเจียราบ สีส้ม',
    name_en: `Grinding Wheel 180x13x31.75 #${x.grit}`,
    brand: 'Phoenix',
    price: 400,
    unit: 'ชิ้น',
    spec: { attributes: { 'ความละเอียด(เบอร์)': x.grit } },
  }));
  const sorted2528 = gs.sortShowcaseVariants(g2528, '252851a8-8cf3-4efa-ae02-52e5f2bf29b3');
  assert.deepEqual(
    sorted2528.map((v) => [v.sizeLabel, v.grit, v.rowLabel]),
    [
      ['7" (38A-46)', 46, '#46'],
      ['7" (38A-60)', 60, '#60'],
      ['7" (38A-60J6)', 60, '#60'],
      ['7" (38A-80)', 80, '#80'],
    ],
  );

  // fa39d298: preserves lowercase k6/i8 and avoids #100 collision
  const gFa39 = [
    { sku: 'BKK-9-1806431-DA-120', grit: '120' },
    { sku: 'BKK-9-1806431-DA-100k6', grit: '100k6' },
    { sku: 'BKK-9-1806431-DA-100i8', grit: '100i8' },
    { sku: 'BKK-9-1806431-DA-80', grit: '80' },
    { sku: 'BKK-9-1806431-DA-60', grit: '60' },
    { sku: 'BKK-9-1806431-DA-46', grit: '46' },
  ].map((x, i) => ({
    id: `fa39-${i}`,
    sku: x.sku,
    name_th: '7 นิ้ว 180x6.4x31.75 เบอร์46-120 หินเจียรราบ สีฟ้า',
    name_en: `Grinding Wheel 180x6.4x31.75 #${x.grit}`,
    brand: 'Phoenix',
    price: 450,
    unit: 'ชิ้น',
    spec: { attributes: { 'ความละเอียด(เบอร์)': x.grit } },
  }));
  const sortedFa39 = gs.sortShowcaseVariants(gFa39, 'fa39d298-eb1d-499c-a0a8-aa48c1148949');
  assert.deepEqual(
    sortedFa39.map((v) => [v.sizeLabel, v.grit]),
    [
      ['7" (DA-46)', 46],
      ['7" (DA-60)', 60],
      ['7" (DA-80)', 80],
      ['7" (DA-100i8)', 100],
      ['7" (DA-100k6)', 100],
      ['7" (DA-120)', 120],
    ],
  );

  // 54b50ce2: Thai color prefixes with #60 collision
  const g54b5 = [
    { sku: 'BKK-9-1502531-เขียว-100', grit: '100', name: '6 นิ้ว 150x25x31.75 มิล. เบอร์ 36-100 หินเจียรราบ สีเขียว' },
    { sku: 'BKK-9-1502531-เขียว-80', grit: '80', name: '6 นิ้ว 150x25x31.75 มิล. เบอร์ 36-100 หินเจียรราบ สีเขียว' },
    { sku: 'BKK-9-1502531-ส้ม-60', grit: '60', name: '6 นิ้ว 150x25x31.75 มิล. เบอร์ 36-100 หินเจียรราบ สีส้ม' },
    { sku: 'BKK-9-1502531-ขาว-60', grit: '60', name: '6 นิ้ว 150x25x31.75 มิล. เบอร์ 36-100 หินเจียรราบ สีขาว' },
    { sku: 'BKK-9-1502531-ส้ม-46', grit: '46', name: '6 นิ้ว 150x25x31.75 มิล. เบอร์ 36-100 หินเจียรราบ สีส้ม' },
    { sku: 'BKK-9-1502531-ส้ม-36', grit: '36', name: '6 นิ้ว 150x25x31.75 มิล. เบอร์ 36-100 หินเจียรราบ สีส้ม' },
  ].map((x, i) => ({
    id: `54b5-${i}`,
    sku: x.sku,
    name_th: x.name,
    name_en: `Grinding Wheel 150x25x31.75 #${x.grit}`,
    brand: 'Phoenix',
    price: 380,
    unit: 'ชิ้น',
    spec: { attributes: { 'ความละเอียด(เบอร์)': x.grit } },
  }));
  const sorted54b5 = gs.sortShowcaseVariants(g54b5, '54b50ce2-799b-4c7c-9411-0c99de735847');
  assert.deepEqual(
    sorted54b5.map((v) => [v.sizeLabel, v.grit, v.rowLabel]),
    [
      ['6" (ส้ม-36)', 36, '#36'],
      ['6" (ส้ม-46)', 46, '#46'],
      ['6" (ขาว-60)', 60, '#60'],
      ['6" (ส้ม-60)', 60, '#60'],
      ['6" (เขียว-80)', 80, '#80'],
      ['6" (เขียว-100)', 100, '#100'],
    ],
  );

  // 425612e4: 12x1" W60K5-46..120 & 7c642907: lowercase w-46..100
  const g4256 = ['120', '46', '80', '60'].map((grit, i) => ({
    id: `4256-${i}`,
    sku: `BKK-9-3052576-W60K5-${grit}`,
    name_th: '12x1"305X25X76.2 เบอร์46-120 หินเจียรสีขาวทรงราบ',
    name_en: `Grinding Wheel 305x25x76.2 #${grit}`,
    brand: 'Phoenix',
    price: 1500,
    unit: 'ชิ้น',
    spec: { attributes: { 'ความละเอียด(เบอร์)': grit } },
  }));
  const sorted4256 = gs.sortShowcaseVariants(g4256, '425612e4-944d-4856-b85b-231429caa8f6');
  assert.deepEqual(
    sorted4256.map((v) => [v.sizeLabel, v.grit]),
    [
      ['12" × 1" (W60K5-46)', 46],
      ['12" × 1" (W60K5-60)', 60],
      ['12" × 1" (W60K5-80)', 80],
      ['12" × 1" (W60K5-120)', 120],
    ],
  );

  const g7c64 = ['100', '46', '80', '60'].map((grit, i) => ({
    id: `7c64-${i}`,
    sku: `BKK-9-2051331-w-${grit}`,
    name_th: '8นิ้ว 205x13x31.75 เบอร์ 46-100 หินเจียรราบ สีขาว',
    name_en: `Grinding Wheel 205x13x31.75 #${grit}`,
    brand: 'Phoenix',
    price: 520,
    unit: 'ชิ้น',
    spec: { attributes: { 'ความละเอียด(เบอร์)': grit } },
  }));
  const sorted7c64 = gs.sortShowcaseVariants(g7c64, '7c642907-19f7-46d3-887f-409902faad74');
  assert.deepEqual(
    sorted7c64.map((v) => [v.sizeLabel, v.grit]),
    [
      ['8" (w-46)', 46],
      ['8" (w-60)', 60],
      ['8" (w-80)', 80],
      ['8" (w-100)', 100],
    ],
  );
});

test('BKK remaining all (1B/1C/2A/2B-grit/3A, 130 total): 5-digit grits, bare model sorting, Thai/color tokens, and non-pilot zero drift', () => {
  const gs = loadGroupShowcase();

  // 1B: 9eb6bf78 (#200..#60000 5-digit grits + clean heading without "(เบอร์ 200-60,000)")
  assert.equal(
    gs.formatGroupVariantHeading('ครีมขัดเพชร รุ่น Best Diamond (เบอร์ 200-60,000)'),
    'ครีมขัดเพชร รุ่น Best Diamond',
  );
  assert.equal(
    gs.formatGroupVariantHeading('ครีมขัดเพชร รุ่น Best Diamond เบอร์ 60000'),
    'ครีมขัดเพชร รุ่น Best Diamond',
  );
  const pdrProducts = ['60000', '14000', '200', '400'].map((g, i) => ({
    id: `pdr-${i}`,
    sku: `BKK-06-PDR-${g}`,
    name_th: `ครีมขัดเพชร รุ่น Best Diamond เบอร์ ${g}`,
    name_en: `Diamond Paste #${g} 06-PDR-${g}`,
    brand: 'Best Diamond',
    price: 1150,
    unit: 'หลอด',
    spec: { attributes: { 'ความละเอียด(เบอร์)': g } },
  }));
  const pdrSorted = gs.sortShowcaseVariants(pdrProducts, '9eb6bf78-2504-4ba8-b4b5-d6e250e3ce55');
  assert.deepEqual(
    pdrSorted.map((v) => [v.sizeLabel, v.grit, v.rowLabel]),
    [
      ['PDR-200', 200, '#200'],
      ['PDR-400', 400, '#400'],
      ['PDR-14000', 14000, '#14000'],
      ['PDR-60000', 60000, '#60000'],
    ],
  );
  // Non-pilot still caps spec grit at 9999 (zero drift)
  const pdrNonPilot = gs.sortShowcaseVariants(
    [{ ...pdrProducts[0], name_th: 'ครีมขัดเพชร รุ่น Best Diamond', name_en: 'Diamond Paste' }],
    'non-pilot-group',
  );
  assert.equal(pdrNonPilot[0].hasGrit, false);

  // 1C: 144e6a51 (D60J8-46/60/เบอร์100 sorted 46, 60, 100)
  const g144e = [
    { sku: 'BKK-9-3053212-D60J8-เบอร์100', grit: '100' },
    { sku: 'BKK-9-3053212-D60J8-60', grit: '60' },
    { sku: 'BKK-9-3053212-D60J8-46', grit: '46' },
  ].map((x, i) => ({
    id: `144e-${i}`,
    sku: x.sku,
    name_th: `12นิ้ว 305x32x127 หินเจียรราบ สีฟ้า เบอร์ ${x.grit}`,
    name_en: `Grinding Wheel 305x32x127 #${x.grit}`,
    brand: 'Phoenix',
    price: 3310,
    unit: 'ชิ้น',
    spec: { attributes: { 'ความละเอียด(เบอร์)': x.grit } },
  }));
  const sorted144e = gs.sortShowcaseVariants(g144e, '144e6a51-c649-408d-a2c2-cb0d509b81c8');
  assert.deepEqual(
    sorted144e.map((v) => [v.sizeLabel, v.grit]),
    [
      ['12" (D60J8-46)', 46],
      ['12" (D60J8-60)', 60],
      ['12" (D60J8-เบอร์100)', 100],
    ],
  );

  // 1C: c3d5e90b (MCP-400..5000)
  const mcpProducts = ['5000', '1200', '400', '800', '600'].map((g, i) => ({
    id: `mcp-${i}`,
    sku: `BKK-06-MCP-${g}`,
    name_th: `ผงเพชร เบอร์ ${g}`,
    name_en: `Abrasive Compounds #${g} 06-MCP-${g}`,
    brand: 'Best Diamond',
    price: 600,
    unit: 'ขวด',
    spec: { attributes: { 'ความละเอียด(เบอร์)': g } },
  }));
  assert.deepEqual(
    gs.sortShowcaseVariants(mcpProducts, 'c3d5e90b-d616-4fa1-8921-a09d8da81be3').map((v) => [v.sizeLabel, v.grit]),
    [
      ['MCP-400', 400],
      ['MCP-600', 600],
      ['MCP-800', 800],
      ['MCP-1200', 1200],
      ['MCP-5000', 5000],
    ],
  );

  // 2B-grit: ab50df6f (PF-101-เบอร์120..800 sorted 120..800)
  const pf101Products = ['800', '200', 'เบอร์120', '600', '400'].map((suf, i) => {
    const g = suf.replace(/\D/g, '');
    return {
      id: `pf101-${i}`,
      sku: `BKK-04-PF-101-${suf}`,
      name_th: `ตะไบเพชรแบน PF-101 รุ่น Best Diamond (บรรจุ 1 ชิ้น) เบอร์ ${g}`,
      name_en: `Diamond Files #${g} 04-PF-101-${suf}`,
      brand: 'Best Diamond',
      price: 160,
      unit: 'ชิ้น',
      spec: { attributes: { 'ความละเอียด(เบอร์)': g } },
    };
  });
  assert.deepEqual(
    gs.sortShowcaseVariants(pf101Products, 'ab50df6f-26f6-4085-80fb-16d8c88c7c70').map((v) => [v.sizeLabel, v.grit]),
    [
      ['PF-101-เบอร์120', 120],
      ['PF-101-200', 200],
      ['PF-101-400', 400],
      ['PF-101-600', 600],
      ['PF-101-800', 800],
    ],
  );

  // 2B-grit: da0542d9 (60-ขาว / 60-ส้ม zero collision)
  const da05Products = [
    { sku: 'BKK-9-2552576-60-ส้ม', name: '10 นิ้ว 255x25x76.2 หินเจียรราบ เบอร์ 60 สีส้ม' },
    { sku: 'BKK-9-2552576-60-ขาว', name: '10 นิ้ว 255x25x76.2 หินเจียรราบ เบอร์ 60 สีขาว' },
  ].map((x, i) => ({
    id: `da05-${i}`,
    sku: x.sku,
    name_th: x.name,
    name_en: 'Grinding Wheel 255x25x76.2 #60',
    brand: 'Phoenix',
    price: 1100,
    unit: 'ชิ้น',
    spec: { attributes: { 'ความละเอียด(เบอร์)': '60' } },
  }));
  assert.deepEqual(
    gs.sortShowcaseVariants(da05Products, 'da0542d9-28ba-4fcc-8ab7-72aec95218ba').map((v) => [v.sizeLabel, v.grit, v.rowLabel]),
    [
      ['10" (60-ขาว)', 60, '#60'],
      ['10" (60-ส้ม)', 60, '#60'],
    ],
  );

  // 2A: 165ef566 (UHT30-80/100/150)
  const uhtProducts = ['150', '80', '100'].map((g, i) => ({
    id: `uht-${i}`,
    sku: `BKK-09-UHT30-${g}`,
    name_th: `แปรงทองเหลือง UHT30 เบอร์ ${g}`,
    name_en: `Brass Brush UHT30 #${g}`,
    brand: 'BKK',
    price: 180,
    unit: 'ชิ้น',
    spec: { attributes: { 'ความละเอียด(เบอร์)': g } },
  }));
  assert.deepEqual(
    gs.sortShowcaseVariants(uhtProducts, '165ef566-46ed-403e-964a-be74ecec0711').map((v) => [v.sizeLabel, v.grit]),
    [
      ['UHT30-80', 80],
      ['UHT30-100', 100],
      ['UHT30-150', 150],
    ],
  );

  // 3A: 0c9c3a72 (PF-20-100-CN / PF-20-120-CN)
  const pf20Products = ['120', '100'].map((g, i) => ({
    id: `pf20-${i}`,
    sku: `BKK-04-PF-20-${g}-CN`,
    name_th: `ตะไบเพชร PF-20 (5 ชิ้น/ชุด) เบอร์ ${g}`,
    name_en: `Diamond Files #${g} 04-PF-20-${g}-CN`,
    brand: 'Best Diamond',
    price: 1300,
    unit: 'ชุด',
    spec: { attributes: { 'ความละเอียด(เบอร์)': g } },
  }));
  assert.deepEqual(
    gs.sortShowcaseVariants(pf20Products, '0c9c3a72-1a00-4cff-832b-42c2e44b82a9').map((v) => [v.sizeLabel, v.grit]),
    [
      ['PF-20-100-CN', 100],
      ['PF-20-120-CN', 120],
    ],
  );
});
