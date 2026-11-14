'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { audit } from '@/lib/audit';
import { CACHE_TAGS, invalidate } from '@/lib/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';
import type { TablesInsert } from '@/types/database';
import { builtInMenu, type SeedItem } from './nav-defaults';
import { hrefSchema, idList, optionalId, optionalText, persistOrder } from './shared';

const menuSchema = z.enum(['header', 'footer', 'mobile', 'legal']);

const itemSchema = z.object({
  id: optionalId,
  menu: menuSchema,
  parent_id: optionalId,
  label_en: z.string().trim().min(1, 'Enter the English label').max(60),
  label_hi: optionalText(60),
  href: hrefSchema,
  description_en: optionalText(160),
  description_hi: optionalText(160),
  is_active: z.boolean().default(false),
});

export async function saveNavItem(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return staffAction('content', async (user) => {
    const input = parseInput(itemSchema, formData);
    if (!input.ok) return input.error;
    const { id, parent_id, ...item } = input.data;
    const supabase = createAdminClient();

    // Menus nest ONE level: a parent must be a top-level item of the same menu,
    // and an item that already has children cannot itself become a child.
    if (parent_id) {
      if (parent_id === id) return fail('An item cannot be its own parent.');
      const { data: parent } = await supabase
        .from('navigation')
        .select('id, menu, parent_id')
        .eq('id', parent_id)
        .maybeSingle();
      if (!parent || parent.menu !== item.menu || parent.parent_id) {
        return fail('Choose a top-level item of this menu as the parent.', { parent_id: ['Invalid parent'] });
      }
      if (id) {
        const { count } = await supabase
          .from('navigation')
          .select('id', { count: 'exact', head: true })
          .eq('parent_id', id);
        if ((count ?? 0) > 0) {
          return fail('This item has sub-items, so it cannot be moved under another item.', {
            parent_id: ['Move or delete its sub-items first'],
          });
        }
      }
    }

    let result;
    if (id) {
      result = await supabase
        .from('navigation')
        .update({ ...item, parent_id: parent_id ?? null })
        .eq('id', id)
        .select('id')
        .maybeSingle();
    } else {
      let last = supabase.from('navigation').select('sort_order').eq('menu', item.menu);
      last = parent_id ? last.eq('parent_id', parent_id) : last.is('parent_id', null);
      const { data: tail } = await last.order('sort_order', { ascending: false }).limit(1).maybeSingle();
      result = await supabase
        .from('navigation')
        .insert({ ...item, parent_id: parent_id ?? null, sort_order: (tail?.sort_order ?? -1) + 1 })
        .select('id')
        .maybeSingle();
    }
    if (result.error || !result.data) return fail('Could not save the menu item.');

    await audit(user, id ? 'navigation.update' : 'navigation.create', {
      entityType: 'navigation',
      entityId: result.data.id,
      summary: `${item.menu} menu: ${item.label_en} → ${item.href}`,
    });
    invalidate(CACHE_TAGS.navigation);
    return ok({ id: result.data.id }, 'Menu item saved');
  });
}

/** Deleting a parent also deletes its sub-items (FK cascade). */
export async function deleteNavItem(id: string): Promise<ActionResult> {
  return staffAction('content', async (user) => {
    if (!z.string().uuid().safeParse(id).success) return fail('Invalid menu item.');
    const supabase = createAdminClient();
    const { data: row } = await supabase
      .from('navigation')
      .select('menu, label_en')
      .eq('id', id)
      .maybeSingle();
    const { error } = await supabase.from('navigation').delete().eq('id', id);
    if (error) return fail('Could not delete the menu item.');
    await audit(user, 'navigation.delete', {
      entityType: 'navigation',
      entityId: id,
      summary: `${row?.menu ?? ''} menu: deleted ${row?.label_en ?? id}`,
    });
    invalidate(CACHE_TAGS.navigation);
    return ok(undefined, 'Menu item deleted');
  });
}

export async function setNavItemActive(id: string, active: boolean): Promise<ActionResult> {
  return staffAction('content', async (user) => {
    if (!z.string().uuid().safeParse(id).success) return fail('Invalid menu item.');
    const { error } = await createAdminClient().from('navigation').update({ is_active: active }).eq('id', id);
    if (error) return fail('Could not update the menu item.');
    await audit(user, 'navigation.update', {
      entityType: 'navigation',
      entityId: id,
      summary: active ? 'Shown in the menu' : 'Hidden from the menu',
    });
    invalidate(CACHE_TAGS.navigation);
    return ok(undefined, active ? 'Item is visible' : 'Item hidden');
  });
}

/** Persist the order of sibling items (same menu, same parent). */
export async function reorderNavItems(ids: string[]): Promise<ActionResult> {
  return staffAction('content', async (user) => {
    const parsed = idList.safeParse(ids);
    if (!parsed.success) return fail('Invalid order.');
    const supabase = createAdminClient();
    const saved = await persistOrder(parsed.data, (id, index) =>
      supabase.from('navigation').update({ sort_order: index }).eq('id', id),
    );
    if (!saved) return fail('Could not save the new order.');
    await audit(user, 'navigation.reorder', { entityType: 'navigation', summary: 'Reordered menu items' });
    invalidate(CACHE_TAGS.navigation);
    return ok(undefined, 'Order saved');
  });
}

/* ---- defaults -------------------------------------------------------------------- */

/**
 * Copy the built-in menu into the `navigation` table so it becomes editable.
 * Only allowed while the menu has no rows (otherwise items would be duplicated).
 */
export async function seedDefaultMenu(menu: string): Promise<ActionResult> {
  return staffAction('content', async (user) => {
    const parsed = menuSchema.safeParse(menu);
    if (!parsed.success) return fail('Unknown menu.');
    const supabase = createAdminClient();
    const { count } = await supabase
      .from('navigation')
      .select('id', { count: 'exact', head: true })
      .eq('menu', parsed.data);
    if ((count ?? 0) > 0)
      return fail('This menu already has items. Reset it first to start again from the default.');

    const items = await builtInMenu(parsed.data);
    const toRow = (item: SeedItem, index: number, parentId: string | null): TablesInsert<'navigation'> => ({
      menu: parsed.data,
      parent_id: parentId,
      label_en: item.label_en,
      label_hi: item.label_hi,
      href: item.href,
      description_en: item.description_en,
      description_hi: item.description_hi,
      sort_order: index,
      is_active: true,
    });

    const { data: parents, error } = await supabase
      .from('navigation')
      .insert(items.map((item, index) => toRow(item, index, null)))
      .select('id, sort_order');
    if (error || !parents) return fail('Could not copy the default menu.');

    const children = items.flatMap((item, index) => {
      const parentId = parents.find((row) => row.sort_order === index)?.id;
      return parentId ? item.children.map((child, childIndex) => toRow(child, childIndex, parentId)) : [];
    });
    if (children.length > 0) {
      const { error: childError } = await supabase.from('navigation').insert(children);
      if (childError) {
        await supabase.from('navigation').delete().eq('menu', parsed.data); // all or nothing
        return fail('Could not copy the default menu.');
      }
    }

    await audit(user, 'navigation.seed', {
      entityType: 'navigation',
      summary: `Copied the default ${parsed.data} menu (${items.length + children.length} items)`,
    });
    invalidate(CACHE_TAGS.navigation);
    return ok(undefined, 'Default menu copied. You can edit it now.');
  });
}

/** Delete every row of a menu: the site falls back to the built-in default again. */
export async function resetMenu(menu: string): Promise<ActionResult> {
  return staffAction('content', async (user) => {
    const parsed = menuSchema.safeParse(menu);
    if (!parsed.success) return fail('Unknown menu.');
    const { error } = await createAdminClient().from('navigation').delete().eq('menu', parsed.data);
    if (error) return fail('Could not reset the menu.');
    await audit(user, 'navigation.reset', {
      entityType: 'navigation',
      summary: `Reset the ${parsed.data} menu to the built-in default`,
    });
    invalidate(CACHE_TAGS.navigation);
    return ok(undefined, 'Menu reset to the default');
  });
}
