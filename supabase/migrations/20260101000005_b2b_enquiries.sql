-- =============================================================================
-- 0005 · B2B: quotes (RFQ), negotiation thread, samples, production · Enquiries
-- =============================================================================

create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  quote_number text not null unique,
  user_id uuid references auth.users (id) on delete set null,
  -- guests can open their quote with this unguessable token (emailed link)
  access_token uuid not null default gen_random_uuid() unique,
  contact_name text not null,
  contact_email text,
  contact_phone text not null,
  business_name text,
  business_type public.business_type,
  gst_number text,
  city text,
  state text,
  -- Buyer's request:
  -- [{ product_id, product_name, matrix: [{ color, size, qty }], total_qty,
  --    customization: { logo: 'print'|'embroidery'|null, labels, hang_tags, packaging, notes } }]
  items jsonb not null default '[]'::jsonb,
  target_price numeric(10, 2),
  required_by_date date,
  files jsonb not null default '[]'::jsonb,   -- [{ path, name, size, mime }] in private `quote-files` bucket
  customer_notes text,
  status public.quote_status not null default 'new',
  -- Seller's quotation (filled by the quote engine + admin overrides):
  -- [{ description, product_id, hsn_code, qty, unit_price, gst_percent, customization_charge }]
  lines jsonb not null default '[]'::jsonb,
  charges jsonb not null default '[]'::jsonb, -- [{ label, amount, gst_percent }] e.g. screen setup, digitising
  subtotal numeric(12, 2),
  gst_amount numeric(12, 2),
  shipping_charge numeric(12, 2),
  quoted_amount numeric(12, 2),               -- grand total incl. GST + shipping
  advance_percent numeric(5, 2) not null default 50 check (advance_percent between 0 and 100),
  lead_time_days integer,
  payment_terms text,
  terms text,
  quote_valid_until date,
  quote_pdf_url text,                          -- private bucket path
  quoted_at timestamptz,
  responded_at timestamptz,                    -- buyer accepted / rejected
  assigned_to uuid references auth.users (id) on delete set null,
  converted_order_id uuid references public.orders (id) on delete set null,
  source text,
  utm jsonb not null default '{}'::jsonb,
  language public.locale_code not null default 'en',
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index quotes_user_idx on public.quotes (user_id, created_at desc);
create index quotes_status_idx on public.quotes (status, created_at desc);
create index quotes_assigned_idx on public.quotes (assigned_to);
create trigger quotes_set_updated_at before update on public.quotes
  for each row execute function public.set_updated_at();

alter table public.orders
  add constraint orders_quote_fk foreign key (quote_id) references public.quotes (id) on delete set null;

-- Negotiation thread per quote (buyer ↔ sales team, with attachments)
create table public.quote_messages (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes (id) on delete cascade,
  sender_id uuid references auth.users (id) on delete set null,
  sender_role text not null check (sender_role in ('buyer', 'staff', 'system')),
  body text not null check (char_length(body) between 1 and 5000),
  attachments jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index quote_messages_quote_idx on public.quote_messages (quote_id, created_at);

create table public.samples (
  id uuid primary key default gen_random_uuid(),
  sample_number text not null unique,
  quote_id uuid references public.quotes (id) on delete set null,
  user_id uuid references auth.users (id) on delete set null,
  product_id uuid references public.products (id) on delete set null,
  product_name text not null,
  variant_label text,
  qty integer not null default 1 check (qty > 0),
  customization jsonb not null default '{}'::jsonb,
  status public.sample_status not null default 'requested',
  sample_charge numeric(10, 2) not null default 0,
  shipping_charge numeric(10, 2) not null default 0,
  refundable_against_order boolean not null default false,
  shipping_address jsonb,
  courier text,
  awb text,
  feedback text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (quote_id is not null or user_id is not null)
);
create index samples_user_idx on public.samples (user_id, created_at desc);
create index samples_quote_idx on public.samples (quote_id);
create trigger samples_set_updated_at before update on public.samples
  for each row execute function public.set_updated_at();

alter table public.payments
  add constraint payments_sample_fk foreign key (sample_id) references public.samples (id) on delete cascade;

create table public.production_jobs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  status public.production_status not null default 'queued',
  planned_start date,
  planned_end date,
  actual_start date,
  actual_end date,
  progress_percent integer not null default 0 check (progress_percent between 0 and 100),
  assignee_id uuid references auth.users (id) on delete set null,
  notes text,                                  -- customer-visible production note
  stage_history jsonb not null default '[]'::jsonb,  -- [{ status, at, by }]
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id)
);
create index production_jobs_status_idx on public.production_jobs (status);
create trigger production_jobs_set_updated_at before update on public.production_jobs
  for each row execute function public.set_updated_at();

-- Delivery feedback (step 10 of the bulk order journey; also used for D2C)
create table public.order_feedback (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade unique,
  user_id uuid references auth.users (id) on delete set null,
  rating smallint not null check (rating between 1 and 5),
  quality_rating smallint check (quality_rating between 1 and 5),
  delivery_rating smallint check (delivery_rating between 1 and 5),
  comments text,
  allow_testimonial boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------- enquiries --------------------------------------------------------
create table public.enquiries (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  phone text,
  message text not null,
  type public.enquiry_type not null default 'general',
  source text,                                 -- page path or form id
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_term text,
  utm_content text,
  status public.enquiry_status not null default 'new',
  assigned_to uuid references auth.users (id) on delete set null,
  user_id uuid references auth.users (id) on delete set null,
  meta jsonb not null default '{}'::jsonb,     -- business name, city, product interest, consent ...
  language public.locale_code not null default 'en',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (email is not null or phone is not null)
);
create index enquiries_status_idx on public.enquiries (status, created_at desc);
create index enquiries_type_idx on public.enquiries (type, created_at desc);
create index enquiries_assigned_idx on public.enquiries (assigned_to);
create trigger enquiries_set_updated_at before update on public.enquiries
  for each row execute function public.set_updated_at();

create table public.enquiry_replies (
  id uuid primary key default gen_random_uuid(),
  enquiry_id uuid not null references public.enquiries (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  channel public.message_channel not null default 'email',
  subject text,
  body text not null,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index enquiry_replies_enquiry_idx on public.enquiry_replies (enquiry_id, created_at);
