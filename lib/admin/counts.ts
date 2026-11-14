import 'server-only';

import { createAdminClient } from '@/lib/supabase/admin';

export type AdminCounts = Record<
  'enquiries' | 'quotes' | 'orders' | 'payments' | 'b2b' | 'reviews' | 'returns' | 'dispatch',
  number
>;

/** Sidebar badge counters: things that are waiting for a human. */
export async function getAdminCounts(): Promise<AdminCounts> {
  const supabase = createAdminClient();
  const head = { count: 'exact' as const, head: true };
  const [enquiries, quotes, orders, payments, b2b, reviews, returns, dispatch] = await Promise.all([
    supabase.from('enquiries').select('id', head).eq('status', 'new'),
    supabase.from('quotes').select('id', head).in('status', ['new', 'negotiating']),
    supabase.from('orders').select('id', head).eq('status', 'confirmed'),
    supabase.from('payments').select('id', head).eq('status', 'pending'),
    supabase.from('profiles').select('id', head).eq('b2b_status', 'pending'),
    supabase.from('product_reviews').select('id', head).eq('status', 'pending'),
    supabase.from('return_requests').select('id', head).eq('status', 'requested'),
    supabase.from('orders').select('id', head).eq('status', 'packed'),
  ]);
  return {
    enquiries: enquiries.count ?? 0,
    quotes: quotes.count ?? 0,
    orders: orders.count ?? 0,
    payments: payments.count ?? 0,
    b2b: b2b.count ?? 0,
    reviews: reviews.count ?? 0,
    returns: returns.count ?? 0,
    dispatch: dispatch.count ?? 0,
  };
}
