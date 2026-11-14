-- =============================================================================
-- 0011 · Hardening (found by the RLS / function test-suite)
-- =============================================================================

-- 1. In-app notifications: a customer may only mark their own notification as
--    read. Without the column-level grant they could rewrite any column of their
--    row (e.g. audience → 'staff') and inject a message into the staff feed.
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- 2. Number series: lpad() TRUNCATES when the number is longer than the padding,
--    so the 100,000th document of a year would have collided with the 10,000th.
create or replace function public.next_number(p_series text, p_prefix text, p_pad integer default 5)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_year integer := extract(year from (now() at time zone 'Asia/Kolkata'))::integer;
  v_next integer;
  v_text text;
begin
  insert into public.number_series as ns (series, year, last_value)
  values (p_series, v_year, 1)
  on conflict (series, year) do update set last_value = ns.last_value + 1
  returning last_value into v_next;
  v_text := v_next::text;
  if length(v_text) < p_pad then
    v_text := lpad(v_text, p_pad, '0');
  end if;
  return p_prefix || '-' || v_year::text || '-' || v_text;
end;
$$;
revoke execute on function public.next_number(text, text, integer) from public, anon, authenticated;
grant execute on function public.next_number(text, text, integer) to service_role;

-- 3. An order must always carry a real shipping address object (a JSON null
--    satisfies NOT NULL on a jsonb column).
alter table public.orders
  add constraint orders_shipping_address_object check (jsonb_typeof(shipping_address) = 'object');
