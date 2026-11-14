import 'server-only';

import type { Json } from '@/types/database';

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

/** The current visitor's cart (signed-in user or guest cookie), priced on the server. */
export async function getCartView(kind: CartKind): Promise<CartView> {
  return { id: null, kind, lines: [], couponCode: null, itemCount: 0, itemsValue: 0, totalWeightGrams: 0 };
}

/** Called by checkout once an order has been created from the cart. */
export async function markCartConverted(_cartId: string, _orderId: string): Promise<void> {}
