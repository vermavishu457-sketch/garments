'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { ilikeTerm } from '@/lib/admin/list';
import { audit } from '@/lib/audit';
import { CACHE_TAGS, invalidate } from '@/lib/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';
import type { Json } from '@/types/database';
import { toPickerProduct } from './queries';
import { categoryInputSchema, collectionInputSchema, reorderSchema, sizeChartInputSchema } from './schemas';
import { chunk, dbMessage, parseEditorInput, slugTaken, syncFaqs } from './service';
import type { PickerProduct } from './types';

/* Categories, collections and size charts. Same contract as every admin mutation:
   staffAction('products') → Zod → service-role write → audit → invalidate. */

const idSchema = z.string().uuid();
const FIELD_ERROR = 'Please check the highlighted fields.';

/* ---- categories ------------------------------------------------------------------- */

export async function saveCategory(input: unknown): Promise<ActionResult<{ id: string }>> {
  return staffAction('products', async (user) => {
    const parsed = parseEditorInput(categoryInputSchema, input);
    if (!parsed.ok) return parsed.error;
    const { faqs, id, ...data } = parsed.data;
    const db = createAdminClient();

    if (await slugTaken(db, 'categories', data.slug, id))
      return fail(FIELD_ERROR, { slug: ['Another category already uses this slug'] });

    if (data.parent_id) {
      if (data.parent_id === id)
        return fail(FIELD_ERROR, { parent_id: ['A category cannot be its own parent'] });
      // walk up from the chosen parent: reaching this category would create a loop
      const { data: all } = await db.from('categories').select('id, parent_id');
      const parentOf = new Map((all ?? []).map((c) => [c.id, c.parent_id]));
      if (!parentOf.has(data.parent_id))
        return fail(FIELD_ERROR, { parent_id: ['That parent no longer exists'] });
      let cursor: string | null | undefined = data.parent_id;
      for (let hops = 0; cursor && hops < 50; hops++) {
        if (cursor === id)
          return fail(FIELD_ERROR, { parent_id: ['Pick a parent that is not inside this category'] });
        cursor = parentOf.get(cursor);
      }
    }

    let categoryId = id ?? null;
    let oldSlug: string | null = null;
    if (categoryId) {
      const { data: before } = await db.from('categories').select('slug').eq('id', categoryId).maybeSingle();
      if (!before) return fail('This category no longer exists.');
      oldSlug = before.slug;
      const { error } = await db.from('categories').update(data).eq('id', categoryId);
      if (error) return fail(dbMessage(error, 'Category'));
    } else {
      const { data: created, error } = await db.from('categories').insert(data).select('id').single();
      if (error || !created) return fail(dbMessage(error ?? { message: 'insert failed' }, 'Category'));
      categoryId = created.id;
    }
    const faqError = await syncFaqs(db, 'category', categoryId, faqs);

    await audit(user, id ? 'category.update' : 'category.create', {
      entityType: 'category',
      entityId: categoryId,
      summary: `${id ? 'Updated' : 'Created'} category "${data.name_en}"`,
      diff: {
        slug: oldSlug && oldSlug !== data.slug ? { from: oldSlug, to: data.slug } : data.slug,
        faqs: faqs.length,
      },
    });
    // product URLs contain the category slug, so product pages are refreshed too
    invalidate(CACHE_TAGS.categories, CACHE_TAGS.products, CACHE_TAGS.faqs, CACHE_TAGS.navigation);
    if (faqError) return fail(`The category was saved, but ${faqError}`);
    return ok({ id: categoryId }, 'Category saved');
  });
}

/** Persist a drag-and-drop order: `ids` are siblings in their new order. */
export async function reorderCategories(input: unknown): Promise<ActionResult<undefined>> {
  return staffAction('products', async (user) => {
    const parsed = parseInput(reorderSchema, input);
    if (!parsed.ok) return parsed.error;
    const db = createAdminClient();
    for (const part of chunk(
      parsed.data.ids.map((id, index) => ({ id, index })),
      10,
    )) {
      const results = await Promise.all(
        part.map(({ id, index }) => db.from('categories').update({ sort_order: index }).eq('id', id)),
      );
      const failed = results.find((r) => r.error);
      if (failed?.error) return fail(dbMessage(failed.error, 'Reorder'));
    }
    await audit(user, 'category.reorder', {
      entityType: 'category',
      summary: 'Reordered categories',
      diff: parsed.data.ids,
    });
    invalidate(CACHE_TAGS.categories, CACHE_TAGS.navigation);
    return ok(undefined, 'Order saved');
  });
}

export async function deleteCategory(id: string): Promise<ActionResult<undefined>> {
  return staffAction('products', async (user) => {
    if (!idSchema.safeParse(id).success) return fail('Unknown category.');
    const db = createAdminClient();
    const [{ data: category }, products, children] = await Promise.all([
      db.from('categories').select('id, name_en').eq('id', id).maybeSingle(),
      db.from('products').select('id', { count: 'exact', head: true }).eq('category_id', id),
      db.from('categories').select('id', { count: 'exact', head: true }).eq('parent_id', id),
    ]);
    if (!category) return fail('This category no longer exists.');
    // deleting would silently orphan products (their URLs include the category), so make the admin decide
    if ((products.count ?? 0) > 0)
      return fail(
        `${products.count} product(s) are in this category. Move them first, or switch the category to inactive.`,
      );
    if ((children.count ?? 0) > 0)
      return fail(
        `This category has ${children.count} sub-categor${children.count === 1 ? 'y' : 'ies'}. Move or delete them first.`,
      );
    await db.from('faqs').delete().eq('scope', 'category').eq('ref_id', id);
    const { error } = await db.from('categories').delete().eq('id', id);
    if (error) return fail(dbMessage(error, 'Delete'));
    await audit(user, 'category.delete', {
      entityType: 'category',
      entityId: id,
      summary: `Deleted category "${category.name_en}"`,
    });
    invalidate(CACHE_TAGS.categories, CACHE_TAGS.products, CACHE_TAGS.faqs, CACHE_TAGS.navigation);
    return ok(undefined, 'Category deleted');
  });
}

/* ---- collections ------------------------------------------------------------------ */

export async function saveCollection(input: unknown): Promise<ActionResult<{ id: string }>> {
  return staffAction('products', async (user) => {
    const parsed = parseEditorInput(collectionInputSchema, input);
    if (!parsed.ok) return parsed.error;
    const { product_ids, id, ...data } = parsed.data;
    const db = createAdminClient();
    if (await slugTaken(db, 'collections', data.slug, id))
      return fail(FIELD_ERROR, { slug: ['Another collection already uses this slug'] });

    let collectionId = id ?? null;
    if (collectionId) {
      const { error } = await db.from('collections').update(data).eq('id', collectionId);
      if (error) return fail(dbMessage(error, 'Collection'));
    } else {
      const { data: created, error } = await db.from('collections').insert(data).select('id').single();
      if (error || !created) return fail(dbMessage(error ?? { message: 'insert failed' }, 'Collection'));
      collectionId = created.id;
    }
    // replace membership; the array order is the display order
    const unique = [...new Set(product_ids)];
    const owner = collectionId;
    const cleared = await db.from('collection_products').delete().eq('collection_id', owner);
    if (cleared.error) return fail(dbMessage(cleared.error, 'Collection products'));
    if (unique.length) {
      const { error } = await db
        .from('collection_products')
        .insert(unique.map((product_id, sort_order) => ({ collection_id: owner, product_id, sort_order })));
      if (error)
        return fail(`The collection was saved, but its products were not. ${dbMessage(error, 'Products')}`);
    }
    await audit(user, id ? 'collection.update' : 'collection.create', {
      entityType: 'collection',
      entityId: collectionId,
      summary: `${id ? 'Updated' : 'Created'} collection "${data.name_en}" (${unique.length} products)`,
    });
    invalidate(CACHE_TAGS.collections, CACHE_TAGS.products);
    return ok({ id: collectionId }, 'Collection saved');
  });
}

export async function deleteCollection(id: string): Promise<ActionResult<undefined>> {
  return staffAction('products', async (user) => {
    if (!idSchema.safeParse(id).success) return fail('Unknown collection.');
    const db = createAdminClient();
    const { data: collection } = await db.from('collections').select('name_en').eq('id', id).maybeSingle();
    if (!collection) return fail('This collection no longer exists.');
    const { error } = await db.from('collections').delete().eq('id', id);
    if (error) return fail(dbMessage(error, 'Delete'));
    await audit(user, 'collection.delete', {
      entityType: 'collection',
      entityId: id,
      summary: `Deleted collection "${collection.name_en}"`,
    });
    invalidate(CACHE_TAGS.collections, CACHE_TAGS.products);
    return ok(undefined, 'Collection deleted');
  });
}

/** Product search for the collection picker (name / slug, any status). */
export async function searchPickerProducts(q: string): Promise<ActionResult<PickerProduct[]>> {
  return staffAction('products', async () => {
    const term = z.string().trim().max(80).safeParse(q);
    if (!term.success) return fail('Search text is too long.');
    const db = createAdminClient();
    let query = db.from('products').select('id, name_en, slug, images, status').neq('status', 'archived');
    if (term.data) {
      const like = ilikeTerm(term.data);
      query = query.or(`name_en.ilike.${like},slug.ilike.${like}`);
    }
    const { data, error } = await query.order('updated_at', { ascending: false }).limit(20);
    if (error) return fail(dbMessage(error, 'Search'));
    return ok((data ?? []).map(toPickerProduct));
  });
}

/* ---- size charts ------------------------------------------------------------------ */

export async function saveSizeChart(input: unknown): Promise<ActionResult<{ id: string }>> {
  return staffAction('products', async (user) => {
    const parsed = parseEditorInput(sizeChartInputSchema, input);
    if (!parsed.ok) return parsed.error;
    const { id, columns, rows, ...data } = parsed.data;
    const db = createAdminClient();
    // drop completely empty rows so a stray blank line never reaches the public table
    const grid = { columns, rows: rows.filter((cells) => cells.some((value) => value !== '')) };
    if (grid.rows.length === 0) return fail(FIELD_ERROR, { rows: ['Add at least one size row'] });
    const row = { ...data, rows: grid as Json };

    let chartId = id ?? null;
    if (chartId) {
      const { error } = await db.from('size_charts').update(row).eq('id', chartId);
      if (error) return fail(dbMessage(error, 'Size chart'));
    } else {
      const { data: created, error } = await db.from('size_charts').insert(row).select('id').single();
      if (error || !created) return fail(dbMessage(error ?? { message: 'insert failed' }, 'Size chart'));
      chartId = created.id;
    }
    await audit(user, id ? 'size_chart.update' : 'size_chart.create', {
      entityType: 'size_chart',
      entityId: chartId,
      summary: `${id ? 'Updated' : 'Created'} size chart "${data.name}"`,
    });
    invalidate(CACHE_TAGS.products);
    return ok({ id: chartId }, 'Size chart saved');
  });
}

export async function deleteSizeChart(id: string): Promise<ActionResult<undefined>> {
  return staffAction('products', async (user) => {
    if (!idSchema.safeParse(id).success) return fail('Unknown size chart.');
    const db = createAdminClient();
    const { data: chart } = await db.from('size_charts').select('name').eq('id', id).maybeSingle();
    if (!chart) return fail('This size chart no longer exists.');
    // products.size_chart_id is ON DELETE SET NULL: products simply stop showing a chart
    const { error } = await db.from('size_charts').delete().eq('id', id);
    if (error) return fail(dbMessage(error, 'Delete'));
    await audit(user, 'size_chart.delete', {
      entityType: 'size_chart',
      entityId: id,
      summary: `Deleted size chart "${chart.name}"`,
    });
    invalidate(CACHE_TAGS.products);
    return ok(undefined, 'Size chart deleted');
  });
}
