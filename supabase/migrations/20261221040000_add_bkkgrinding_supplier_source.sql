-- ============================================================================
-- 20261221040000_add_bkkgrinding_supplier_source.sql
--
-- Add bkkgrinding (https://xn--12cmd3dk3a4acg0f1eo5a7if.com) multi-supplier
-- source, 9 new subcategories under `abrasives`, and 14 `supplier_category_maps`:
--   1. Virtual warehouse SUP-BKKGRINDING
--   2. 9 new subcategories under `abrasives` (263e6540-7459-4944-9c70-94d90305a185)
--   3. Upsert `supplier_sources` row for code = 'bkkgrinding'
--      (+50% markup, -20% discount, ceil-10 list & net, inquire_only, group_products: true)
--   4. Upsert 14 `supplier_category_maps` rows (13 priority=10, grinding-stone priority=20)
-- ============================================================================

-- ── 1. Virtual Warehouse (SUP-BKKGRINDING) ──────────────────────────────────

insert into public.warehouses (code, name, address, is_default, is_active)
values ('SUP-BKKGRINDING', 'คลังซัพพลายเออร์ BKK Grinding (สอบถามสต็อก)', null, false, true)
on conflict (code) do update
  set name       = excluded.name,
      is_default = false,
      is_active  = true;

-- ── 2. 9 New Subcategories under `abrasives` ────────────────────────────────

do $$
declare
  v_abrasives_id uuid;
begin
  select id into v_abrasives_id from public.categories where slug = 'abrasives';
  if v_abrasives_id is null then
    insert into public.categories (id, slug, name_th, name_en, sort_order, is_active)
    values ('263e6540-7459-4944-9c70-94d90305a185'::uuid, 'abrasives', 'ขัด ตัด เจียร', 'Abrasives, Cutting & Grinding', 10, true)
    on conflict (slug) do update set is_active = true
    returning id into v_abrasives_id;
  end if;

  insert into public.categories (parent_id, slug, name_th, name_en, sort_order, is_active)
  values
    (v_abrasives_id, 'cup-wheels',                'หินถ้วย',           'Cup Grinding Wheels',               110, true),
    (v_abrasives_id, 'internal-grinding-wheels',  'หินเจียรรูใน',       'Internal Grinding Wheels',          111, true),
    (v_abrasives_id, 'stick-grinding-stones',     'หินแท่ง',           'Dressing & Honing Sticks',          112, true),
    (v_abrasives_id, 'resin-bond-diamond-wheels', 'หินเพชรเรซินบอนด์', 'Resin Bond Diamond Wheels',         113, true),
    (v_abrasives_id, 'polishing-brushes',         'แปรงขัดเงา',         'Polishing Brushes',                 114, true),
    (v_abrasives_id, 'diamond-stones',            'หินเพชร',           'Diamond Grinding Wheels & Stones',  115, true),
    (v_abrasives_id, 'diamond-needles',           'เข็มเพชร',          'Diamond Grinding Pins & Needles',   116, true),
    (v_abrasives_id, 'technician-files',          'ตะไบช่าง',          'Precision Engineer Files',          117, true),
    (v_abrasives_id, 'rubber-polishing-points',   'ลูกยางขัดเงา',      'Rubber Polishing Points & Wheels',  118, true)
  on conflict (slug) do update
    set parent_id  = excluded.parent_id,
        name_th    = excluded.name_th,
        name_en    = excluded.name_en,
        sort_order = excluded.sort_order,
        is_active  = true;
end $$;

-- ── 3. Upsert bkkgrinding Supplier Source & 14 Category Maps ────────────────

do $$
declare
  v_warehouse_id uuid;
  v_supplier_id  uuid;
begin
  select id into v_warehouse_id from public.warehouses where code = 'SUP-BKKGRINDING';

  insert into public.supplier_sources (
    code, name, adapter_type, base_url, sku_prefix, warehouse_id,
    price_basis, markup_percent, discount_percent, price_rounding_step,
    price_rounding_mode, cost_discount_percent, schedule_cron, is_active, config
  )
  values (
    'bkkgrinding',
    'BKK Grinding (Abrasives & Diamond Tools)',
    'custom_feed',
    'https://xn--12cmd3dk3a4acg0f1eo5a7if.com',
    'BKK-',
    v_warehouse_id,
    'list_price',
    50,
    20,
    10,
    'ceil',
    0,
    '',
    true,
    '{"provider":"magento2_html","include_gallery":true,"concurrency":5,"sync_stock":false,"stock_mode":"inquire_only","group_products":true,"net_price_rounding_step":10,"net_price_rounding_mode":"ceil","active_category_ids":["grinding-stone","cup-wheel","inside-grinding-wheel","stick-gringding","resin-bond-diamond-wheel","diamond-dresser","diamond-file","polishing-brush","diamond-stone","carbide-grinding","diamond-needle","technician-file","diamond-polishing-cream-diamond-powder","polished-rubber-ball"]}'::jsonb
  )
  on conflict (code) do update
    set name                  = excluded.name,
        adapter_type          = excluded.adapter_type,
        base_url              = excluded.base_url,
        sku_prefix            = excluded.sku_prefix,
        warehouse_id          = excluded.warehouse_id,
        price_basis           = excluded.price_basis,
        markup_percent        = excluded.markup_percent,
        discount_percent      = excluded.discount_percent,
        price_rounding_step   = excluded.price_rounding_step,
        price_rounding_mode   = excluded.price_rounding_mode,
        cost_discount_percent = excluded.cost_discount_percent,
        schedule_cron         = excluded.schedule_cron,
        is_active             = excluded.is_active,
        config                = excluded.config;

  select id into v_supplier_id from public.supplier_sources where code = 'bkkgrinding';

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
      ('grinding-stone',                         'grinding-stone',                         'หินเจียร',            'grinding-wheels',           20),
      ('cup-wheel',                              'cup-wheel',                              'หินถ้วย',            'cup-wheels',                10),
      ('inside-grinding-wheel',                  'inside-grinding-wheel',                  'หินเจียรรูใน',        'internal-grinding-wheels',  10),
      ('stick-gringding',                        'stick-gringding',                        'หินแท่ง',            'stick-grinding-stones',     10),
      ('resin-bond-diamond-wheel',               'resin-bond-diamond-wheel',               'หินเพชรเรซินบอนด์',  'resin-bond-diamond-wheels', 10),
      ('diamond-dresser',                        'diamond-dresser',                        'อุปกรณ์แต่งหินเจียร', 'grinding-wheel-dressers',   10),
      ('diamond-file',                           'diamond-file',                           'ตะไบเพชร',           'diamond-files',             10),
      ('polishing-brush',                        'polishing-brush',                        'แปรงขัดเงา',          'polishing-brushes',         10),
      ('diamond-stone',                          'diamond-stone',                          'หินเพชร',            'diamond-stones',            10),
      ('carbide-grinding',                       'carbide-grinding',                       'หินเจียรคาร์ไบด์',   'grinding-wheels',           30),
      ('diamond-needle',                         'diamond-needle',                         'เข็มเพชร',           'diamond-needles',           10),
      ('technician-file',                        'technician-file',                        'ตะไบช่าง',           'technician-files',          10),
      ('diamond-polishing-cream-diamond-powder', 'diamond-polishing-cream-diamond-powder', 'อุปกรณ์ขัดแบบครีม',   'abrasive-compounds',        10),
      ('polished-rubber-ball',                   'polished-rubber-ball',                   'ลูกยางขัดเงา',       'rubber-polishing-points',   10)
  ) as m(ext_id, ext_slug, ext_name, target_slug, prio)
  join public.categories c on c.slug = m.target_slug
  on conflict (supplier_id, external_category_id) do update
    set external_category_slug = excluded.external_category_slug,
        external_category_name = excluded.external_category_name,
        target_category_id     = excluded.target_category_id,
        priority               = excluded.priority,
        is_active              = true;
end $$;
