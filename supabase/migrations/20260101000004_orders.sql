-- =============================================================================
-- 0004 · Carts, orders, payments, shipments, returns
-- =============================================================================

-- ---------- number series (ORD-2026-00001, QT-2026-00001, INV/PI numbers) -----
create table public.number_series (
  series text not null,
  year integer not null,
  last_value integer not null default 0,
  primary key (series, year)
);

create or replace function public.next_number(p_series text, p_prefix text, p_pad integer default 5)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_year integer := extract(year from (now() at time zone 'Asia/Kolkata'))::integer;
  v_next integer;
begin
  insert into public.number_series as ns (series, year, last_value)
  values (p_series, v_year, 1)
  on conflict (series, year) do update set last_value = ns.last_value + 1
  returning last_value into v_next;
  return p_prefix || '-' || v_year::text || '-' || lpad(v_next::text, p_pad, '0');
end;
$$;

-- ---------- carts ------------------------------------------------------------
create table public.carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete cascade,
  -- guests are identified by an httpOnly cookie holding this token
  token uuid not null default gen_random_uuid() unique,
  kind public.cart_kind not null default 'retail',
  coupon_code text,
  -- captured at checkout step 1 so abandoned-cart reminders are possible (with consent)
  contact_email text,
  contact_phone text,
  reminder_consent boolean not null default false,
  reminder_sent_at timestamptz,
  converted_order_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index carts_user_kind_idx on public.carts (user_id, kind) where user_id is not null and converted_order_id is null;
create index carts_abandoned_idx on public.carts (updated_at) where reminder_sent_at is null and converted_order_id is null;
create trigger carts_set_updated_at before update on public.carts
  for each row execute function public.set_updated_at();

create table public.cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.carts (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  variant_id uuid not null references public.product_variants (id) on delete cascade,
  qty integer not null check (qty > 0),
  -- bulk lines created from one size-colour matrix share a group id + customization
  bulk_group_id uuid,
  customization jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cart_id, variant_id)
);
create index cart_items_cart_idx on public.cart_items (cart_id);
create trigger cart_items_set_updated_at before update on public.cart_items
  for each row execute function public.set_updated_at();

-- ---------- orders -----------------------------------------------------------
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  user_id uuid references auth.users (id) on delete set null,
  -- guest checkout (claimed by matching verified email/phone after signup)
  guest_name text,
  guest_email text,
  guest_phone text,
  channel public.sales_channel not null default 'd2c',
  status public.order_status not null default 'pending_payment',
  status_before_hold public.order_status,
  subtotal numeric(12, 2) not null default 0,       -- taxable value before discount
  discount numeric(12, 2) not null default 0,
  coupon_code text,
  shipping_charge numeric(12, 2) not null default 0,
  cod_fee numeric(12, 2) not null default 0,
  cgst_amount numeric(12, 2) not null default 0,
  sgst_amount numeric(12, 2) not null default 0,
  igst_amount numeric(12, 2) not null default 0,
  gst_amount numeric(12, 2) not null default 0,     -- cgst + sgst + igst
  total numeric(12, 2) not null default 0,
  amount_paid numeric(12, 2) not null default 0,    -- maintained by trigger on payments/refunds
  amount_refunded numeric(12, 2) not null default 0,
  balance_due numeric(12, 2) not null default 0,
  -- B2B: advance % agreed on the quote; advance_due is the amount needed to start production
  advance_percent numeric(5, 2) not null default 100 check (advance_percent between 0 and 100),
  advance_due numeric(12, 2) not null default 0,
  payment_method public.payment_method,
  payment_terms text,
  credit_due_date date,
  razorpay_order_id text,
  shipping_address jsonb not null,
  billing_address jsonb,
  place_of_supply text,                              -- state used for CGST/SGST vs IGST
  buyer_gst_number text,
  proforma_number text unique,
  gst_invoice_number text unique,
  invoice_date date,
  customer_notes text,
  expected_dispatch_date date,
  quote_id uuid,
  cod_confirmed_at timestamptz,
  cancelled_reason text,
  language public.locale_code not null default 'en',
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index orders_user_idx on public.orders (user_id, created_at desc);
create index orders_status_idx on public.orders (status, created_at desc);
create index orders_channel_idx on public.orders (channel, created_at desc);
create index orders_created_idx on public.orders (created_at desc);
create index orders_guest_email_idx on public.orders (lower(guest_email)) where user_id is null;
create index orders_guest_phone_idx on public.orders (guest_phone) where user_id is null;
create index orders_razorpay_idx on public.orders (razorpay_order_id);
create index orders_quote_idx on public.orders (quote_id);
create trigger orders_set_updated_at before update on public.orders
  for each row execute function public.set_updated_at();

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  product_id uuid references public.products (id) on delete set null,
  variant_id uuid references public.product_variants (id) on delete set null,
  sku text,
  name text not null,                 -- snapshot at time of order
  variant_label text,                 -- "Black / L" snapshot
  hsn_code text,
  image text,
  qty integer not null check (qty > 0),
  unit_price numeric(10, 2) not null check (unit_price >= 0),   -- exclusive of GST
  gst_percent numeric(5, 2) not null default 0,
  line_total numeric(12, 2) not null,                           -- qty * unit_price (taxable)
  customization jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index order_items_order_idx on public.order_items (order_id);
create index order_items_product_idx on public.order_items (product_id);

create table public.order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  event_type text not null,           -- 'status_change' | 'payment' | 'shipment' | 'note' | 'production' | ...
  from_status public.order_status,
  to_status public.order_status,
  note text,
  -- false → staff-only event (hidden from the customer timeline)
  is_customer_visible boolean not null default true,
  created_at timestamptz not null default now()
);
create index order_events_order_idx on public.order_events (order_id, created_at);

-- ---------- payments ---------------------------------------------------------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders (id) on delete cascade,
  sample_id uuid,
  method public.payment_method not null,
  kind public.payment_kind not null default 'full',
  amount numeric(12, 2) not null check (amount > 0),
  status public.payment_status not null default 'created',
  provider_order_id text,
  provider_payment_id text unique,    -- idempotency key for gateway captures
  utr_number text,
  proof_url text,                     -- path in the private `payment-proofs` bucket
  notes text,
  submitted_by uuid references auth.users (id) on delete set null,
  verified_by uuid references auth.users (id) on delete set null,
  verified_at timestamptz,
  paid_at timestamptz,
  raw jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (order_id is not null or sample_id is not null)
);
create index payments_order_idx on public.payments (order_id, created_at);
create index payments_status_idx on public.payments (status, created_at desc);
create unique index payments_utr_idx on public.payments (utr_number) where utr_number is not null and status in ('pending', 'captured');
create trigger payments_set_updated_at before update on public.payments
  for each row execute function public.set_updated_at();

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  payment_id uuid references public.payments (id) on delete set null,
  amount numeric(12, 2) not null check (amount > 0),
  status public.refund_status not null default 'pending',
  provider_refund_id text unique,
  reason text,
  credit_note_number text unique,
  created_by uuid references auth.users (id) on delete set null,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index refunds_order_idx on public.refunds (order_id);
create trigger refunds_set_updated_at before update on public.refunds
  for each row execute function public.set_updated_at();

-- amount_paid / amount_refunded / balance_due are always derived from the ledger,
-- so webhook retries and manual corrections can never double count.
create or replace function public.recompute_order_payment_totals(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_paid numeric(12, 2);
  v_refunded numeric(12, 2);
begin
  if p_order_id is null then
    return;
  end if;
  select coalesce(sum(amount), 0) into v_paid
    from public.payments where order_id = p_order_id and status = 'captured';
  select coalesce(sum(amount), 0) into v_refunded
    from public.refunds where order_id = p_order_id and status = 'processed';
  update public.orders o
    set amount_paid = v_paid,
        amount_refunded = v_refunded,
        balance_due = greatest(o.total - v_paid, 0)
    where o.id = p_order_id;
end;
$$;

create or replace function public.payments_after_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.recompute_order_payment_totals(old.order_id);
    return old;
  end if;
  perform public.recompute_order_payment_totals(new.order_id);
  if tg_op = 'UPDATE' and old.order_id is distinct from new.order_id then
    perform public.recompute_order_payment_totals(old.order_id);
  end if;
  return new;
end;
$$;

create trigger payments_recompute_totals
  after insert or update or delete on public.payments
  for each row execute function public.payments_after_change();

create trigger refunds_recompute_totals
  after insert or update or delete on public.refunds
  for each row execute function public.payments_after_change();

create or replace function public.orders_total_changed()
returns trigger
language plpgsql
as $$
begin
  if new.total is distinct from old.total then
    new.balance_due := greatest(new.total - new.amount_paid, 0);
  end if;
  return new;
end;
$$;
create trigger orders_total_changed before update on public.orders
  for each row execute function public.orders_total_changed();

-- ---------- shipments --------------------------------------------------------
create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  mode public.shipment_mode not null default 'courier',
  provider text,                      -- 'shiprocket' | 'delhivery' | 'manual'
  provider_order_id text,
  provider_shipment_id text,
  courier text,
  awb text,
  tracking_url text,
  status public.shipment_status not null default 'pending',
  weight_grams integer,
  dimensions jsonb,                   -- { "l": 30, "b": 25, "h": 10 } in cm
  label_url text,
  manifest_url text,
  pickup_scheduled_at timestamptz,
  shipped_at timestamptz,
  delivered_at timestamptz,
  -- bulk / transport dispatch
  transporter_name text,
  lr_number text,
  lr_copy_url text,                   -- private bucket path
  eway_bill_number text,
  eway_bill_url text,                 -- private bucket path
  -- RTO / delivery failure handling
  failure_reason text,
  rto_reason text,
  tracking_events jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index shipments_order_idx on public.shipments (order_id);
create index shipments_awb_idx on public.shipments (awb);
create index shipments_status_idx on public.shipments (status);
create trigger shipments_set_updated_at before update on public.shipments
  for each row execute function public.set_updated_at();

-- ---------- returns / exchanges / defect claims -------------------------------
create table public.return_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  type public.return_type not null default 'return',
  reason text not null,
  items jsonb not null default '[]'::jsonb,   -- [{ order_item_id, qty }]
  photos jsonb not null default '[]'::jsonb,  -- private bucket paths
  status public.return_status not null default 'requested',
  resolution_notes text,
  handled_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index return_requests_order_idx on public.return_requests (order_id);
create index return_requests_status_idx on public.return_requests (status, created_at desc);
create trigger return_requests_set_updated_at before update on public.return_requests
  for each row execute function public.set_updated_at();

-- ---------- one-time codes for COD confirmation / public order lookup ---------
create table public.order_otps (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  purpose text not null default 'cod_confirm',
  code_hash text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index order_otps_order_idx on public.order_otps (order_id, purpose);

-- ---------- atomic order creation --------------------------------------------
-- Called only by trusted server code (service_role). Prices are computed and
-- validated on the server (lib/pricing); this function guarantees that the
-- order, its items, the first timeline event and stock decrements commit together.
create or replace function public.create_order(p_order jsonb, p_items jsonb)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_item jsonb;
  v_variant uuid;
  v_qty integer;
  v_made_to_order boolean;
  v_updated integer;
begin
  insert into public.orders (
    order_number, user_id, guest_name, guest_email, guest_phone, channel, status,
    subtotal, discount, coupon_code, shipping_charge, cod_fee,
    cgst_amount, sgst_amount, igst_amount, gst_amount, total, balance_due,
    advance_percent, advance_due, payment_method, payment_terms, credit_due_date,
    shipping_address, billing_address, place_of_supply, buyer_gst_number,
    customer_notes, expected_dispatch_date, quote_id, language
  )
  values (
    public.next_number('order', 'ORD'),
    nullif(p_order ->> 'user_id', '')::uuid,
    p_order ->> 'guest_name', p_order ->> 'guest_email', p_order ->> 'guest_phone',
    coalesce(p_order ->> 'channel', 'd2c')::public.sales_channel,
    coalesce(p_order ->> 'status', 'pending_payment')::public.order_status,
    coalesce((p_order ->> 'subtotal')::numeric, 0),
    coalesce((p_order ->> 'discount')::numeric, 0),
    p_order ->> 'coupon_code',
    coalesce((p_order ->> 'shipping_charge')::numeric, 0),
    coalesce((p_order ->> 'cod_fee')::numeric, 0),
    coalesce((p_order ->> 'cgst_amount')::numeric, 0),
    coalesce((p_order ->> 'sgst_amount')::numeric, 0),
    coalesce((p_order ->> 'igst_amount')::numeric, 0),
    coalesce((p_order ->> 'gst_amount')::numeric, 0),
    coalesce((p_order ->> 'total')::numeric, 0),
    coalesce((p_order ->> 'total')::numeric, 0),
    coalesce((p_order ->> 'advance_percent')::numeric, 100),
    coalesce((p_order ->> 'advance_due')::numeric, (p_order ->> 'total')::numeric, 0),
    nullif(p_order ->> 'payment_method', '')::public.payment_method,
    p_order ->> 'payment_terms',
    nullif(p_order ->> 'credit_due_date', '')::date,
    p_order -> 'shipping_address',
    p_order -> 'billing_address',
    p_order ->> 'place_of_supply',
    p_order ->> 'buyer_gst_number',
    p_order ->> 'customer_notes',
    nullif(p_order ->> 'expected_dispatch_date', '')::date,
    nullif(p_order ->> 'quote_id', '')::uuid,
    coalesce(p_order ->> 'language', 'en')::public.locale_code
  )
  returning * into v_order;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_variant := nullif(v_item ->> 'variant_id', '')::uuid;
    v_qty := (v_item ->> 'qty')::integer;

    insert into public.order_items (
      order_id, product_id, variant_id, sku, name, variant_label, hsn_code, image,
      qty, unit_price, gst_percent, line_total, customization
    )
    values (
      v_order.id,
      nullif(v_item ->> 'product_id', '')::uuid,
      v_variant,
      v_item ->> 'sku',
      v_item ->> 'name',
      v_item ->> 'variant_label',
      v_item ->> 'hsn_code',
      v_item ->> 'image',
      v_qty,
      (v_item ->> 'unit_price')::numeric,
      coalesce((v_item ->> 'gst_percent')::numeric, 0),
      (v_item ->> 'line_total')::numeric,
      coalesce(v_item -> 'customization', '{}'::jsonb)
    );

    -- Ready-stock retail lines reserve stock; made-to-order and B2B lines do not.
    if v_variant is not null and v_order.channel = 'd2c' then
      select p.made_to_order into v_made_to_order
        from public.product_variants v join public.products p on p.id = v.product_id
        where v.id = v_variant;
      if not coalesce(v_made_to_order, false) then
        update public.product_variants
          set stock_qty = stock_qty - v_qty
          where id = v_variant and stock_qty >= v_qty;
        get diagnostics v_updated = row_count;
        if v_updated = 0 then
          raise exception 'INSUFFICIENT_STOCK:%', coalesce(v_item ->> 'sku', v_variant::text)
            using errcode = 'P0001';
        end if;
      end if;
    end if;
  end loop;

  insert into public.order_events (order_id, actor_id, event_type, to_status, note)
  values (v_order.id, v_order.user_id, 'status_change', v_order.status, 'Order placed');

  return v_order;
end;
$$;

-- Put reserved stock back when an unpaid/cancelled retail order is released.
create or replace function public.restock_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.product_variants v
    set stock_qty = v.stock_qty + oi.qty
    from public.order_items oi
      join public.orders o on o.id = oi.order_id
      join public.products p on p.id = oi.product_id
    where oi.order_id = p_order_id
      and oi.variant_id = v.id
      and o.channel = 'd2c'
      and not p.made_to_order;
end;
$$;
