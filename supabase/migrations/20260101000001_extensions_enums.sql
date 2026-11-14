-- =============================================================================
-- 0001 · Extensions, enum types, shared trigger functions
-- =============================================================================

-- Supabase keeps extensions in the `extensions` schema (already on the search_path).
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

-- ---------- enums ------------------------------------------------------------
create type public.user_role as enum ('customer', 'b2b', 'staff', 'admin');
create type public.business_type as enum ('retailer', 'wholesaler', 'brand', 'school', 'corporate', 'other');
create type public.b2b_status as enum ('none', 'pending', 'approved', 'rejected');
create type public.locale_code as enum ('en', 'hi');

create type public.gender as enum ('men', 'women', 'kids', 'unisex');
create type public.product_status as enum ('draft', 'published', 'archived');
create type public.review_status as enum ('pending', 'approved', 'rejected');
create type public.b2b_price_visibility as enum ('public', 'range', 'login', 'approved');

create type public.cart_kind as enum ('retail', 'bulk');
create type public.sales_channel as enum ('d2c', 'b2b');
create type public.order_status as enum (
  'pending_payment', 'payment_verification', 'confirmed', 'in_production', 'qc',
  'packed', 'dispatched', 'out_for_delivery', 'delivered', 'cancelled',
  'returned', 'refunded', 'on_hold'
);
create type public.payment_method as enum ('razorpay', 'upi', 'bank_transfer', 'cod', 'cheque', 'cash', 'credit');
create type public.payment_status as enum ('created', 'pending', 'captured', 'failed', 'rejected', 'refunded');
create type public.payment_kind as enum ('full', 'advance', 'balance', 'sample', 'other');
create type public.refund_status as enum ('pending', 'processed', 'failed');
create type public.shipment_status as enum (
  'pending', 'label_created', 'pickup_scheduled', 'in_transit', 'out_for_delivery',
  'delivered', 'delivery_failed', 'rto_initiated', 'rto_delivered', 'cancelled'
);
create type public.shipment_mode as enum ('courier', 'transport');
create type public.return_type as enum ('return', 'exchange', 'defect_claim');
create type public.return_status as enum ('requested', 'approved', 'rejected', 'received', 'refunded', 'exchanged', 'closed');

create type public.quote_status as enum ('new', 'in_review', 'quoted', 'negotiating', 'accepted', 'rejected', 'expired', 'converted');
create type public.sample_status as enum ('requested', 'paid', 'dispatched', 'approved', 'rejected');
create type public.production_status as enum ('queued', 'cutting', 'stitching', 'finishing', 'qc', 'packing', 'ready');

create type public.enquiry_type as enum ('general', 'bulk', 'custom', 'complaint', 'dealership', 'catalog');
create type public.enquiry_status as enum ('new', 'replied', 'closed', 'spam');

create type public.page_status as enum ('draft', 'published');
create type public.post_status as enum ('draft', 'published');
create type public.coupon_type as enum ('percent', 'flat', 'free_shipping');
create type public.testimonial_status as enum ('pending', 'approved', 'hidden');
create type public.message_channel as enum ('email', 'whatsapp', 'sms', 'in_app');
create type public.message_status as enum ('queued', 'sent', 'failed', 'skipped');
create type public.notification_audience as enum ('user', 'staff');

-- ---------- shared trigger: updated_at ---------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
