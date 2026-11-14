import 'server-only';

import { isStaffRole } from '@/lib/auth/permissions';
import type { SessionUser } from '@/lib/auth/session';
import type { Order } from '@/lib/orders/service';
import { signToken, verifyToken } from '@/lib/security/tokens';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';

/**
 * Who may open an order's pay / confirmation pages:
 *   · the signed-in owner (orders.user_id) or staff, or
 *   · anyone holding the signed link `?t=<token>` we give a guest right after checkout
 *     and in order e-mails / WhatsApp messages (HMAC, expires).
 */
const ORDER_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 90;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function orderAccessToken(orderId: string): string {
  return signToken({ order: orderId }, ORDER_TOKEN_TTL_SECONDS);
}

function tokenMatches(orderId: string, token: string | null | undefined): boolean {
  return verifyToken<{ order: string }>(token)?.order === orderId;
}

function userMayOpen(order: Pick<Order, 'user_id'>, user: SessionUser | null): boolean {
  if (!user) return false;
  return order.user_id === user.id || isStaffRole(user.profile.role);
}

export async function verifyOrderAccess(
  orderId: string,
  token: string | null | undefined,
  user: SessionUser | null,
): Promise<boolean> {
  if (!UUID_RE.test(orderId)) return false;
  if (tokenMatches(orderId, token)) return true;
  if (!user || !isAdminClientConfigured()) return false;
  if (isStaffRole(user.profile.role)) return true;
  const { data } = await createAdminClient().from('orders').select('user_id').eq('id', orderId).maybeSingle();
  return Boolean(data && data.user_id === user.id);
}

/** Load an order by id or order number, but only for someone allowed to see it (otherwise null). */
export async function getAccessibleOrder(
  ref: { id: string } | { orderNumber: string },
  token: string | null | undefined,
  user: SessionUser | null,
): Promise<Order | null> {
  if (!isAdminClientConfigured()) return null;
  const query = createAdminClient().from('orders').select('*');
  let order: Order | null = null;
  if ('id' in ref) {
    if (!UUID_RE.test(ref.id)) return null;
    order = (await query.eq('id', ref.id).maybeSingle()).data;
  } else {
    const number = ref.orderNumber.trim().toUpperCase();
    if (!/^[A-Z0-9-]{5,30}$/.test(number)) return null;
    order = (await query.eq('order_number', number).maybeSingle()).data;
  }
  if (!order) return null;
  return tokenMatches(order.id, token) || userMayOpen(order, user) ? order : null;
}

/**
 * Locale-less paths for an order. Guests (and e-mail links) get the signed token;
 * signed-in owners do not need it.
 */
export function orderPaths(
  order: Pick<Order, 'id' | 'order_number' | 'user_id'>,
  options: { withToken?: boolean } = {},
): { pay: string; confirmation: string; token: string | null } {
  const withToken = options.withToken ?? order.user_id === null;
  const token = withToken ? orderAccessToken(order.id) : null;
  const query = token ? `?t=${encodeURIComponent(token)}` : '';
  return {
    pay: `/checkout/pay/${order.id}${query}`,
    confirmation: `/order/${encodeURIComponent(order.order_number)}${query}`,
    token,
  };
}
