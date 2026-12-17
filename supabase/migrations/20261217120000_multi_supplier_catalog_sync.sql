-- ============================================================================
-- 20261217120000_multi_supplier_catalog_sync.sql
--
-- Multi-supplier catalog sync architecture (idempotent, pg_cron/vault-guarded):
--   1. Tables: supplier_sources, supplier_category_maps,
--      supplier_product_links, supplier_sync_runs (strict staff/admin RLS; 0 anon)
--   2. Virtual warehouse: SUP-SUNRISE (คลังพาร์ทเนอร์ Sunrise, is_default = false)
--   3. 11 subcategories under abrasives & tools (ON CONFLICT (slug) DO UPDATE)
--   4. Seed Sunrise source (Pilot mode: active_category_ids = [115]) & 11 category maps
--   5. Optimize search_products_hybrid to read storefront_stock_totals
--   6. Vault secret + run_supplier_catalog_sync_internal + weekly pg_cron job
-- ============================================================================

-- ── 1. Tables & Strict Staff/Admin RLS ──────────────────────────────────────

create table if not exists public.supplier_sources (
  id                    uuid primary key default gen_random_uuid(),
  code                  text unique not null,
  name                  text not null,
  adapter_type          text not null default 'woocommerce_store_api'
                          check (adapter_type in ('woocommerce_store_api', 'shopify_json', 'custom_feed')),
  base_url              text not null,
  sku_prefix            text not null default '',
  warehouse_id          uuid not null references public.warehouses(id) on delete restrict,
  price_basis           text not null default 'list_price'
                          check (price_basis in ('list_price', 'web_sale_price')),
  markup_percent        numeric(8,2) not null default 0,
  discount_percent      numeric(8,2) not null default 0,
  price_rounding_step   integer not null default 10 check (price_rounding_step >= 1),
  price_rounding_mode   text not null default 'ceil'
                          check (price_rounding_mode in ('ceil', 'round', 'floor', 'none')),
  cost_discount_percent numeric(8,2) not null default 0,
  schedule_cron         text not null default '0 17 * * 0',
  is_active             boolean not null default true,
  config                jsonb not null default '{}'::jsonb,
  last_sync_at          timestamptz,
  last_modified_header  text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table if not exists public.supplier_category_maps (
  id                     uuid primary key default gen_random_uuid(),
  supplier_id            uuid not null references public.supplier_sources(id) on delete cascade,
  external_category_id   text not null,
  external_category_slug text,
  external_category_name text,
  target_category_id     uuid not null references public.categories(id) on delete cascade,
  priority               integer not null default 50,
  is_active              boolean not null default true,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (supplier_id, external_category_id)
);

create index if not exists supplier_category_maps_supplier_idx
  on public.supplier_category_maps (supplier_id, priority asc);

create table if not exists public.supplier_product_links (
  id                    uuid primary key default gen_random_uuid(),
  supplier_id           uuid not null references public.supplier_sources(id) on delete cascade,
  product_id            uuid not null references public.products(id) on delete cascade,
  external_id           text not null,
  external_sku          text not null,
  external_category_ids text[] not null default '{}',
  source_url            text,
  source_price          numeric(12,2),
  source_sale_price     numeric(12,2),
  source_cost           numeric(12,2),
  source_image_url      text,
  content_hash          text,
  manual_price_override boolean not null default false,
  sync_status           text not null default 'active'
                          check (sync_status in ('active', 'missing', 'archived', 'error')),
  last_seen_at          timestamptz not null default now(),
  last_synced_at        timestamptz not null default now(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (supplier_id, external_id),
  unique (supplier_id, product_id)
);

create index if not exists supplier_product_links_product_idx
  on public.supplier_product_links (product_id);
create index if not exists supplier_product_links_status_idx
  on public.supplier_product_links (supplier_id, sync_status);

create table if not exists public.supplier_sync_runs (
  id              uuid primary key default gen_random_uuid(),
  supplier_id     uuid not null references public.supplier_sources(id) on delete cascade,
  trigger_source  text not null default 'manual'
                    check (trigger_source in ('cron', 'manual', 'cli')),
  mode            text not null default 'delta'
                    check (mode in ('delta', 'full')),
  status          text not null default 'running'
                    check (status in ('running', 'partial', 'success', 'error', 'skipped')),
  next_page       integer not null default 1,
  total_pages     integer,
  fetched_count   integer not null default 0,
  created_count   integer not null default 0,
  updated_count   integer not null default 0,
  unchanged_count integer not null default 0,
  archived_count  integer not null default 0,
  images_mirrored integer not null default 0,
  error_message   text,
  details         jsonb not null default '{}'::jsonb,
  started_at      timestamptz not null default now(),
  finished_at     timestamptz,
  created_by      uuid references auth.users(id) on delete set null
);

create index if not exists supplier_sync_runs_supplier_started_idx
  on public.supplier_sync_runs (supplier_id, started_at desc);

alter table public.supplier_sources       enable row level security;
alter table public.supplier_category_maps enable row level security;
alter table public.supplier_product_links enable row level security;
alter table public.supplier_sync_runs     enable row level security;

revoke all on table public.supplier_sources       from public, anon, authenticated;
revoke all on table public.supplier_category_maps from public, anon, authenticated;
revoke all on table public.supplier_product_links from public, anon, authenticated;
revoke all on table public.supplier_sync_runs     from public, anon, authenticated;

grant select, insert, update, delete on table public.supplier_sources       to authenticated;
grant select, insert, update, delete on table public.supplier_category_maps to authenticated;
grant select, insert, update, delete on table public.supplier_product_links to authenticated;
grant select, insert, update, delete on table public.supplier_sync_runs     to authenticated;

grant all on table public.supplier_sources       to service_role;
grant all on table public.supplier_category_maps to service_role;
grant all on table public.supplier_product_links to service_role;
grant all on table public.supplier_sync_runs     to service_role;

drop policy if exists supplier_sources_staff_all on public.supplier_sources;
create policy supplier_sources_staff_all
  on public.supplier_sources
  for all
  to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

drop policy if exists supplier_category_maps_staff_all on public.supplier_category_maps;
create policy supplier_category_maps_staff_all
  on public.supplier_category_maps
  for all
  to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

drop policy if exists supplier_product_links_staff_all on public.supplier_product_links;
create policy supplier_product_links_staff_all
  on public.supplier_product_links
  for all
  to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

drop policy if exists supplier_sync_runs_staff_all on public.supplier_sync_runs;
create policy supplier_sync_runs_staff_all
  on public.supplier_sync_runs
  for all
  to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

do $$
begin
  if to_regprocedure('public.set_updated_at()') is not null then
    drop trigger if exists set_updated_at_supplier_sources on public.supplier_sources;
    create trigger set_updated_at_supplier_sources
      before update on public.supplier_sources
      for each row execute function public.set_updated_at();

    drop trigger if exists set_updated_at_supplier_category_maps on public.supplier_category_maps;
    create trigger set_updated_at_supplier_category_maps
      before update on public.supplier_category_maps
      for each row execute function public.set_updated_at();

    drop trigger if exists set_updated_at_supplier_product_links on public.supplier_product_links;
    create trigger set_updated_at_supplier_product_links
      before update on public.supplier_product_links
      for each row execute function public.set_updated_at();
  end if;
end $$;

-- ── 2. Virtual Warehouse (SUP-SUNRISE) ──────────────────────────────────────

insert into public.warehouses (code, name, address, is_default, is_active)
values ('SUP-SUNRISE', 'คลังพาร์ทเนอร์ Sunrise', null, false, true)
on conflict (code) do update
  set name       = excluded.name,
      is_default = false,
      is_active  = true;

-- ── 3. Seed 11 Subcategories in public.categories ───────────────────────────

do $$
declare
  v_abrasives_id uuid;
  v_tools_id     uuid;
begin
  select id into v_abrasives_id from public.categories where slug = 'abrasives';
  if v_abrasives_id is null then
    insert into public.categories (id, slug, name_th, name_en, sort_order, is_active)
    values ('263e6540-7459-4944-9c70-94d90305a185'::uuid, 'abrasives', 'ขัด ตัด เจียร', 'Abrasives, Cutting & Grinding', 10, true)
    on conflict (slug) do update set is_active = true
    returning id into v_abrasives_id;
  end if;

  select id into v_tools_id from public.categories where slug = 'tools';
  if v_tools_id is null then
    insert into public.categories (id, slug, name_th, name_en, sort_order, is_active)
    values ('4e034f39-22b7-4e6b-bdfb-c5ab503d6ebb'::uuid, 'tools', 'เครื่องมือ Tool', 'Tools', 20, true)
    on conflict (slug) do update set is_active = true
    returning id into v_tools_id;
  end if;

  insert into public.categories (parent_id, slug, name_th, name_en, sort_order, is_active)
  values
    (v_abrasives_id, 'grinding-wheels',              'หินเจียร',             'Grinding Wheels',               101, true),
    (v_abrasives_id, 'diamond-files',                'ตะไบเพชร',             'Diamond Files',                 102, true),
    (v_abrasives_id, 'polishing-stones',             'หินขัดแม่พิมพ์',       'Polishing Stones',              103, true),
    (v_abrasives_id, 'abrasive-points',              'หัวเจียร',             'Abrasive Points',               104, true),
    (v_abrasives_id, 'grinding-wheel-dressers',      'อุปกรณ์แต่งหินเจียร',  'Grinding Wheel Dressers',       105, true),
    (v_abrasives_id, 'abrasive-sheets',              'แผ่นขัดงาน',           'Abrasive Sheets',               106, true),
    (v_abrasives_id, 'carbide-burrs',                'หัวเจียรคาร์ไบด์',     'Carbide Burrs',                 107, true),
    (v_abrasives_id, 'abrasive-compounds',           'อุปกรณ์ขัดแบบครีม',    'Abrasive Compounds',            108, true),
    (v_abrasives_id, 'ceramic-fiber-polishing-brush','แปรงเซรามิกไฟเบอร์',   'Ceramic Fiber Polishing Brush', 109, true),
    (v_tools_id,     'air-tools',                    'เครื่องมือลม',         'Air Tools',                     201, true),
    (v_tools_id,     'ultrasonic-lapping-machines',  'เครื่องขัดอัลตร้าโซนิค','Ultrasonic Lapping Machines',   202, true)
  on conflict (slug) do update
    set parent_id  = excluded.parent_id,
        name_th    = excluded.name_th,
        name_en    = excluded.name_en,
        sort_order = excluded.sort_order,
        is_active  = true;
end $$;

-- ── 4. Seed Sunrise Supplier Source (Pilot: Cat 115) & Category Maps ────────

do $$
declare
  v_warehouse_id uuid;
  v_supplier_id  uuid;
begin
  select id into v_warehouse_id from public.warehouses where code = 'SUP-SUNRISE';

  insert into public.supplier_sources (
    code, name, adapter_type, base_url, sku_prefix, warehouse_id,
    price_basis, markup_percent, discount_percent, price_rounding_step,
    price_rounding_mode, cost_discount_percent, schedule_cron, is_active, config
  )
  values (
    'sunrise',
    'Sunrise Abrasive Tools',
    'woocommerce_store_api',
    'https://sunrise.co.th',
    'SR-',
    v_warehouse_id,
    'list_price',
    80,
    15,
    10,
    'ceil',
    0,
    '0 17 * * 0',
    true,
    '{"root_category_id": 29, "active_category_ids": [115], "include_gallery": true, "concurrency": 5, "per_page": 100}'::jsonb
  )
  on conflict (code) do nothing;

  select id into v_supplier_id from public.supplier_sources where code = 'sunrise';

  insert into public.supplier_category_maps (
    supplier_id, external_category_id, external_category_slug, external_category_name,
    target_category_id, priority, is_active
  )
  select
    v_supplier_id,
    m.ext_id,
    m.ext_slug,
    m.ext_name,
    c.id,
    m.prio,
    true
  from (
    values
      ('114', 'grinding-wheel-dressers',       'อุปกรณ์แต่งหินเจียร',   'grinding-wheel-dressers',       10),
      ('117', 'polishing-stones',              'หินขัดแม่พิมพ์',        'polishing-stones',              20),
      ('115', 'grinding-wheels',               'หินเจียร',              'grinding-wheels',               50),
      ('116', 'diamond-files',                 'ตะไบเพชร',              'diamond-files',                 50),
      ('118', 'abrasive-points',               'หัวเจียร',              'abrasive-points',               50),
      ('119', 'abrasive-sheets',               'แผ่นขัดงาน',            'abrasive-sheets',               50),
      ('120', 'carbide-burrs',                 'หัวเจียรคาร์ไบด์',      'carbide-burrs',                 50),
      ('121', 'abrasive-compounds',            'อุปกรณ์ขัดแบบครีม',     'abrasive-compounds',            50),
      ('449', 'ceramic-fiber-polishing-brush', 'แปรงเซรามิกไฟเบอร์',    'ceramic-fiber-polishing-brush', 50),
      ('123', 'air-tools',                     'เครื่องมือลม',          'air-tools',                     50),
      ('124', 'ultrasonic-lapping-machines',   'เครื่องขัดอัลตร้าโซนิค', 'ultrasonic-lapping-machines',   50)
  ) as m(ext_id, ext_slug, ext_name, target_slug, prio)
  join public.categories c on c.slug = m.target_slug
  on conflict (supplier_id, external_category_id) do update
    set external_category_slug = excluded.external_category_slug,
        external_category_name = excluded.external_category_name,
        target_category_id     = excluded.target_category_id,
        priority               = excluded.priority,
        is_active              = true;
end $$;

-- ── 5. Optimize search_products_hybrid using storefront_stock_totals ──────────

create or replace function public.search_products_hybrid(
  p_query text,
  p_limit integer default 12
)
returns table (
  product_id uuid,
  sku text,
  name_th text,
  name_en text,
  brand text,
  unit text,
  min_order_qty integer,
  available_stock integer,
  sim double precision
)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_raw text := btrim(coalesce(p_query, ''));
  v_norm text;
  v_limit integer := greatest(1, least(coalesce(p_limit, 12), 50));
  v_plain_tsq tsquery;
  v_or_tsq tsquery;
begin
  if v_raw = '' then
    return;
  end if;

  v_norm := btrim(
    regexp_replace(
      regexp_replace(v_raw, '([ก-๙])([A-Za-z0-9])|([A-Za-z0-9])([ก-๙])', '\1\3 \2\4', 'g'),
      '\s+',
      ' ',
      'g'
    )
  );

  v_plain_tsq := plainto_tsquery('simple', v_norm);
  if v_plain_tsq is not null and numnode(v_plain_tsq) > 0 then
    v_or_tsq := replace(v_plain_tsq::text, ' & ', ' | ')::tsquery;
  end if;

  return query
  with scored as (
    select
      p.id as product_id,
      p.sku,
      p.name_th,
      p.name_en,
      p.brand,
      p.unit,
      coalesce(p.min_order_qty, 1)::integer as min_order_qty,
      greatest(0, coalesce(st.stock_qty, 0))::integer as available_stock,
      (
        case
          when lower(p.sku) = lower(v_raw) then 2.0
          when lower(p.sku) like lower(v_raw) || '%' then 1.2
          else 0.0
        end
        + greatest(
            similarity(coalesce(p.sku, ''), v_norm),
            similarity(coalesce(p.name_th, ''), v_norm),
            similarity(coalesce(p.name_en, ''), v_norm),
            similarity(coalesce(p.brand, ''), v_norm),
            word_similarity(
              v_norm,
              coalesce(p.sku, '') || ' ' || coalesce(p.name_th, '') || ' ' || coalesce(p.name_en, '') || ' ' || coalesce(p.brand, '')
            )
          )
        + case
            when v_or_tsq is not null then
              least(
                0.5,
                ts_rank_cd(
                  to_tsvector(
                    'simple',
                    regexp_replace(
                      coalesce(p.sku, '') || ' ' || coalesce(p.name_th, '') || ' ' || coalesce(p.name_en, '') || ' ' || coalesce(p.brand, ''),
                      '([ก-๙])([A-Za-z0-9])|([A-Za-z0-9])([ก-๙])',
                      '\1\3 \2\4',
                      'g'
                    )
                  ),
                  v_or_tsq
                )
              )
            else 0.0
          end
      )::double precision as calc_sim
    from public.products p
    left join public.storefront_stock_totals st on st.product_id = p.id
    where p.status = 'active'
      and (
        lower(p.sku) = lower(v_raw)
        or p.sku ilike '%' || v_raw || '%'
        or p.name_th ilike '%' || v_raw || '%'
        or p.name_en ilike '%' || v_raw || '%'
        or p.brand ilike '%' || v_raw || '%'
        or (
          v_or_tsq is not null
          and to_tsvector(
            'simple',
            regexp_replace(
              coalesce(p.sku, '') || ' ' || coalesce(p.name_th, '') || ' ' || coalesce(p.name_en, '') || ' ' || coalesce(p.brand, ''),
              '([ก-๙])([A-Za-z0-9])|([A-Za-z0-9])([ก-๙])',
              '\1\3 \2\4',
              'g'
            )
          ) @@ v_or_tsq
        )
        or greatest(
          similarity(coalesce(p.sku, ''), v_norm),
          similarity(coalesce(p.name_th, ''), v_norm),
          similarity(coalesce(p.name_en, ''), v_norm),
          similarity(coalesce(p.brand, ''), v_norm),
          word_similarity(
            v_norm,
            coalesce(p.sku, '') || ' ' || coalesce(p.name_th, '') || ' ' || coalesce(p.name_en, '') || ' ' || coalesce(p.brand, '')
          )
        ) >= 0.12
      )
  )
  select
    s.product_id,
    s.sku,
    s.name_th,
    s.name_en,
    s.brand,
    s.unit,
    s.min_order_qty,
    s.available_stock,
    s.calc_sim as sim
  from scored s
  order by s.calc_sim desc, s.available_stock desc, s.sku asc
  limit v_limit;
end;
$$;

revoke all on function public.search_products_hybrid(text, integer)
  from public, anon, authenticated;
grant execute on function public.search_products_hybrid(text, integer)
  to service_role;

-- ── 6. Vault Secret, Internal Sync Function & Weekly pg_cron Job ────────────

do $$
begin
  if to_regclass('vault.secrets') is not null
     and exists (
       select 1
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'vault'
         and p.proname = 'create_secret'
     ) then
    if not exists (select 1 from vault.secrets where name = 'SUPPLIER_SYNC_SECRET') then
      perform vault.create_secret(
        replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
        'SUPPLIER_SYNC_SECRET',
        'Internal secret for scheduled supplier catalog sync'
      );
    end if;
  end if;
end $$;

create or replace function public.get_supplier_sync_secret()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_secret text;
begin
  if to_regclass('vault.decrypted_secrets') is null then
    return null;
  end if;

  select s.decrypted_secret
    into v_secret
    from vault.decrypted_secrets s
   where s.name in ('SUPPLIER_SYNC_SECRET', 'INVENTORY_SYNC_SECRET')
   order by case when s.name = 'SUPPLIER_SYNC_SECRET' then 0 else 1 end,
            s.created_at desc
   limit 1;

  return nullif(btrim(v_secret), '');
exception when others then
  return null;
end;
$$;

revoke all on function public.get_supplier_sync_secret() from public, anon, authenticated;
grant execute on function public.get_supplier_sync_secret() to service_role;

create or replace function public.run_supplier_catalog_sync_internal(p_trigger text default 'cron')
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_request_id bigint;
  v_trigger text := coalesce(nullif(btrim(p_trigger), ''), 'cron');
begin
  if v_trigger not in ('cron', 'manual', 'cli') then
    v_trigger := 'cron';
  end if;

  select s.decrypted_secret
    into v_key
    from vault.decrypted_secrets s
   where s.name in ('SUPPLIER_SYNC_SECRET', 'INVENTORY_SYNC_SECRET')
   order by case when s.name = 'SUPPLIER_SYNC_SECRET' then 0 else 1 end,
            s.created_at desc
   limit 1;

  if nullif(btrim(v_key), '') is null then
    return null;
  end if;

  select net.http_post(
    url := 'https://owoedccmuqnzdtxvywgt.supabase.co/functions/v1/sync-supplier-catalog',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-sync-secret', v_key
    ),
    body := jsonb_build_object(
      'trigger', v_trigger,
      'mode', 'delta',
      'max_pages_per_call', 8
    ),
    timeout_milliseconds := 60000
  ) into v_request_id;

  return v_request_id;
exception when others then
  return null;
end;
$$;

revoke all on function public.run_supplier_catalog_sync_internal(text) from public, anon, authenticated;
grant execute on function public.run_supplier_catalog_sync_internal(text) to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and to_regclass('cron.job') is not null then
    if exists (select 1 from cron.job where jobname = 'supplier-catalog-weekly-sync') then
      perform cron.unschedule('supplier-catalog-weekly-sync');
    end if;
    perform cron.schedule(
      'supplier-catalog-weekly-sync',
      '0 17 * * 0',
      'select public.run_supplier_catalog_sync_internal(''cron'');'
    );
  end if;
end $$;
