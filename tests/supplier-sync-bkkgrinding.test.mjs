import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const root = new URL("../", import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), "utf8");

function loadTs(rel, deps = {}) {
  const exports = {};
  const code = ts.transpileModule(read(rel), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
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
    Uint8Array,
    TextEncoder,
    encodeURIComponent,
    decodeURIComponent,
    atob,
    console,
    crypto,
    AbortSignal,
    URL,
    fetch: async () => { throw new Error("unexpected_network"); },
    require: (key) => {
      if (key in deps) return deps[key];
      throw new Error(`Unexpected import: ${key}`);
    },
  });
  return exports;
}

const pricing = loadTs("supabase/functions/sync-supplier-catalog/pricing.ts");
const images = loadTs("supabase/functions/sync-supplier-catalog/images.ts");
const ingest = loadTs("supabase/functions/sync-supplier-catalog/ingest.ts", {
  "./pricing.ts": pricing,
});
const magento2 = loadTs("supabase/functions/sync-supplier-catalog/adapters/magento2-html.ts", {
  "../pricing.ts": pricing,
});

test("bkkgrinding pricing (+50% ceil-10 list, -20% ceil-10 net) and Sunrise/CTC non-regression", () => {
  const bkkConfig = {
    price_basis: "list_price",
    markup_percent: 50,
    discount_percent: 20,
    price_rounding_step: 10,
    price_rounding_mode: "ceil",
    net_price_rounding_step: 10,
    net_price_rounding_mode: "ceil",
    cost_discount_percent: 0,
  };

  const sample = pricing.computeSupplierPrice(3424, bkkConfig);
  assert.equal(sample.price, 5150);
  assert.equal(sample.net_price, 4120);
  assert.equal(sample.discount_type, "fixed");
  assert.equal(sample.discount_value, 1030);
  assert.equal(sample.cost, 3424);

  const exact = pricing.computeSupplierPrice(1000, bkkConfig);
  assert.equal(exact.price, 1500);
  assert.equal(exact.net_price, 1200);
  assert.equal(exact.discount_type, "fixed");
  assert.equal(exact.discount_value, 300);

  const sunrise = pricing.computeSupplierPrice(1000, {
    markup_percent: 80,
    discount_percent: 15,
    price_rounding_step: 10,
    price_rounding_mode: "ceil",
    cost_discount_percent: 0,
  });
  assert.equal(sunrise.price, 1800);
  assert.equal(sunrise.discount_type, "percent");
  assert.equal(sunrise.discount_value, 15);
  assert.equal(sunrise.net_price, 1530);

  const ctc = pricing.computeSupplierPrice(4200, {
    markup_percent: 50,
    discount_percent: 35,
    price_rounding_step: 50,
    price_rounding_mode: "ceil",
    net_price_rounding_step: 50,
    net_price_rounding_mode: "ceil",
    cost_discount_percent: 0,
  });
  assert.equal(ctc.price, 6300);
  assert.equal(ctc.discount_type, "fixed");
  assert.equal(ctc.discount_value, 2200);
  assert.equal(ctc.net_price, 4100);
});

test("magento2HtmlAdapter handles UTF-8 Thai URLs, simple products, full-res 0211b20b dedup, and text scrubbing", () => {
  const encoded = magento2.encodeMagentoUrl(
    "https://xn--12cmd3dk3a4acg0f1eo5a7if.com/index.php/3 นิ้ว 75x13x31.75 เบอร์ 24 หินเจียรราบ สีเทา.html",
  );
  assert.equal(
    encoded,
    "https://xn--12cmd3dk3a4acg0f1eo5a7if.com/index.php/3%20%E0%B8%99%E0%B8%B4%E0%B9%89%E0%B8%A7%2075x13x31.75%20%E0%B9%80%E0%B8%9A%E0%B8%AD%E0%B8%A3%E0%B9%8C%2024%20%E0%B8%AB%E0%B8%B4%E0%B8%99%E0%B9%80%E0%B8%88%E0%B8%B5%E0%B8%A2%E0%B8%A3%E0%B8%A3%E0%B8%B2%E0%B8%9A%20%E0%B8%AA%E0%B8%B5%E0%B9%80%E0%B8%97%E0%B8%B2.html",
  );
  assert.equal(magento2.encodeMagentoUrl(encoded), encoded);

  const simpleHtml = `
    <html>
      <body>
        <h2 class="page-title"><span class="base" data-ui-id="page-title-wrapper">10 นิ้ว 255x25x31.75 มิล. หินเจียรราบพรุน</span></h2>
        <div class="product-info-price">
          <div class="product attribute sku"><div class="value" itemprop="sku">9-2552531-PG46K-TL</div></div>
          <div class="price-box price-final_price" data-price-box="product-id-1355">
            <span id="product-price-1355" data-price-amount="3424" class="price-wrapper"></span>
          </div>
        </div>
        <div class="MagicToolboxContainer">
          <div id="mtImageContainer">
            <a href="https://xn--12cmd3dk3a4acg0f1eo5a7if.com/pub/media/catalog/product/cache/0211b20bc7cc3f8dcf3ba58303db7e4c/3/9/39092_0.jpg">
              <img src="https://xn--12cmd3dk3a4acg0f1eo5a7if.com/pub/media/catalog/product/cache/b095b5c16d63d754afeb9ebf8b9442f7/3/9/39092_0.jpg" />
            </a>
            <a href="https://xn--12cmd3dk3a4acg0f1eo5a7if.com/pub/media/catalog/product/cache/5dc9943f8a34c38aabe318a657eac70f/3/9/39092_0.jpg"></a>
            <a href="https://xn--12cmd3dk3a4acg0f1eo5a7if.com/pub/media/catalog/product/cache/0211b20bc7cc3f8dcf3ba58303db7e4c/1/2/121846_0.jpg"></a>
          </div>
        </div>
        <div class="product info detailed">
          <div class="product attribute description"><div class="value">
            หินเจียรคุณภาพสูงจาก กรุงเทพหินเจียร (https://xn--12cmd3dk3a4acg0f1eo5a7if.com)
            นี่คือราคามาตราฐาน กรุณา เข้าสู่ระบบ เพื่อดูราคาจริง
            โทร 081-2345678
            Line: @bkkgrinding
            Facebook: bkkgrinding
          </div></div>
          <table class="additional-attributes">
            <tr><th class="col label">สี</th><td class="col data">ม่วง</td></tr>
            <tr><th class="col label">แบรนด์</th><td class="col data">TRILLION</td></tr>
            <tr><th class="col label">ขนาด</th><td class="col data">255x25x31.75</td></tr>
            <tr><th class="col label">ความละเอียด(เบอร์)</th><td class="col data">46</td></tr>
            <tr><th class="col label">ประเทศผู้ผลิต</th><td class="col data">Taiwan</td></tr>
          </table>
        </div>
        <div class="block related"><span data-price-amount="480"></span></div>
      </body>
    </html>
  `;

  const parsed = magento2.parseMagento2ProductHtml(simpleHtml, {
    sourceUrl: "https://xn--12cmd3dk3a4acg0f1eo5a7if.com/index.php/9-2552531-pg46k-tl.html",
    externalCategoryIds: ["grinding-stone"],
    skuPrefix: "BKK-",
  });

  assert.equal(parsed.skippedCount, 0);
  assert.equal(parsed.items.length, 1);
  const item = parsed.items[0];
  assert.equal(item.sku, "BKK-9-2552531-PG46K-TL");
  assert.equal(item.listPrice, 3424);
  assert.equal(item.brand, "TRILLION");
  assert.equal(item.stockMode, "inquire_only");
  assert.equal(item.stockQty, 0);
  assert.deepEqual([...item.imageUrls], [
    "https://xn--12cmd3dk3a4acg0f1eo5a7if.com/pub/media/catalog/product/cache/0211b20bc7cc3f8dcf3ba58303db7e4c/3/9/39092_0.jpg",
    "https://xn--12cmd3dk3a4acg0f1eo5a7if.com/pub/media/catalog/product/cache/0211b20bc7cc3f8dcf3ba58303db7e4c/1/2/121846_0.jpg",
  ]);
  assert.ok(!item.descriptionTh.includes("กรุงเทพหินเจียร"));
  assert.ok(!item.descriptionTh.includes("xn--12cmd3dk3a4acg0f1eo5a7if"));
  assert.ok(!item.descriptionTh.includes("นี่คือราคามาตราฐาน"));
  assert.ok(!item.descriptionTh.includes("เพื่อดูราคาจริง"));
  assert.ok(!item.descriptionTh.includes("081-2345678"));
  assert.ok(!item.descriptionTh.includes("Facebook"));
  assert.ok(item.nameEn.includes("Grinding Wheels"));
  assert.ok(item.nameEn.includes("TRILLION"));
  assert.ok(item.nameEn.includes("#46"));

  const catHtml = `<a class="product-item-link" href="https://xn--12cmd3dk3a4acg0f1eo5a7if.com/index.php/หินถ้วยเฉียง phoenix 4' สีชมพู 4"(100x50x3.html">x</a>`;
  const catLinks = magento2.extractMagentoCategoryLinks(catHtml, "https://xn--12cmd3dk3a4acg0f1eo5a7if.com");
  assert.equal(catLinks.productUrls.length, 1);
  assert.ok(catLinks.productUrls[0].endsWith(".html"));

  const searchPageParsed = magento2.parseMagento2ProductHtml(
    `<html><body><span data-price-amount="102"></span><div>ผลการค้นหาสำหรับ</div></body></html>`,
    { sourceUrl: "https://xn--12cmd3dk3a4acg0f1eo5a7if.com/index.php/search", externalCategoryIds: ["cup-wheel"], skuPrefix: "BKK-" },
  );
  assert.equal(searchPageParsed.items.length, 0);
  assert.equal(searchPageParsed.skippedCount, 1);
});

test("magento2HtmlAdapter expands configurable variants from jsonConfig/spConfig and skips price<=0", () => {
  const configurableHtml = `
    <html>
      <body>
        <span class="base" data-ui-id="page-title-wrapper">หินถ้วยตรง สีเขียว 75x38x31.75</span>
        <div class="product-info-price">
          <div class="product attribute sku"><div class="value" itemprop="sku">9-6A753831-G</div></div>
          <div class="price-box" data-price-box="product-id-1018">
            <span data-price-amount="624"></span>
          </div>
        </div>
        <div id="mtImageContainer">
          <a href="https://xn--12cmd3dk3a4acg0f1eo5a7if.com/pub/media/catalog/product/cache/0211b20bc7cc3f8dcf3ba58303db7e4c/1/3/130693_0.jpg"></a>
        </div>
        <script type="text/x-magento-init">
        {
          "#product_addtocart_form": {
            "configurable": {
              "jsonConfig": {
                "productId": "1018",
                "attributes": {
                  "145": {
                    "id": "145",
                    "code": "wheel_grit_size",
                    "label": "ความละเอียด(เบอร์)",
                    "options": [
                      { "id": "16", "label": "46", "products": ["1016"] },
                      { "id": "17", "label": "60", "products": ["1017"] },
                      { "id": "18", "label": "80", "products": ["1019"] }
                    ]
                  }
                },
                "optionPrices": {
                  "1016": { "finalPrice": { "amount": 624 } },
                  "1017": { "finalPrice": { "amount": 700 } },
                  "1019": { "finalPrice": { "amount": 0 } }
                },
                "index": {
                  "1016": { "145": "16" },
                  "1017": { "145": "17" },
                  "1019": { "145": "18" }
                }
              }
            }
          }
        }
        </script>
      </body>
    </html>
  `;

  const parsed = magento2.parseMagento2ProductHtml(configurableHtml, {
    sourceUrl: "https://xn--12cmd3dk3a4acg0f1eo5a7if.com/index.php/9-6a753831-g.html",
    externalCategoryIds: ["grinding-stone", "cup-wheel"],
    skuPrefix: "BKK-",
  });

  assert.equal(parsed.skippedCount, 1);
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items[0].externalId, "1018-1016");
  assert.equal(parsed.items[0].sku, "BKK-9-6A753831-G-46");
  assert.equal(parsed.items[0].listPrice, 624);
  assert.equal(parsed.items[0].externalCategoryIds[0], "cup-wheel");
  assert.equal(parsed.items[1].externalId, "1018-1017");
  assert.equal(parsed.items[1].sku, "BKK-9-6A753831-G-60");
  assert.equal(parsed.items[1].listPrice, 700);
  assert.deepEqual([...parsed.items[0].imageUrls], [...parsed.items[1].imageUrls]);
});

test("images.ts SEO filename validation & ingest.ts domain filter", () => {
  const smallBase64 = Buffer.from("webp-bytes").toString("base64");
  const hexName = `${"a".repeat(40)}.jpg`;
  const seoName = "white-cup-wheel-75x38x31-131082.webp";

  assert.equal(
    images.validateUploadImagePayload({
      supplier_code: "bkkgrinding",
      filename: hexName,
      content_type: "image/jpeg",
      base64: smallBase64,
    }).ok,
    true,
  );

  const seoRes = images.validateUploadImagePayload({
    supplier_code: "bkkgrinding",
    filename: seoName,
    content_type: "image/webp",
    base64: smallBase64,
  });
  assert.equal(seoRes.ok, true);

  for (const bad of ["../escape.webp", "sub/dir.webp", "has.extra.dot.webp", "bad space.webp", ".webp"]) {
    const res = images.validateUploadImagePayload({
      supplier_code: "bkkgrinding",
      filename: bad,
      content_type: "image/webp",
      base64: smallBase64,
    });
    assert.equal(res.ok, false, `Expected invalid filename for ${bad}`);
  }

  const storagePrefix = "https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/";
  const ingested = ingest.normalizeIngestBatchItem(
    {
      externalId: "1355",
      externalSku: "9-2552531-PG46K-TL",
      sku: "BKK-9-2552531-PG46K-TL",
      nameTh: "หินเจียรราบ กรุงเทพหินเจียร",
      listPrice: 3424,
      stockQty: 0,
      stockMode: "inquire_only",
      mirroredImageUrls: [
        "https://xn--12cmd3dk3a4acg0f1eo5a7if.com/pub/media/catalog/product/a.jpg",
        `${storagePrefix}suppliers/bkkgrinding/${seoName}`,
      ],
      primaryImageHash: "white-cup-wheel-75x38x31-131082",
    },
    "BKK-",
    storagePrefix,
  );
  assert.ok(ingested);
  assert.ok(!ingested.item.nameTh.includes("กรุงเทพหินเจียร"));
  assert.deepEqual([...ingested.mirroredImageUrls], [
    `${storagePrefix}suppliers/bkkgrinding/${seoName}`,
  ]);
  assert.equal(ingested.primaryImageHash, "white-cup-wheel-75x38x31-131082");

  assert.equal(magento2.BKK_CATEGORY_INFO["carbide-grinding"].targetSlug, "grinding-wheels");
  assert.equal(magento2.BKK_CATEGORY_INFO["carbide-grinding"].priority, 30);
  assert.equal(magento2.BKK_CATEGORY_INFO["carbide-grinding"].nameEn, "Carbide Grinding Wheel");
});

test("deriveFamilyTitle preserves full descriptive Thai grinding wheel & stick titles", async () => {
  const grouping = await import("../supabase/functions/sync-supplier-catalog/grouping.ts");
  const title1 = grouping.deriveFamilyTitle([
    "10 นิ้ว 250x25x32 มิล. เบอร์80-100 หินเจียรราบ สีเขียว",
    "10 นิ้ว 255x25x25.4 เบอร์ 60 หินเจียรราบ สีขาว",
  ], "Phoenix");
  assert.ok(!/^10\s*นิ้ว$/u.test(title1), `Should not truncate to bare size, got: ${title1}`);
  assert.ok(title1.includes("หินเจียรราบ"), `Should retain product noun, got: ${title1}`);

  const title2 = grouping.deriveFamilyTitle([
    "หินแท่งสีขาว ขนาด 25x50x150 มิล. Phoenix เบอร์80-400",
    "หินแท่งสีขาว ขนาด 25x50x150 มิล. Phoenix เบอร์80-400 เบอร์ 220",
  ], "Phoenix");
  assert.ok(!/ขนาด\s*$/u.test(title2), `Should not leave dangling ขนาด, got: ${title2}`);
  assert.ok(title2.includes("25x50x150"), `Should keep stick dimensions, got: ${title2}`);
});
