/**
 * Tiny client-side event bus so the header badge updates when the cart changes,
 * without a global store. Server actions return the new counts; callers emit them.
 */
export type CartCounts = { retail: number; bulk: number };
export const CART_EVENT = 'cart:updated';

export function emitCartUpdated(counts: CartCounts): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<CartCounts>(CART_EVENT, { detail: counts }));
}
