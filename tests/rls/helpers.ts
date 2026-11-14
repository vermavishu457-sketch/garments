/**
 * Shared fixture for the RLS suite.
 *
 * Every test file boots its own in-memory Postgres (PGlite) with all migrations
 * applied, then `seedWorld()` inserts — as the database owner, bypassing RLS — a
 * small but complete data set: two customers, an approved B2B buyer, a pending
 * B2B applicant, two staff members with different permissions, an admin, a guest
 * order, and at least one "public" and one "must stay hidden" row in every table.
 *
 * Tests then look at that world through `anon` / `authenticated` / `service_role`
 * exactly like a Supabase API request would (see scripts/lib/local-db.ts → asRole).
 */
import type { PGlite } from '@electric-sql/pglite';
import { expect } from 'vitest';
import { asRole, createLocalDb, createTestUser, type ApiRole } from '@/scripts/lib/local-db';

export type Actor = { label: string; role: ApiRole; id: string | null };

export const ANON: Actor = { label: 'anon', role: 'anon', id: null };
export const SERVICE: Actor = { label: 'service_role', role: 'service_role', id: null };
export const user = (label: string, id: string): Actor => ({ label, role: 'authenticated', id });

/** Run one statement as the actor and return its rows. */
export function run<R = Record<string, unknown>>(
  db: PGlite,
  actor: Actor,
  sql: string,
  params: unknown[] = [],
): Promise<R[]> {
  return asRole(db, actor.role, actor.id, (q) => q<R>(sql, params));
}

/** Ids (or another column) the actor can see in a table, sorted for stable comparisons. */
export async function visible(
  db: PGlite,
  actor: Actor,
  table: string,
  column = 'id',
  where = 'true',
): Promise<string[]> {
  const rows = await run<{ v: string }>(
    db,
    actor,
    `select ${column}::text as v from public.${table} where ${where} order by 1`,
  );
  return rows.map((r) => r.v);
}

export async function count(db: PGlite, actor: Actor, table: string, where = 'true'): Promise<number> {
  const rows = await run<{ n: number }>(
    db,
    actor,
    `select count(*)::int as n from public.${table} where ${where}`,
  );
  return rows[0]!.n;
}

/** Rows touched by an UPDATE / DELETE … (RLS silently filters them, so 0 means "blocked"). */
export async function affected(
  db: PGlite,
  actor: Actor,
  sql: string,
  params: unknown[] = [],
): Promise<number> {
  const rows = await run(db, actor, `${sql} returning 1 as ok`, params);
  return rows.length;
}

/** The statement must be refused by a GRANT (permission denied) or by an RLS WITH CHECK. */
export async function expectDenied(promise: Promise<unknown>): Promise<void> {
  await expect(promise).rejects.toThrow(/permission denied|row-level security/i);
}

/** Insert one row as the database owner (bypasses RLS) and return its id. */
export async function insert(
  db: PGlite,
  table: string,
  row: Record<string, unknown>,
  returning = 'id',
): Promise<string> {
  const columns = Object.keys(row);
  const placeholders = columns.map((_, i) => `$${i + 1}`).join(', ');
  await db.exec('reset role');
  const result = await db.query<Record<string, string>>(
    `insert into public.${table} (${columns.join(', ')}) values (${placeholders}) returning ${returning}::text as id`,
    columns.map((c) => row[c]),
  );
  return result.rows[0]!.id!;
}

/** Read as the database owner (ground truth, bypasses RLS). */
export async function truth<R = Record<string, unknown>>(
  db: PGlite,
  sql: string,
  params: unknown[] = [],
): Promise<R[]> {
  await db.exec('reset role');
  return (await db.query<R>(sql, params)).rows;
}

const ADDRESS = {
  name: 'Test Buyer',
  phone: '9876543210',
  line1: '14 Industrial Area',
  city: 'Ludhiana',
  state: 'Punjab',
  pincode: '141003',
  country: 'IN',
};

export type World = Awaited<ReturnType<typeof seedWorld>>;

export async function bootWorld(): Promise<{ db: PGlite; w: World }> {
  const db = await createLocalDb();
  // Supabase grants the API roles USAGE on the `extensions` schema (pg_trgm lives there and
  // search_products() calls similarity()). The local stub in scripts/lib/local-db.ts does not,
  // so mirror the hosted behaviour here.
  await db.exec('grant usage on schema extensions to anon, authenticated, service_role');
  const w = await seedWorld(db);
  return { db, w };
}

export async function seedWorld(db: PGlite) {
  /* ---- people ---------------------------------------------------------------- */
  const aliceId = await createTestUser(db, { email: 'alice@example.com', phone: '+919811100001' });
  const bobId = await createTestUser(db, { email: 'bob@example.com', phone: '+919811100002' });
  const b2bId = await createTestUser(db, { email: 'buyer@shop.example', role: 'b2b', b2bStatus: 'approved' });
  const pendingId = await createTestUser(db, {
    email: 'applicant@shop.example',
    role: 'customer',
    b2bStatus: 'pending',
  });
  const rejectedId = await createTestUser(db, {
    email: 'rejected@shop.example',
    role: 'b2b',
    b2bStatus: 'rejected',
  });
  // staff WITHOUT the settings / audit permissions
  const staffId = await createTestUser(db, {
    email: 'ops@factory.example',
    role: 'staff',
    staffPermissions: ['orders', 'products'],
  });
  // staff WITH them
  const managerId = await createTestUser(db, {
    email: 'manager@factory.example',
    role: 'staff',
    staffPermissions: ['settings', 'audit'],
  });
  const adminId = await createTestUser(db, { email: 'owner@factory.example', role: 'admin' });
  await db.query(`update public.profiles set credit_limit = 50000, credit_terms_days = 30 where id = $1`, [
    b2bId,
  ]);

  const actors = {
    alice: user('customer alice', aliceId),
    bob: user('customer bob', bobId),
    b2b: user('approved b2b buyer', b2bId),
    pending: user('pending b2b applicant', pendingId),
    rejected: user('rejected b2b applicant', rejectedId),
    staff: user('staff (orders, products)', staffId),
    manager: user('staff (settings, audit)', managerId),
    admin: user('admin', adminId),
  };

  /* ---- catalog --------------------------------------------------------------- */
  const sizeChart = await insert(db, 'size_charts', { name: 'Tops (test)' });
  const category = await insert(db, 'categories', { slug: 't-shirts', name_en: 'T-Shirts' });
  const hiddenCategory = await insert(db, 'categories', {
    slug: 'unreleased',
    name_en: 'Unreleased',
    is_active: false,
  });

  const product = await insert(db, 'products', {
    slug: 'classic-tee',
    name_en: 'Classic Tee',
    category_id: category,
    status: 'published',
    hsn_code: '6109',
    gst_percent: 5,
    moq: 100,
  });
  const madeToOrder = await insert(db, 'products', {
    slug: 'school-uniform',
    name_en: 'School Uniform',
    category_id: category,
    status: 'published',
    made_to_order: true,
  });
  const draftProduct = await insert(db, 'products', {
    slug: 'secret-hoodie',
    name_en: 'Secret Hoodie',
    status: 'draft',
  });
  const archivedProduct = await insert(db, 'products', {
    slug: 'old-polo',
    name_en: 'Old Polo',
    status: 'archived',
  });

  const variant = await insert(db, 'product_variants', {
    product_id: product,
    sku: 'TEE-BLK-M',
    color: 'Black',
    size: 'M',
    retail_price: 499,
    mrp: 699,
    stock_qty: 10,
  });
  const variantL = await insert(db, 'product_variants', {
    product_id: product,
    sku: 'TEE-BLK-L',
    color: 'Black',
    size: 'L',
    retail_price: 499,
    stock_qty: 3,
  });
  const inactiveVariant = await insert(db, 'product_variants', {
    product_id: product,
    sku: 'TEE-RED-M',
    color: 'Red',
    size: 'M',
    retail_price: 499,
    is_active: false,
  });
  const mtoVariant = await insert(db, 'product_variants', {
    product_id: madeToOrder,
    sku: 'UNI-NAVY-30',
    color: 'Navy',
    size: '30',
    retail_price: 899,
    stock_qty: 0,
  });
  const draftVariant = await insert(db, 'product_variants', {
    product_id: draftProduct,
    sku: 'HOOD-BLK-M',
    color: 'Black',
    size: 'M',
    retail_price: 1299,
    stock_qty: 5,
  });

  const tier = await insert(db, 'price_tiers', {
    product_id: product,
    min_qty: 100,
    max_qty: 499,
    price_per_piece: 210,
  });
  await insert(db, 'price_tiers', { product_id: product, min_qty: 500, price_per_piece: 190 });

  const collection = await insert(db, 'collections', { slug: 'summer', name_en: 'Summer' });
  const hiddenCollection = await insert(db, 'collections', {
    slug: 'next-season',
    name_en: 'Next season',
    is_active: false,
  });
  await db.query(`insert into public.collection_products (collection_id, product_id) values ($1, $2)`, [
    collection,
    product,
  ]);

  /* ---- orders ---------------------------------------------------------------- */
  const order = (overrides: Record<string, unknown>) =>
    insert(db, 'orders', {
      shipping_address: ADDRESS,
      total: 1050,
      subtotal: 1000,
      gst_amount: 50,
      balance_due: 1050,
      ...overrides,
    });

  const aliceDelivered = await order({ order_number: 'ORD-T-0001', user_id: aliceId, status: 'delivered' });
  const alicePending = await order({
    order_number: 'ORD-T-0002',
    user_id: aliceId,
    status: 'pending_payment',
  });
  const bobOrder = await order({ order_number: 'ORD-T-0003', user_id: bobId, status: 'confirmed' });
  const b2bOrder = await order({
    order_number: 'ORD-T-0004',
    user_id: b2bId,
    status: 'in_production',
    channel: 'b2b',
  });
  const guestOrder = await order({
    order_number: 'ORD-T-0005',
    guest_name: 'Guest',
    guest_email: 'Guest.Buyer@Example.com',
    guest_phone: '98111 00009',
  });

  const item = (orderId: string, productId: string, variantId: string | null) =>
    insert(db, 'order_items', {
      order_id: orderId,
      product_id: productId,
      variant_id: variantId,
      name: 'Classic Tee',
      qty: 2,
      unit_price: 500,
      line_total: 1000,
    });
  const aliceItem = await item(aliceDelivered, product, variant);
  await item(alicePending, product, variant);
  const bobItem = await item(bobOrder, product, variant);
  await item(b2bOrder, madeToOrder, null);
  await item(guestOrder, product, variant);

  const event = (orderId: string, visibleToCustomer: boolean, note: string) =>
    insert(db, 'order_events', {
      order_id: orderId,
      event_type: 'note',
      note,
      is_customer_visible: visibleToCustomer,
    });
  const aliceEvent = await event(aliceDelivered, true, 'Order placed');
  const aliceStaffEvent = await event(
    aliceDelivered,
    false,
    'Customer called twice – possible fraud, check before refund',
  );
  const bobEvent = await event(bobOrder, true, 'Order placed');
  await event(bobOrder, false, 'Internal: margin too low');
  await event(guestOrder, true, 'Order placed');

  const alicePayment = await insert(db, 'payments', {
    order_id: aliceDelivered,
    method: 'razorpay',
    amount: 1050,
    status: 'captured',
    provider_payment_id: 'pay_alice_1',
  });
  const bobPayment = await insert(db, 'payments', {
    order_id: bobOrder,
    method: 'bank_transfer',
    amount: 1050,
    status: 'pending',
    utr_number: 'UTR000BOB',
    proof_url: 'bob/proof.png',
  });
  await insert(db, 'payments', { order_id: guestOrder, method: 'razorpay', amount: 1050, status: 'created' });
  const aliceRefund = await insert(db, 'refunds', {
    order_id: aliceDelivered,
    payment_id: alicePayment,
    amount: 100,
    status: 'processed',
  });
  const bobRefund = await insert(db, 'refunds', { order_id: bobOrder, amount: 50, status: 'pending' });

  const aliceShipment = await insert(db, 'shipments', {
    order_id: aliceDelivered,
    awb: 'AWB-ALICE',
    status: 'delivered',
  });
  const bobShipment = await insert(db, 'shipments', { order_id: bobOrder, awb: 'AWB-BOB' });
  const b2bJob = await insert(db, 'production_jobs', { order_id: b2bOrder, status: 'stitching' });
  const bobJob = await insert(db, 'production_jobs', { order_id: bobOrder });

  const aliceReturn = await insert(db, 'return_requests', {
    order_id: aliceDelivered,
    user_id: aliceId,
    reason: 'Wrong size',
  });
  const bobReturn = await insert(db, 'return_requests', {
    order_id: bobOrder,
    user_id: bobId,
    reason: 'Defect',
  });
  const aliceFeedback = await insert(db, 'order_feedback', {
    order_id: aliceDelivered,
    user_id: aliceId,
    rating: 5,
  });
  const bobFeedback = await insert(db, 'order_feedback', { order_id: bobOrder, user_id: bobId, rating: 2 });
  await insert(db, 'order_otps', {
    order_id: bobOrder,
    code_hash: 'hash',
    expires_at: '2099-01-01T00:00:00Z',
  });

  /* ---- carts, addresses ------------------------------------------------------ */
  const aliceAddress = await insert(db, 'addresses', { user_id: aliceId, ...ADDRESS, name: 'Alice' });
  const bobAddress = await insert(db, 'addresses', { user_id: bobId, ...ADDRESS, name: 'Bob' });
  const aliceCart = await insert(db, 'carts', { user_id: aliceId });
  const bobCart = await insert(db, 'carts', { user_id: bobId });
  const guestCart = await insert(db, 'carts', { contact_email: 'guest@example.com' });
  const aliceCartItem = await insert(db, 'cart_items', {
    cart_id: aliceCart,
    product_id: product,
    variant_id: variant,
    qty: 1,
  });
  const bobCartItem = await insert(db, 'cart_items', {
    cart_id: bobCart,
    product_id: product,
    variant_id: variant,
    qty: 4,
  });
  await insert(db, 'cart_items', { cart_id: guestCart, product_id: product, variant_id: variant, qty: 2 });

  /* ---- quotes, samples ------------------------------------------------------- */
  const quote = (overrides: Record<string, unknown>) =>
    insert(db, 'quotes', { contact_name: 'Buyer', contact_phone: '9811100000', ...overrides });
  const aliceQuote = await quote({
    quote_number: 'QT-T-0001',
    user_id: aliceId,
    status: 'quoted',
    quoted_amount: 52500,
  });
  const bobQuote = await quote({ quote_number: 'QT-T-0002', user_id: bobId, target_price: 180 });
  const b2bQuote = await quote({ quote_number: 'QT-T-0003', user_id: b2bId });
  const guestQuote = await quote({
    quote_number: 'QT-T-0004',
    contact_email: 'guest.buyer@example.com',
    contact_phone: '+91 98111 00009',
  });

  const aliceMessage = await insert(db, 'quote_messages', {
    quote_id: aliceQuote,
    sender_id: staffId,
    sender_role: 'staff',
    body: 'Your quotation is ready.',
  });
  const bobMessage = await insert(db, 'quote_messages', {
    quote_id: bobQuote,
    sender_id: bobId,
    sender_role: 'buyer',
    body: 'Can you do 175?',
  });

  const aliceSample = await insert(db, 'samples', {
    sample_number: 'SMP-T-0001',
    user_id: aliceId,
    quote_id: aliceQuote,
    product_name: 'Classic Tee',
    sample_charge: 300,
  });
  const bobSample = await insert(db, 'samples', {
    sample_number: 'SMP-T-0002',
    user_id: bobId,
    product_name: 'Classic Tee',
  });
  const aliceSamplePayment = await insert(db, 'payments', {
    sample_id: aliceSample,
    method: 'upi',
    kind: 'sample',
    amount: 300,
    status: 'captured',
  });
  const bobSamplePayment = await insert(db, 'payments', {
    sample_id: bobSample,
    method: 'upi',
    kind: 'sample',
    amount: 300,
    status: 'pending',
  });

  /* ---- enquiries, notes, notifications, logs ---------------------------------- */
  const aliceEnquiry = await insert(db, 'enquiries', {
    name: 'Alice',
    email: 'alice@example.com',
    message: 'Do you make polos?',
    user_id: aliceId,
  });
  const anonEnquiry = await insert(db, 'enquiries', {
    name: 'Walk-in',
    phone: '9811100077',
    message: 'Need 500 hoodies',
    type: 'bulk',
  });
  await insert(db, 'enquiry_replies', {
    enquiry_id: aliceEnquiry,
    author_id: staffId,
    body: 'Yes, MOQ 100.',
  });

  await insert(db, 'internal_notes', {
    entity_type: 'order',
    entity_id: aliceDelivered,
    author_id: staffId,
    body: 'VIP – owner’s friend',
  });
  await insert(db, 'internal_notes', {
    entity_type: 'customer',
    entity_id: aliceId,
    author_id: staffId,
    body: 'Pays late',
  });

  const aliceNotification = await insert(db, 'notifications', {
    user_id: aliceId,
    type: 'order',
    title: 'Your order was delivered',
  });
  const bobNotification = await insert(db, 'notifications', {
    user_id: bobId,
    type: 'order',
    title: 'Payment received',
  });
  const staffNotification = await insert(db, 'notifications', {
    audience: 'staff',
    type: 'enquiry',
    title: 'New bulk enquiry',
  });

  await insert(db, 'message_log', {
    channel: 'email',
    template: 'order.placed',
    recipient: 'alice@example.com',
    status: 'sent',
  });
  await insert(db, 'audit_log', {
    actor_id: adminId,
    actor_email: 'owner@factory.example',
    action: 'order.status',
    entity_type: 'order',
    entity_id: aliceDelivered,
  });
  await insert(db, 'email_suppressions', { email: 'optout@example.com' }, 'email');
  await insert(db, 'webhook_events', { provider: 'razorpay', event_id: 'evt_1', payload: { secret: true } });
  await db.query(`insert into public.rate_limits (key, window_start) values ('enquiry:1.2.3.4', now())`);
  await db.query(`insert into public.number_series (series, year, last_value) values ('invoice', 2026, 41)`);

  /* ---- coupons, shipping ------------------------------------------------------ */
  const coupon = await insert(db, 'coupons', { code: 'WELCOME10', type: 'percent', value: 10 });
  const aliceRedemption = await insert(db, 'coupon_redemptions', {
    coupon_id: coupon,
    order_id: aliceDelivered,
    user_id: aliceId,
    amount: 100,
  });
  const bobRedemption = await insert(db, 'coupon_redemptions', {
    coupon_id: coupon,
    order_id: bobOrder,
    user_id: bobId,
    amount: 100,
  });
  const zone = await insert(db, 'shipping_zones', {
    name: 'North',
    states: ['Delhi', 'Punjab'],
    base_rate: 50,
  });
  const hiddenZone = await insert(db, 'shipping_zones', { name: 'Draft zone', is_active: false });
  await insert(db, 'pincode_rules', { pincode: '110099', reason: 'High RTO' }, 'pincode');

  /* ---- reviews ---------------------------------------------------------------- */
  const approvedReview = await insert(db, 'product_reviews', {
    product_id: product,
    user_id: bobId,
    rating: 5,
    body: 'Great fabric, true to size.',
    is_verified_buyer: true,
    status: 'approved',
  });
  // seeded by the owner so each visibility case exists; RLS insert rules are tested separately
  const pendingReview = await insert(db, 'product_reviews', {
    product_id: madeToOrder,
    user_id: aliceId,
    rating: 2,
    body: 'Stitching came apart after a wash.',
    is_verified_buyer: true,
    status: 'pending',
  });
  const rejectedReview = await insert(db, 'product_reviews', {
    product_id: product,
    user_id: pendingId,
    rating: 1,
    body: 'Spam spam spam spam spam.',
    is_verified_buyer: true,
    status: 'rejected',
  });

  /* ---- CMS --------------------------------------------------------------------- */
  const livePage = await insert(db, 'pages', { slug: 'about', title: 'About us', status: 'published' });
  const oldVersion = await insert(db, 'page_versions', {
    page_id: livePage,
    version_number: 1,
    blocks: [{ id: 'a', type: 'heading', props: { title: 'OLD' } }],
  });
  const liveVersion = await insert(db, 'page_versions', {
    page_id: livePage,
    version_number: 2,
    is_published: true,
    blocks: [{ id: 'a', type: 'heading', props: { title: 'LIVE' } }],
  });
  // a newer snapshot saved after the last publish ("Save version" without publishing)
  const newerVersion = await insert(db, 'page_versions', {
    page_id: livePage,
    version_number: 3,
    blocks: [{ id: 'a', type: 'heading', props: { title: 'NEXT – not published' } }],
  });
  await db.query(`update public.pages set published_version_id = $2, published_at = now() where id = $1`, [
    livePage,
    liveVersion,
  ]);
  await db.query(`insert into public.page_drafts (page_id, blocks, updated_by) values ($1, $2, $3)`, [
    livePage,
    JSON.stringify([{ id: 'a', type: 'heading', props: { title: 'DRAFT – price list for Diwali' } }]),
    staffId,
  ]);

  const draftPage = await insert(db, 'pages', {
    slug: 'diwali-offer',
    title: 'Diwali offer (unannounced)',
    status: 'draft',
  });
  const draftPageVersion = await insert(db, 'page_versions', {
    page_id: draftPage,
    version_number: 1,
    blocks: [],
  });
  // a draft page that still points at a version (e.g. unpublished again) must stay hidden
  await db.query(`update public.pages set published_version_id = $2 where id = $1`, [
    draftPage,
    draftPageVersion,
  ]);

  await insert(db, 'blocks_library', {
    name: 'CTA strip',
    block: { id: 'x', type: 'cta-banner', props: {} },
  });
  const publicMedia = await insert(db, 'media', {
    path: 'products/tee.webp',
    url: 'https://cdn.example/tee.webp',
  });
  const privateMedia = await insert(db, 'media', {
    bucket: 'documents',
    path: 'invoices/1.pdf',
    url: 'documents/invoices/1.pdf',
    kind: 'document',
  });
  const navItem = await insert(db, 'navigation', { menu: 'header', label_en: 'Products', href: '/products' });
  const hiddenNavItem = await insert(db, 'navigation', {
    menu: 'header',
    label_en: 'Secret sale',
    href: '/secret',
    is_active: false,
  });

  await db.query(`insert into public.site_settings (key, value, is_public) values
    ('contact', '{"phone": "+91 98765 43210"}', true),
    ('shipping', '{"cod_enabled": false}', true),
    ('notifications', '{"staff_emails": ["owner@factory.example"]}', false)`);

  const redirect = await insert(db, 'redirects', { from_path: '/old', to_path: '/new' });
  const hiddenRedirect = await insert(db, 'redirects', {
    from_path: '/campaign',
    to_path: '/x',
    is_active: false,
  });
  await insert(db, 'translations', { key: 'common.cta', en: 'Get a quote', hi: 'कोटेशन लें' }, 'key');
  const faq = await insert(db, 'faqs', {
    question_en: 'What is the MOQ?',
    answer_en: 'It depends on the product.',
  });
  const hiddenFaq = await insert(db, 'faqs', {
    question_en: 'Hidden',
    answer_en: 'Hidden',
    is_active: false,
  });

  const livePost = await insert(db, 'blog_posts', {
    slug: 'gsm-guide',
    title: 'GSM guide',
    status: 'published',
    published_at: '2026-01-01T00:00:00Z',
  });
  const draftPost = await insert(db, 'blog_posts', { slug: 'draft-post', title: 'Draft', status: 'draft' });
  const scheduledPost = await insert(db, 'blog_posts', {
    slug: 'future-post',
    title: 'Scheduled',
    status: 'published',
    published_at: '2099-01-01T00:00:00Z',
  });

  const testimonial = (overrides: Record<string, unknown>) =>
    insert(db, 'testimonials', { name: 'A Buyer', quote_en: 'Good', ...overrides });
  const liveTestimonial = await testimonial({ status: 'approved', permission_confirmed: true });
  const noPermissionTestimonial = await testimonial({ status: 'approved', permission_confirmed: false });
  const pendingTestimonial = await testimonial({ status: 'pending', permission_confirmed: true });
  const hiddenTestimonial = await testimonial({ status: 'hidden', permission_confirmed: true });

  const logo = (overrides: Record<string, unknown>) =>
    insert(db, 'client_logos', { name: 'Client', logo: '/logo.svg', ...overrides });
  const liveLogo = await logo({ is_active: true, permission_confirmed: true });
  const noPermissionLogo = await logo({ is_active: true, permission_confirmed: false });
  const inactiveLogo = await logo({ is_active: false, permission_confirmed: true });

  return {
    actors,
    ids: {
      aliceId,
      bobId,
      b2bId,
      pendingId,
      rejectedId,
      staffId,
      managerId,
      adminId,
      sizeChart,
      category,
      hiddenCategory,
      product,
      madeToOrder,
      draftProduct,
      archivedProduct,
      variant,
      variantL,
      inactiveVariant,
      mtoVariant,
      draftVariant,
      tier,
      collection,
      hiddenCollection,
      aliceDelivered,
      alicePending,
      bobOrder,
      b2bOrder,
      guestOrder,
      aliceItem,
      bobItem,
      aliceEvent,
      aliceStaffEvent,
      bobEvent,
      alicePayment,
      bobPayment,
      aliceRefund,
      bobRefund,
      aliceShipment,
      bobShipment,
      b2bJob,
      bobJob,
      aliceReturn,
      bobReturn,
      aliceFeedback,
      bobFeedback,
      aliceAddress,
      bobAddress,
      aliceCart,
      bobCart,
      guestCart,
      aliceCartItem,
      bobCartItem,
      aliceQuote,
      bobQuote,
      b2bQuote,
      guestQuote,
      aliceMessage,
      bobMessage,
      aliceSample,
      bobSample,
      aliceSamplePayment,
      bobSamplePayment,
      aliceEnquiry,
      anonEnquiry,
      aliceNotification,
      bobNotification,
      staffNotification,
      coupon,
      aliceRedemption,
      bobRedemption,
      zone,
      hiddenZone,
      approvedReview,
      pendingReview,
      rejectedReview,
      livePage,
      oldVersion,
      liveVersion,
      newerVersion,
      draftPage,
      draftPageVersion,
      publicMedia,
      privateMedia,
      navItem,
      hiddenNavItem,
      redirect,
      hiddenRedirect,
      faq,
      hiddenFaq,
      livePost,
      draftPost,
      scheduledPost,
      liveTestimonial,
      noPermissionTestimonial,
      pendingTestimonial,
      hiddenTestimonial,
      liveLogo,
      noPermissionLogo,
      inactiveLogo,
    },
  };
}

export { ADDRESS };
