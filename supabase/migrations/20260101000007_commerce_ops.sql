-- =============================================================================
-- 0007 · Coupons, shipping rules, notifications, logs, rate limiting, webhooks
-- =============================================================================

create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(code) and code ~ '^[A-Z0-9_-]{3,30}$'),
  description text,
  type public.coupon_type not null,
  value numeric(10, 2) not null default 0 check (value >= 0),
  min_order_value numeric(10, 2) not null default 0,
  max_discount numeric(10, 2),
  usage_limit integer,
  per_user_limit integer not null default 1,
  used_count integer not null default 0,
  first_order_only boolean not null default false,
  channel public.sales_channel,                -- null → both
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (type <> 'percent' or value <= 100)
);
create trigger coupons_set_updated_at before update on public.coupons
  for each row execute function public.set_updated_at();

create table public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.coupons (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  contact text,                                -- guest email / phone, for per-user limits
  amount numeric(10, 2) not null,
  created_at timestamptz not null default now(),
  unique (coupon_id, order_id)
);
create index coupon_redemptions_user_idx on public.coupon_redemptions (coupon_id, user_id);

create or replace function public.coupon_redemption_counter()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.coupons set used_count = used_count + 1 where id = new.coupon_id;
    return new;
  end if;
  update public.coupons set used_count = greatest(used_count - 1, 0) where id = old.coupon_id;
  return old;
end;
$$;
create trigger coupon_redemptions_counter
  after insert or delete on public.coupon_redemptions
  for each row execute function public.coupon_redemption_counter();

-- State-wise shipping zones (global rules live in site_settings('shipping'))
create table public.shipping_zones (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  states text[] not null default '{}',         -- state names; empty → rest of India (fallback)
  base_rate numeric(10, 2) not null default 0, -- first 500 g
  per_500g_rate numeric(10, 2) not null default 0,
  free_above numeric(10, 2),                   -- overrides the global threshold when set
  cod_available boolean not null default true,
  eta_min_days integer not null default 3,
  eta_max_days integer not null default 7,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger shipping_zones_set_updated_at before update on public.shipping_zones
  for each row execute function public.set_updated_at();

-- Anti-fraud: pincodes where COD is refused (high RTO) or delivery is unavailable
create table public.pincode_rules (
  pincode text primary key check (pincode ~ '^[1-9][0-9]{5}$'),
  cod_blocked boolean not null default true,
  delivery_blocked boolean not null default false,
  reason text,
  created_at timestamptz not null default now()
);

-- In-app notifications (Supabase Realtime)
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  audience public.notification_audience not null default 'user',
  user_id uuid references auth.users (id) on delete cascade,   -- null when audience = 'staff'
  type text not null,                          -- 'order' | 'quote' | 'enquiry' | 'payment' | 'b2b' | ...
  title text not null,
  body text,
  href text,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  check (audience = 'staff' or user_id is not null)
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_staff_idx on public.notifications (created_at desc) where audience = 'staff';

-- Per-staff read state for staff-wide notifications
create table public.notification_reads (
  notification_id uuid not null references public.notifications (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notification_id, user_id)
);

-- Every outbound email / WhatsApp / SMS is logged
create table public.message_log (
  id uuid primary key default gen_random_uuid(),
  channel public.message_channel not null,
  template text not null,
  recipient text not null,
  subject text,
  status public.message_status not null default 'queued',
  provider_id text,
  error text,
  related_type text,
  related_id uuid,
  payload jsonb,
  created_at timestamptz not null default now()
);
create index message_log_related_idx on public.message_log (related_type, related_id);
create index message_log_created_idx on public.message_log (created_at desc);

-- Unsubscribes / suppression list (checked before every marketing-type send)
create table public.email_suppressions (
  email text primary key,
  reason text not null default 'unsubscribed',
  categories text[] not null default '{marketing}',
  created_at timestamptz not null default now()
);

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users (id) on delete set null,
  actor_email text,
  action text not null,                        -- 'product.update', 'order.status', 'page.publish', ...
  entity_type text,
  entity_id text,
  summary text,
  diff jsonb,
  ip text,
  user_agent text,
  created_at timestamptz not null default now()
);
create index audit_log_created_idx on public.audit_log (created_at desc);
create index audit_log_entity_idx on public.audit_log (entity_type, entity_id);
create index audit_log_actor_idx on public.audit_log (actor_id, created_at desc);

-- Webhook idempotency (Razorpay, shipping)
create table public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  event_type text,
  payload jsonb,
  status text not null default 'received' check (status in ('received', 'processed', 'failed', 'ignored')),
  error text,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider, event_id)
);

-- Fixed-window rate limiter usable from any server route
create table public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  count integer not null default 1,
  primary key (key, window_start)
);

create or replace function public.check_rate_limit(p_key text, p_max integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_count integer;
begin
  insert into public.rate_limits as rl (key, window_start, count)
  values (p_key, v_window, 1)
  on conflict (key, window_start) do update set count = rl.count + 1
  returning count into v_count;

  -- opportunistic cleanup of old windows
  if random() < 0.02 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;

  return v_count <= p_max;
end;
$$;

-- "Only buyers can review": true when the signed-in user has a delivered order containing the product
create or replace function public.has_purchased(p_product_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.orders o
      join public.order_items oi on oi.order_id = o.id
    where o.user_id = auth.uid()
      and o.status = 'delivered'
      and oi.product_id = p_product_id
  );
$$;

-- Attach guest orders / quotes to an account once the user has verified the same email or phone
create or replace function public.claim_guest_records(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_phone text;
  v_email_ok boolean;
  v_phone_ok boolean;
  v_count integer := 0;
  v_rows integer;
begin
  select lower(u.email), right(regexp_replace(coalesce(u.phone, ''), '\D', '', 'g'), 10),
         u.email_confirmed_at is not null, u.phone_confirmed_at is not null
    into v_email, v_phone, v_email_ok, v_phone_ok
    from auth.users u where u.id = p_user_id;

  if v_email_ok and v_email is not null and v_email <> '' then
    update public.orders set user_id = p_user_id
      where user_id is null and lower(guest_email) = v_email;
    get diagnostics v_rows = row_count; v_count := v_count + v_rows;
    update public.quotes set user_id = p_user_id
      where user_id is null and lower(contact_email) = v_email;
    get diagnostics v_rows = row_count; v_count := v_count + v_rows;
  end if;

  if v_phone_ok and v_phone is not null and length(v_phone) = 10 then
    update public.orders set user_id = p_user_id
      where user_id is null and right(regexp_replace(coalesce(guest_phone, ''), '\D', '', 'g'), 10) = v_phone;
    get diagnostics v_rows = row_count; v_count := v_count + v_rows;
    update public.quotes set user_id = p_user_id
      where user_id is null and right(regexp_replace(coalesce(contact_phone, ''), '\D', '', 'g'), 10) = v_phone;
    get diagnostics v_rows = row_count; v_count := v_count + v_rows;
  end if;

  return v_count;
end;
$$;
