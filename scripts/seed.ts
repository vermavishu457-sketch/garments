/**
 * npm run db:seed                 insert clearly-labelled DEMO data + the built-in pages
 * npm run db:seed -- --dry-run    show what would be written, touch nothing (no keys needed)
 * npm run db:seed -- --reset      also overwrite demo rows you have edited back to the samples
 * npm run db:seed -- --remove     delete the demo catalog and sample shipping zones again
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY from .env.local.
 *
 * What it writes
 *   · demo catalog from lib/demo/catalog.ts (categories, size charts, products, variants,
 *     price tiers, FAQs) – every row has is_demo = true and the UI labels it as sample data
 *   · four shipping zones named "Sample – edit me …", created INACTIVE so sample rates are
 *     never charged to a real customer before you have reviewed them
 *   · the built-in pages from content/pages as published pages + version 1 (English + Hindi),
 *     so they can be edited in Admin → Pages
 *
 * What it never writes
 *   · the `brand` row in site_settings. The site uses the absence of that row to know that
 *     placeholders are still in place (the "placeholder content" ribbon). No settings at all
 *     are seeded: prices, MOQ, COD, advance % are business decisions for the admin panel.
 *   · anything that already exists: a second run only adds what is missing.
 */
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_PAGES } from '../content/pages';
import {
  DEMO_CATEGORIES,
  DEMO_FAQS,
  DEMO_PRODUCTS,
  DEMO_SIZE_CHARTS,
  DEMO_TIERS,
  DEMO_VARIANTS,
} from '../lib/demo/catalog';
import { parseBlocks } from '../lib/pagebuilder/types';
import type { Database, Json, TablesInsert } from '../types/database';

type Db = SupabaseClient<Database>;

export const SAMPLE_ZONE_PREFIX = 'Sample – edit me';
const SEED_VERSION_LABEL = 'Built-in content (seed)';

/** Drop columns the database maintains itself (timestamps, generated tsvector, trigger-kept facets). */
function strip<T extends Record<string, unknown>, K extends keyof T>(row: T, extra: K[] = []): Omit<T, K> {
  const copy: Record<string, unknown> = { ...row };
  for (const key of ['created_at', 'updated_at', ...(extra as string[])]) delete copy[key];
  return copy as Omit<T, K>;
}

const SAMPLE_ZONES: Array<TablesInsert<'shipping_zones'>> = [
  {
    name: `${SAMPLE_ZONE_PREFIX} · North`,
    states: [
      'Delhi',
      'Haryana',
      'Punjab',
      'Chandigarh',
      'Uttar Pradesh',
      'Uttarakhand',
      'Himachal Pradesh',
      'Rajasthan',
    ],
    base_rate: 50,
    per_500g_rate: 25,
    eta_min_days: 2,
    eta_max_days: 5,
    sort_order: 1,
  },
  {
    name: `${SAMPLE_ZONE_PREFIX} · West & South`,
    states: [
      'Maharashtra',
      'Gujarat',
      'Goa',
      'Madhya Pradesh',
      'Karnataka',
      'Tamil Nadu',
      'Telangana',
      'Andhra Pradesh',
      'Kerala',
    ],
    base_rate: 70,
    per_500g_rate: 35,
    eta_min_days: 4,
    eta_max_days: 7,
    sort_order: 2,
  },
  {
    name: `${SAMPLE_ZONE_PREFIX} · North-East & islands`,
    states: [
      'Assam',
      'Arunachal Pradesh',
      'Manipur',
      'Meghalaya',
      'Mizoram',
      'Nagaland',
      'Sikkim',
      'Tripura',
      'Andaman and Nicobar Islands',
      'Lakshadweep',
      'Ladakh',
      'Jammu and Kashmir',
    ],
    base_rate: 120,
    per_500g_rate: 60,
    eta_min_days: 7,
    eta_max_days: 12,
    cod_available: false,
    sort_order: 3,
  },
  {
    // no states = the "rest of India" fallback zone (see lib/shipping/rules.ts → findZone)
    name: `${SAMPLE_ZONE_PREFIX} · Rest of India`,
    states: [],
    base_rate: 80,
    per_500g_rate: 40,
    eta_min_days: 4,
    eta_max_days: 8,
    sort_order: 4,
  },
].map((zone) => ({ ...zone, is_active: false }));

export type SeedPage = {
  page: TablesInsert<'pages'>;
  blocks: Json;
};

/** Everything the seed would write, as plain rows. Pure – unit-tested against the real schema. */
export function buildSeedPlan() {
  const pages: SeedPage[] = [];
  for (const [slug, defaults] of Object.entries(DEFAULT_PAGES)) {
    for (const locale of ['en', 'hi'] as const) {
      const def = defaults[locale];
      if (!def) continue;
      pages.push({
        page: {
          slug,
          locale,
          title: def.title,
          status: 'published',
          template: def.template ?? null,
          seo_title: def.seoTitle ?? null,
          seo_description: def.seoDescription ?? null,
          noindex: def.noindex ?? false,
          is_system: true,
          // content/pages holds reviewed translations, not machine output
          translation_reviewed: true,
        },
        // parseBlocks applies the same defaults the editor would (animation, visibility, style)
        blocks: parseBlocks(def.blocks) as unknown as Json,
      });
    }
  }

  return {
    sizeCharts: DEMO_SIZE_CHARTS.map((row) => strip(row)) as Array<TablesInsert<'size_charts'>>,
    categories: DEMO_CATEGORIES.map((row) => strip(row)) as Array<TablesInsert<'categories'>>,
    products: DEMO_PRODUCTS.map((row) =>
      strip(row, ['search', 'min_price', 'max_price', 'min_mrp', 'colors', 'sizes', 'total_stock']),
    ) as Array<TablesInsert<'products'>>,
    variants: DEMO_VARIANTS.map((row) => strip(row)) as Array<TablesInsert<'product_variants'>>,
    tiers: DEMO_TIERS.map((row) => strip(row)) as Array<TablesInsert<'price_tiers'>>,
    faqs: DEMO_FAQS.map((row) => strip(row)) as Array<TablesInsert<'faqs'>>,
    zones: SAMPLE_ZONES,
    pages,
  };
}

export type SeedPlan = ReturnType<typeof buildSeedPlan>;

/* ---- helpers ------------------------------------------------------------------- */

function loadEnv(): void {
  for (const file of ['.env.local', '.env']) {
    if (!existsSync(file)) continue;
    try {
      process.loadEnvFile(file); // never overrides variables that are already set
    } catch (error) {
      console.warn(`! could not read ${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

function connect(): Db {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) {
    throw new Error(
      [
        'Supabase is not configured.',
        '  Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local',
        '  (Supabase dashboard → Project Settings → API), then run `npm run db:push` and try again.',
        '  Tip: `npm run db:seed -- --dry-run` shows what would be written without any keys.',
      ].join('\n'),
    );
  }
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

function chunk<T>(rows: T[], size = 200): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

class Report {
  private lines: string[] = [];
  failures = 0;
  ok(label: string, detail: string) {
    this.lines.push(`  ✓ ${label.padEnd(18)} ${detail}`);
  }
  skip(label: string, detail: string) {
    this.lines.push(`  · ${label.padEnd(18)} ${detail}`);
  }
  fail(label: string, detail: string) {
    this.failures += 1;
    this.lines.push(`  ✗ ${label.padEnd(18)} ${detail}`);
  }
  print() {
    console.log(this.lines.join('\n'));
  }
}

function explain(message: string): string {
  if (/relation .* does not exist|schema cache|Could not find the table/i.test(message)) {
    return `${message}\n      → the database schema is missing. Run \`npm run db:push\` first.`;
  }
  if (/JWT|Invalid API key|401/i.test(message)) {
    return `${message}\n      → check SUPABASE_SERVICE_ROLE_KEY (it must be the service_role key, not the anon key).`;
  }
  return message;
}

/* ---- seed ---------------------------------------------------------------------- */

async function seed(db: Db, plan: SeedPlan, options: { reset: boolean }): Promise<Report> {
  const report = new Report();
  const mode = options.reset ? { ignoreDuplicates: false } : { ignoreDuplicates: true };

  /* size charts */
  {
    const { error } = await db.from('size_charts').upsert(plan.sizeCharts, { onConflict: 'id', ...mode });
    if (error) report.fail('size charts', explain(error.message));
    else report.ok('size charts', `${plan.sizeCharts.length} sample charts`);
  }

  /* categories – a real category may already use a demo slug: reuse it instead of failing */
  const categoryIdMap = new Map<string, string>();
  {
    const { data: existing, error: readError } = await db
      .from('categories')
      .select('id, slug')
      .in(
        'slug',
        plan.categories.map((c) => c.slug),
      );
    if (readError) {
      report.fail('categories', explain(readError.message));
    } else {
      const bySlug = new Map(existing.map((c) => [c.slug, c.id]));
      const toInsert = plan.categories.filter((c) => {
        const existingId = bySlug.get(c.slug);
        if (existingId && existingId !== c.id) {
          categoryIdMap.set(c.id!, existingId);
          return false;
        }
        return true;
      });
      const { error } = toInsert.length
        ? await db.from('categories').upsert(toInsert, { onConflict: 'id', ...mode })
        : { error: null };
      if (error) report.fail('categories', explain(error.message));
      else {
        const reused = plan.categories.length - toInsert.length;
        report.ok(
          'categories',
          `${toInsert.length} demo categories${reused ? ` (${reused} of your own categories reused)` : ''}`,
        );
      }
    }
  }

  /* products – skip a demo product whose slug is already taken by a real product */
  const skippedProducts = new Set<string>();
  {
    const { data: existing, error: readError } = await db
      .from('products')
      .select('id, slug')
      .in(
        'slug',
        plan.products.map((p) => p.slug),
      );
    if (readError) {
      report.fail('products', explain(readError.message));
      for (const p of plan.products) skippedProducts.add(p.id!);
    } else {
      const bySlug = new Map(existing.map((p) => [p.slug, p.id]));
      const toInsert = plan.products
        .filter((p) => {
          const existingId = bySlug.get(p.slug);
          if (existingId && existingId !== p.id) {
            skippedProducts.add(p.id!);
            return false;
          }
          return true;
        })
        .map((p) => ({
          ...p,
          category_id: p.category_id ? (categoryIdMap.get(p.category_id) ?? p.category_id) : null,
        }));
      let failed = false;
      for (const batch of chunk(toInsert, 50)) {
        const { error } = await db.from('products').upsert(batch, { onConflict: 'id', ...mode });
        if (error) {
          failed = true;
          report.fail('products', explain(error.message));
          for (const p of batch) skippedProducts.add(p.id!);
          break;
        }
      }
      if (!failed) {
        report.ok(
          'products',
          `${toInsert.length} demo products${skippedProducts.size ? ` (${skippedProducts.size} skipped: slug already used by your own product)` : ''}`,
        );
      }
    }
  }

  /* variants + tiers of the products that were (or already are) in the database */
  {
    const variants = plan.variants.filter((v) => !skippedProducts.has(v.product_id));
    let error: string | null = null;
    for (const batch of chunk(variants)) {
      const result = await db.from('product_variants').upsert(batch, { onConflict: 'id', ...mode });
      if (result.error) {
        error = result.error.message;
        break;
      }
    }
    if (error) report.fail('variants', explain(error));
    else report.ok('variants', `${variants.length} size / colour variants`);

    const tiers = plan.tiers.filter((t) => !skippedProducts.has(t.product_id));
    const result = tiers.length
      ? await db.from('price_tiers').upsert(tiers, { onConflict: 'product_id,min_qty', ...mode })
      : { error: null };
    if (result.error) report.fail('price tiers', explain(result.error.message));
    else report.ok('price tiers', `${tiers.length} sample wholesale tiers`);
  }

  /* FAQs */
  {
    const { error } = await db.from('faqs').upsert(plan.faqs, { onConflict: 'id', ...mode });
    if (error) report.fail('FAQs', explain(error.message));
    else report.ok('FAQs', `${plan.faqs.length} questions (English + Hindi)`);
  }

  /* shipping zones – only when no sample zone exists (the admin may have renamed / edited them) */
  {
    const { count, error: readError } = await db
      .from('shipping_zones')
      .select('id', { count: 'exact', head: true })
      .like('name', `${SAMPLE_ZONE_PREFIX}%`);
    if (readError) report.fail('shipping zones', explain(readError.message));
    else if ((count ?? 0) > 0)
      report.skip('shipping zones', `${count} sample zones already present – left as they are`);
    else {
      const { error } = await db.from('shipping_zones').insert(plan.zones);
      if (error) report.fail('shipping zones', explain(error.message));
      else
        report.ok(
          'shipping zones',
          `${plan.zones.length} zones named "${SAMPLE_ZONE_PREFIX} …" (inactive until you review them)`,
        );
    }
  }

  /* pages – never touch a page that already exists (it may have been edited in the admin) */
  {
    const { data: existing, error: readError } = await db.from('pages').select('slug, locale').limit(5000);
    if (readError) {
      report.fail('pages', explain(readError.message));
    } else {
      const have = new Set(existing.map((p) => `${p.slug}:${p.locale}`));
      let created = 0;
      let failed = 0;
      for (const { page, blocks } of plan.pages) {
        if (have.has(`${page.slug}:${page.locale}`)) continue;
        const { data: row, error } = await db
          .from('pages')
          .insert({ ...page, published_at: new Date().toISOString() })
          .select('id')
          .single();
        if (error || !row) {
          failed += 1;
          report.fail(
            'pages',
            `${page.slug} (${page.locale}): ${explain(error?.message ?? 'no row returned')}`,
          );
          continue;
        }
        const { data: version, error: versionError } = await db
          .from('page_versions')
          .insert({
            page_id: row.id,
            version_number: 1,
            blocks,
            label: SEED_VERSION_LABEL,
            is_published: true,
          })
          .select('id')
          .single();
        const linkError = version
          ? (await db.from('pages').update({ published_version_id: version.id }).eq('id', row.id)).error
          : versionError;
        if (linkError) {
          // do not leave a published page without content behind
          await db.from('pages').delete().eq('id', row.id);
          failed += 1;
          report.fail('pages', `${page.slug} (${page.locale}): ${explain(linkError.message)}`);
          continue;
        }
        created += 1;
      }
      const skipped = plan.pages.length - created - failed;
      if (created)
        report.ok(
          'pages',
          `${created} built-in pages published as version 1${skipped ? `, ${skipped} already existed` : ''}`,
        );
      else if (!failed)
        report.skip('pages', `all ${plan.pages.length} built-in pages already exist – left as they are`);
    }
  }

  return report;
}

/* ---- remove -------------------------------------------------------------------- */

async function remove(db: Db): Promise<Report> {
  const report = new Report();

  const del = async (
    label: string,
    run: () => PromiseLike<{ error: { message: string } | null; count: number | null }>,
  ) => {
    const { error, count } = await run();
    if (error) report.fail(label, explain(error.message));
    else report.ok(label, `${count ?? 0} removed`);
  };

  // variants, tiers, cart lines and collection links go with the product (ON DELETE CASCADE);
  // past order lines keep their snapshot (name, price) and only lose the product link.
  await del('products', () => db.from('products').delete({ count: 'exact' }).eq('is_demo', true));

  // keep a demo category that now holds the client's own products
  {
    const { data: demoCategories, error } = await db
      .from('categories')
      .select('id, name_en')
      .eq('is_demo', true);
    if (error) report.fail('categories', explain(error.message));
    else if (demoCategories.length === 0) report.ok('categories', '0 removed');
    else {
      const { data: inUse, error: useError } = await db
        .from('products')
        .select('category_id')
        .in(
          'category_id',
          demoCategories.map((c) => c.id),
        );
      if (useError) report.fail('categories', explain(useError.message));
      else {
        const used = new Set(inUse.map((p) => p.category_id));
        const removable = demoCategories.filter((c) => !used.has(c.id));
        const kept = demoCategories.filter((c) => used.has(c.id));
        if (removable.length) {
          await del('categories', () =>
            db
              .from('categories')
              .delete({ count: 'exact' })
              .in(
                'id',
                removable.map((c) => c.id),
              ),
          );
        } else report.ok('categories', '0 removed');
        if (kept.length) {
          const { error: flagError } = await db
            .from('categories')
            .update({ is_demo: false })
            .in(
              'id',
              kept.map((c) => c.id),
            );
          if (flagError) report.fail('categories', explain(flagError.message));
          else
            report.skip(
              'categories',
              `kept ${kept.map((c) => c.name_en).join(', ')} (they contain your own products) and removed the demo flag`,
            );
        }
      }
    }
  }

  await del('size charts', () => db.from('size_charts').delete({ count: 'exact' }).eq('is_demo', true));
  await del('FAQs', () => db.from('faqs').delete({ count: 'exact' }).eq('is_demo', true));
  await del('shipping zones', () =>
    db.from('shipping_zones').delete({ count: 'exact' }).like('name', `${SAMPLE_ZONE_PREFIX}%`),
  );
  report.skip('pages', 'kept – they are your site content now (edit or unpublish them in Admin → Pages)');
  return report;
}

/* ---- cli ----------------------------------------------------------------------- */

function describePlan(plan: SeedPlan): string {
  const locales = (locale: string) => plan.pages.filter((p) => p.page.locale === locale).length;
  return [
    `  size charts      ${plan.sizeCharts.length}`,
    `  categories       ${plan.categories.length}`,
    `  products         ${plan.products.length}  (all is_demo = true, status published)`,
    `  variants         ${plan.variants.length}`,
    `  price tiers      ${plan.tiers.length}`,
    `  FAQs             ${plan.faqs.length}`,
    `  shipping zones   ${plan.zones.length}  ("${SAMPLE_ZONE_PREFIX} …", inactive)`,
    `  pages            ${plan.pages.length}  (${locales('en')} English + ${locales('hi')} Hindi, published as version 1)`,
    `  site settings    0  (the brand row is never written – placeholders stay flagged)`,
  ].join('\n');
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const unknown = [...args].filter((a) => !['--dry-run', '--reset', '--remove', '--help', '-h'].includes(a));
  if (unknown.length || args.has('--help') || args.has('-h')) {
    console.log('Usage: npm run db:seed [-- --dry-run | --reset | --remove]');
    if (unknown.length) {
      console.error(`Unknown option: ${unknown.join(' ')}`);
      process.exit(1);
    }
    return;
  }

  const plan = buildSeedPlan();
  if (args.has('--dry-run')) {
    console.log(
      'Dry run – this is what `npm run db:seed` would add (existing rows are never overwritten):\n',
    );
    console.log(describePlan(plan));
    return;
  }

  loadEnv();
  const db = connect();
  const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host;

  if (args.has('--remove')) {
    console.log(`Removing demo data from ${host} …\n`);
    const report = await remove(db);
    report.print();
    console.log('\nDemo catalog removed. Your own products, orders, pages and settings were not touched.');
    if (report.failures) process.exit(1);
    return;
  }

  console.log(`Seeding demo data into ${host} …\n`);
  const report = await seed(db, plan, { reset: args.has('--reset') });
  report.print();
  if (report.failures) {
    console.error(
      `\n${report.failures} step(s) failed – nothing else was changed. Fix the cause and run the command again (it is safe to repeat).`,
    );
    process.exit(1);
  }
  console.log(
    [
      '',
      'Done. Everything above is SAMPLE data, flagged is_demo and labelled in the UI.',
      'The brand settings were NOT written: the site keeps showing the placeholder ribbon until you',
      'save Admin → Settings → Brand with your real details.',
      '',
      'Next:',
      '  1. npm run admin:promote -- you@example.com     (after signing up once on /signup)',
      '  2. Replace the demo products with your own in Admin → Products.',
      `  3. Review the "${SAMPLE_ZONE_PREFIX}" zones in Admin → Settings → Shipping, then activate or delete them.`,
      '',
      'Remove the demo data at any time:',
      '  npm run db:seed -- --remove        (or Admin → Products → "Remove demo data")',
    ].join('\n'),
  );
}

// Run only when executed directly (the plan builder is imported by tests/rls/seed.test.ts).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
