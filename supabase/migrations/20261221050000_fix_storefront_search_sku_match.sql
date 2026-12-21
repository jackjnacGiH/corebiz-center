-- Allow storefront search to match exact and partial hyphen/space-insensitive SKUs
-- (e.g. BKK-01-1A-S-99204-JIDA, "BKK 01 1A S 99204 JID", "99204", CTC-*, SR-*)
-- without loosening model/grit/size matching against group names or tags.
create or replace function public.search_storefront_products(p_query text, p_offset integer default 0, p_limit integer default 1000)
 returns setof storefront_products
 language sql
 stable
 set search_path to 'public'
as $function$
  with query_facts as materialized (select public.storefront_search_facets(p_query,true) facts where length(trim(p_query)) between 1 and 256),
  requested as materialized (select * from query_facts where facts->'kinds'<>'[]'::jsonb or facts->'models'<>'[]'::jsonb
    or facts->'sizes'<>'[]'::jsonb or facts->'grits'<>'[]'::jsonb or facts->'backings'<>'[]'::jsonb
    or facts->'skus'<>'[]'::jsonb or facts->'tokens'<>'[]'::jsonb),
  candidates as materialized (
    select p.* from public.storefront_products p cross join requested q
    where ((q.facts->'skus')='[]'::jsonb or (q.facts->'skus') @> to_jsonb(array[trim(p.sku)]))
      and to_jsonb(public.storefront_product_kinds(concat_ws(' ',p.name_th,p.name_en,p.category_name_th))) @> (q.facts->'kinds')
      and not exists(select 1 from jsonb_array_elements_text((q.facts->'models')) model
        where position(model in regexp_replace(lower(concat_ws(' ',p.name_th,p.name_en,p.sku,p.brand)),'[^a-z0-9]','','g'))=0)
      and not exists(select 1 from jsonb_array_elements_text((q.facts->'tokens')) word
        where position(word in lower(concat_ws(' ',p.name_th,p.name_en,p.brand,p.sku,p.group_name,p.category_name_th,array_to_string(p.tags,' '),array_to_string(p.feature_tags,' '))))=0)
  ), computed as materialized (
    select p.id,case when q.facts->'models'='[]'::jsonb and q.facts->'sizes'='[]'::jsonb
      and q.facts->'grits'='[]'::jsonb and q.facts->'backings'='[]'::jsonb
      and q.facts->'skus'='[]'::jsonb and q.facts->'tokens'='[]'::jsonb then q.facts
      -- Group ranges/tags are discovery evidence only, never SKU variant facts.
      -- Otherwise a group '#80-#500' would make its #400 SKU match #500.
      else public.storefront_search_facets(concat_ws(' ',p.name_th,p.name_en,p.sku,p.brand))
        || jsonb_build_object('identity',public.storefront_search_facets(concat_ws(' ',p.name_th,p.name_en,p.sku,p.brand,p.group_name,p.category_name_th,array_to_string(p.tags,' '),array_to_string(p.feature_tags,' ')))->>'identity') end facts
    from candidates p cross join requested q
  )
  select p.* from candidates p join computed c on c.id=p.id cross join requested q
  where not exists(select 1 from jsonb_array_elements_text((q.facts->'models')) model
      where not ((c.facts->'models') @> to_jsonb(array[model]))
        and position(model in regexp_replace(lower(p.sku),'[^a-z0-9]','','g'))=0)
    and (c.facts->'sizes') @> (q.facts->'sizes')
    and (c.facts->'grits') @> (q.facts->'grits') and (c.facts->'backings') @> (q.facts->'backings')
    and (c.facts->'skus') @> (q.facts->'skus')
    and not exists(select 1 from jsonb_array_elements_text((q.facts->'tokens')) word
      where position(word in (c.facts->>'identity'))=0
        and position(word in lower(p.sku))=0)
  order by p.is_featured desc,p.name_th,p.id
  offset greatest(0,coalesce(p_offset,0)) limit least(1000,greatest(1,coalesce(p_limit,1000)));
$function$;
