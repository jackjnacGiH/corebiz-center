import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";

const root = new URL("../", import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), "utf8");

function loadTs(rel, deps = {}, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(read(rel), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  runInNewContext(code, {
    exports,
    Set,
    Map,
    Array,
    Object,
    Number,
    Math,
    String,
    RegExp,
    Boolean,
    encodeURIComponent,
    console,
    process: { env: {} },
    ...globals,
    require: (key) => {
      if (key in deps) return deps[key];
      if (key === "react") return React;
      if (key === "react/jsx-runtime") return jsxRuntime;
      throw new Error(`Unexpected import: ${key}`);
    },
  });
  return exports;
}

test("CTC Thai pricing engine (+50% ceil step 50, -35% discount, net ceil step 50, web_sale_price basis)", () => {
  const pricing = loadTs("supabase/functions/sync-supplier-catalog/pricing.ts");
  const ctcConfig = {
    price_basis: "web_sale_price",
    markup_percent: 50,
    discount_percent: 35,
    price_rounding_step: 50,
    price_rounding_mode: "ceil",
    net_price_rounding_step: 50,
    net_price_rounding_mode: "ceil",
    cost_discount_percent: 0,
  };

  assert.equal(pricing.pickSupplierSourcePrice(3000, 2500, "web_sale_price"), 2500);
  assert.equal(pricing.pickSupplierSourcePrice(3000, null, "web_sale_price"), 3000);

  // Also verify ceil-50 rounding behavior directly (e.g. 8,780 -> 8,800)
  const directRound = pricing.computeSupplierPrice(8780, {
    markup_percent: 0,
    discount_percent: 0,
    price_rounding_step: 50,
    price_rounding_mode: "ceil",
    cost_discount_percent: 0,
  });
  assert.equal(directRound.price, 8800);

  const cases = [
    [2500, 3750, 2450],
    [4200, 6300, 4100],
    [6580, 9900, 6450],
    [4800, 7250, 4700],
  ];
  for (const [sourcePrice, expectedList, expectedNet] of cases) {
    const res = pricing.computeSupplierPrice(sourcePrice, ctcConfig);
    assert.equal(res.price, expectedList, `list price for ${sourcePrice}`);
    assert.equal(res.discount_type, "fixed");
    assert.equal(res.discount_value, expectedList - expectedNet);
    assert.equal(res.net_price, expectedNet, `net price for ${sourcePrice}`);
    assert.equal(res.price % 50, 0, `list price % 50 for ${sourcePrice}`);
    assert.equal(res.net_price % 50, 0, `net price % 50 for ${sourcePrice}`);
  }

  // Sunrise (no net_price_rounding_step) remains percent-based and untouched
  const sunriseRes = pricing.computeSupplierPrice(1000, {
    markup_percent: 80,
    discount_percent: 15,
    price_rounding_step: 10,
    price_rounding_mode: "ceil",
    cost_discount_percent: 0,
  });
  assert.equal(sunriseRes.price, 1800);
  assert.equal(sunriseRes.discount_type, "percent");
  assert.equal(sunriseRes.discount_value, 15);
  assert.equal(sunriseRes.net_price, 1530);

  assert.equal(pricing.sanitizeSupplierSku("TW-100", "CTC-"), "CTC-TW-100");
  assert.equal(pricing.sanitizeSupplierSku("CTC-200", "CTC-"), "CTC-200");
});

test("StockBadge and ProductCard render ✦ สอบถามสต็อก for inquire_only while keeping cart CTA active", () => {
  const fmt = loadTs("apps/storefront/lib/format.ts");
  const ui = loadTs("apps/storefront/components/ui.tsx", {
    "next/link": {
      default: ({ href, children, ...p }) => React.createElement("a", { href, ...p }, children),
    },
    "next/image": { default: () => null },
    "@/lib/products": { imagesOf: (p) => p.images || [] },
    "@/lib/format": fmt,
    "@/lib/seo": { SITE: "https://www.jnac.online" },
    "@/components/cart/CartButton": { default: () => null },
    "@/components/cart/CardAddButton": {
      default: ({ sku }) => React.createElement("button", { type: "button", "data-add-sku": sku }, "+"),
    },
    "@/components/account/AccountNavButton": { default: () => null },
    "@/components/MobileNavigation": { default: () => null },
    "@/components/CatalogImage": { default: ({ alt }) => React.createElement("img", { alt }) },
    "@/lib/catalogImages": { catalogImageVariant: () => undefined },
  });

  // inquire_only wins even when inStock is true or false
  for (const inStock of [false, true]) {
    const badgeHtml = renderToStaticMarkup(
      React.createElement(ui.StockBadge, {
        inStock,
        stockQty: inStock ? 5 : 0,
        spec: { is_supplier_item: true, supplier_stock_mode: "inquire_only" },
      }),
    );
    assert.ok(badgeHtml.includes("✦ สอบถามสต็อก"), `Expected inquire_only badge, got ${badgeHtml}`);
    assert.ok(!badgeHtml.includes("✦ สั่งผลิต"));
    assert.ok(!badgeHtml.includes("● พร้อมจัดส่ง"));
    assert.ok(!badgeHtml.includes("● พร้อมส่ง"));
  }

  // Existing modes remain unchanged
  assert.ok(
    renderToStaticMarkup(
      React.createElement(ui.StockBadge, {
        inStock: false,
        stockQty: 0,
        spec: { is_supplier_item: true, supplier_stock_mode: "backorder" },
      }),
    ).includes("✦ สั่งจอง / สอบถามสต็อก"),
  );
  assert.ok(
    renderToStaticMarkup(
      React.createElement(ui.StockBadge, {
        inStock: true,
        stockQty: 99,
        spec: { is_supplier_item: true, supplier_stock_mode: "in_stock_unbounded" },
      }),
    ).includes("● พร้อมจัดส่ง"),
  );
  assert.ok(
    renderToStaticMarkup(
      React.createElement(ui.StockBadge, {
        inStock: true,
        stockQty: 12,
        spec: null,
      }),
    ).includes("● พร้อมส่ง"),
  );

  // ProductCard renders ✦ สอบถามสต็อก + -35% discount badge + active add-to-cart button
  const cardHtml = renderToStaticMarkup(
    React.createElement(ui.ProductCard, {
      p: {
        id: "ctc-1",
        sku: "CTC-AT-100",
        name_th: "เครื่องเจียรลม CTC AT-100",
        price: 3750,
        discount_type: "fixed",
        discount_value: 1300,
        unit: "เครื่อง",
        images: ["https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/suppliers/ctcthai/test.jpg"],
        spec: { is_supplier_item: true, supplier_stock_mode: "inquire_only" },
        in_stock: false,
        stock_qty: 0,
        min_order_qty: 1,
      },
    }),
  );
  assert.ok(cardHtml.includes("✦ สอบถามสต็อก"));
  assert.ok(cardHtml.includes("-35%"));
  assert.ok(cardHtml.includes('data-add-sku="CTC-AT-100"'));
});

test("ProductShowcaseDetails and GroupShowcase handle inquire_only stock status while preserving cart CTAs", () => {
  const detailsSrc = read("apps/storefront/components/ProductShowcaseDetails.tsx");
  assert.ok(detailsSrc.includes('supplier_stock_mode === "inquire_only"'));
  assert.ok(detailsSrc.includes("✦ สอบถามสต็อก (ยืนยันสต็อกและกำหนดส่งในใบเสนอราคา)"));
  assert.ok(detailsSrc.includes("<AddToCartButton"));

  const groupSrc = read("apps/storefront/components/GroupShowcase.tsx");
  assert.ok(groupSrc.includes('stockMode === "inquire_only"'));
  assert.ok(groupSrc.includes('p.spec?.supplier_stock_mode === "inquire_only"'));
  assert.ok(groupSrc.includes("✦ สอบถามสต็อก (ยืนยันราคาและกำหนดส่งในใบเสนอราคา)"));
  assert.ok(groupSrc.includes("+ หยิบใส่ตะกร้าใบเสนอราคา"));

  const viewsSrc = read("apps/storefront/components/ProductViews.tsx");
  assert.ok(viewsSrc.includes('supplier_stock_mode === "inquire_only"'));
  assert.ok(viewsSrc.includes("✦ สอบถามสต็อก"));
});

test("lnwshopHtmlAdapter and ingest preserve inquire_only mode and scrub partner domains", () => {
  const pricing = loadTs("supabase/functions/sync-supplier-catalog/pricing.ts");
  const ingest = loadTs("supabase/functions/sync-supplier-catalog/ingest.ts", {
    "./pricing.ts": pricing,
  });
  const lnw = loadTs("supabase/functions/sync-supplier-catalog/adapters/lnwshop-html.ts", {
    "../pricing.ts": pricing,
  });

  const sampleHtml = `
    <html>
      <head>
        <title>เครื่องขัดกระดาษทรายลม TW KZ-5540S | ctcthai.com</title>
        <link rel="shortcut icon" href="https://cr.lnwfile.com/_/cr/_raw/rd/6f/yl.jpg" />
        <script type="application/ld+json">
          {
            "@type": "Product",
            "name": "เครื่องขัดกระดาษทรายลม (3x4\\") tw kz-5540s",
            "sku": "TW/KZ-5540S",
            "brand": { "name": "tw" },
            "image": ["https://a.lnwfile.com/_/a/_raw/ab/cd/1.jpg"],
            "offers": { "price": "4200" }
          }
        </script>
      </head>
      <body>
        <div class="banner"><img class="gadgetImage" src="https://cr.lnwfile.com/_/cr/_raw/3z/je/o2.jpg" /></div>
        <table><tr><td class="mceContentBody"><div class="shrink_able_content">
          <p>&bull; ความเร็วรอบ 10,000 RPM</p>
          <p>&bull; เหมาะกับงานเครื่องขัดแฮไลน์และขัดโลหะ</p>
          <p>สั่งซื้อที่ https://www.ctcthai.com/product/123</p>
          <p>สนใจ ติดต่อ-สอบถาม</p>
          <p>ไอดีไลน์:coeternity2010</p>
          <p>มือถือ 094-5656998</p>
          <p>เบอร์โทร 02-3853598</p>
          <p>COETERNITY CO.,LTD.</p>
          <img src="https://a.lnwfile.com/_/a/_raw/ef/gh/2.jpg" />
        </div></td></tr></table>
        <script>
          window.__DATA__ = {"attrs":[{"name":"ความเร็วรอบ","value":"10,000","unit":"RPM"}],"category":{"id":14}};
        </script>
      </body>
    </html>
  `;

  const parsed = lnw.parseLnwshopProductHtml(sampleHtml, {
    externalId: "123",
    sourceUrl: "https://www.ctcthai.com/product/123",
    externalCategoryIds: ["2", "14"],
    skuPrefix: "CTC-",
    includeGallery: true,
  });
  assert.ok(parsed);
  assert.equal(parsed.sku, "CTC-TW-KZ-5540S");
  assert.equal(parsed.brand, "TW");
  assert.equal(parsed.webSalePrice, 4200);
  assert.equal(parsed.stockQty, 0);
  assert.equal(parsed.stockMode, "inquire_only");
  assert.equal(parsed.externalCategoryIds[0], "14");
  assert.equal(parsed.imageUrls.length, 2);
  assert.ok(!parsed.imageUrls.some((u) => u.includes("yl.jpg") || u.includes("o2.jpg")));
  assert.ok(!parsed.descriptionTh.includes("ctcthai.com"));
  assert.ok(!parsed.descriptionTh.includes("&bull;"));
  assert.ok(parsed.descriptionTh.includes("• ความเร็วรอบ 10,000 RPM"));
  assert.ok(parsed.descriptionTh.includes("เครื่องขัดแฮไลน์"));
  assert.ok(!parsed.descriptionTh.includes("สนใจ ติดต่อ-สอบถาม"));
  assert.ok(!parsed.descriptionTh.includes("coeternity2010"));
  assert.ok(!parsed.descriptionTh.includes("094-5656998"));
  assert.ok(!parsed.descriptionTh.includes("02-3853598"));
  assert.ok(!/coeternity/i.test(parsed.descriptionTh));
  assert.equal(parsed.attributes["ความเร็วรอบ"], "10,000 RPM");

  const ingested = ingest.normalizeIngestBatchItem(
    {
      ...parsed,
      mirroredImageUrls: [
        "https://a.lnwfile.com/_/a/_raw/ab/cd/1.jpg",
        "https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/suppliers/ctcthai/test.jpg",
      ],
    },
    "CTC-",
    "https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/",
  );
  assert.ok(ingested);
  assert.equal(ingested.item.stockMode, "inquire_only");
  assert.deepEqual([...ingested.mirroredImageUrls], [
    "https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/suppliers/ctcthai/test.jpg",
  ]);
});
