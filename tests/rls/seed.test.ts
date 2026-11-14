/**
 * The demo seed against the REAL schema.
 * `npm run db:seed` talks to Supabase over HTTP, which cannot run in CI without a
 * project. What can be proven locally is that every row it would send satisfies
 * the schema (constraints, foreign keys, generated columns), that the result is
 * publicly visible but flagged as demo, and that supabase/seed.sql applies cleanly
 * and repeatably.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalDb } from '@/scripts/lib/local-db';
import { buildSeedPlan, SAMPLE_ZONE_PREFIX } from '@/scripts/seed';
import { ANON, count, insert, truth, visible } from './helpers';

let db: PGlite;
const plan = buildSeedPlan();

beforeAll(async () => {
  db = await createLocalDb();
});
afterAll(async () => {
  await db.close();
});

describe('seed plan (scripts/seed.ts)', () => {
  it('every catalog row is flagged as demo data', () => {
    for (const rows of [plan.sizeCharts, plan.categories, plan.products, plan.faqs]) {
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) expect(row.is_demo).toBe(true);
    }
    for (const sku of plan.variants.map((v) => v.sku)) expect(sku).toMatch(/^DEMO-/);
  });

  it('never contains site settings (the missing brand row marks placeholders)', () => {
    expect(Object.keys(plan)).toEqual([
      'sizeCharts',
      'categories',
      'products',
      'variants',
      'tiers',
      'faqs',
      'zones',
      'pages',
    ]);
    expect(JSON.stringify(Object.keys(plan))).not.toMatch(/setting|brand/i);
  });

  it('sample shipping zones are clearly named and inactive', () => {
    expect(plan.zones.length).toBeGreaterThan(0);
    for (const zone of plan.zones) {
      expect(zone.name.startsWith(SAMPLE_ZONE_PREFIX)).toBe(true);
      expect(zone.is_active).toBe(false);
    }
    // exactly one fallback ("rest of India") zone
    expect(plan.zones.filter((z) => (z.states ?? []).length === 0)).toHaveLength(1);
  });

  it('does not send columns the database maintains itself', () => {
    for (const product of plan.products) {
      for (const column of [
        'search',
        'min_price',
        'max_price',
        'colors',
        'sizes',
        'total_stock',
        'created_at',
        'updated_at',
      ]) {
        expect(column in product, column).toBe(false);
      }
    }
  });

  it('every row is accepted by the schema, in dependency order', async () => {
    for (const row of plan.sizeCharts) await insert(db, 'size_charts', row);
    for (const row of plan.categories) await insert(db, 'categories', row);
    for (const row of plan.products) await insert(db, 'products', row);
    for (const row of plan.variants) await insert(db, 'product_variants', row);
    for (const row of plan.tiers) await insert(db, 'price_tiers', row);
    for (const row of plan.faqs) await insert(db, 'faqs', row);
    for (const row of plan.zones) await insert(db, 'shipping_zones', row);
    for (const { page, blocks } of plan.pages) {
      const pageId = await insert(db, 'pages', { ...page, published_at: new Date().toISOString() });
      const versionId = await insert(db, 'page_versions', {
        page_id: pageId,
        version_number: 1,
        blocks,
        is_published: true,
      });
      await truth(db, `update public.pages set published_version_id = $2 where id = $1`, [pageId, versionId]);
    }

    const [counts] = await truth<Record<string, number>>(
      db,
      `select (select count(*)::int from public.products) as products,
              (select count(*)::int from public.product_variants) as variants,
              (select count(*)::int from public.price_tiers) as tiers,
              (select count(*)::int from public.pages) as pages,
              (select count(*)::int from public.site_settings) as settings`,
    );
    expect(counts).toEqual({
      products: plan.products.length,
      variants: plan.variants.length,
      tiers: plan.tiers.length,
      pages: plan.pages.length,
      settings: 0,
    });
  });

  it('the trigger derives price range, colours, sizes and stock for every seeded product', async () => {
    const rows = await truth<{ slug: string; min_price: string | null; colors: string[]; sizes: string[] }>(
      db,
      `select slug, min_price::text, colors, sizes from public.products`,
    );
    for (const row of rows) {
      expect(row.min_price, row.slug).not.toBeNull();
      expect(row.colors.length, row.slug).toBeGreaterThan(0);
      expect(row.sizes.length, row.slug).toBeGreaterThan(0);
    }
  });

  it('every seeded tier table is a valid ascending ladder', async () => {
    const bad = await truth(
      db,
      `select a.product_id from public.price_tiers a join public.price_tiers b
         on a.product_id = b.product_id and a.min_qty < b.min_qty
       where a.max_qty is null or a.max_qty >= b.min_qty or b.price_per_piece > a.price_per_piece`,
    );
    expect(bad).toEqual([]);
  });

  it('a visitor sees the demo catalog and all built-in pages (English + Hindi), but no inactive zone', async () => {
    expect(await count(db, ANON, 'products')).toBe(plan.products.length);
    expect(await count(db, ANON, 'product_variants')).toBe(plan.variants.length);
    expect(await count(db, ANON, 'categories')).toBe(plan.categories.length);
    expect(await count(db, ANON, 'pages')).toBe(plan.pages.length);
    expect(await count(db, ANON, 'page_versions')).toBe(plan.pages.length);
    expect(await count(db, ANON, 'shipping_zones')).toBe(0);
    const locales = await visible(db, ANON, 'pages', 'locale', `slug = 'how-to-order'`);
    expect(locales).toEqual(['en', 'hi']);
    // the demo URLs used by Lighthouse CI and the Playwright specs exist
    expect(await count(db, ANON, 'categories', `slug = 't-shirts'`)).toBe(1);
    expect(await count(db, ANON, 'products', `slug = 'classic-crew-neck-t-shirt-180-gsm'`)).toBe(1);
  });

  it('removing demo data (what `--remove` does) leaves no demo rows and no orphans', async () => {
    await truth(db, `delete from public.products where is_demo`);
    await truth(db, `delete from public.categories where is_demo`);
    await truth(db, `delete from public.size_charts where is_demo`);
    await truth(db, `delete from public.faqs where is_demo`);
    await truth(db, `delete from public.shipping_zones where name like $1`, [`${SAMPLE_ZONE_PREFIX}%`]);
    const [left] = await truth<Record<string, number>>(
      db,
      `select (select count(*)::int from public.products) as products,
              (select count(*)::int from public.product_variants) as variants,
              (select count(*)::int from public.price_tiers) as tiers,
              (select count(*)::int from public.categories) as categories,
              (select count(*)::int from public.shipping_zones) as zones,
              (select count(*)::int from public.pages) as pages`,
    );
    expect(left).toEqual({
      products: 0,
      variants: 0,
      tiers: 0,
      categories: 0,
      zones: 0,
      pages: plan.pages.length,
    });
  });
});

describe('supabase/seed.sql (used by `supabase db reset`)', () => {
  const sql = readFileSync(join(process.cwd(), 'supabase', 'seed.sql'), 'utf8');
  let fresh: PGlite;

  beforeAll(async () => {
    fresh = await createLocalDb();
  });
  afterAll(async () => {
    await fresh.close();
  });

  const snapshot = async () =>
    (
      await truth<Record<string, number>>(
        fresh,
        `select (select count(*)::int from public.categories) as categories,
                (select count(*)::int from public.products) as products,
                (select count(*)::int from public.product_variants) as variants,
                (select count(*)::int from public.price_tiers) as tiers,
                (select count(*)::int from public.faqs) as faqs,
                (select count(*)::int from public.shipping_zones) as zones,
                (select count(*)::int from public.site_settings) as settings,
                (select count(*)::int from public.profiles where role <> 'customer') as elevated_profiles`,
      )
    )[0]!;

  it('applies cleanly on a fresh database', async () => {
    await fresh.exec(sql);
    expect(await snapshot()).toEqual({
      categories: 2,
      products: 1,
      variants: 6,
      tiers: 3,
      faqs: 2,
      zones: 1,
      settings: 0,
      // the admin-promotion statement is only a commented example
      elevated_profiles: 0,
    });
  });

  it('is idempotent', async () => {
    await fresh.exec(sql);
    await fresh.exec(sql);
    expect((await snapshot()).variants).toBe(6);
    expect((await snapshot()).zones).toBe(1);
  });

  it('labels everything it inserts as demo / sample', async () => {
    const unlabelled = await truth(
      fresh,
      `select 'product' as kind, slug as name from public.products where not is_demo
       union all select 'category', slug from public.categories where not is_demo
       union all select 'faq', question_en from public.faqs where not is_demo
       union all select 'zone', name from public.shipping_zones where name not like 'Sample – edit me%' or is_active
       union all select 'variant', sku from public.product_variants where sku not like 'DEMO-%'`,
    );
    expect(unlabelled).toEqual([]);
  });

  it('uses the same ids and slugs as the TypeScript demo catalog (so both seeds can be combined)', async () => {
    const rows = await truth<{ id: string; slug: string }>(
      fresh,
      `select id::text, slug from public.products union all select id::text, slug from public.categories`,
    );
    const known = new Map([...plan.products, ...plan.categories].map((r) => [r.id, r.slug]));
    for (const row of rows) expect(known.get(row.id), row.slug).toBe(row.slug);
  });
});
