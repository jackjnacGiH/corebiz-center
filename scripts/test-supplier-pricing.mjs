import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { PGlite } from "@electric-sql/pglite";
import {
  buildBilingualTitles,
  computeSupplierPrice,
  decodeHtmlEntities,
  pickSupplierSourcePrice,
  sanitizeSupplierSku,
  sanitizeSupplierText,
  stripHtmlToText,
} from "../supabase/functions/sync-supplier-catalog/pricing.ts";
import {
  normalizeWcStoreProduct,
  parseWebSalePriceFromHtml,
} from "../supabase/functions/sync-supplier-catalog/adapters/woocommerce-store-api.ts";
import {
  buildProductGroupPlans,
  deriveFamilyTitle,
} from "../supabase/functions/sync-supplier-catalog/grouping.ts";
import {
  extractImageExtension,
  MAX_UPLOAD_IMAGE_BYTES,
  normalizeExternalImageUrl,
  validateUploadImagePayload,
} from "../supabase/functions/sync-supplier-catalog/images.ts";
import { normalizeIngestBatchItem } from "../supabase/functions/sync-supplier-catalog/ingest.ts";

const SUNRISE_CFG = {
  markup_percent: 80,
  discount_percent: 15,
  price_rounding_step: 10,
  price_rounding_mode: "ceil",
  cost_discount_percent: 0,
};

test("computeSupplierPrice matches locked Sunrise pricing vectors", () => {
  const cases = [
    [1000, 1800, 15, 1530],
    [1005, 1810, 15, 1538.5],
    [350, 630, 15, 535.5],
    [28, 60, 15, 51],
  ];

  for (const [sourcePrice, expectedList, expectedDisc, expectedNet] of cases) {
    const res = computeSupplierPrice(sourcePrice, SUNRISE_CFG);
    assert.equal(res.price, expectedList);
    assert.equal(res.discount_type, "percent");
    assert.equal(res.discount_value, expectedDisc);
    assert.equal(res.net_price, expectedNet);
    assert.equal(res.cost, sourcePrice);
  }

  // IEEE-754 floating-point boundary check: 100 * 1.1 = 110.00000000000001 must stay 110
  const fpSafe = computeSupplierPrice(100, {
    markup_percent: 10,
    discount_percent: 0,
    price_rounding_step: 10,
    price_rounding_mode: "ceil",
    cost_discount_percent: 5,
  });
  assert.equal(fpSafe.price, 110);
  assert.equal(fpSafe.discount_type, "fixed");
  assert.equal(fpSafe.discount_value, 0);
  assert.equal(fpSafe.cost, 95);

  assert.equal(pickSupplierSourcePrice(9100, 7280, "list_price"), 9100);
  assert.equal(pickSupplierSourcePrice(9100, 7280, "web_sale_price"), 7280);
  assert.equal(pickSupplierSourcePrice(9100, null, "web_sale_price"), 9100);
});

test("sanitizeSupplierSku & text sanitization handle HTML entities, slashes, whitespace, and partner leaks", () => {
  assert.equal(
    sanitizeSupplierSku("32AS3-120J8VT-5 40x25x10-15&#215;10", "SR-"),
    "SR-32AS3-120J8VT-5-40x25x10-15x10",
  );
  assert.equal(sanitizeSupplierSku("32A/24QB  102x19x12.7", "SR-"), "SR-32A-24QB-102x19x12.7");
  assert.equal(sanitizeSupplierSku("SR-16UTR-70", "SR-"), "SR-16UTR-70");
  assert.equal(sanitizeSupplierSku("sr-16UTR-70", "SR-"), "SR-16UTR-70");
  assert.equal(sanitizeSupplierSku("", "SR-"), "");

  assert.equal(decodeHtmlEntities("A &amp; B &#215; C"), "A & B \u00d7 C");
  assert.equal(stripHtmlToText("<p>Hello<br/>World</p>"), "Hello\nWorld");
  assert.equal(
    sanitizeSupplierText("ดูเพิ่มเติมที่ https://sunrise.co.th/product/x จาก Sunrise Thailand"),
    "ดูเพิ่มเติมที่ จาก Thailand",
  );
});

test("buildBilingualTitles prepends Thai category for English titles and avoids duplicating Thai titles", () => {
  assert.deepEqual(
    buildBilingualTitles("BORIDE Polishing Stone GOLDEN STAR #800", "หินขัดแม่พิมพ์"),
    {
      nameTh: "หินขัดแม่พิมพ์ BORIDE Polishing Stone GOLDEN STAR #800",
      nameEn: "BORIDE Polishing Stone GOLDEN STAR #800",
    },
  );
  assert.deepEqual(
    buildBilingualTitles("ตะไบลมช่วงชัก 0.7มม UTR-70", "เครื่องมือลม"),
    {
      nameTh: "ตะไบลมช่วงชัก 0.7มม UTR-70",
      nameEn: null,
    },
  );
  assert.deepEqual(
    buildBilingualTitles("Resin Bond Wheel", ""),
    {
      nameTh: "Resin Bond Wheel",
      nameEn: "Resin Bond Wheel",
    },
  );
});

test("normalizeWcStoreProduct parses prices, <ins> web sale, stock modes, brand, and skips invalid rows", () => {
  assert.equal(
    normalizeWcStoreProduct({ id: 1, sku: "", prices: { price: "10000" } }, "SR-"),
    null,
  );
  assert.equal(
    normalizeWcStoreProduct({ id: 2, sku: "FREE-PDF", prices: { price: "0" } }, "SR-"),
    null,
  );

  assert.equal(
    parseWebSalePriceFromHtml('<del><span>9,100.00</span></del> <ins><span>7,280.00</span></ins>'),
    7280,
  );

  const exactStock = normalizeWcStoreProduct(
    {
      id: 113526,
      sku: "16UTR-70",
      name: "เครื่องขัดอัลตร้าโซนิค 16UTR-70",
      permalink: "https://sunrise.co.th/product/16utr-70/",
      description: "<p>รายละเอียดสินค้า https://sunrise.co.th/wp-content/a.pdf</p>",
      price_html: "<del>9,100.00</del> <ins>7,280.00</ins>",
      prices: { price: "910000", regular_price: "910000", currency_minor_unit: 2 },
      is_in_stock: true,
      is_on_backorder: false,
      add_to_cart: { maximum: 12 },
      categories: [{ id: 124 }],
      tags: [{ slug: "dg02", name: "dg02" }, { slug: "hide", name: "hide" }, { slug: "besdia", name: "Besdia" }],
      attributes: [{ name: "Brand", taxonomy: "pa_brand", terms: [{ name: "Besdia" }] }],
      images: [{ src: "https://sunrise.co.th/wp-content/uploads/หินเจียร.jpg" }],
    },
    "SR-",
  );
  assert.ok(exactStock);
  assert.equal(exactStock.sku, "SR-16UTR-70");
  assert.equal(exactStock.listPrice, 9100);
  assert.equal(exactStock.webSalePrice, 7280);
  assert.equal(exactStock.stockQty, 12);
  assert.equal(exactStock.stockMode, "exact");
  assert.equal(exactStock.brand, "Besdia");
  assert.deepEqual(exactStock.rawTags, ["Besdia"]);
  assert.ok(!String(exactStock.descriptionTh ?? "").includes("sunrise.co.th"));

  const unbounded = normalizeWcStoreProduct(
    {
      id: 200,
      sku: "GW-100",
      name: "Grinding Wheel",
      prices: { price: "100000", regular_price: "100000", currency_minor_unit: 2 },
      is_in_stock: true,
      is_on_backorder: false,
      add_to_cart: { maximum: 9999 },
      categories: [{ id: 115 }],
    },
    "SR-",
  );
  assert.equal(unbounded?.stockQty, 99);
  assert.equal(unbounded?.stockMode, "in_stock_unbounded");

  const backorder = normalizeWcStoreProduct(
    {
      id: 201,
      sku: "GW-BO",
      name: "Backorder Wheel",
      prices: { price: "50000", regular_price: "50000", currency_minor_unit: 2 },
      is_in_stock: true,
      is_on_backorder: true,
      add_to_cart: { maximum: 9999 },
      categories: [{ id: 115 }],
    },
    "SR-",
  );
  assert.equal(backorder?.stockQty, 0);
  assert.equal(backorder?.stockMode, "backorder");
});

test("image URL normalization & deterministic product grouping work cleanly", () => {
  const encoded = normalizeExternalImageUrl("https://sunrise.co.th/wp-content/uploads/หินเจียร 01.jpg");
  assert.equal(
    encoded,
    "https://sunrise.co.th/wp-content/uploads/%E0%B8%AB%E0%B8%B4%E0%B8%99%E0%B9%80%E0%B8%88%E0%B8%B5%E0%B8%A2%E0%B8%A3%2001.jpg",
  );
  assert.equal(extractImageExtension(encoded), "jpg");

  assert.equal(
    deriveFamilyTitle(
      ["หินเจียรสีขาว WA #60 180x13x31.75", "หินเจียรสีขาว WA #80 180x13x31.75"],
      "NORTON",
    ),
    "หินเจียรสีขาว WA",
  );

  const plans = buildProductGroupPlans("sunrise", [
    {
      sku: "SR-A1",
      nameTh: "หินเจียร Boride AM-2 #120",
      brand: "Boride",
      categorySlug: "polishing-stones",
      primaryImageHash: "abc123",
      coverImageUrl: "https://cdn.example/abc123.jpg",
    },
    {
      sku: "SR-A2",
      nameTh: "หินเจียร Boride AM-2 #220",
      brand: "Boride",
      categorySlug: "polishing-stones",
      primaryImageHash: "abc123",
      coverImageUrl: "https://cdn.example/abc123.jpg",
    },
    {
      sku: "SR-SINGLE",
      nameTh: "หินเจียรเดี่ยว",
      brand: "Boride",
      categorySlug: "grinding-wheels",
      primaryImageHash: "xyz999",
      coverImageUrl: "https://cdn.example/xyz999.jpg",
    },
  ]);
  assert.equal(plans.length, 1);
  assert.deepEqual(plans[0].skus, ["SR-A1", "SR-A2"]);
  assert.equal(plans[0].name, "หินเจียร Boride AM-2");
});

test("upload_image validation rejects bad filenames, non-images, and >5MB payloads", () => {
  const validHash = "a".repeat(40);
  const smallBase64 = Buffer.from("fake-jpeg-bytes").toString("base64");

  const ok = validateUploadImagePayload({
    supplier_code: "sunrise",
    filename: `${validHash}.jpg`,
    content_type: "image/jpeg",
    base64: smallBase64,
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.filename, `${validHash}.jpg`);
    assert.equal(ok.contentType, "image/jpeg");
    assert.equal(ok.bytes.byteLength, 15);
  }

  assert.deepEqual(
    validateUploadImagePayload({
      supplier_code: "sunrise",
      filename: "../escape.jpg",
      content_type: "image/jpeg",
      base64: smallBase64,
    }),
    { ok: false, error: "invalid_filename" },
  );

  assert.deepEqual(
    validateUploadImagePayload({
      supplier_code: "sunrise",
      filename: `${validHash}.svg`,
      content_type: "image/svg+xml",
      base64: smallBase64,
    }),
    { ok: false, error: "invalid_filename" },
  );

  assert.deepEqual(
    validateUploadImagePayload({
      supplier_code: "sunrise",
      filename: `${validHash}.png`,
      content_type: "text/html",
      base64: smallBase64,
    }),
    { ok: false, error: "invalid_content_type" },
  );

  const oversized = Buffer.alloc(MAX_UPLOAD_IMAGE_BYTES + 1, 1).toString("base64");
  assert.deepEqual(
    validateUploadImagePayload({
      supplier_code: "sunrise",
      filename: `${validHash}.jpg`,
      content_type: "image/jpeg",
      base64: oversized,
    }),
    { ok: false, error: "image_too_large" },
  );
});

test("ingest_batch normalization sanitizes SKUs, scrubs partner leaks, and filters unmirrored URLs", () => {
  const validHash = "b".repeat(40);
  const storagePrefix = "https://owoedccmuqnzdtxvywgt.supabase.co/storage/v1/object/public/products/";
  const normalized = normalizeIngestBatchItem(
    {
      externalId: "12345",
      externalSku: "32A/46K 100&#215;16",
      sku: "SR-32A-46K-100x16",
      nameTh: "หินเจียร Sunrise 100x16",
      descriptionTh: "ข้อมูลจาก https://sunrise.co.th/product/abc",
      brand: "CGW",
      listPrice: 500,
      webSalePrice: 400,
      stockQty: 12,
      stockMode: "exact",
      externalCategoryIds: ["115"],
      mirroredImageUrls: [
        `${storagePrefix}suppliers/sunrise/${validHash}.jpg`,
        "https://sunrise.co.th/wp-content/uploads/leak.jpg",
      ],
      primaryImageHash: validHash,
    },
    "SR-",
    storagePrefix,
  );

  assert.ok(normalized);
  assert.equal(normalized.item.sku, "SR-32A-46K-100x16");
  assert.ok(!normalized.item.nameTh.toLowerCase().includes("sunrise"));
  assert.ok(!String(normalized.item.descriptionTh ?? "").includes("sunrise.co.th"));
  assert.deepEqual(normalized.mirroredImageUrls, [`${storagePrefix}suppliers/sunrise/${validHash}.jpg`]);
  assert.equal(normalized.primaryImageHash, validHash);

  assert.equal(
    normalizeIngestBatchItem({ externalSku: "FREE", listPrice: 0 }, "SR-", storagePrefix),
    null,
  );
});

test("storefront-quote enforces Max-Discount rule (never stacks tier on top of product discount)", async () => {
  const tsModule = await import("typescript");
  const ts = tsModule.default ?? tsModule;
  const compiled = ts.transpileModule(
    readFileSync(new URL("../supabase/functions/storefront-quote/index.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;

  async function runQuote({ tierDiscountPercent, product }) {
    let handler;
    let capturedRpc = null;
    const db = {
      auth: { getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }) },
      from: (table) => {
        const filters = [];
        const builder = {
          select: () => builder,
          eq: (col, val) => { filters.push([col, val]); return builder; },
          in: () => builder,
          maybeSingle: async () => {
            if (table === "customer_contacts") return { data: { customer_id: "cust-1", verified: true }, error: null };
            if (table === "customers") return { data: { tier: "member" }, error: null };
            if (table === "tier_benefits") return { data: { label: "TierTest", discount_percent: tierDiscountPercent }, error: null };
            return { data: null, error: null };
          },
          then: (resolve) => resolve({ data: table === "products" ? [product] : [], error: null }),
        };
        return builder;
      },
      rpc: async (name, args) => {
        capturedRpc = { name, args };
        return { data: { id: "q-1", code: "QT-MAX-1" }, error: null };
      },
    };
    runInNewContext(compiled, {
      exports: {}, Request, Response, Map, Date, Math, JSON, Number, String,
      Deno: { env: { get: () => "test" }, serve: (cb) => { handler = cb; } },
      require: (name) => {
        if (name === "jsr:@supabase/functions-js/edge-runtime.d.ts") return {};
        if (name.includes("supabase-js")) return { createClient: () => db };
        throw new Error(`Unexpected import: ${name}`);
      },
    });
    const res = await handler(
      new Request("https://test.invalid/storefront-quote", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer member-jwt" },
        body: JSON.stringify({
          items: [{ sku: product.sku, qty: 2 }],
          contact: { name: "Test", phone: "0800000000" },
        }),
      }),
    );
    return { status: res.status, capturedRpc };
  }

  // Case 1: Product -15% beats Silver -5% -> net unit 1530, header discount 0
  const silverVsSupplier = await runQuote({
    tierDiscountPercent: 5,
    product: {
      id: "p1", sku: "SR-1000", name_th: "หินเจียร", unit: "ชิ้น",
      price: 1800, discount_type: "percent", discount_value: 15, min_order_qty: 1, status: "active",
    },
  });
  assert.equal(silverVsSupplier.status, 200);
  assert.equal(silverVsSupplier.capturedRpc.args.p_items[0].unit_price, 1530);
  assert.equal(silverVsSupplier.capturedRpc.args.p_items[0].total, 3060);
  assert.equal(silverVsSupplier.capturedRpc.args.p_discount, 0);

  // Case 2: VIP -20% beats Product -15% -> net unit 1440, header discount 0
  const vipVsSupplier = await runQuote({
    tierDiscountPercent: 20,
    product: {
      id: "p1", sku: "SR-1000", name_th: "หินเจียร", unit: "ชิ้น",
      price: 1800, discount_type: "percent", discount_value: 15, min_order_qty: 1, status: "active",
    },
  });
  assert.equal(vipVsSupplier.status, 200);
  assert.equal(vipVsSupplier.capturedRpc.args.p_items[0].unit_price, 1440);
  assert.equal(vipVsSupplier.capturedRpc.args.p_items[0].total, 2880);
  assert.equal(vipVsSupplier.capturedRpc.args.p_discount, 0);
});

test("migration 20261217120000 is idempotent in PGlite and enforces zero anon access", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table auth.users(id uuid primary key);
      create table public.profiles(id uuid primary key, role text, is_active boolean default true);
      insert into public.profiles(id, role, is_active) values
        ('00000000-0000-4000-8000-000000000001', 'staff', true),
        ('00000000-0000-4000-8000-000000000002', 'customer', true);
      create function public.is_staff() returns boolean language sql stable security definer as $$
        select exists(select 1 from public.profiles where id=auth.uid() and is_active and role in ('owner','admin','staff'))
      $$;
      create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
      create table public.categories(id uuid primary key default gen_random_uuid(), parent_id uuid references public.categories, slug text unique not null, name_th text not null, name_en text, description text, icon text, sort_order int default 0, is_active boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
      create table public.warehouses(id uuid primary key default gen_random_uuid(), code text unique not null, name text not null, address text, is_default boolean not null default false, is_active boolean not null default true, created_at timestamptz not null default now());
      create table public.products(id uuid primary key default gen_random_uuid(), sku text unique not null, name_th text not null, name_en text, brand text, unit text default 'pcs', min_order_qty int default 1, status text default 'active');
      create table public.storefront_stock_totals(product_id uuid primary key references public.products(id) on delete cascade, stock_qty bigint not null default 0, updated_at timestamptz not null default now());
    `);

    const sql = readFileSync(
      new URL("../supabase/migrations/20261217120000_multi_supplier_catalog_sync.sql", import.meta.url),
      "utf8",
    );
    await db.exec(sql);
    await db.exec(sql);

    const maps = await db.query("select external_category_id, priority from public.supplier_category_maps");
    assert.equal(maps.rows.length, 11);
    assert.equal(maps.rows.find((r) => r.external_category_id === "114").priority, 10);
    assert.equal(maps.rows.find((r) => r.external_category_id === "117").priority, 20);

    // Anon must be denied on all 4 supplier tables
    await db.exec("set role anon;");
    for (const t of ["supplier_sources", "supplier_category_maps", "supplier_product_links", "supplier_sync_runs"]) {
      await assert.rejects(db.query(`select * from public.${t}`), /permission denied/);
    }
    await db.exec("reset role;");

    // Authenticated customer gets 0 rows (RLS blocks)
    await db.exec("select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', false); set role authenticated;");
    assert.equal((await db.query("select * from public.supplier_sources")).rows.length, 0);
    await db.exec("reset role;");

    // Authenticated staff can read supplier_sources
    await db.exec("select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false); set role authenticated;");
    assert.equal((await db.query("select code from public.supplier_sources")).rows[0].code, "sunrise");
    await db.exec("reset role;");
  } finally {
    await db.close();
  }
});
