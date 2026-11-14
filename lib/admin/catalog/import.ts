import 'server-only';

import { parseCsvObjects } from '@/lib/csv';
import { sanitizeRichText } from '@/lib/sanitize';
import type { Enums, Json, Tables, TablesUpdate } from '@/types/database';
import { parseTiers, splitList } from './csv-format';
import { parseImages } from './queries';
import {
  GENDERS,
  GST_RATES,
  HEX_PATTERN,
  PRODUCT_STATUSES,
  SLUG_PATTERN,
  publishBlockers,
  tierListErrors,
  type ImageInput,
  type TierInput,
} from './schemas';
import { chunk, dbMessage, fetchAll, type Db } from './service';

/* =============================================================================
   Product CSV import (one row per variant).
   · Dry run and apply share ONE planner, so what the report shows is what happens.
   · Upsert keys: product by slug, variant by SKU. Blank cell = leave unchanged.
   · Categories are never created here: an unknown category_slug is a row error.
   · A product with any row error is skipped entirely; clean products are applied.
   ============================================================================= */

export const IMPORT_MAX_ROWS = 5000;
export const IMPORT_MAX_BYTES = 4 * 1024 * 1024;

export type ImportIssue = { row: number; column?: string; message: string };
export type ImportReport = {
  mode: 'dry' | 'apply';
  rows: number;
  products: { create: number; update: number; skipped: number };
  variants: { create: number; update: number };
  errors: ImportIssue[];
  applied: boolean;
};

type Line = { line: number; data: Record<string, string> };
type VariantRow = Tables<'product_variants'>;
type VariantWrite = {
  line: number;
  isNew: boolean;
  row: Pick<
    VariantRow,
    | 'sku'
    | 'color'
    | 'color_hex'
    | 'size'
    | 'retail_price'
    | 'mrp'
    | 'stock_qty'
    | 'weight_grams'
    | 'barcode'
    | 'is_active'
    | 'sort_order'
  >;
};
type ProductPlan = {
  slug: string;
  line: number;
  existing: Pick<Tables<'products'>, 'id' | 'published_at'> | null;
  patch: TablesUpdate<'products'>;
  tiers: TierInput[] | null;
  variants: VariantWrite[];
  ok: boolean;
};

const cell = (line: Line, column: string) => (line.data[column] ?? '').trim();

function parseBool(value: string): boolean | null {
  if (/^(yes|y|true|1)$/i.test(value)) return true;
  if (/^(no|n|false|0)$/i.test(value)) return false;
  return null;
}

function parseNumber(value: string, options: { int?: boolean; min: number; max: number }): number | null {
  if (!/^-?\d+(\.\d+)?$/.test(value)) return null;
  const n = Number(value);
  if (options.int && !Number.isInteger(n)) return null;
  return n >= options.min && n <= options.max ? n : null;
}

export async function runProductImport(
  db: Db,
  csvText: string,
  mode: 'dry' | 'apply',
): Promise<ImportReport & { slugs: string[] }> {
  const errors: ImportIssue[] = [];
  const report = (
    applied: boolean,
    plans: ProductPlan[] = [],
    rows = 0,
  ): ImportReport & { slugs: string[] } => {
    const good = plans.filter((p) => p.ok);
    return {
      mode,
      rows,
      products: {
        create: good.filter((p) => !p.existing).length,
        update: good.filter((p) => p.existing).length,
        skipped: plans.length - good.length,
      },
      variants: {
        create: good.reduce((n, p) => n + p.variants.filter((v) => v.isNew).length, 0),
        update: good.reduce((n, p) => n + p.variants.filter((v) => !v.isNew).length, 0),
      },
      errors: errors.sort((a, b) => a.row - b.row).slice(0, 500),
      applied,
      slugs: good.map((p) => p.slug),
    };
  };

  const lines: Line[] = parseCsvObjects(csvText).map((data, i) => ({ line: i + 2, data }));
  if (lines.length === 0) {
    errors.push({
      row: 1,
      message: 'The file has no data rows. Download the template to see the expected columns.',
    });
    return report(false);
  }
  if (!('product_slug' in lines[0]!.data)) {
    errors.push({
      row: 1,
      column: 'product_slug',
      message: 'Missing the product_slug column. Use the template headers exactly.',
    });
    return report(false, [], lines.length);
  }
  if (lines.length > IMPORT_MAX_ROWS) {
    errors.push({
      row: 1,
      message: `Too many rows (${lines.length}). Import at most ${IMPORT_MAX_ROWS} rows per file.`,
    });
    return report(false, [], lines.length);
  }

  // ---- group rows by product slug ---------------------------------------------------
  const groups = new Map<string, Line[]>();
  for (const line of lines) {
    const slug = cell(line, 'product_slug').toLowerCase();
    if (!slug)
      errors.push({
        row: line.line,
        column: 'product_slug',
        message: 'product_slug is required on every row',
      });
    else if (!SLUG_PATTERN.test(slug) || slug.length > 80)
      errors.push({
        row: line.line,
        column: 'product_slug',
        message: `"${slug}" is not a valid slug (lowercase letters, numbers, hyphens)`,
      });
    else groups.set(slug, [...(groups.get(slug) ?? []), line]);
  }

  // ---- load what already exists -------------------------------------------------------
  const slugs = [...groups.keys()];
  const fileSkus = [...new Set(lines.map((line) => cell(line, 'sku')).filter(Boolean))];
  const [{ data: categories }, existingProducts, skuRows] = await Promise.all([
    db.from('categories').select('id, slug, default_moq, default_lead_time_days'),
    Promise.all(
      chunk(slugs, 100).map((part) =>
        db
          .from('products')
          .select('id, slug, status, published_at, images, retail_enabled, b2b_enabled, category_id')
          .in('slug', part),
      ),
    ),
    Promise.all(chunk(fileSkus, 100).map((part) => db.from('product_variants').select('*').in('sku', part))),
  ]);
  const categoryBySlug = new Map((categories ?? []).map((c) => [c.slug, c]));
  const categoryById = new Map((categories ?? []).map((c) => [c.id, c]));
  const productBySlug = new Map(existingProducts.flatMap((r) => r.data ?? []).map((p) => [p.slug, p]));
  const variantBySku = new Map(skuRows.flatMap((r) => r.data ?? []).map((v) => [v.sku, v]));
  // all current variants of the products being updated (colour/size clashes + "has an active variant" rule)
  const productIds = [...productBySlug.values()].map((p) => p.id);
  const currentVariants = (
    await Promise.all(
      chunk(productIds, 50).map((part) =>
        fetchAll<Pick<VariantRow, 'id' | 'product_id' | 'sku' | 'color' | 'size' | 'is_active'>>((from, to) =>
          db
            .from('product_variants')
            .select('id, product_id, sku, color, size, is_active')
            .in('product_id', part)
            .order('id')
            .range(from, to),
        ),
      ),
    )
  ).flat();

  // ---- plan every product ---------------------------------------------------------------
  const seenSkus = new Map<string, number>();
  const plans: ProductPlan[] = [];
  for (const [slug, group] of groups) {
    const before = errors.length;
    const existing = productBySlug.get(slug) ?? null;
    const first = group[0]!;
    const patch: TablesUpdate<'products'> = {};
    /** first non-empty value of a product column within the product's rows */
    const field = (column: string): { value: string; row: number } | null => {
      for (const line of group) {
        const value = cell(line, column);
        if (value) return { value, row: line.line };
      }
      return null;
    };
    const bad = (column: string, row: number, message: string) => errors.push({ row, column, message });

    const textColumns = [
      ['name_en', 160],
      ['name_hi', 160],
      ['short_description', 400],
      ['short_description_hi', 400],
      ['fabric', 120],
      ['fit', 80],
      ['season', 80],
      ['wash_care', 600],
      ['seo_title', 140],
      ['seo_description', 320],
    ] as const;
    for (const [column, max] of textColumns) {
      const f = field(column);
      if (!f) continue;
      if (f.value.length > max) bad(column, f.row, `${column} is longer than ${max} characters`);
      else patch[column] = f.value;
    }
    if (!existing && !patch.name_en) bad('name_en', first.line, 'name_en is required for a new product');

    for (const column of ['description', 'description_hi'] as const) {
      const f = field(column);
      if (f) patch[column] = sanitizeRichText(f.value) || null;
    }

    const categorySlug = field('category_slug');
    if (categorySlug) {
      const category = categoryBySlug.get(categorySlug.value.toLowerCase());
      if (category) patch.category_id = category.id;
      else
        bad(
          'category_slug',
          categorySlug.row,
          `Category "${categorySlug.value}" does not exist. Create it in Admin → Categories first.`,
        );
    }

    const status = field('status');
    if (status) {
      const value = status.value.toLowerCase();
      if ((PRODUCT_STATUSES as readonly string[]).includes(value))
        patch.status = value as Enums<'product_status'>;
      else bad('status', status.row, 'status must be draft, published or archived');
    }
    const gender = field('gender');
    if (gender) {
      const value = gender.value.toLowerCase();
      if ((GENDERS as readonly string[]).includes(value)) patch.gender = value as Enums<'gender'>;
      else bad('gender', gender.row, 'gender must be men, women, kids or unisex');
    }
    const hsn = field('hsn_code');
    if (hsn) {
      if (/^\d{4,8}$/.test(hsn.value)) patch.hsn_code = hsn.value;
      else bad('hsn_code', hsn.row, 'hsn_code must be 4 to 8 digits');
    }
    const gst = field('gst_percent');
    if (gst) {
      const value = parseNumber(gst.value.replace('%', ''), { min: 0, max: 28 });
      if (value !== null && (GST_RATES as readonly number[]).includes(value)) patch.gst_percent = value;
      else bad('gst_percent', gst.row, 'gst_percent must be 0, 5, 12, 18 or 28');
    }
    const numberColumns = [
      ['gsm', 60, 1000],
      ['moq', 1, 1_000_000],
      ['lead_time_days', 0, 365],
    ] as const;
    for (const [column, min, max] of numberColumns) {
      const f = field(column);
      if (!f) continue;
      const value = parseNumber(f.value, { int: true, min, max });
      if (value === null) bad(column, f.row, `${column} must be a whole number between ${min} and ${max}`);
      else patch[column] = value;
    }
    if (!existing) {
      // MOQ and lead time are business decisions: taken from the file or the category, never invented
      const category = patch.category_id ? categoryById.get(patch.category_id) : undefined;
      patch.moq ??= category?.default_moq ?? undefined;
      patch.lead_time_days ??= category?.default_lead_time_days ?? undefined;
      if (patch.moq === undefined)
        bad('moq', first.line, 'moq is required for a new product (or set a default MOQ on its category)');
      if (patch.lead_time_days === undefined)
        bad(
          'lead_time_days',
          first.line,
          'lead_time_days is required for a new product (or set a default on its category)',
        );
    }
    for (const column of [
      'retail_enabled',
      'b2b_enabled',
      'customization_available',
      'made_to_order',
      'is_featured',
    ] as const) {
      const f = field(column);
      if (!f) continue;
      const value = parseBool(f.value);
      if (value === null) bad(column, f.row, `${column} must be yes or no`);
      else patch[column] = value;
    }
    const video = field('video_url');
    if (video) {
      if (/^(https?:\/\/|\/)/i.test(video.value)) patch.video_url = video.value;
      else bad('video_url', video.row, 'video_url must start with https://');
    }

    // images: replace the gallery, keeping stored dimensions / blurhash for URLs that are already there
    const currentImages = existing ? parseImages(existing.images) : [];
    let finalImages: ImageInput[] = currentImages;
    const imageUrls = field('image_urls');
    const imageAlts = field('image_alts');
    if (imageUrls) {
      const urls = splitList(imageUrls.value);
      const alts = imageAlts ? imageAlts.value.split('|').map((alt) => alt.trim()) : [];
      if (urls.some((url) => !/^(https?:\/\/|\/)/i.test(url)))
        bad(
          'image_urls',
          imageUrls.row,
          'Every image URL must start with https:// (or / for files in this site)',
        );
      else {
        finalImages = urls.map((url, i) => {
          const known = currentImages.find((image) => image.url === url);
          return { ...(known ?? { url }), url, alt: alts[i] || known?.alt || '' };
        });
        patch.images = finalImages as Json;
      }
    } else if (imageAlts && currentImages.length) {
      const alts = imageAlts.value.split('|').map((alt) => alt.trim());
      finalImages = currentImages.map((image, i) => ({ ...image, alt: alts[i] || image.alt }));
      patch.images = finalImages as Json;
    }

    let tiers: TierInput[] | null = null;
    const tierText = field('b2b_tiers');
    if (tierText) {
      tiers = parseTiers(tierText.value);
      if (!tiers) bad('b2b_tiers', tierText.row, 'b2b_tiers format: 50-99:180|100-499:165|500+:150');
      else for (const message of tierListErrors(tiers)) bad('b2b_tiers', tierText.row, message);
    }

    // ---- variants of this product -------------------------------------------------------
    const mine = existing ? currentVariants.filter((v) => v.product_id === existing.id) : [];
    const combos = new Map(mine.map((v) => [`${v.color.toLowerCase()}|${v.size.toLowerCase()}`, v.sku]));
    const activeBySku = new Map(mine.map((v) => [v.sku, v.is_active]));
    const variants: VariantWrite[] = [];
    group.forEach((line, index) => {
      const sku = cell(line, 'sku');
      if (!sku) return; // product-only row
      const at = (column: string, message: string) => errors.push({ row: line.line, column, message });
      if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{1,59}$/.test(sku))
        return void at('sku', 'SKU: 2–60 letters, numbers, - . _ /');
      if (seenSkus.has(sku))
        return void at('sku', `SKU ${sku} is repeated (first on row ${seenSkus.get(sku)})`);
      seenSkus.set(sku, line.line);
      const old = variantBySku.get(sku) ?? null;
      if (old && old.product_id !== existing?.id)
        return void at('sku', `SKU ${sku} already belongs to another product`);

      const color = cell(line, 'color') || old?.color || '';
      const size = cell(line, 'size') || old?.size || '';
      if (!color) at('color', 'color is required for a new SKU');
      if (!size) at('size', 'size is required for a new SKU');
      if (color.length > 60) at('color', 'color is longer than 60 characters');
      if (size.length > 30) at('size', 'size is longer than 30 characters');
      const combo = `${color.toLowerCase()}|${size.toLowerCase()}`;
      const holder = combos.get(combo);
      if (color && size && holder && holder !== sku)
        at('size', `${color} / ${size} already exists as SKU ${holder}`);
      if (old) combos.delete(`${old.color.toLowerCase()}|${old.size.toLowerCase()}`);
      combos.set(combo, sku);

      const hexText = cell(line, 'color_hex');
      if (hexText && !HEX_PATTERN.test(hexText)) at('color_hex', 'color_hex must look like #1A2B3C');

      const numeric = (
        column: 'retail_price' | 'mrp' | 'stock_qty' | 'weight_grams',
        int: boolean,
        min: number,
      ) => {
        const value = cell(line, column);
        if (!value) return undefined;
        const n = parseNumber(value, { int, min, max: 9_999_999 });
        if (n === null) at(column, `${column} must be a ${int ? 'whole ' : ''}number of at least ${min}`);
        return n ?? undefined;
      };
      const price = numeric('retail_price', false, 0) ?? (old ? Number(old.retail_price) : undefined);
      const mrpCell = numeric('mrp', false, 0);
      const mrp = mrpCell ?? (old?.mrp === null || old?.mrp === undefined ? null : Number(old.mrp));
      const stock = numeric('stock_qty', true, 0) ?? old?.stock_qty ?? 0;
      const weight = numeric('weight_grams', true, 1) ?? old?.weight_grams;
      if (price === undefined) at('retail_price', 'retail_price is required for a new SKU');
      if (weight === undefined)
        at('weight_grams', 'weight_grams is required for a new SKU (used for shipping rates)');
      if (price !== undefined && mrp !== null && mrp < price)
        at('mrp', 'mrp cannot be lower than retail_price');

      const activeText = cell(line, 'variant_active');
      const active = activeText ? parseBool(activeText) : (old?.is_active ?? true);
      if (active === null) at('variant_active', 'variant_active must be yes or no');
      activeBySku.set(sku, active ?? true);

      variants.push({
        line: line.line,
        isNew: !old,
        row: {
          sku,
          color,
          color_hex: hexText || old?.color_hex || null,
          size,
          retail_price: price ?? 0,
          mrp,
          stock_qty: stock,
          weight_grams: weight ?? 1,
          barcode: cell(line, 'barcode') || old?.barcode || null,
          is_active: active ?? true,
          sort_order: old?.sort_order ?? mine.length + index,
        },
      });
    });

    // same go-live rules as the editor
    const finalStatus = patch.status ?? existing?.status ?? 'draft';
    for (const message of publishBlockers({
      status: finalStatus,
      images: finalImages,
      retail_enabled: patch.retail_enabled ?? existing?.retail_enabled ?? true,
      b2b_enabled: patch.b2b_enabled ?? existing?.b2b_enabled ?? true,
      variants: [...activeBySku.values()].map((is_active) => ({ is_active })),
    }))
      bad('status', status?.row ?? first.line, `Cannot publish: ${message}`);

    plans.push({
      slug,
      line: first.line,
      existing: existing ? { id: existing.id, published_at: existing.published_at } : null,
      patch,
      tiers,
      variants,
      ok: errors.length === before,
    });
  }

  if (mode === 'dry') return report(false, plans, lines.length);

  // ---- apply the clean products ---------------------------------------------------------
  for (const plan of plans) {
    if (!plan.ok) continue;
    const failed = (message: string) => {
      plan.ok = false;
      errors.push({ row: plan.line, message });
    };
    const publishing = plan.patch.status === 'published' && !plan.existing?.published_at;
    const patch = publishing ? { ...plan.patch, published_at: new Date().toISOString() } : plan.patch;
    let productId = plan.existing?.id ?? null;
    if (productId) {
      if (Object.keys(patch).length) {
        const { error } = await db.from('products').update(patch).eq('id', productId);
        if (error) {
          failed(dbMessage(error, plan.slug));
          continue;
        }
      }
    } else {
      const { data: created, error } = await db
        .from('products')
        .insert({ ...patch, slug: plan.slug, name_en: patch.name_en ?? plan.slug })
        .select('id')
        .single();
      if (error || !created) {
        failed(dbMessage(error ?? { message: 'insert failed' }, plan.slug));
        continue;
      }
      productId = created.id;
    }
    if (plan.variants.length) {
      const owner = productId;
      const { error } = await db.from('product_variants').upsert(
        plan.variants.map((v) => ({ ...v.row, product_id: owner })),
        { onConflict: 'sku' },
      );
      if (error) {
        // never leave a brand-new product without the variants the file promised
        if (!plan.existing) await db.from('products').delete().eq('id', owner);
        failed(dbMessage(error, `${plan.slug} variants`));
        continue;
      }
    }
    if (plan.tiers) {
      await db.from('price_tiers').delete().eq('product_id', productId);
      if (plan.tiers.length) {
        const owner = productId;
        const { error } = await db
          .from('price_tiers')
          .insert(plan.tiers.map((t) => ({ ...t, product_id: owner })));
        if (error) failed(dbMessage(error, `${plan.slug} tiers`));
      }
    }
  }
  return report(true, plans, lines.length);
}
