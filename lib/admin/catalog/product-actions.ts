'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { translateToHindi } from '@/lib/ai/translate';
import { audit } from '@/lib/audit';
import { CACHE_TAGS, invalidate } from '@/lib/cache';
import { sanitizeRichText } from '@/lib/sanitize';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, slugify, type ActionResult } from '@/lib/utils';
import type { Json, TablesInsert } from '@/types/database';
import { parseImages } from './queries';
import { PRODUCT_STATUSES, productInputSchema, publishBlockers, inventoryBatchSchema } from './schemas';
import { chunk, dbMessage, freeSlug, parseEditorInput, slugTaken, syncFaqs } from './service';

/* =============================================================================
   Product mutations. Every action: staffAction('products') → Zod → service-role
   write → audit → invalidate. The denormalised facet columns (min_price, colors,
   sizes, total_stock …) are maintained by a DB trigger and are never written here.
   ============================================================================= */

function invalidateCatalog(...slugs: Array<string | null | undefined>) {
  invalidate(
    CACHE_TAGS.products,
    CACHE_TAGS.categories,
    CACHE_TAGS.collections,
    CACHE_TAGS.faqs,
    ...slugs.filter((slug): slug is string => Boolean(slug)).map((slug) => CACHE_TAGS.product(slug)),
  );
}

const comboKey = (color: string, size: string) =>
  `${color.trim().toLowerCase()}|${size.trim().toLowerCase()}`;

function countOf(value: unknown): number {
  const row = Array.isArray(value) ? value[0] : value;
  return row && typeof row === 'object' && 'count' in row
    ? Number((row as { count: unknown }).count) || 0
    : 0;
}

/**
 * Save the whole product editor in one go: product row → variants (update / insert /
 * delete, or deactivate when a variant appears in past orders) → B2B tiers (replace)
 * → product FAQs. PostgREST has no multi-statement transaction, so everything is
 * validated up-front and a half-created NEW product is rolled back on failure.
 */
export async function saveProduct(input: unknown): Promise<ActionResult<{ id: string; slug: string }>> {
  return staffAction('products', async (user) => {
    const parsed = parseEditorInput(productInputSchema, input);
    if (!parsed.ok) return parsed.error;
    const data = parsed.data;
    const db = createAdminClient();

    const existing = data.id
      ? (await db.from('products').select('id, slug, status, published_at').eq('id', data.id).maybeSingle())
          .data
      : null;
    if (data.id && !existing) return fail('This product no longer exists. Go back to the list and reload.');

    if (await slugTaken(db, 'products', data.slug, existing?.id))
      return fail('Please check the highlighted fields.', {
        slug: ['Another product already uses this slug'],
      });
    if (data.video_url && !/^(https?:\/\/|\/)/i.test(data.video_url))
      return fail('Please check the highlighted fields.', {
        video_url: ['Enter a full link starting with https://'],
      });

    // ---- plan the variant changes before writing anything -------------------------
    const { data: currentVariants, error: variantsError } = existing
      ? await db
          .from('product_variants')
          .select('id, sku, color, size, order_items(count)')
          .eq('product_id', existing.id)
      : { data: [], error: null };
    if (variantsError) return fail(dbMessage(variantsError, 'Variants'));
    const current = (currentVariants ?? []).map((v) => ({ ...v, locked: countOf(v.order_items) > 0 }));
    const byId = new Map(current.map((v) => [v.id, v]));
    const byCombo = new Map(current.map((v) => [comboKey(v.color, v.size), v]));

    const matched = new Set<string>();
    const planned = data.variants.map((variant, index) => {
      // match by id, else by colour + size (re-adding a removed combination revives the old row)
      const target =
        (variant.id ? byId.get(variant.id) : undefined) ?? byCombo.get(comboKey(variant.color, variant.size));
      const id = target && !matched.has(target.id) ? target.id : null;
      if (id) matched.add(id);
      return { id, sort_order: index, variant };
    });
    const removed = current.filter((v) => !matched.has(v.id));
    const toDeactivate = removed.filter((v) => v.locked);
    const toDelete = removed.filter((v) => !v.locked);

    // SKUs are unique across the whole catalog: other products, and rows we keep as inactive
    const skus = planned.map((p) => p.variant.sku);
    const keptInactiveSkus = new Map(toDeactivate.map((v) => [v.sku, v]));
    const clashes: string[] = [];
    for (const part of chunk(skus, 100)) {
      const { data: found } = await db.from('product_variants').select('sku, product_id').in('sku', part);
      for (const row of found ?? []) {
        if (row.product_id !== existing?.id)
          clashes.push(`SKU ${row.sku} is already used by another product`);
        else if (keptInactiveSkus.has(row.sku)) {
          const old = keptInactiveSkus.get(row.sku)!;
          clashes.push(
            `SKU ${row.sku} belongs to ${old.color} / ${old.size}, which is kept (inactive) for past orders`,
          );
        }
      }
    }
    if (clashes.length)
      return fail('Please check the highlighted fields.', { variants: clashes.slice(0, 12) });

    // ---- 1. product row -------------------------------------------------------------
    const now = new Date().toISOString();
    const row = {
      slug: data.slug,
      name_en: data.name_en,
      name_hi: data.name_hi,
      category_id: data.category_id,
      short_description: data.short_description,
      short_description_hi: data.short_description_hi,
      description: sanitizeRichText(data.description) || null,
      description_hi: sanitizeRichText(data.description_hi) || null,
      fabric: data.fabric,
      gsm: data.gsm,
      fit: data.fit,
      gender: data.gender,
      season: data.season,
      wash_care: data.wash_care,
      hsn_code: data.hsn_code,
      gst_percent: data.gst_percent,
      moq: data.moq,
      lead_time_days: data.lead_time_days,
      retail_enabled: data.retail_enabled,
      b2b_enabled: data.b2b_enabled,
      customization_available: data.customization_available,
      made_to_order: data.made_to_order,
      b2b_price_visibility: data.b2b_price_visibility,
      images: data.images as Json,
      video_url: data.video_url,
      size_chart_id: data.size_chart_id,
      specs: data.specs as Json,
      seo_title: data.seo_title,
      seo_description: data.seo_description,
      og_image: data.og_image,
      status: data.status,
      is_featured: data.is_featured,
      // first publish stamps the date; later edits / re-publishes keep it
      published_at: existing?.published_at ?? (data.status === 'published' ? now : null),
    } satisfies TablesInsert<'products'>;

    let productId: string;
    if (existing) {
      const { error } = await db.from('products').update(row).eq('id', existing.id);
      if (error) return fail(dbMessage(error, 'Product'));
      productId = existing.id;
    } else {
      const { data: created, error } = await db.from('products').insert(row).select('id').single();
      if (error || !created) return fail(dbMessage(error ?? { message: 'insert failed' }, 'Product'));
      productId = created.id;
    }
    // A new product must not be left half-saved; an existing one keeps its saved basics and reports the step that failed.
    const abort = async (message: string): Promise<ActionResult<{ id: string; slug: string }>> => {
      if (!existing) await db.from('products').delete().eq('id', productId);
      else invalidateCatalog(existing.slug, data.slug);
      return fail(existing ? `${message} Earlier sections were saved – fix this and save again.` : message);
    };

    // ---- 2. variants ------------------------------------------------------------------
    if (toDelete.length) {
      const { error } = await db
        .from('product_variants')
        .delete()
        .in(
          'id',
          toDelete.map((v) => v.id),
        );
      if (error) return abort(dbMessage(error, 'Variants'));
    }
    if (toDeactivate.length) {
      const { error } = await db
        .from('product_variants')
        .update({ is_active: false })
        .in(
          'id',
          toDeactivate.map((v) => v.id),
        );
      if (error) return abort(dbMessage(error, 'Variants'));
    }
    const variantRow = ({ variant, sort_order }: (typeof planned)[number]) => ({
      product_id: productId,
      sku: variant.sku,
      color: variant.color,
      color_hex: variant.color_hex,
      size: variant.size,
      retail_price: variant.retail_price,
      mrp: variant.mrp,
      stock_qty: variant.stock_qty,
      weight_grams: variant.weight_grams,
      barcode: variant.barcode,
      is_active: variant.is_active,
      sort_order,
    });
    const updates = planned.flatMap((p) => (p.id ? [{ id: p.id, ...variantRow(p) }] : []));
    const inserts = planned.filter((p) => !p.id).map(variantRow);
    if (updates.length) {
      const { error } = await db.from('product_variants').upsert(updates, { onConflict: 'id' });
      if (error)
        return abort(
          error.code === '23505'
            ? 'Variants: two variants would briefly share a SKU or colour/size. If you swapped values between rows, change one, save, then change the other.'
            : dbMessage(error, 'Variants'),
        );
    }
    if (inserts.length) {
      const { error } = await db.from('product_variants').insert(inserts);
      if (error) return abort(dbMessage(error, 'Variants'));
    }

    // ---- 3. B2B tiers (replace) -------------------------------------------------------
    if (existing) {
      const { error } = await db.from('price_tiers').delete().eq('product_id', productId);
      if (error) return abort(dbMessage(error, 'B2B tier prices'));
    }
    if (data.tiers.length) {
      const { error } = await db
        .from('price_tiers')
        .insert(data.tiers.map((tier) => ({ product_id: productId, ...tier })));
      if (error) return abort(dbMessage(error, 'B2B tier prices'));
    }

    // ---- 4. product FAQs ---------------------------------------------------------------
    const faqError = await syncFaqs(db, 'product', productId, data.faqs);
    if (faqError) return abort(faqError);

    await audit(user, existing ? 'product.update' : 'product.create', {
      entityType: 'product',
      entityId: productId,
      summary: `${existing ? 'Updated' : 'Created'} product "${data.name_en}" (${data.status})`,
      diff: {
        status:
          existing && existing.status !== data.status
            ? { from: existing.status, to: data.status }
            : data.status,
        slug: existing && existing.slug !== data.slug ? { from: existing.slug, to: data.slug } : data.slug,
        variants: {
          updated: updates.length,
          added: inserts.length,
          deleted: toDelete.length,
          deactivated: toDeactivate.length,
        },
        tiers: data.tiers.length,
        faqs: data.faqs.length,
      },
    });
    invalidateCatalog(existing?.slug, data.slug);

    const kept = toDeactivate.length
      ? ` ${toDeactivate.length} removed variant${toDeactivate.length === 1 ? ' was' : 's were'} kept as inactive because past orders use ${toDeactivate.length === 1 ? 'it' : 'them'}.`
      : '';
    return ok({ id: productId, slug: data.slug }, `Product saved.${kept}`);
  });
}

/* ---- bulk status ------------------------------------------------------------------ */

const bulkStatusSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, 'Select at least one product').max(100),
  status: z.enum(PRODUCT_STATUSES),
});

/** Publish / archive / move to draft for the selected rows. Publishing applies the same checks as the editor. */
export async function bulkSetProductStatus(
  input: unknown,
): Promise<ActionResult<{ changed: number; skipped: string[] }>> {
  return staffAction('products', async (user) => {
    const parsed = parseInput(bulkStatusSchema, input);
    if (!parsed.ok) return parsed.error;
    const { ids, status } = parsed.data;
    const db = createAdminClient();

    const { data: rows, error } = await db
      .from('products')
      .select('id, slug, name_en, images, retail_enabled, b2b_enabled, published_at, status, sizes')
      .in('id', ids);
    if (error) return fail(dbMessage(error, 'Products'));

    const skipped: string[] = [];
    const eligible = (rows ?? []).filter((row) => {
      if (row.status === status) return false;
      const blockers = publishBlockers({
        status,
        images: parseImages(row.images),
        retail_enabled: row.retail_enabled,
        b2b_enabled: row.b2b_enabled,
        // `sizes` is the trigger-maintained facet built from ACTIVE variants: empty ⇔ nothing to sell at retail
        variants: row.sizes.length > 0 ? [{ is_active: true }] : [],
      });
      if (blockers.length) skipped.push(`${row.name_en}: ${blockers[0]}`);
      return blockers.length === 0;
    });

    const firstPublish = status === 'published' ? eligible.filter((row) => !row.published_at) : [];
    const firstIds = new Set(firstPublish.map((row) => row.id));
    const rest = eligible.filter((row) => !firstIds.has(row.id));
    if (firstPublish.length) {
      const { error: e } = await db
        .from('products')
        .update({ status, published_at: new Date().toISOString() })
        .in('id', [...firstIds]);
      if (e) return fail(dbMessage(e, 'Products'));
    }
    if (rest.length) {
      const { error: e } = await db
        .from('products')
        .update({ status })
        .in(
          'id',
          rest.map((row) => row.id),
        );
      if (e) return fail(dbMessage(e, 'Products'));
    }

    if (eligible.length) {
      await audit(user, `product.bulk_${status}`, {
        entityType: 'product',
        summary: `Set ${eligible.length} product${eligible.length === 1 ? '' : 's'} to ${status}`,
        diff: { ids: eligible.map((row) => row.id), skipped },
      });
      invalidateCatalog(...eligible.map((row) => row.slug));
    }
    const label =
      status === 'published' ? 'Published' : status === 'archived' ? 'Archived' : 'Moved to draft';
    const message = `${label}: ${eligible.length}${skipped.length ? ` · skipped ${skipped.length}` : ''}`;
    if (eligible.length === 0 && skipped.length)
      return fail(`Nothing changed. ${skipped.slice(0, 3).join(' · ')}`);
    return ok({ changed: eligible.length, skipped }, message);
  });
}

/* ---- duplicate / delete ------------------------------------------------------------- */

const idSchema = z.string().uuid();

/**
 * Copy a product (details, images, variants, tiers, FAQs) as a DRAFT with a new slug
 * and SKU suffix. Stock and barcodes are NOT copied: they belong to the physical
 * pieces of the original product.
 */
export async function duplicateProduct(id: string): Promise<ActionResult<{ id: string }>> {
  return staffAction('products', async (user) => {
    if (!idSchema.safeParse(id).success) return fail('Unknown product.');
    const db = createAdminClient();
    const [{ data: source }, { data: variants }, { data: tiers }, { data: faqs }] = await Promise.all([
      db.from('products').select('*').eq('id', id).maybeSingle(),
      db.from('product_variants').select('*').eq('product_id', id).order('sort_order'),
      db.from('price_tiers').select('*').eq('product_id', id),
      db.from('faqs').select('*').eq('scope', 'product').eq('ref_id', id).order('sort_order'),
    ]);
    if (!source) return fail('This product no longer exists.');

    const slug = await freeSlug(db, 'products', `${slugify(source.slug).slice(0, 70)}-copy`);
    const {
      id: _id,
      search: _search,
      min_price: _min,
      max_price: _max,
      min_mrp: _mrp,
      colors: _colors,
      sizes: _sizes,
      total_stock: _stock,
      created_at: _created,
      updated_at: _updated,
      ...copy
    } = source;
    const { data: created, error } = await db
      .from('products')
      .insert({
        ...copy,
        slug,
        name_en: `${source.name_en} (copy)`.slice(0, 160),
        status: 'draft',
        published_at: null,
        is_featured: false,
        is_demo: false,
      })
      .select('id')
      .single();
    if (error || !created) return fail(dbMessage(error ?? { message: 'insert failed' }, 'Duplicate'));

    const rollback = async (message: string) => {
      await db.from('products').delete().eq('id', created.id);
      return fail<{ id: string }>(message);
    };

    if (variants?.length) {
      // find a suffix that keeps every SKU unique: -COPY, -COPY2, -COPY3 …
      let suffix = '';
      for (let n = 1; n <= 50 && !suffix; n++) {
        const candidate = n === 1 ? '-COPY' : `-COPY${n}`;
        let clash = false;
        for (const part of chunk(variants, 100)) {
          const { data: found } = await db
            .from('product_variants')
            .select('id')
            .in(
              'sku',
              part.map((v) => `${v.sku}${candidate}`),
            )
            .limit(1);
          if (found?.length) clash = true;
        }
        if (!clash) suffix = candidate;
      }
      if (!suffix)
        return rollback('Could not find free SKUs for the copy. Rename the SKUs of older copies first.');
      const { error: variantError } = await db.from('product_variants').insert(
        variants.map((v) => ({
          product_id: created.id,
          sku: `${v.sku}${suffix}`,
          color: v.color,
          color_hex: v.color_hex,
          size: v.size,
          retail_price: v.retail_price,
          mrp: v.mrp,
          stock_qty: 0,
          weight_grams: v.weight_grams,
          barcode: null,
          sort_order: v.sort_order,
          is_active: v.is_active,
        })),
      );
      if (variantError) return rollback(dbMessage(variantError, 'Duplicate variants'));
    }
    if (tiers?.length) {
      const { error: tierError } = await db.from('price_tiers').insert(
        tiers.map((t) => ({
          product_id: created.id,
          min_qty: t.min_qty,
          max_qty: t.max_qty,
          price_per_piece: t.price_per_piece,
        })),
      );
      if (tierError) return rollback(dbMessage(tierError, 'Duplicate tiers'));
    }
    if (faqs?.length) {
      const { error: faqError } = await db.from('faqs').insert(
        faqs.map((f) => ({
          scope: 'product',
          ref_id: created.id,
          question_en: f.question_en,
          question_hi: f.question_hi,
          answer_en: f.answer_en,
          answer_hi: f.answer_hi,
          sort_order: f.sort_order,
          is_active: f.is_active,
        })),
      );
      if (faqError) return rollback(dbMessage(faqError, 'Duplicate FAQs'));
    }

    await audit(user, 'product.duplicate', {
      entityType: 'product',
      entityId: created.id,
      summary: `Duplicated "${source.name_en}" as draft /${slug}`,
      diff: { source: id },
    });
    invalidateCatalog();
    return ok(
      { id: created.id },
      'Copy created as a draft. Stock was reset to 0 – review the SKUs before publishing.',
    );
  });
}

/** Permanently delete a product that is not live and has never been ordered (otherwise: archive). */
export async function deleteProduct(id: string): Promise<ActionResult<undefined>> {
  return staffAction('products', async (user) => {
    if (!idSchema.safeParse(id).success) return fail('Unknown product.');
    const db = createAdminClient();
    const { data: product } = await db
      .from('products')
      .select('id, slug, name_en, status')
      .eq('id', id)
      .maybeSingle();
    if (!product) return fail('This product no longer exists.');
    if (product.status === 'published') return fail('Archive or unpublish the product before deleting it.');
    const { count } = await db
      .from('order_items')
      .select('id', { count: 'exact', head: true })
      .eq('product_id', id);
    if ((count ?? 0) > 0)
      return fail('This product appears in past orders, so it cannot be deleted. Keep it archived instead.');
    await db.from('faqs').delete().eq('scope', 'product').eq('ref_id', id);
    const { error } = await db.from('products').delete().eq('id', id);
    if (error) return fail(dbMessage(error, 'Delete'));
    await audit(user, 'product.delete', {
      entityType: 'product',
      entityId: id,
      summary: `Deleted product "${product.name_en}"`,
    });
    invalidateCatalog(product.slug);
    return ok(undefined, 'Product deleted');
  });
}

/* ---- demo data -------------------------------------------------------------------- */

/** Delete every row flagged is_demo (seeded sample catalog). Real rows are never touched. */
export async function removeDemoData(): Promise<
  ActionResult<{ products: number; categories: number; sizeCharts: number; faqs: number }>
> {
  return staffAction('products', async (user) => {
    const db = createAdminClient();
    // FAQs first (they point at products / categories by ref_id without a foreign key)
    const faqs = await db.from('faqs').delete({ count: 'exact' }).eq('is_demo', true);
    if (faqs.error) return fail(dbMessage(faqs.error, 'Demo FAQs'));
    const demoProducts = await db.from('products').select('id').eq('is_demo', true);
    const productIds = (demoProducts.data ?? []).map((p) => p.id);
    for (const part of chunk(productIds, 100))
      await db.from('faqs').delete().eq('scope', 'product').in('ref_id', part);
    const products = await db.from('products').delete({ count: 'exact' }).eq('is_demo', true);
    if (products.error) return fail(dbMessage(products.error, 'Demo products'));
    const categories = await db.from('categories').delete({ count: 'exact' }).eq('is_demo', true);
    if (categories.error) return fail(dbMessage(categories.error, 'Demo categories'));
    const sizeCharts = await db.from('size_charts').delete({ count: 'exact' }).eq('is_demo', true);
    if (sizeCharts.error) return fail(dbMessage(sizeCharts.error, 'Demo size charts'));

    const removed = {
      products: products.count ?? 0,
      categories: categories.count ?? 0,
      sizeCharts: sizeCharts.count ?? 0,
      faqs: faqs.count ?? 0,
    };
    await audit(user, 'catalog.remove_demo_data', {
      entityType: 'catalog',
      summary: `Removed demo data: ${removed.products} products, ${removed.categories} categories, ${removed.sizeCharts} size charts, ${removed.faqs} FAQs`,
      diff: removed,
    });
    invalidateCatalog();
    return ok(
      removed,
      `Demo data removed: ${removed.products} products, ${removed.categories} categories, ${removed.sizeCharts} size charts, ${removed.faqs} FAQs.`,
    );
  });
}

/* ---- AI translation (draft only) ----------------------------------------------------- */

const translateSchema = z.object({
  name: z.string().trim().max(160).default(''),
  short_description: z.string().trim().max(400).default(''),
  description: z.string().trim().max(60_000).default(''),
});

/**
 * English → Hindi DRAFT for the product editor. Nothing is written to the database:
 * the editor shows the draft with a "review before saving" notice and the admin saves it.
 */
export async function translateProductToHindi(
  input: unknown,
): Promise<ActionResult<{ name?: string; short_description?: string; description?: string }>> {
  return staffAction('products', async () => {
    const parsed = parseInput(translateSchema, input);
    if (!parsed.ok) return parsed.error;
    const fields = Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== ''));
    if (Object.keys(fields).length === 0) return fail('Write the English name or description first.');
    const result = await translateToHindi(
      fields,
      'Product listing on the website of an Indian garments manufacturer (B2B bulk + retail). Natural Hindi in Devanagari; keep common English commerce words (GST, MOQ, GSM, SKU, size names, fabric names) as they are. "description" is HTML: keep every tag unchanged and translate only the text.',
    );
    if (!result.ok) return result;
    return ok({
      name: result.data.name,
      short_description: result.data.short_description,
      description: result.data.description ? sanitizeRichText(result.data.description) : undefined,
    });
  });
}

/* ---- inventory quick edit ------------------------------------------------------------ */

/** Batched stock / price edits from the inventory table. */
export async function saveInventory(input: unknown): Promise<ActionResult<{ saved: number }>> {
  return staffAction('products', async (user) => {
    const parsed = parseInput(inventoryBatchSchema, input);
    if (!parsed.ok)
      return fail(
        'Check the highlighted rows: stock must be a whole number and MRP cannot be below the price.',
      );
    const { changes } = parsed.data;
    const db = createAdminClient();
    const { data: before } = await db
      .from('product_variants')
      .select('id, sku, stock_qty, retail_price, mrp, products!inner(slug)')
      .in(
        'id',
        changes.map((c) => c.id),
      );
    const previous = new Map((before ?? []).map((row) => [row.id, row]));

    const failures: string[] = [];
    const diff: Array<Record<string, Json>> = [];
    const slugs = new Set<string>();
    // one UPDATE per variant (different values per row); small parallel groups keep it quick without flooding the API
    for (const part of chunk(changes, 10)) {
      await Promise.all(
        part.map(async (change) => {
          const old = previous.get(change.id);
          if (!old) {
            failures.push('A variant no longer exists');
            return;
          }
          const { error } = await db
            .from('product_variants')
            .update({ stock_qty: change.stock_qty, retail_price: change.retail_price, mrp: change.mrp })
            .eq('id', change.id);
          if (error) {
            failures.push(dbMessage(error, old.sku));
            return;
          }
          slugs.add(old.products.slug);
          diff.push({
            sku: old.sku,
            stock: [old.stock_qty, change.stock_qty],
            price: [Number(old.retail_price), change.retail_price],
            mrp: [old.mrp === null ? null : Number(old.mrp), change.mrp],
          });
        }),
      );
    }
    if (diff.length) {
      await audit(user, 'inventory.update', {
        entityType: 'product_variant',
        summary: `Inventory quick-edit: ${diff.length} variant${diff.length === 1 ? '' : 's'}`,
        diff,
      });
      invalidateCatalog(...slugs);
    }
    if (failures.length)
      return fail(`${diff.length} saved, ${failures.length} failed. ${failures.slice(0, 2).join(' · ')}`);
    return ok({ saved: diff.length }, `${diff.length} variant${diff.length === 1 ? '' : 's'} updated`);
  });
}
