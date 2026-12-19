-- ============================================================================
-- 20261219071500_update_ctcthai_discount_35_and_round50.sql
--
-- Update CTC Thai (`code = 'ctcthai'`, `CTC-%` SKUs ONLY; Sunrise untouched):
--   1. Set `discount_percent = 35`, `price_rounding_step = 50`, `price_rounding_mode = 'ceil'`,
--      and `config` net rounding `{ net_price_rounding_step: 50, net_price_rounding_mode: "ceil" }`.
--   2. Reprice active non-overridden `CTC-%` products using the exact same formula:
--      - baseList = ceil((src * 1.5) / 50.0) * 50
--      - net50    = ceil((baseList * 0.65) / 50.0) * 50
--      - list50   = greatest(baseList, round((net50 / 0.65) / 50.0) * 50)
--      - price = list50, discount_type = 'fixed', discount_value = list50 - net50
--      (Never touches `images` or Sunrise `SR-%` products.)
-- ============================================================================

update public.supplier_sources
set
  discount_percent    = 35,
  price_rounding_step = 50,
  price_rounding_mode = 'ceil',
  config              = coalesce(config, '{}'::jsonb) || '{"net_price_rounding_step":50,"net_price_rounding_mode":"ceil"}'::jsonb,
  updated_at          = now()
where code = 'ctcthai';

with ctcthai_targets as (
  select
    spl.product_id,
    case
      when coalesce(spl.source_sale_price, 0) > 0 then spl.source_sale_price
      else spl.source_price
    end as src_price
  from public.supplier_product_links spl
  join public.supplier_sources ss on ss.id = spl.supplier_id
  join public.products p on p.id = spl.product_id
  where ss.code = 'ctcthai'
    and p.sku like 'CTC-%'
    and spl.manual_price_override = false
    and coalesce(
      case
        when coalesce(spl.source_sale_price, 0) > 0 then spl.source_sale_price
        else spl.source_price
      end,
      0
    ) > 0
),
computed as (
  select
    t.product_id,
    v.list50 as new_price,
    (v.list50 - v.net50)::numeric(12,2) as new_discount_value,
    round(t.src_price, 2)::numeric(12,2) as new_cost
  from ctcthai_targets t
  cross join lateral (
    select (ceil((t.src_price * 1.5) / 50.0) * 50)::numeric as base_list
  ) b
  cross join lateral (
    select (ceil((b.base_list * 0.65) / 50.0) * 50)::numeric as net50
  ) n
  cross join lateral (
    select
      greatest(b.base_list, round((n.net50 / 0.65) / 50.0) * 50)::numeric(12,2) as list50,
      n.net50::numeric(12,2) as net50
  ) v
)
update public.products p
set
  price            = c.new_price,
  discount_type    = 'fixed',
  discount_value   = c.new_discount_value,
  cost             = c.new_cost,
  price_updated_at = now()
from computed c
where p.id = c.product_id
  and (
    p.price is distinct from c.new_price
    or p.discount_type is distinct from 'fixed'
    or p.discount_value is distinct from c.new_discount_value
    or p.cost is distinct from c.new_cost
  );
