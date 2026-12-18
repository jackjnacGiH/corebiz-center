-- ============================================================================
-- 20261218100500_add_ctcthai_supplier_and_tool_categories.sql
--
-- Add CTC Thai (https://www.ctcthai.com) multi-supplier source & 13 tool
-- subcategories under parent category `tools` (4e034f39-22b7-4e6b-bdfb-c5ab503d6ebb):
--   1. Virtual warehouse SUP-CTCTHAI (คลังซัพพลายเออร์ CTC Thai (สอบถามสต็อก))
--   2. 13 subcategories under `tools` (leaving `air-tools` untouched)
--   3. Upsert `supplier_sources` row for code = 'ctcthai'
--   4. Upsert 14 `supplier_category_maps` rows (13 child categories priority=10 + parent '2' priority=100)
-- ============================================================================

-- ── 1. Virtual Warehouse (SUP-CTCTHAI) ──────────────────────────────────────

insert into public.warehouses (code, name, address, is_default, is_active)
values ('SUP-CTCTHAI', 'คลังซัพพลายเออร์ CTC Thai (สอบถามสต็อก)', null, false, true)
on conflict (code) do update
  set name       = excluded.name,
      is_default = false,
      is_active  = true;

-- ── 2. 13 Subcategories under `tools` ───────────────────────────────────────

do $$
declare
  v_tools_id uuid;
begin
  select id into v_tools_id from public.categories where slug = 'tools';
  if v_tools_id is null then
    insert into public.categories (id, slug, name_th, name_en, sort_order, is_active)
    values ('4e034f39-22b7-4e6b-bdfb-c5ab503d6ebb'::uuid, 'tools', 'เครื่องมือ Tool', 'Tools', 20, true)
    on conflict (slug) do update set is_active = true
    returning id into v_tools_id;
  end if;

  insert into public.categories (parent_id, slug, name_th, name_en, sort_order, is_active)
  values
    (v_tools_id, 'power-tools',              'เครื่องมือไฟฟ้า',         'Power Tools',                       203, true),
    (v_tools_id, 'air-sanders',              'เครื่องขัดกระดาษทรายลม',   'Air Sanders',                       204, true),
    (v_tools_id, 'air-quick-change-sanders', 'เครื่องขัดควิกเชนท์',      'Quick-Change Air Sanders',          205, true),
    (v_tools_id, 'air-die-grinders',         'เครื่องเจียรคอตรง-คองอ',   'Straight & Angle Air Die Grinders', 206, true),
    (v_tools_id, 'air-polishers',            'เครื่องขัดเงา',            'Air Polishers',                     207, true),
    (v_tools_id, 'air-caulking-guns',        'เครื่องยิงซิลิโคน',        'Air Caulking Guns',                 208, true),
    (v_tools_id, 'air-belt-sanders',         'เครื่องขัดสายพาน',         'Air Belt Sanders',                  209, true),
    (v_tools_id, 'air-eraser-tools',         'เครื่องลอกสติ๊กเกอร์',     'Air Decal Eraser Tools',            210, true),
    (v_tools_id, 'air-drills',               'สว่านลม',                  'Air Drills',                        211, true),
    (v_tools_id, 'air-hairline-sanders',     'เครื่องขัดแฮร์ไลน์',       'Air Hairline Sanders',              212, true),
    (v_tools_id, 'air-screwdrivers',         'ไขควงลม',                  'Air Screwdrivers',                  213, true),
    (v_tools_id, 'air-grinders',             'เครื่องเจียรลม',           'Air Grinders',                      214, true),
    (v_tools_id, 'other-air-tools',          'เครื่องมือลมชนิดอื่นๆ',    'Other Air Tools',                   215, true)
  on conflict (slug) do update
    set parent_id  = excluded.parent_id,
        name_th    = excluded.name_th,
        name_en    = excluded.name_en,
        sort_order = excluded.sort_order,
        is_active  = true;
end $$;

-- ── 3. Upsert CTC Thai Supplier Source & Category Maps ──────────────────────

do $$
declare
  v_warehouse_id uuid;
  v_supplier_id  uuid;
begin
  select id into v_warehouse_id from public.warehouses where code = 'SUP-CTCTHAI';

  insert into public.supplier_sources (
    code, name, adapter_type, base_url, sku_prefix, warehouse_id,
    price_basis, markup_percent, discount_percent, price_rounding_step,
    price_rounding_mode, cost_discount_percent, schedule_cron, is_active, config
  )
  values (
    'ctcthai',
    'CTC Thai (Power & Air Tools)',
    'custom_feed',
    'https://www.ctcthai.com',
    'CTC-',
    v_warehouse_id,
    'web_sale_price',
    50,
    30,
    10,
    'ceil',
    0,
    '',
    true,
    '{"provider":"lnwshop_html","include_gallery":true,"concurrency":4,"sync_stock":false,"stock_mode":"inquire_only","group_products":false,"active_category_ids":[111,9,8,10,11,12,14,15,16,17,18,20,21,2]}'::jsonb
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

  select id into v_supplier_id from public.supplier_sources where code = 'ctcthai';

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
      ('111', 'power-tools',              'เครื่องมือไฟฟ้า',         'power-tools',              10),
      ('9',   'air-sanders',              'เครื่องขัดกระดาษทรายลม',   'air-sanders',              10),
      ('8',   'air-quick-change-sanders', 'เครื่องขัดควิกเชนท์',      'air-quick-change-sanders', 10),
      ('10',  'air-die-grinders',         'เครื่องเจียรคอตรง-คองอ',   'air-die-grinders',         10),
      ('11',  'air-polishers',            'เครื่องขัดเงา',            'air-polishers',            10),
      ('12',  'air-caulking-guns',        'เครื่องยิงซิลิโคน',        'air-caulking-guns',        10),
      ('14',  'air-belt-sanders',         'เครื่องขัดสายพาน',         'air-belt-sanders',         10),
      ('15',  'air-eraser-tools',         'เครื่องลอกสติ๊กเกอร์',     'air-eraser-tools',         10),
      ('16',  'air-drills',               'สว่านลม',                  'air-drills',               10),
      ('17',  'air-hairline-sanders',     'เครื่องขัดแฮร์ไลน์',       'air-hairline-sanders',     10),
      ('18',  'air-screwdrivers',         'ไขควงลม',                  'air-screwdrivers',         10),
      ('20',  'air-grinders',             'เครื่องเจียรลม',           'air-grinders',             10),
      ('21',  'other-air-tools',          'เครื่องมือลมชนิดอื่นๆ',    'other-air-tools',          10),
      ('2',   'air-tools-parent',         'เครื่องมือลม (ทั้งหมด)',   'other-air-tools',         100)
  ) as m(ext_id, ext_slug, ext_name, target_slug, prio)
  join public.categories c on c.slug = m.target_slug
  on conflict (supplier_id, external_category_id) do update
    set external_category_slug = excluded.external_category_slug,
        external_category_name = excluded.external_category_name,
        target_category_id     = excluded.target_category_id,
        priority               = excluded.priority,
        is_active              = true;
end $$;
