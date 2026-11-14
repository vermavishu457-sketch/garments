'use server';

import { randomUUID } from 'node:crypto';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { publicAction } from '@/lib/actions';
import { getSiteSettings } from '@/lib/data/settings';
import { LIMITS, rateLimit } from '@/lib/security/rate-limit';
import { storeFile, validateUpload } from '@/lib/storage/uploads';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';
import {
  cartCustomizationSchema,
  EMPTY_CUSTOMIZATION,
  hasPaidCustomization,
  parseCustomization,
  type CartCustomization,
  type CartFile,
} from './customization';
import type { CartCounts } from './events';
import {
  cartToken,
  countCarts,
  ensureCart,
  findCart,
  MAX_LINE_QTY,
  resolveVisitor,
  type CartRow,
  type Visitor,
} from './server';
import { buildCartView } from './service';
import { evaluateCartCoupon } from './summary';

/* =============================================================================
   Cart mutations. Every action:
     1. resolves the visitor on the server (verified user, or httpOnly guest cookie),
     2. validates the input with Zod and re-reads products / variants / stock / MOQ
        from the database (the client never supplies a price or a cart id),
     3. writes with the service role, and
     4. returns the new CartCounts so the caller can `emitCartUpdated(counts)`.
   In demo mode `publicAction` returns the friendly "connect Supabase" failure.
   ============================================================================= */

type Translate = (key: string, values?: Record<string, string | number>) => string;
type Ctx = { t: Translate; visitor: Visitor; supabase: ReturnType<typeof createAdminClient> };

const CART_LIMIT = { max: 120, windowSeconds: 5 * 60 };
const MAX_RETAIL_QTY = 999;

async function cartAction<T>(handler: (ctx: Ctx) => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  return publicAction(async () => {
    const translate = await getTranslations('cart');
    const t: Translate = (key, values) => translate(key, values);
    if (!(await rateLimit('cart', CART_LIMIT)).ok) return fail(t('errors.rateLimited'));
    return handler({ t, visitor: await resolveVisitor(), supabase: createAdminClient() });
  });
}

/** A cart row belongs to the visitor only if it matches their user id or their cookie token. */
function ownsCart(visitor: Visitor, cart: CartRow): boolean {
  if (cart.converted_order_id) return false;
  if (visitor.user) return cart.user_id === visitor.user.id;
  return Boolean(
    visitor.token && cart.user_id === null && cart.token === cartToken(visitor.token, cart.kind),
  );
}

async function loadOwnedLine(ctx: Ctx, lineId: string) {
  const { data: line } = await ctx.supabase.from('cart_items').select('*').eq('id', lineId).maybeSingle();
  if (!line) return null;
  const { data: cart } = await ctx.supabase.from('carts').select('*').eq('id', line.cart_id).maybeSingle();
  if (!cart || !ownsCart(ctx.visitor, cart)) return null;
  return { line, cart };
}

/* ---- retail --------------------------------------------------------------- */

const addSchema = z.object({
  variantId: z.string().uuid(),
  qty: z.coerce.number().int().min(1).max(MAX_RETAIL_QTY),
});

export async function addToCartAction(input: {
  variantId: string;
  qty: number;
}): Promise<ActionResult<CartCounts>> {
  return cartAction(async ({ t, visitor, supabase }) => {
    const parsed = addSchema.safeParse(input);
    if (!parsed.success) return fail(t('errors.invalid'));
    const { variantId, qty } = parsed.data;

    const { data: variant } = await supabase
      .from('product_variants')
      .select('id, product_id, stock_qty, is_active')
      .eq('id', variantId)
      .maybeSingle();
    if (!variant?.is_active) return fail(t('errors.unavailable'));
    const { data: product } = await supabase
      .from('products')
      .select('id, status, retail_enabled, made_to_order')
      .eq('id', variant.product_id)
      .maybeSingle();
    if (!product || product.status !== 'published' || !product.retail_enabled) {
      return fail(t('errors.unavailable'));
    }

    const cart = await ensureCart(visitor, 'retail');
    const { data: line } = await supabase
      .from('cart_items')
      .select('id, qty')
      .eq('cart_id', cart.id)
      .eq('variant_id', variant.id)
      .maybeSingle();
    const total = (line?.qty ?? 0) + qty;
    if (total > MAX_RETAIL_QTY) return fail(t('errors.invalid'));
    // Ready stock can never be oversold; made-to-order styles are produced after the order.
    if (!product.made_to_order && total > variant.stock_qty) {
      return fail(
        variant.stock_qty === 0
          ? t('errors.outOfStock')
          : t('errors.stockLimit', { count: variant.stock_qty }),
      );
    }

    const { error } = line
      ? await supabase.from('cart_items').update({ qty: total }).eq('id', line.id)
      : await supabase
          .from('cart_items')
          .insert({ cart_id: cart.id, product_id: product.id, variant_id: variant.id, qty });
    if (error) return fail(t('errors.generic'));
    return ok(await countCarts(visitor), t('added'));
  });
}

/* ---- bulk (size-colour matrix) -------------------------------------------- */

const matrixSchema = z.object({
  productId: z.string().uuid(),
  lines: z
    .array(z.object({ variantId: z.string().uuid(), qty: z.coerce.number().int().min(1).max(MAX_LINE_QTY) }))
    .min(1)
    .max(400),
  customization: cartCustomizationSchema.optional(),
});

export async function addBulkMatrixAction(input: {
  productId: string;
  lines: Array<{ variantId: string; qty: number }>;
  customization?: CartCustomization;
}): Promise<ActionResult<CartCounts>> {
  return cartAction(async ({ t, visitor, supabase }) => {
    const parsed = matrixSchema.safeParse(input);
    if (!parsed.success) return fail(t('errors.invalid'));
    const { productId } = parsed.data;

    // one entry per variant, even if the client sent duplicates
    const wanted = new Map<string, number>();
    for (const line of parsed.data.lines) {
      wanted.set(line.variantId, (wanted.get(line.variantId) ?? 0) + line.qty);
    }

    const [{ data: product }, { data: variants }, settings] = await Promise.all([
      supabase
        .from('products')
        .select('id, status, b2b_enabled, moq, customization_available')
        .eq('id', productId)
        .maybeSingle(),
      supabase
        .from('product_variants')
        .select('id')
        .eq('product_id', productId)
        .eq('is_active', true)
        .in('id', [...wanted.keys()]),
      getSiteSettings(),
    ]);
    if (!product || product.status !== 'published' || !product.b2b_enabled) {
      return fail(t('errors.unavailable'));
    }
    if ((variants ?? []).length !== wanted.size) return fail(t('errors.unavailable'));

    const cart = await ensureCart(visitor, 'bulk');
    const { data: existing } = await supabase
      .from('cart_items')
      .select('id, variant_id, qty, bulk_group_id, customization')
      .eq('cart_id', cart.id)
      .eq('product_id', productId);
    const current = existing ?? [];

    // MOQ applies to the product's total across the whole matrix (already in cart + this request).
    const added = [...wanted.values()].reduce((sum, qty) => sum + qty, 0);
    const total = current.reduce((sum, line) => sum + line.qty, 0) + added;
    if (total < product.moq) return fail(t('errors.moq', { count: product.moq }));

    let customization = current[0] ? parseCustomization(current[0].customization) : EMPTY_CUSTOMIZATION;
    if (!product.customization_available) customization = EMPTY_CUSTOMIZATION;
    else if (parsed.data.customization) {
      customization = {
        ...parsed.data.customization,
        // only files this visitor uploaded into this cart's private folder are accepted
        files: parsed.data.customization.files.filter((f) => f.path.startsWith(`cart/${cart.id}/`)),
      };
    }
    if (hasPaidCustomization(customization) && total < settings.customization.min_qty) {
      return fail(t('errors.customMin', { count: settings.customization.min_qty }));
    }

    const groupId = current[0]?.bulk_group_id ?? randomUUID();
    const rows = [...wanted].map(([variantId, qty]) => ({
      cart_id: cart.id,
      product_id: productId,
      variant_id: variantId,
      qty: Math.min((current.find((line) => line.variant_id === variantId)?.qty ?? 0) + qty, MAX_LINE_QTY),
      bulk_group_id: groupId,
      customization,
    }));
    const { error } = await supabase.from('cart_items').upsert(rows, { onConflict: 'cart_id,variant_id' });
    if (error) return fail(t('errors.generic'));
    // every line of the product shares one group id + customization
    await supabase
      .from('cart_items')
      .update({ bulk_group_id: groupId, customization })
      .eq('cart_id', cart.id)
      .eq('product_id', productId);

    return ok(await countCarts(visitor), t('addedBulk', { count: added }));
  });
}

/** Upload a logo / design / tech pack for a bulk matrix. Stored privately under `cart/<cartId>/`. */
export async function uploadCartFileAction(formData: FormData): Promise<ActionResult<CartFile>> {
  return cartAction(async ({ t, visitor }) => {
    if (!(await rateLimit('upload', LIMITS.upload)).ok) return fail(t('errors.rateLimited'));
    const file = formData.get('file');
    if (!(file instanceof File)) return fail(t('errors.uploadRejected'));
    const checked = await validateUpload(file, 'quote-files');
    if (!checked.ok) return fail(t('errors.uploadRejected'));
    const cart = await ensureCart(visitor, 'bulk');
    const { path } = await storeFile('quote-files', `cart/${cart.id}`, checked.file);
    return ok({
      path,
      name: checked.file.originalName || `file.${checked.file.ext}`,
      size: checked.file.size,
      mime: checked.file.mime,
    });
  });
}

/* ---- quantity / remove ----------------------------------------------------- */

const qtySchema = z.object({
  lineId: z.string().uuid(),
  qty: z.coerce.number().int().min(0).max(MAX_LINE_QTY),
});
const removeSchema = z.object({ lineId: z.string().uuid(), wholeProduct: z.boolean().optional() });

async function removeLine(
  ctx: Ctx,
  lineId: string,
  wholeProduct: boolean,
): Promise<ActionResult<CartCounts>> {
  const { t, supabase, visitor } = ctx;
  const owned = await loadOwnedLine(ctx, lineId);
  if (!owned) return fail(t('errors.notFound'));
  const { line, cart } = owned;

  if (cart.kind === 'bulk' && !wholeProduct) {
    const [{ data: product }, { data: siblings }] = await Promise.all([
      supabase.from('products').select('moq').eq('id', line.product_id).maybeSingle(),
      supabase.from('cart_items').select('id, qty').eq('cart_id', cart.id).eq('product_id', line.product_id),
    ]);
    const remaining = (siblings ?? []).filter((s) => s.id !== line.id).reduce((sum, s) => sum + s.qty, 0);
    // Removing one size must not leave the product below its MOQ; remove the whole product instead.
    if (product && remaining > 0 && remaining < product.moq) {
      return fail(t('errors.moqRemove', { count: product.moq }));
    }
  }

  const query = supabase.from('cart_items').delete().eq('cart_id', cart.id);
  const { error } = wholeProduct
    ? await query.eq('product_id', line.product_id)
    : await query.eq('id', line.id);
  if (error) return fail(t('errors.generic'));
  return ok(await countCarts(visitor), t('removed'));
}

export async function updateQtyAction(input: {
  lineId: string;
  qty: number;
}): Promise<ActionResult<CartCounts>> {
  return cartAction(async (ctx) => {
    const { t, supabase, visitor } = ctx;
    const parsed = qtySchema.safeParse(input);
    if (!parsed.success) return fail(t('errors.invalid'));
    const { lineId, qty } = parsed.data;
    if (qty === 0) return removeLine(ctx, lineId, false);

    const owned = await loadOwnedLine(ctx, lineId);
    if (!owned) return fail(t('errors.notFound'));
    const { line, cart } = owned;
    const [{ data: product }, { data: variant }] = await Promise.all([
      supabase.from('products').select('moq, made_to_order').eq('id', line.product_id).maybeSingle(),
      supabase.from('product_variants').select('stock_qty').eq('id', line.variant_id).maybeSingle(),
    ]);
    if (!product || !variant) return fail(t('errors.unavailable'));

    if (cart.kind === 'retail') {
      if (qty > MAX_RETAIL_QTY) return fail(t('errors.invalid'));
      if (!product.made_to_order && qty > variant.stock_qty) {
        return fail(
          variant.stock_qty === 0
            ? t('errors.outOfStock')
            : t('errors.stockLimit', { count: variant.stock_qty }),
        );
      }
    } else {
      const { data: siblings } = await supabase
        .from('cart_items')
        .select('id, qty')
        .eq('cart_id', cart.id)
        .eq('product_id', line.product_id);
      const total = (siblings ?? []).filter((s) => s.id !== line.id).reduce((sum, s) => sum + s.qty, 0) + qty;
      if (total < product.moq) return fail(t('errors.moq', { count: product.moq }));
    }

    const { error } = await supabase.from('cart_items').update({ qty }).eq('id', line.id);
    if (error) return fail(t('errors.generic'));
    return ok(await countCarts(visitor));
  });
}

/** Remove one line, or (`wholeProduct`) every size / colour of that product from the cart. */
export async function removeLineAction(input: {
  lineId: string;
  wholeProduct?: boolean;
}): Promise<ActionResult<CartCounts>> {
  return cartAction(async (ctx) => {
    const parsed = removeSchema.safeParse(input);
    if (!parsed.success) return fail(ctx.t('errors.invalid'));
    return removeLine(ctx, parsed.data.lineId, parsed.data.wholeProduct ?? false);
  });
}

/* ---- coupons ---------------------------------------------------------------- */

const kindSchema = z.enum(['retail', 'bulk']);
const couponSchema = z.object({
  kind: kindSchema,
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{3,30}$/),
});

/**
 * Attach a coupon to the cart. Validated with what is known now (cart value,
 * channel, the signed-in buyer's history); checkout validates again before the
 * order is created, so a coupon saved here is never a promise.
 */
export async function applyCouponAction(input: {
  kind: 'retail' | 'bulk';
  code: string;
}): Promise<ActionResult<CartCounts>> {
  return cartAction(async ({ t, visitor, supabase }) => {
    if (!(await rateLimit('coupon', LIMITS.coupon)).ok) return fail(t('errors.rateLimited'));
    const parsed = couponSchema.safeParse(input);
    if (!parsed.success) return fail(t('coupon.errors.not_found'));
    const cart = await findCart(visitor, parsed.data.kind);
    const view = cart ? await buildCartView(cart, visitor) : null;
    if (!cart || !view || view.lines.length === 0) return fail(t('errors.emptyCart'));

    const check = await evaluateCartCoupon(parsed.data.code, view, visitor.user?.id ?? null);
    if (!check.ok) return fail(t(`coupon.errors.${check.reason}`));
    const { error } = await supabase.from('carts').update({ coupon_code: check.code }).eq('id', cart.id);
    if (error) return fail(t('errors.generic'));
    return ok(await countCarts(visitor), t('coupon.applied', { code: check.code }));
  });
}

export async function removeCouponAction(input: {
  kind: 'retail' | 'bulk';
}): Promise<ActionResult<CartCounts>> {
  return cartAction(async ({ t, visitor, supabase }) => {
    const kind = kindSchema.safeParse(input?.kind);
    if (!kind.success) return fail(t('errors.invalid'));
    const cart = await findCart(visitor, kind.data);
    if (cart) await supabase.from('carts').update({ coupon_code: null }).eq('id', cart.id);
    return ok(await countCarts(visitor), t('coupon.removed'));
  });
}
