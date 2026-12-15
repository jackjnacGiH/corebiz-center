-- 20261215123000_optimize_storefront_stock_and_revalidate.sql
--
-- P1 Database & Storefront ISR saturation fix:
-- 1. Replace per-row SECURITY DEFINER stock_qty lookups in public.storefront_products
--    with a trigger-maintained public.storefront_stock_totals summary table joined
--    directly in the security_invoker view.
-- 2. Debounce public.notify_storefront_revalidate() with an atomic 60-second
--    cooldown per scope ('catalog' vs 'org') and include scope in the webhook body.

-- ---------------------------------------------------------------------------
-- 1. Trigger-maintained stock totals for public.storefront_products
-- ---------------------------------------------------------------------------

create index if not exists idx_inventory_product_id
  on public.inventory (product_id);

create table if not exists public.storefront_stock_totals (
  product_id uuid primary key references public.products(id) on delete cascade,
  stock_qty bigint not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.storefront_stock_totals enable row level security;

revoke all on table public.storefront_stock_totals from public, anon, authenticated;
grant select on table public.storefront_stock_totals to anon, authenticated;
grant all on table public.storefront_stock_totals to service_role;

drop policy if exists storefront_stock_totals_public_read on public.storefront_stock_totals;
create policy storefront_stock_totals_public_read
  on public.storefront_stock_totals
  for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.products p
      where p.id = product_id
        and p.status = 'active'
    )
  );

create or replace function public.sync_storefront_stock_totals()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product_ids uuid[];
  v_product_id uuid;
  v_rows bigint;
  v_total bigint;
begin
  if TG_OP = 'INSERT' then
    v_product_ids := array[NEW.product_id];
  elsif TG_OP = 'DELETE' then
    v_product_ids := array[OLD.product_id];
  elsif TG_OP = 'UPDATE' then
    if OLD.product_id is not distinct from NEW.product_id then
      if OLD.quantity is not distinct from NEW.quantity then
        return null;
      end if;
      v_product_ids := array[NEW.product_id];
    elsif OLD.product_id < NEW.product_id then
      v_product_ids := array[OLD.product_id, NEW.product_id];
    else
      v_product_ids := array[NEW.product_id, OLD.product_id];
    end if;
  else
    return null;
  end if;

  foreach v_product_id in array v_product_ids loop
    if v_product_id is null then
      continue;
    end if;

    perform pg_advisory_xact_lock(
      hashtextextended('storefront_stock_totals:' || v_product_id::text, 0)
    );

    select count(*), coalesce(sum(i.quantity), 0)::bigint
      into v_rows, v_total
      from public.inventory i
     where i.product_id = v_product_id;

    if v_rows = 0 then
      delete from public.storefront_stock_totals
       where product_id = v_product_id;
    else
      insert into public.storefront_stock_totals (product_id, stock_qty, updated_at)
      select p.id, v_total, now()
        from public.products p
       where p.id = v_product_id
      on conflict (product_id) do update
        set stock_qty = excluded.stock_qty,
            updated_at = excluded.updated_at
        where public.storefront_stock_totals.stock_qty is distinct from excluded.stock_qty;
    end if;
  end loop;

  return null;
end;
$$;

revoke all on function public.sync_storefront_stock_totals() from public, anon, authenticated;
grant execute on function public.sync_storefront_stock_totals() to service_role;

-- Remove legacy out-of-band stock-cache trigger so inventory writes do not
-- double-maintain two separate stock caches.
drop trigger if exists trg_inventory_sync_storefront_stock_total on public.inventory;

drop trigger if exists trg_sync_storefront_stock_totals on public.inventory;
create trigger trg_sync_storefront_stock_totals
  after insert or update or delete on public.inventory
  for each row
  execute function public.sync_storefront_stock_totals();

-- Backfill current aggregate totals from public.inventory.
insert into public.storefront_stock_totals (product_id, stock_qty, updated_at)
select i.product_id, coalesce(sum(i.quantity), 0)::bigint, now()
  from public.inventory i
  join public.products p on p.id = i.product_id
 group by i.product_id
on conflict (product_id) do update
  set stock_qty = excluded.stock_qty,
      updated_at = excluded.updated_at;

-- Keep storefront_stock_qty(uuid) backwards compatible while reading the summary table.
create or replace function public.storefront_stock_qty(p_product_id uuid)
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select st.stock_qty
      from public.storefront_stock_totals st
      join public.products p on p.id = st.product_id
      where st.product_id = p_product_id
        and p.status = 'active'
    ),
    0
  )::bigint;
$$;

revoke all on function public.storefront_stock_qty(uuid) from public;
grant execute on function public.storefront_stock_qty(uuid) to anon, authenticated;

-- Preserve exact column names, order, and types from 0076_storefront_view_security_invoker.sql
-- so search_storefront_products (returns setof public.storefront_products) remains compatible.
create or replace view public.storefront_products
with (security_invoker = true)
as
select
  p.id,
  p.sku,
  p.name_th,
  p.name_en,
  p.description_th,
  p.description_en,
  p.brand,
  p.unit,
  p.price,
  p.discount_value,
  p.discount_type,
  p.weight_kg,
  p.images,
  p.spec,
  p.tags,
  p.feature_tags,
  p.is_featured,
  p.min_order_qty,
  p.created_at,
  p.updated_at,
  c.slug as category_slug,
  c.name_th as category_name_th,
  c.name_en as category_name_en,
  p.group_id,
  g.name as group_name,
  coalesce(st.stock_qty, 0::bigint) > 0 as in_stock,
  coalesce(st.stock_qty, 0::bigint) as stock_qty
from public.products p
left join public.categories c on c.id = p.category_id
left join public.product_groups g on g.id = p.group_id
left join public.storefront_stock_totals st on st.product_id = p.id
where p.status = 'active';

revoke all on table public.storefront_products from public, anon, authenticated;
grant select on table public.storefront_products to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Debounce public.notify_storefront_revalidate() (60s cooldown per scope)
-- ---------------------------------------------------------------------------

create table if not exists public.storefront_revalidate_throttle (
  scope text primary key,
  last_sent_at timestamptz not null default now()
);

alter table public.storefront_revalidate_throttle enable row level security;

revoke all on table public.storefront_revalidate_throttle from public, anon, authenticated;
grant all on table public.storefront_revalidate_throttle to service_role;

create or replace function public.notify_storefront_revalidate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text;
  v_scope text;
  v_acquired text;
begin
  v_scope := case
    when TG_TABLE_NAME = 'org_settings' then 'org'
    else 'catalog'
  end;

  insert into public.storefront_revalidate_throttle (scope, last_sent_at)
  values (v_scope, now())
  on conflict (scope) do update
    set last_sent_at = now()
    where public.storefront_revalidate_throttle.last_sent_at <= now() - interval '60 seconds'
  returning scope into v_acquired;

  if v_acquired is null then
    return null;
  end if;

  select decrypted_secret
    into v_key
    from vault.decrypted_secrets
   where name = 'REVALIDATE_SECRET'
   order by created_at desc
   limit 1;

  if v_key is null or v_key = '' then
    return null;
  end if;

  perform net.http_post(
    url := 'https://www.jnac.online/api/revalidate',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-revalidate-secret', v_key
    ),
    body := jsonb_build_object(
      'source', TG_TABLE_NAME,
      'op', TG_OP,
      'scope', v_scope
    )
  );

  return null;
exception when others then
  return null;
end;
$$;

revoke execute on function public.notify_storefront_revalidate() from public, anon, authenticated;
grant execute on function public.notify_storefront_revalidate() to service_role;
