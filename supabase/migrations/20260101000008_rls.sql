-- =============================================================================
-- 0008 · Row Level Security on EVERY table + grants
--
-- Model
--   · anon / authenticated may read published catalog + CMS content.
--   · A signed-in customer sees only their own profile, addresses, carts, orders,
--     payments, shipments, quotes, samples, returns and notifications.
--   · Staff/admin access goes through is_staff() / is_admin() / has_permission(),
--     which read profiles.role server-side (never trusted from the client).
--   · All money-moving writes (orders, payments, quotes, enquiries, coupons …)
--     happen in server routes with the service-role key after validation and
--     rate limiting; there are deliberately NO customer insert/update policies
--     on those tables.
-- =============================================================================

-- ---------- enable RLS everywhere --------------------------------------------
do $$
declare
  t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public'
  loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end;
$$;

-- ---------- profiles ---------------------------------------------------------
create policy "profiles: read own or staff" on public.profiles
  for select using (id = (select auth.uid()) or public.is_staff());
create policy "profiles: insert own" on public.profiles
  for insert with check (id = (select auth.uid()));
create policy "profiles: update own or admin" on public.profiles
  for update using (id = (select auth.uid()) or public.is_admin())
  with check (id = (select auth.uid()) or public.is_admin());

-- ---------- addresses --------------------------------------------------------
create policy "addresses: own" on public.addresses
  for all using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "addresses: staff read" on public.addresses
  for select using (public.is_staff());

-- ---------- internal notes (staff only) --------------------------------------
create policy "internal_notes: staff" on public.internal_notes
  for all using (public.is_staff()) with check (public.is_staff());

-- ---------- catalog ----------------------------------------------------------
create policy "categories: public read active" on public.categories
  for select using (is_active or public.is_staff());
create policy "categories: staff write" on public.categories
  for all using (public.is_staff()) with check (public.is_staff());

create policy "size_charts: public read" on public.size_charts
  for select using (true);
create policy "size_charts: staff write" on public.size_charts
  for all using (public.is_staff()) with check (public.is_staff());

create policy "products: public read published" on public.products
  for select using (status = 'published' or public.is_staff());
create policy "products: staff write" on public.products
  for all using (public.is_staff()) with check (public.is_staff());

create policy "variants: public read of published products" on public.product_variants
  for select using (
    public.is_staff()
    or (is_active and exists (
      select 1 from public.products p where p.id = product_id and p.status = 'published'
    ))
  );
create policy "variants: staff write" on public.product_variants
  for all using (public.is_staff()) with check (public.is_staff());

-- Wholesale tiers: approved B2B buyers + staff. When the admin chooses to show
-- prices publicly (or as a range), the server renders them with the service role.
create policy "price_tiers: approved b2b or staff read" on public.price_tiers
  for select using (public.is_staff() or public.is_approved_b2b());
create policy "price_tiers: staff write" on public.price_tiers
  for all using (public.is_staff()) with check (public.is_staff());

create policy "collections: public read active" on public.collections
  for select using (is_active or public.is_staff());
create policy "collections: staff write" on public.collections
  for all using (public.is_staff()) with check (public.is_staff());
create policy "collection_products: public read" on public.collection_products
  for select using (true);
create policy "collection_products: staff write" on public.collection_products
  for all using (public.is_staff()) with check (public.is_staff());

create policy "reviews: public read approved, own, staff" on public.product_reviews
  for select using (status = 'approved' or user_id = (select auth.uid()) or public.is_staff());
create policy "reviews: verified buyers insert pending" on public.product_reviews
  for insert with check (
    user_id = (select auth.uid())
    and status = 'pending'
    and is_verified_buyer
    and public.has_purchased(product_id)
  );
create policy "reviews: staff moderate" on public.product_reviews
  for all using (public.is_staff()) with check (public.is_staff());

-- ---------- carts ------------------------------------------------------------
create policy "carts: own" on public.carts
  for all using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "cart_items: own cart" on public.cart_items
  for all using (
    exists (select 1 from public.carts c where c.id = cart_id and c.user_id = (select auth.uid()))
  )
  with check (
    exists (select 1 from public.carts c where c.id = cart_id and c.user_id = (select auth.uid()))
  );

-- ---------- orders and children ----------------------------------------------
create policy "orders: read own or staff" on public.orders
  for select using (user_id = (select auth.uid()) or public.is_staff());
create policy "orders: staff write" on public.orders
  for all using (public.is_staff()) with check (public.is_staff());

create policy "order_items: read own or staff" on public.order_items
  for select using (
    public.is_staff()
    or exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid()))
  );
create policy "order_items: staff write" on public.order_items
  for all using (public.is_staff()) with check (public.is_staff());

create policy "order_events: read own visible or staff" on public.order_events
  for select using (
    public.is_staff()
    or (is_customer_visible and exists (
      select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())
    ))
  );
create policy "order_events: staff write" on public.order_events
  for all using (public.is_staff()) with check (public.is_staff());

create policy "payments: read own or staff" on public.payments
  for select using (
    public.is_staff()
    or exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid()))
    or exists (select 1 from public.samples s where s.id = sample_id and s.user_id = (select auth.uid()))
  );
create policy "payments: staff write" on public.payments
  for all using (public.is_staff()) with check (public.is_staff());

create policy "refunds: read own or staff" on public.refunds
  for select using (
    public.is_staff()
    or exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid()))
  );
create policy "refunds: staff write" on public.refunds
  for all using (public.is_staff()) with check (public.is_staff());

create policy "shipments: read own or staff" on public.shipments
  for select using (
    public.is_staff()
    or exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid()))
  );
create policy "shipments: staff write" on public.shipments
  for all using (public.is_staff()) with check (public.is_staff());

create policy "returns: read own or staff" on public.return_requests
  for select using (user_id = (select auth.uid()) or public.is_staff());
create policy "returns: staff write" on public.return_requests
  for all using (public.is_staff()) with check (public.is_staff());

create policy "production_jobs: read own or staff" on public.production_jobs
  for select using (
    public.is_staff()
    or exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid()))
  );
create policy "production_jobs: staff write" on public.production_jobs
  for all using (public.is_staff()) with check (public.is_staff());

create policy "order_feedback: read own or staff" on public.order_feedback
  for select using (user_id = (select auth.uid()) or public.is_staff());

-- ---------- quotes, samples --------------------------------------------------
create policy "quotes: read own or staff" on public.quotes
  for select using (user_id = (select auth.uid()) or public.is_staff());
create policy "quotes: staff write" on public.quotes
  for all using (public.is_staff()) with check (public.is_staff());

create policy "quote_messages: read own or staff" on public.quote_messages
  for select using (
    public.is_staff()
    or exists (select 1 from public.quotes q where q.id = quote_id and q.user_id = (select auth.uid()))
  );
create policy "quote_messages: buyer posts on own quote" on public.quote_messages
  for insert with check (
    sender_id = (select auth.uid())
    and sender_role = 'buyer'
    and exists (select 1 from public.quotes q where q.id = quote_id and q.user_id = (select auth.uid()))
  );
create policy "quote_messages: staff write" on public.quote_messages
  for all using (public.is_staff()) with check (public.is_staff());

create policy "samples: read own or staff" on public.samples
  for select using (user_id = (select auth.uid()) or public.is_staff());
create policy "samples: staff write" on public.samples
  for all using (public.is_staff()) with check (public.is_staff());

-- ---------- enquiries (public inserts go through rate-limited server routes) --
create policy "enquiries: read own or staff" on public.enquiries
  for select using (user_id = (select auth.uid()) or public.is_staff());
create policy "enquiries: staff write" on public.enquiries
  for all using (public.is_staff()) with check (public.is_staff());
create policy "enquiry_replies: staff" on public.enquiry_replies
  for all using (public.is_staff()) with check (public.is_staff());

-- ---------- CMS --------------------------------------------------------------
create policy "pages: public read published" on public.pages
  for select using (status = 'published' or public.is_staff());
create policy "pages: staff write" on public.pages
  for all using (public.is_staff()) with check (public.is_staff());

create policy "page_versions: public read live version" on public.page_versions
  for select using (
    public.is_staff()
    or exists (
      select 1 from public.pages p
      where p.id = page_id and p.published_version_id = page_versions.id and p.status = 'published'
    )
  );
create policy "page_versions: staff write" on public.page_versions
  for all using (public.is_staff()) with check (public.is_staff());

create policy "page_drafts: staff" on public.page_drafts
  for all using (public.is_staff()) with check (public.is_staff());
create policy "blocks_library: staff" on public.blocks_library
  for all using (public.is_staff()) with check (public.is_staff());

create policy "media: public read" on public.media
  for select using (bucket = 'media' or public.is_staff());
create policy "media: staff write" on public.media
  for all using (public.is_staff()) with check (public.is_staff());

create policy "navigation: public read active" on public.navigation
  for select using (is_active or public.is_staff());
create policy "navigation: staff write" on public.navigation
  for all using (public.is_staff()) with check (public.is_staff());

create policy "site_settings: public read public keys" on public.site_settings
  for select using (is_public or public.is_staff());
create policy "site_settings: settings permission write" on public.site_settings
  for all using (public.has_permission('settings')) with check (public.has_permission('settings'));

create policy "redirects: public read active" on public.redirects
  for select using (is_active or public.is_staff());
create policy "redirects: staff write" on public.redirects
  for all using (public.is_staff()) with check (public.is_staff());

create policy "translations: public read" on public.translations
  for select using (true);
create policy "translations: staff write" on public.translations
  for all using (public.is_staff()) with check (public.is_staff());

create policy "faqs: public read active" on public.faqs
  for select using (is_active or public.is_staff());
create policy "faqs: staff write" on public.faqs
  for all using (public.is_staff()) with check (public.is_staff());

create policy "blog_posts: public read published" on public.blog_posts
  for select using ((status = 'published' and published_at <= now()) or public.is_staff());
create policy "blog_posts: staff write" on public.blog_posts
  for all using (public.is_staff()) with check (public.is_staff());

create policy "testimonials: public read approved with permission" on public.testimonials
  for select using ((status = 'approved' and permission_confirmed) or public.is_staff());
create policy "testimonials: staff write" on public.testimonials
  for all using (public.is_staff()) with check (public.is_staff());

create policy "client_logos: public read active with permission" on public.client_logos
  for select using ((is_active and permission_confirmed) or public.is_staff());
create policy "client_logos: staff write" on public.client_logos
  for all using (public.is_staff()) with check (public.is_staff());

-- ---------- commerce ops -----------------------------------------------------
create policy "coupons: staff" on public.coupons
  for all using (public.is_staff()) with check (public.is_staff());
create policy "coupon_redemptions: read own or staff" on public.coupon_redemptions
  for select using (user_id = (select auth.uid()) or public.is_staff());

create policy "shipping_zones: public read active" on public.shipping_zones
  for select using (is_active or public.is_staff());
create policy "shipping_zones: staff write" on public.shipping_zones
  for all using (public.is_staff()) with check (public.is_staff());

create policy "pincode_rules: staff" on public.pincode_rules
  for all using (public.is_staff()) with check (public.is_staff());

create policy "notifications: read own or staff feed" on public.notifications
  for select using (
    user_id = (select auth.uid()) or (audience = 'staff' and public.is_staff())
  );
create policy "notifications: mark own read" on public.notifications
  for update using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "notification_reads: own" on public.notification_reads
  for all using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "message_log: staff read" on public.message_log
  for select using (public.is_staff());
create policy "audit_log: admin read" on public.audit_log
  for select using (public.has_permission('audit'));

-- No policies on purpose (service-role only): number_series, order_otps,
-- webhook_events, rate_limits, email_suppressions.

-- ---------- grants -----------------------------------------------------------
-- Explicit, so the project works whether or not "auto-expose new tables" is on.
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant select on all tables in schema public to anon;
grant select, insert, update, delete on all tables in schema public to authenticated;

-- service-only tables: no API access at all for anon / authenticated
revoke all on public.number_series, public.order_otps, public.webhook_events,
  public.rate_limits, public.email_suppressions from anon, authenticated;
-- wholesale price tiers are never exposed to anonymous visitors through the API
revoke all on public.price_tiers from anon;

-- Functions: lock down everything, then open only what clients may call.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
grant execute on function
  public.is_admin(), public.is_staff(), public.has_permission(text),
  public.is_approved_b2b(), public.has_purchased(uuid),
  public.search_products(text, integer)
  to anon, authenticated;

-- ---------- realtime ---------------------------------------------------------
-- Live admin badge/sound for new enquiries, quotes, orders; customer in-app notifications.
do $$
begin
  alter publication supabase_realtime add table
    public.notifications, public.enquiries, public.quotes, public.orders, public.quote_messages;
exception
  when undefined_object then
    raise notice 'publication supabase_realtime not found – skipping (non-Supabase database)';
  when duplicate_object then
    null;
end;
$$;
