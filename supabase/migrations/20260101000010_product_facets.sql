-- =============================================================================
-- 0010 · Denormalised product facets (kept in sync by trigger)
-- Lets the catalog filter/sort by price, colour and size with one indexed query
-- on `products` instead of joining variants on every page view.
-- =============================================================================

alter table public.products
  add column min_price numeric(10, 2),
  add column max_price numeric(10, 2),
  add column min_mrp numeric(10, 2),
  add column colors text[] not null default '{}',
  add column sizes text[] not null default '{}',
  add column total_stock integer not null default 0;

create index products_min_price_idx on public.products (min_price) where status = 'published';
create index products_colors_idx on public.products using gin (colors);
create index products_sizes_idx on public.products using gin (sizes);
create index products_filters_idx on public.products (gender, gsm, moq) where status = 'published';

create or replace function public.refresh_product_facets(p_product_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.products p
  set min_price = f.min_price,
      max_price = f.max_price,
      min_mrp = f.min_mrp,
      colors = coalesce(f.colors, '{}'),
      sizes = coalesce(f.sizes, '{}'),
      total_stock = coalesce(f.total_stock, 0)
  from (
    select
      min(v.retail_price) as min_price,
      max(v.retail_price) as max_price,
      min(v.mrp) as min_mrp,
      array_agg(distinct v.color) as colors,
      array_agg(distinct v.size) as sizes,
      sum(v.stock_qty)::integer as total_stock
    from public.product_variants v
    where v.product_id = p_product_id and v.is_active
  ) f
  where p.id = p_product_id;
$$;

create or replace function public.product_variants_facets_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_product_facets(old.product_id);
    return old;
  end if;
  perform public.refresh_product_facets(new.product_id);
  if tg_op = 'UPDATE' and old.product_id is distinct from new.product_id then
    perform public.refresh_product_facets(old.product_id);
  end if;
  return new;
end;
$$;

create trigger product_variants_refresh_facets
  after insert or update or delete on public.product_variants
  for each row execute function public.product_variants_facets_trigger();

revoke execute on function public.refresh_product_facets(uuid) from public, anon, authenticated;
grant execute on function public.refresh_product_facets(uuid) to service_role;
