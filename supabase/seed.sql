-- =============================================================================
-- supabase/seed.sql · SQL-only demo data for LOCAL development
--
-- Runs automatically after the migrations on `npx supabase db reset` (see
-- [db.seed] in supabase/config.toml). It is a short alternative to
-- `npm run db:seed`, which inserts the full demo catalog and the built-in pages.
--
-- ⚠ Everything here is SAMPLE data: every row is flagged is_demo = true (or is
--   named "Sample – edit me") and the website labels it as demo content. Names,
--   prices, MOQs and tiers are NOT real — replace them in Admin → Products.
--
-- Safe to run more than once (ON CONFLICT DO NOTHING). The ids and slugs are the
-- same ones lib/demo/catalog.ts uses, so `npm run db:seed` can be run afterwards
-- without creating duplicates.
--
-- Deliberately NOT seeded: site_settings. The missing `brand` row is how the
-- site knows your real details have not been entered yet.
-- =============================================================================

-- ---------- size chart (sample) ----------------------------------------------
insert into public.size_charts (id, name, unit, rows, notes, is_demo)
values (
  '00000000-0000-4000-8002-000000000001',
  'Tops – regular fit (sample)',
  'in',
  '{"columns": ["Size", "Chest", "Length", "Shoulder"],
    "rows": [["S", "38", "26", "16.5"], ["M", "40", "27", "17.5"], ["L", "42", "28", "18.5"],
             ["XL", "44", "29", "19.5"], ["XXL", "46", "30", "20.5"]]}'::jsonb,
  'Sample chart. Measurements in inches, tolerance ± 0.5 in.',
  true
)
on conflict do nothing;

-- ---------- categories (demo) --------------------------------------------------
insert into public.categories (id, slug, name_en, name_hi, image, sort_order, default_moq, default_lead_time_days, is_demo)
values
  ('00000000-0000-4000-8001-000000000001', 't-shirts', 'T-Shirts', 'टी-शर्ट', '/placeholders/category-t-shirts.svg', 0, 100, 12, true),
  ('00000000-0000-4000-8001-000000000002', 'hoodies', 'Hoodies', 'हुडी', '/placeholders/category-hoodies.svg', 1, 60, 18, true)
on conflict do nothing;

-- ---------- products (demo) ----------------------------------------------------
insert into public.products (
  id, slug, name_en, name_hi, category_id, short_description, short_description_hi, description,
  fabric, gsm, fit, gender, season, hsn_code, gst_percent, moq, lead_time_days,
  images, size_chart_id, status, is_featured, is_demo, published_at
)
select
  '00000000-0000-4000-8003-000000000001',
  'classic-crew-neck-t-shirt-180-gsm',
  'Classic Crew Neck T-Shirt – 180 GSM',
  'क्लासिक राउंड नेक टी-शर्ट – 180 GSM',
  '00000000-0000-4000-8001-000000000001',
  'Everyday combed-cotton crew neck with ribbed collar. Ideal blank for printing and private label.',
  'रोज़ पहनने वाली कॉम्ब्ड कॉटन राउंड नेक टी-शर्ट। प्रिंटिंग और प्राइवेट लेबल के लिए उपयुक्त।',
  '<p><strong>Demo product.</strong> Replace this description, the photos and the prices from Admin → Products.</p>',
  '100% Combed Cotton, Bio-washed', 180, 'Regular', 'unisex', 'All season', '6109', 5, 100, 12,
  '[{"url": "/placeholders/product-1.svg", "alt": "Classic Crew Neck T-Shirt – front (placeholder image)", "width": 1200, "height": 1500}]'::jsonb,
  '00000000-0000-4000-8002-000000000001',
  'published', true, true, now()
-- skip when the category was not inserted above (e.g. you already have your own "t-shirts")
where exists (select 1 from public.categories where id = '00000000-0000-4000-8001-000000000001')
on conflict do nothing;

-- ---------- variants: 2 colours × 3 sizes (demo SKUs, sample price and stock) ---
insert into public.product_variants (product_id, sku, color, color_hex, size, retail_price, mrp, stock_qty, weight_grams, sort_order)
select
  p.id,
  'DEMO-SQL-' || c.code || '-' || s.size,
  c.color, c.hex, s.size,
  349, 499, 40, 190,
  c.pos * 10 + s.pos
from public.products p
  cross join (values ('BLA', 'Black', '#16181d', 0), ('WHI', 'White', '#f5f3ee', 1)) as c (code, color, hex, pos)
  cross join (values ('M', 0), ('L', 1), ('XL', 2)) as s (size, pos)
where p.id = '00000000-0000-4000-8003-000000000001'
on conflict do nothing;

-- ---------- B2B price tiers (SAMPLE per-piece prices, GST-exclusive) -----------
insert into public.price_tiers (product_id, min_qty, max_qty, price_per_piece)
select p.id, t.min_qty, t.max_qty, t.price
from public.products p
  cross join (values (100, 249, 165), (250, 499, 152), (500, null, 139)) as t (min_qty, max_qty, price)
where p.id = '00000000-0000-4000-8003-000000000001'
on conflict do nothing;

-- ---------- FAQs (demo) ----------------------------------------------------------
insert into public.faqs (id, scope, question_en, question_hi, answer_en, answer_hi, sort_order, is_demo)
values
  (
    '00000000-0000-4000-8006-000000000001', 'global',
    'Are you a manufacturer or a trader?', 'क्या आप निर्माता हैं या ट्रेडर?',
    'We are a manufacturer. Garments are cut, stitched, checked and packed in our own unit, and you buy factory-direct.',
    'हम निर्माता हैं। कपड़ों की कटिंग, सिलाई, जाँच और पैकिंग हमारी अपनी यूनिट में होती है और आप सीधे फ़ैक्टरी से खरीदते हैं।',
    0, true
  ),
  (
    '00000000-0000-4000-8006-000000000002', 'global',
    'What is the minimum order quantity (MOQ)?', 'न्यूनतम ऑर्डर मात्रा (MOQ) कितनी है?',
    'MOQ depends on the product and is shown on every product page and on the Bulk Order page.',
    'MOQ प्रोडक्ट के अनुसार अलग होती है और हर प्रोडक्ट पेज तथा बल्क ऑर्डर पेज पर दी गई है।',
    1, true
  )
on conflict do nothing;

-- ---------- shipping zone (sample, INACTIVE until you review the rates) ---------
insert into public.shipping_zones (name, states, base_rate, per_500g_rate, eta_min_days, eta_max_days, sort_order, is_active)
select 'Sample – edit me · Rest of India', '{}', 80, 40, 4, 8, 4, false
where not exists (select 1 from public.shipping_zones where name like 'Sample – edit me%');

-- =============================================================================
-- Promote an admin (EXAMPLE – commented out on purpose)
--
-- 1. Sign up once on http://localhost:3000/signup with your e-mail address.
-- 2. Then either run:   npm run admin:promote -- you@example.com
--    or, in the SQL editor (runs as the database owner, which the
--    protect_profile_columns trigger allows):
--
--   update public.profiles
--      set role = 'admin'
--    where id = (select id from auth.users where email = 'you@example.com');
--
-- Staff with limited areas:
--
--   update public.profiles
--      set role = 'staff', staff_permissions = '{orders,dispatch}'
--    where id = (select id from auth.users where email = 'helper@example.com');
--
-- Remove the demo rows again:
--
--   delete from public.products   where is_demo;   -- variants and tiers go with them
--   delete from public.categories where is_demo;
--   delete from public.size_charts where is_demo;
--   delete from public.faqs       where is_demo;
--   delete from public.shipping_zones where name like 'Sample – edit me%';
-- =============================================================================
