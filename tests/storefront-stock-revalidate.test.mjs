import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { PGlite } from '@electric-sql/pglite';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const sql0076 = read('supabase/migrations/0076_storefront_view_security_invoker.sql');
const sqlSearch = read('supabase/migrations/20261008051614_audit_storefront_filtered_search.sql');
const sqlOptimize = read('supabase/migrations/20261215123000_optimize_storefront_stock_and_revalidate.sql');

const P1 = '00000000-0000-4000-8000-000000000011';
const P2 = '00000000-0000-4000-8000-000000000012';
const P_DRAFT = '00000000-0000-4000-8000-000000000013';
const P_EMPTY = '00000000-0000-4000-8000-000000000014';
const W1 = '00000000-0000-4000-8000-000000000101';
const W2 = '00000000-0000-4000-8000-000000000102';
const CAT1 = '00000000-0000-4000-8000-000000000201';
const GRP1 = '00000000-0000-4000-8000-000000000301';

function loadTs(rel, imports = {}, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(read(rel), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  runInNewContext(code, {
    exports,
    Set,
    Map,
    Array,
    Object,
    Headers,
    URL,
    ...globals,
    require: (key) => {
      if (key in imports) return imports[key];
      throw new Error(`Unexpected import: ${key}`);
    },
  });
  return exports;
}

async function createDbFixture() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;

    create schema net;
    create schema vault;

    create table vault.secrets (
      name text,
      secret text,
      created_at timestamptz not null default now()
    );
    create view vault.decrypted_secrets as
      select name, secret as decrypted_secret, created_at from vault.secrets;
    insert into vault.secrets(name, secret) values ('REVALIDATE_SECRET', 'test-revalidate-secret');

    create table public.http_post_log (
      id bigserial primary key,
      url text,
      headers jsonb,
      body jsonb
    );
    create function net.http_post(url text, headers jsonb, body jsonb)
    returns bigint
    language plpgsql
    as $$
    declare v_id bigint;
    begin
      insert into public.http_post_log(url, headers, body)
      values (url, headers, body)
      returning id into v_id;
      return v_id;
    end;
    $$;

    create table public.categories (
      id uuid primary key,
      slug text unique not null,
      name_th text not null,
      name_en text
    );
    create table public.product_groups (
      id uuid primary key,
      name text not null
    );
    create table public.products (
      id uuid primary key,
      sku text unique not null,
      name_th text not null,
      name_en text,
      description_th text,
      description_en text,
      category_id uuid references public.categories(id),
      group_id uuid references public.product_groups(id),
      brand text,
      unit text not null default 'ชิ้น',
      price numeric(12,2) not null default 0,
      cost numeric(12,2) default 0,
      discount_value numeric(12,2),
      discount_type text,
      weight_kg numeric(10,3),
      images jsonb not null default '[]'::jsonb,
      spec jsonb not null default '{}'::jsonb,
      tags text[] not null default '{}',
      feature_tags text[] not null default '{}',
      is_featured boolean not null default false,
      min_order_qty int not null default 1,
      status text not null default 'active',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create table public.inventory (
      id uuid primary key default gen_random_uuid(),
      product_id uuid not null references public.products(id) on delete cascade,
      warehouse_id uuid not null,
      quantity int not null default 0,
      shelf text,
      updated_at timestamptz not null default now(),
      unique (product_id, warehouse_id)
    );
    create table public.org_settings (
      id uuid primary key default gen_random_uuid(),
      business_name text not null
    );

    alter table public.categories enable row level security;
    alter table public.product_groups enable row level security;
    alter table public.products enable row level security;
    alter table public.inventory enable row level security;

    create policy categories_public_read on public.categories for select to anon, authenticated using (true);
    create policy groups_public_read on public.product_groups for select to anon, authenticated using (true);
    create policy products_public_read on public.products for select to anon, authenticated using (status = 'active');

    grant select on public.categories, public.product_groups to anon, authenticated;
    revoke select on public.products from anon;
    grant select (
      id, sku, name_th, name_en, description_th, description_en, category_id,
      brand, unit, price, weight_kg, images, spec, tags, status, is_featured,
      created_at, updated_at, feature_tags, discount_value, discount_type, group_id, min_order_qty
    ) on public.products to anon;
    grant select on public.products to authenticated;
    revoke all on public.inventory from public, anon, authenticated;

    insert into public.categories values ('${CAT1}', 'abrasives', 'ขัด ตัด เจียร', 'Abrasives');
    insert into public.product_groups values ('${GRP1}', 'DEERFOS SA331');
    insert into public.products(id, sku, name_th, category_id, group_id, price, status) values
      ('${P1}', 'SKU-001', 'กระดาษทราย SA331 #120', '${CAT1}', '${GRP1}', 10, 'active'),
      ('${P2}', 'SKU-002', 'ผ้าทราย PACO Y966 #80', '${CAT1}', '${GRP1}', 20, 'active'),
      ('${P_DRAFT}', 'SKU-DRAFT', 'สินค้ายังไม่เปิดขาย', '${CAT1}', null, 30, 'draft'),
      ('${P_EMPTY}', 'SKU-EMPTY', 'สินค้าสั่งผลิต', '${CAT1}', null, 40, 'active');

    insert into public.inventory(product_id, warehouse_id, quantity, shelf) values
      ('${P1}', '${W1}', 7, 'A1'),
      ('${P1}', '${W2}', 5, 'B2'),
      ('${P_DRAFT}', '${W1}', 99, 'Z9');
  `);

  // Simulate legacy out-of-band trigger from 20261208043105_apply_storefront_private_stock_cache.
  await db.exec(`
    create function public.legacy_storefront_stock_noop() returns trigger language plpgsql as $$ begin return null; end; $$;
    create trigger trg_inventory_sync_storefront_stock_total
      after insert or update or delete on public.inventory
      for each row execute function public.legacy_storefront_stock_noop();
  `);

  // Apply prior view & search function, then apply our new optimization migration.
  await db.exec(sql0076);
  await db.exec(sqlSearch);
  await db.exec(sqlOptimize);

  // Attach statement-level revalidate triggers matching prod (inventory, products, org_settings).
  await db.exec(`
    create trigger trg_inventory_revalidate
      after insert or update or delete on public.inventory
      for each statement execute function public.notify_storefront_revalidate();
    create trigger trg_products_revalidate
      after insert or update or delete on public.products
      for each statement execute function public.notify_storefront_revalidate();
    create trigger trg_org_settings_revalidate
      after insert or update or delete on public.org_settings
      for each statement execute function public.notify_storefront_revalidate();
  `);

  return db;
}

test('storefront_stock_totals trigger maintains exact totals across INSERT/UPDATE/DELETE, product_id moves, and cascades', async () => {
  const db = await createDbFixture();
  try {
    // 0. Legacy out-of-band stock-cache trigger was dropped so inventory writes don't double-maintain caches.
    const legacyTriggerCount = (await db.query(`
      select count(*)::int as n from pg_trigger
      where tgrelid = 'public.inventory'::regclass
        and tgname = 'trg_inventory_sync_storefront_stock_total'
        and not tgisinternal
    `)).rows[0].n;
    assert.equal(legacyTriggerCount, 0);

    // 1. Backfill from existing inventory.
    let rows = (await db.query(`select sku, in_stock, stock_qty::int from public.storefront_products order by sku`)).rows;
    assert.deepEqual(rows, [
      { sku: 'SKU-001', in_stock: true, stock_qty: 12 },
      { sku: 'SKU-002', in_stock: false, stock_qty: 0 },
      { sku: 'SKU-EMPTY', in_stock: false, stock_qty: 0 },
    ]);

    // 2. Backwards-compatible storefront_stock_qty(uuid) returns active total and 0 for draft/empty.
    assert.equal(Number((await db.query(`select public.storefront_stock_qty($1) as q`, [P1])).rows[0].q), 12);
    assert.equal(Number((await db.query(`select public.storefront_stock_qty($1) as q`, [P_DRAFT])).rows[0].q), 0);
    assert.equal(Number((await db.query(`select public.storefront_stock_qty($1) as q`, [P_EMPTY])).rows[0].q), 0);

    // 3. INSERT into inventory updates totals immediately.
    await db.query(`insert into public.inventory(product_id, warehouse_id, quantity) values ($1, $2, 15)`, [P2, W1]);
    rows = (await db.query(`select sku, in_stock, stock_qty::int from public.storefront_products where id = $1`, [P2])).rows;
    assert.deepEqual(rows, [{ sku: 'SKU-002', in_stock: true, stock_qty: 15 }]);

    // 4. UPDATE quantity & no-op non-quantity column update.
    await db.query(`update public.inventory set quantity = 3 where product_id = $1 and warehouse_id = $2`, [P1, W1]);
    assert.equal(Number((await db.query(`select stock_qty from public.storefront_products where id = $1`, [P1])).rows[0].stock_qty), 8);
    const beforeTs = (await db.query(`select updated_at from public.storefront_stock_totals where product_id = $1`, [P1])).rows[0].updated_at;
    await db.query(`update public.inventory set shelf = 'A9' where product_id = $1 and warehouse_id = $2`, [P1, W1]);
    const afterTs = (await db.query(`select updated_at from public.storefront_stock_totals where product_id = $1`, [P1])).rows[0].updated_at;
    assert.equal(afterTs.getTime(), beforeTs.getTime());

    // 5. UPDATE changing product_id recalculates BOTH old and new products.
    await db.query(`update public.inventory set product_id = $1 where product_id = $2 and warehouse_id = $3`, [P2, P1, W2]);
    assert.equal(Number((await db.query(`select stock_qty from public.storefront_products where id = $1`, [P1])).rows[0].stock_qty), 3);
    assert.equal(Number((await db.query(`select stock_qty from public.storefront_products where id = $1`, [P2])).rows[0].stock_qty), 20);

    // 6. DELETE last inventory row for P1 drops stock_qty to 0 and in_stock to false.
    await db.query(`delete from public.inventory where product_id = $1`, [P1]);
    rows = (await db.query(`select sku, in_stock, stock_qty::int from public.storefront_products where id = $1`, [P1])).rows;
    assert.deepEqual(rows, [{ sku: 'SKU-001', in_stock: false, stock_qty: 0 }]);
    assert.equal((await db.query(`select count(*)::int as n from public.storefront_stock_totals where product_id = $1`, [P1])).rows[0].n, 0);

    // 7. DELETE FROM public.products cascades cleanly without FK error from trigger.
    await db.query(`delete from public.products where id = $1`, [P2]);
    assert.equal((await db.query(`select count(*)::int as n from public.storefront_stock_totals where product_id = $1`, [P2])).rows[0].n, 0);

    // 8. search_storefront_products stays 100% compatible with the updated view.
    const found = (await db.query(`select sku, stock_qty::int from public.search_storefront_products('SA331', 0, 10)`)).rows;
    assert.deepEqual(found, [{ sku: 'SKU-001', stock_qty: 0 }]);
  } finally {
    await db.close();
  }
});

test('security_invoker view and RLS enforce active-only reads, deny writes/throttle/trigger execution to anon, and EXPLAIN shows zero per-row SECURITY DEFINER calls', async () => {
  const db = await createDbFixture();
  try {
    // Seed 500 active products + 1,000 inventory rows for realistic planner check.
    await db.exec(`
      insert into public.products(id, sku, name_th, category_id, price, status)
      select md5('bulk-p-' || i)::uuid, 'BULK-' || i, 'สินค้า ' || i, '${CAT1}', 10, 'active'
      from generate_series(1, 500) i;
      insert into public.inventory(product_id, warehouse_id, quantity)
      select md5('bulk-p-' || i)::uuid, '${W1}', i % 25
      from generate_series(1, 500) i;
      insert into public.inventory(product_id, warehouse_id, quantity)
      select md5('bulk-p-' || i)::uuid, '${W2}', (i % 7)
      from generate_series(1, 500) i;
      analyze public.products;
      analyze public.storefront_stock_totals;
    `);

    // Verify view has security_invoker = true.
    const relOptions = (await db.query(`
      select reloptions from pg_class
      where relnamespace = 'public'::regnamespace and relname = 'storefront_products'
    `)).rows[0].reloptions;
    assert.ok(relOptions?.includes('security_invoker=true'));

    await db.exec('set role anon');

    // Draft product stock is invisible via storefront_stock_totals and storefront_products.
    assert.equal((await db.query(`select count(*)::int as n from public.storefront_stock_totals where product_id = $1`, [P_DRAFT])).rows[0].n, 0);
    assert.equal((await db.query(`select count(*)::int as n from public.storefront_products where id = $1`, [P_DRAFT])).rows[0].n, 0);

    // anon cannot mutate summary table, read throttle table, or invoke internal trigger functions.
    await assert.rejects(db.query(`insert into public.storefront_stock_totals(product_id, stock_qty) values ($1, 1)`, [P_EMPTY]), /permission denied/);
    await assert.rejects(db.query(`update public.storefront_stock_totals set stock_qty = 0`), /permission denied/);
    await assert.rejects(db.query(`select * from public.storefront_revalidate_throttle`), /permission denied/);
    await assert.rejects(db.query(`select public.sync_storefront_stock_totals()`), /permission denied|triggers/);
    await assert.rejects(db.query(`select public.notify_storefront_revalidate()`), /permission denied|triggers/);

    // Measure BEFORE (0076 N+1 SECURITY DEFINER view) vs AFTER (20261215123000 join) on 503 active products + 1,000 inventory rows.
    const beforeDb = new PGlite();
    let beforeExecMs = 0;
    try {
      await beforeDb.exec(`
        create role anon; create role authenticated;
        create table public.categories (id uuid primary key, slug text unique not null, name_th text not null, name_en text);
        create table public.product_groups (id uuid primary key, name text not null);
        create table public.products (
          id uuid primary key, sku text unique not null, name_th text not null, name_en text,
          description_th text, description_en text, category_id uuid references public.categories(id),
          group_id uuid references public.product_groups(id), brand text, unit text not null default 'ชิ้น',
          price numeric(12,2) not null default 0, cost numeric(12,2) default 0, discount_value numeric(12,2),
          discount_type text, weight_kg numeric(10,3), images jsonb not null default '[]'::jsonb,
          spec jsonb not null default '{}'::jsonb, tags text[] not null default '{}',
          feature_tags text[] not null default '{}', is_featured boolean not null default false,
          min_order_qty int not null default 1, status text not null default 'active',
          created_at timestamptz not null default now(), updated_at timestamptz not null default now()
        );
        create table public.inventory (
          id uuid primary key default gen_random_uuid(), product_id uuid not null references public.products(id) on delete cascade,
          warehouse_id uuid not null, quantity int not null default 0, unique (product_id, warehouse_id)
        );
        create index idx_inventory_product_id on public.inventory(product_id);
        alter table public.products enable row level security;
        create policy products_public_read on public.products for select to anon, authenticated using (status = 'active');
        grant select on public.categories, public.product_groups, public.products to anon, authenticated;
        insert into public.categories values ('${CAT1}', 'abrasives', 'ขัด ตัด เจียร', 'Abrasives');
        insert into public.products(id, sku, name_th, category_id, price, status)
        select md5('bulk-p-' || i)::uuid, 'BULK-' || i, 'สินค้า ' || i, '${CAT1}', 10, 'active'
        from generate_series(1, 503) i;
        insert into public.inventory(product_id, warehouse_id, quantity)
        select md5('bulk-p-' || i)::uuid, '${W1}', i % 25 from generate_series(1, 503) i;
        insert into public.inventory(product_id, warehouse_id, quantity)
        select md5('bulk-p-' || i)::uuid, '${W2}', i % 7 from generate_series(1, 503) i;
        analyze public.products; analyze public.inventory;
      `);
      await beforeDb.exec(sql0076);
      await beforeDb.exec('set role anon');
      const beforePlan = (await beforeDb.query(`explain (analyze, format text) select * from public.storefront_products`)).rows
        .map((r) => r['QUERY PLAN']).join('\n');
      beforeExecMs = Number(beforePlan.match(/Execution Time:\s*([0-9.]+)\s*ms/)?.[1] ?? 0);
      await beforeDb.exec('reset role');
    } finally {
      await beforeDb.close();
    }

    // Verify EXPLAIN ANALYZE on full storefront_products scan AND single-SKU lookup as anon.
    const planLines = (await db.query(`explain (analyze, format text) select * from public.storefront_products`)).rows
      .map((r) => r['QUERY PLAN']);
    const plan = planLines.join('\n');
    const afterExecMs = Number(plan.match(/Execution Time:\s*([0-9.]+)\s*ms/)?.[1] ?? 0);
    assert.ok(plan.includes('storefront_stock_totals'), `Expected plan to join storefront_stock_totals:\n${plan}`);
    assert.ok(!plan.includes('storefront_stock_qty'), `Plan must not call storefront_stock_qty:\n${plan}`);
    // Any RLS SubPlan must be hashed and executed once (loops=1), never per-row.
    if (plan.includes('SubPlan')) {
      assert.ok(plan.includes('hashed SubPlan'), `Unexpected unhashed SubPlan:\n${plan}`);
    }
    const skuPlan = (await db.query(`explain (analyze, format text) select * from public.storefront_products where sku = 'BULK-42'`)).rows
      .map((r) => r['QUERY PLAN']).join('\n');
    assert.ok(skuPlan.includes('products_sku_key'), `Single-SKU lookup must use products_sku_key index:\n${skuPlan}`);
    assert.ok(!skuPlan.includes('storefront_stock_qty'), `Single-SKU plan must not call storefront_stock_qty:\n${skuPlan}`);
    console.log(`PGlite full-scan benchmark (503 active products, 1,006 inventory rows): BEFORE 0076 = ${beforeExecMs.toFixed(2)} ms -> AFTER join = ${afterExecMs.toFixed(2)} ms`);
    console.log('PGlite EXPLAIN ANALYZE full scan (anon):\n' + plan);
    console.log('PGlite EXPLAIN ANALYZE single SKU (anon):\n' + skuPlan);

    await db.exec('reset role');
  } finally {
    await db.close();
  }
});

test('notify_storefront_revalidate debounces within 60s per scope while keeping catalog and org scopes independent', async () => {
  const db = await createDbFixture();
  try {
    // Clear any log entries from fixture setup.
    await db.exec(`truncate public.http_post_log; delete from public.storefront_revalidate_throttle;`);

    // 1. First inventory write fires catalog revalidate.
    await db.query(`insert into public.inventory(product_id, warehouse_id, quantity) values ($1, $2, 10)`, [P2, W1]);
    let calls = (await db.query(`select url, headers, body from public.http_post_log order by id`)).rows;
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://www.jnac.online/api/revalidate');
    assert.equal(calls[0].headers['x-revalidate-secret'], 'test-revalidate-secret');
    assert.deepEqual(calls[0].body, { source: 'inventory', op: 'INSERT', scope: 'catalog' });

    // 2. Second inventory write AND products write within 60s are debounced (still 1 call).
    await db.query(`update public.inventory set quantity = 11 where product_id = $1 and warehouse_id = $2`, [P2, W1]);
    await db.query(`update public.products set price = 25 where id = $1`, [P2]);
    calls = (await db.query(`select body from public.http_post_log order by id`)).rows;
    assert.equal(calls.length, 1);

    // 3. org_settings write uses separate 'org' scope -> fires immediately even while 'catalog' is throttled.
    await db.query(`insert into public.org_settings(business_name) values ('J NAC')`);
    calls = (await db.query(`select body from public.http_post_log order by id`)).rows;
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].body, { source: 'org_settings', op: 'INSERT', scope: 'org' });

    // 4. Immediate second org_settings write is debounced.
    await db.query(`update public.org_settings set business_name = 'J NAC Co., Ltd.'`);
    calls = (await db.query(`select body from public.http_post_log order by id`)).rows;
    assert.equal(calls.length, 2);

    // 5. After 60s cooldown elapses for 'catalog', next catalog write fires again while 'org' stays throttled.
    await db.exec(`update public.storefront_revalidate_throttle set last_sent_at = now() - interval '61 seconds' where scope = 'catalog'`);
    await db.query(`update public.inventory set quantity = 12 where product_id = $1 and warehouse_id = $2`, [P2, W1]);
    calls = (await db.query(`select body from public.http_post_log order by id`)).rows;
    assert.equal(calls.length, 3);
    assert.deepEqual(calls[2].body, { source: 'inventory', op: 'UPDATE', scope: 'catalog' });
  } finally {
    await db.close();
  }
});

test('/api/revalidate invalidates only scoped cache tags and handles query params, empty bodies, and malformed JSON safely', async () => {
  function runRoute(secret = 'fixture-secret') {
    const calls = [];
    const pathCalls = [];
    const route = loadTs('apps/storefront/app/api/revalidate/route.ts', {
      'next/server': { NextResponse: { json: (body, options) => ({ body, status: options?.status ?? 200 }) } },
      'next/cache': {
        revalidateTag: (...args) => calls.push(args),
        revalidatePath: (...args) => pathCalls.push(args),
      },
    }, { process: { env: { REVALIDATE_SECRET: secret } } });
    return { route, calls, pathCalls };
  }

  function makeReq({ url = 'https://www.jnac.online/api/revalidate', secret = 'fixture-secret', rawBody } = {}) {
    return {
      nextUrl: new URL(url),
      headers: new Headers(secret ? { 'x-revalidate-secret': secret } : {}),
      ...(rawBody !== undefined ? { text: async () => rawBody } : {}),
    };
  }

  const EXPECTED_DETAIL_PATHS = [['/g/[id]', 'page'], ['/p/[sku]', 'page']];

  // Catalog sources never invalidate storefront-org, and DO revalidate /g/[id] + /p/[sku] ISR pages.
  for (const source of ['inventory', 'products', 'categories', 'product_groups']) {
    const { route, calls, pathCalls } = runRoute();
    const res = await route.POST(makeReq({ rawBody: JSON.stringify({ source, op: 'UPDATE' }) }));
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(JSON.stringify(res.body)), { ok: true, revalidated: true, tags: ['storefront-public-catalog'] });
    assert.deepEqual(calls, [['storefront-public-catalog', 'max']]);
    assert.deepEqual(pathCalls, EXPECTED_DETAIL_PATHS);
  }

  // org_settings invalidates ONLY storefront-org and NEVER triggers catalog page revalidation.
  {
    const { route, calls, pathCalls } = runRoute();
    const res = await route.POST(makeReq({ rawBody: JSON.stringify({ source: 'org_settings', scope: 'org' }) }));
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(JSON.stringify(res.body)), { ok: true, revalidated: true, tags: ['storefront-org'] });
    assert.deepEqual(calls, [['storefront-org', 'max']]);
    assert.deepEqual(pathCalls, []);
  }

  // Query param ?scope=catalog|org|all.
  for (const [scope, expectedTags, expectedPaths] of [
    ['catalog', ['storefront-public-catalog'], EXPECTED_DETAIL_PATHS],
    ['org', ['storefront-org'], []],
    ['all', ['storefront-public-catalog', 'storefront-org'], EXPECTED_DETAIL_PATHS],
  ]) {
    const { route, calls, pathCalls } = runRoute();
    const res = await route.POST(makeReq({ url: `https://www.jnac.online/api/revalidate?scope=${scope}`, rawBody: '' }));
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(JSON.stringify(res.body.tags)), expectedTags);
    assert.deepEqual(calls, expectedTags.map((tag) => [tag, 'max']));
    assert.deepEqual(pathCalls, expectedPaths);
  }

  // Malformed JSON and empty/missing body fall back safely to both tags + catalog detail paths.
  for (const rawBody of [undefined, '', '{malformed json']) {
    const { route, calls, pathCalls } = runRoute();
    const res = await route.POST(makeReq({ rawBody }));
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(JSON.stringify(res.body.tags)), ['storefront-public-catalog', 'storefront-org']);
    assert.deepEqual(calls, [['storefront-public-catalog', 'max'], ['storefront-org', 'max']]);
    assert.deepEqual(pathCalls, EXPECTED_DETAIL_PATHS);
  }
});

test('getProductBySku never executes a .like() wildcard scan on 404 or whitespace SKUs', async () => {
  const productsSource = read('apps/storefront/lib/products.ts');
  const fnBody = productsSource.split('export async function getProductBySku')[1].split('export async function getCategories')[0];
  assert.ok(!fnBody.includes('.like('), 'getProductBySku must never call .like()');

  const calls = [];
  const rows = [
    { sku: 'SKU-EXACT', name_th: 'Exact', images: [], spec: null },
    { sku: ' SKU-RAW ', name_th: 'Raw', images: [], spec: null },
  ];
  const db = {
    from() {
      return {
        select() { return this; },
        eq(col, val) { calls.push(['eq', col, val]); this.val = val; return this; },
        like() { throw new Error('like_scan_forbidden'); },
        maybeSingle: async function () { return { data: rows.find((r) => r.sku === this.val) ?? null, error: null }; },
      };
    },
  };
  const products = loadTs('apps/storefront/lib/products.ts', {
    './supabase': { supabase: db },
    './format': {},
    './catalogImageRepairs': { resolveCatalogImageUrls: (images) => images },
  });

  assert.equal((await products.getProductBySku('SKU-EXACT')).sku, 'SKU-EXACT');
  assert.deepEqual(calls, [['eq', 'sku', 'SKU-EXACT']]);

  calls.length = 0;
  assert.equal(await products.getProductBySku('DOES-NOT-EXIST-404'), null);
  assert.deepEqual(calls, [['eq', 'sku', 'DOES-NOT-EXIST-404']]);

  calls.length = 0;
  assert.equal((await products.getProductBySku(' SKU-RAW ')).sku, ' SKU-RAW ');
  assert.deepEqual(calls, [['eq', 'sku', 'SKU-RAW'], ['eq', 'sku', ' SKU-RAW ']]);
});
