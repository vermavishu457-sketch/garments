import 'server-only';

import { randomUUID } from 'node:crypto';
import { getLocale } from 'next-intl/server';
import { z } from 'zod';
import { isStaffRole } from '@/lib/auth/permissions';
import { isApprovedB2B } from '@/lib/auth/session';
import { getCategoryRows, productHref, productImageSchema } from '@/lib/data/catalog';
import { getSiteSettings } from '@/lib/data/settings';
import { isLocale, pick, type Locale } from '@/lib/i18n/routing';
import { tierFor, type PriceTier } from '@/lib/pricing/tiers';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { round2 } from '@/lib/utils';
import type { Json } from '@/types/database';
import { findCart, resolveVisitor, type CartRow, type Visitor } from './server';

/** CONTRACT (implemented by the catalog/cart module; consumed by checkout). */
export type CartKind = 'retail' | 'bulk';

export type CartLine = {
  id: string;
  productId: string;
  variantId: string;
  sku: string;
  name: string;
  /** "Black / L" */
  variantLabel: string;
  image: string | null;
  href: string;
  qty: number;
  /** retail cart: GST-inclusive retail price · bulk cart: GST-exclusive tier price for the product's total qty */
  unitPrice: number;
  gstPercent: number;
  hsnCode: string | null;
  weightGrams: number;
  stockQty: number;
  madeToOrder: boolean;
  moq: number;
  customization: Json;
  bulkGroupId: string | null;
};

export type CartView = {
  id: string | null;
  kind: CartKind;
  lines: CartLine[];
  couponCode: string | null;
  /** total pieces */
  itemCount: number;
  /** Σ qty × unitPrice (in the cart's price terms) */
  itemsValue: number;
  totalWeightGrams: number;
};

function emptyCart(kind: CartKind, cart?: CartRow | null): CartView {
  return {
    id: cart?.id ?? null,
    kind,
    lines: [],
    couponCode: cart?.coupon_code ?? null,
    itemCount: 0,
    itemsValue: 0,
    totalWeightGrams: 0,
  };
}

async function requestLocale(): Promise<Locale> {
  try {
    const locale = await getLocale();
    return isLocale(locale) ? locale : 'en';
  } catch {
    return 'en';
  }
}

/**
 * A bulk line has no price the visitor may see (no tier for the quantity, or
 * wholesale prices are restricted for this visitor) → it must go through a quote.
 */
export function lineNeedsQuote(kind: CartKind, line: Pick<CartLine, 'unitPrice'>): boolean {
  return kind === 'bulk' && line.unitPrice <= 0;
}

/** Price a cart row for a resolved visitor. Prices always come from the database, never the client. */
export async function buildCartView(cart: CartRow, visitor: Visitor): Promise<CartView> {
  const kind: CartKind = cart.kind;
  const supabase = createAdminClient();
  const { data: items } = await supabase
    .from('cart_items')
    .select('*')
    .eq('cart_id', cart.id)
    .order('created_at');
  if (!items || items.length === 0) return emptyCart(kind, cart);

  const variantIds = items.map((i) => i.variant_id);
  const productIds = [...new Set(items.map((i) => i.product_id))];
  const [variantsRes, productsRes, tiersRes, categories, settings, locale] = await Promise.all([
    supabase
      .from('product_variants')
      .select('id, product_id, sku, color, size, retail_price, stock_qty, weight_grams, is_active')
      .in('id', variantIds),
    supabase
      .from('products')
      .select(
        'id, slug, name_en, name_hi, category_id, images, gst_percent, hsn_code, moq, made_to_order, status, retail_enabled, b2b_enabled, b2b_price_visibility',
      )
      .in('id', productIds),
    kind === 'bulk'
      ? supabase
          .from('price_tiers')
          .select('product_id, min_qty, max_qty, price_per_piece')
          .in('product_id', productIds)
      : null,
    getCategoryRows(),
    getSiteSettings(),
    requestLocale(),
  ]);
  const variants = new Map((variantsRes.data ?? []).map((v) => [v.id, v]));
  const products = new Map((productsRes.data ?? []).map((p) => [p.id, p]));
  const tiers = new Map<string, PriceTier[]>();
  for (const tier of tiersRes?.data ?? []) {
    tiers.set(tier.product_id, [...(tiers.get(tier.product_id) ?? []), tier]);
  }

  // Lines whose product was unpublished / channel switched off / variant retired are dropped.
  const stale: string[] = [];
  const live = items.filter((item) => {
    const product = products.get(item.product_id);
    const variant = variants.get(item.variant_id);
    const sellable =
      product?.status === 'published' &&
      variant?.is_active === true &&
      (kind === 'retail' ? product.retail_enabled : product.b2b_enabled);
    if (!sellable) stale.push(item.id);
    return sellable;
  });
  if (stale.length > 0) await supabase.from('cart_items').delete().in('id', stale);

  // Tier pricing applies to the product's TOTAL quantity across sizes and colours.
  const productQty = new Map<string, number>();
  for (const item of live) productQty.set(item.product_id, (productQty.get(item.product_id) ?? 0) + item.qty);

  // Wholesale prices are only emitted to visitors allowed to see them (admin setting / per-product override).
  const trusted = isApprovedB2B(visitor.user) || isStaffRole(visitor.user?.profile.role);
  const firstSeen = new Map(productIds.map((id, i) => [id, i]));

  const lines: CartLine[] = live
    .map((item): CartLine => {
      const product = products.get(item.product_id)!;
      const variant = variants.get(item.variant_id)!;
      const images = z.array(productImageSchema).safeParse(product.images);
      const category = categories.find((c) => c.id === product.category_id);
      let unitPrice = Number(variant.retail_price);
      if (kind === 'bulk') {
        const visibility = product.b2b_price_visibility ?? settings.catalog.b2b_price_visibility;
        const tier =
          trusted || visibility === 'public'
            ? tierFor(tiers.get(product.id) ?? [], productQty.get(product.id) ?? 0)
            : null;
        unitPrice = tier ? Number(tier.price_per_piece) : 0;
      }
      return {
        id: item.id,
        productId: product.id,
        variantId: variant.id,
        sku: variant.sku,
        name: pick(locale, product.name_en, product.name_hi),
        variantLabel: `${variant.color} / ${variant.size}`,
        image: images.success ? (images.data[0]?.url ?? null) : null,
        href: productHref(category?.slug, product.slug),
        qty: item.qty,
        unitPrice,
        gstPercent: Number(product.gst_percent),
        hsnCode: product.hsn_code,
        weightGrams: variant.weight_grams,
        stockQty: variant.stock_qty,
        madeToOrder: product.made_to_order,
        moq: product.moq,
        customization: item.customization,
        bulkGroupId: item.bulk_group_id,
      };
    })
    // keep every product's matrix lines together, in the order products were added
    .sort((a, b) => (firstSeen.get(a.productId) ?? 0) - (firstSeen.get(b.productId) ?? 0));

  return {
    id: cart.id,
    kind,
    lines,
    couponCode: cart.coupon_code,
    itemCount: lines.reduce((sum, l) => sum + l.qty, 0),
    itemsValue: round2(lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0)),
    totalWeightGrams: lines.reduce((sum, l) => sum + l.qty * l.weightGrams, 0),
  };
}

/** The current visitor's cart (signed-in user or guest cookie), priced on the server. */
export async function getCartView(kind: CartKind): Promise<CartView> {
  if (!isAdminClientConfigured()) return emptyCart(kind);
  const visitor = await resolveVisitor();
  const cart = await findCart(visitor, kind);
  return cart ? buildCartView(cart, visitor) : emptyCart(kind);
}

/** Called by checkout once an order has been created from the cart. */
export async function markCartConverted(cartId: string, orderId: string): Promise<void> {
  if (!isAdminClientConfigured()) return;
  // The token is rotated so a guest's cookie can open a fresh cart for the next order.
  await createAdminClient()
    .from('carts')
    .update({ converted_order_id: orderId, token: randomUUID() })
    .eq('id', cartId)
    .is('converted_order_id', null);
}
