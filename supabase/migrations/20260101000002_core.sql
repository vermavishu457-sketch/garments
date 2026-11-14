-- =============================================================================
-- 0002 · Core: profiles, addresses, role helpers
-- =============================================================================

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  email text,
  phone text,
  role public.user_role not null default 'customer',
  business_name text,
  gst_number text check (gst_number is null or gst_number ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  pan text check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  business_type public.business_type,
  b2b_status public.b2b_status not null default 'none',
  b2b_reviewed_at timestamptz,
  b2b_reviewed_by uuid references auth.users (id) on delete set null,
  city text,
  state text,
  expected_monthly_volume text,
  credit_limit numeric(12, 2) not null default 0 check (credit_limit >= 0),
  credit_terms_days integer not null default 0 check (credit_terms_days in (0, 15, 30, 45, 60)),
  preferred_language public.locale_code not null default 'en',
  -- staff-only: which admin areas a staff member may use (admins get everything)
  staff_permissions text[] not null default '{}',
  -- messaging consent / preferences
  whatsapp_opt_in boolean not null default false,
  marketing_opt_in boolean not null default false,
  notification_prefs jsonb not null default '{"email": true, "whatsapp": false, "in_app": true}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index profiles_role_idx on public.profiles (role);
create index profiles_b2b_status_idx on public.profiles (b2b_status) where b2b_status <> 'none';
create index profiles_email_idx on public.profiles (lower(email));
create index profiles_phone_idx on public.profiles (phone);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------- role helpers (SECURITY DEFINER so RLS policies can call them) ----
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
  );
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role in ('admin', 'staff')
  );
$$;

create or replace function public.has_permission(perm text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (p.role = 'admin' or (p.role = 'staff' and perm = any (p.staff_permissions)))
  );
$$;

create or replace function public.is_approved_b2b()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'b2b' and p.b2b_status = 'approved'
  );
$$;

-- ---------- privilege-escalation guard ---------------------------------------
-- A signed-in user may edit their own profile, but must never be able to change
-- role, B2B approval, credit or staff permissions. Only admins (via is_admin())
-- or trusted server code (service_role / postgres) may.
create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin') or public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.role := 'customer';
    new.b2b_status := case when new.b2b_status = 'pending' then 'pending'::public.b2b_status else 'none'::public.b2b_status end;
    new.credit_limit := 0;
    new.credit_terms_days := 0;
    new.staff_permissions := '{}';
    new.b2b_reviewed_at := null;
    new.b2b_reviewed_by := null;
    return new;
  end if;

  new.role := old.role;
  new.credit_limit := old.credit_limit;
  new.credit_terms_days := old.credit_terms_days;
  new.staff_permissions := old.staff_permissions;
  new.b2b_reviewed_at := old.b2b_reviewed_at;
  new.b2b_reviewed_by := old.b2b_reviewed_by;
  -- a customer may (re)apply for a business account, nothing else
  if new.b2b_status is distinct from old.b2b_status then
    if not (new.b2b_status = 'pending' and old.b2b_status in ('none', 'rejected')) then
      new.b2b_status := old.b2b_status;
    end if;
  end if;
  return new;
end;
$$;

create trigger profiles_protect_columns
  before insert or update on public.profiles
  for each row execute function public.protect_profile_columns();

-- ---------- auto-create a profile for every auth user ------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, phone, full_name, preferred_language)
  values (
    new.id,
    new.email,
    new.phone,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    case when new.raw_user_meta_data ->> 'preferred_language' = 'hi' then 'hi'::public.locale_code else 'en'::public.locale_code end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- addresses --------------------------------------------------------
create table public.addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  label text not null default 'Home',
  name text not null,
  phone text not null check (phone ~ '^[6-9][0-9]{9}$'),
  line1 text not null,
  line2 text,
  city text not null,
  state text not null,
  pincode text not null check (pincode ~ '^[1-9][0-9]{5}$'),
  country text not null default 'IN',
  is_billing boolean not null default false,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index addresses_user_idx on public.addresses (user_id);
create unique index addresses_one_default_idx on public.addresses (user_id) where is_default;

create trigger addresses_set_updated_at
  before update on public.addresses
  for each row execute function public.set_updated_at();

-- ---------- staff-only internal notes (orders, quotes, customers, enquiries) --
-- Kept in a separate table (instead of an `internal_notes` column) so customers
-- who can read their own order/quote rows can never read staff notes.
create table public.internal_notes (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('order', 'quote', 'customer', 'enquiry', 'sample', 'production_job', 'return')),
  entity_id uuid not null,
  author_id uuid references auth.users (id) on delete set null,
  body text not null,
  created_at timestamptz not null default now()
);

create index internal_notes_entity_idx on public.internal_notes (entity_type, entity_id, created_at desc);
