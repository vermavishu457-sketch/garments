import 'server-only';

import { cookies } from 'next/headers';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import type { CartCounts } from './events';

export const CART_COOKIE = 'cart_token';

/** Number of pieces in the visitor's retail and bulk carts (signed-in user or guest cookie). */
export async function getCartCounts(userId: string | null): Promise<CartCounts> {
  const counts: CartCounts = { retail: 0, bulk: 0 };
  if (!isAdminClientConfigured()) return counts;
  const token = (await cookies()).get(CART_COOKIE)?.value;
  if (!userId && !token) return counts;

  const supabase = createAdminClient();
  let query = supabase.from('carts').select('kind, cart_items(qty)').is('converted_order_id', null);
  query = userId ? query.eq('user_id', userId) : query.eq('token', token!).is('user_id', null);
  const { data } = await query;
  for (const cart of data ?? []) {
    const qty = (cart.cart_items ?? []).reduce((sum, item) => sum + item.qty, 0);
    counts[cart.kind] += qty;
  }
  return counts;
}
