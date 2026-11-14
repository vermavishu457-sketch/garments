import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { getSessionUser, type SessionUser } from '@/lib/auth/session';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import type { Enums, Tables } from '@/types/database';
import type { CartCounts } from './events';

/* =============================================================================
   Cart identity.
   · Signed-in visitor → carts.user_id (one open cart per kind, unique index).
   · Guest             → httpOnly cookie CART_COOKIE. Its value IS the token of the
     guest's retail cart; the bulk cart's token is derived from it (carts.token is
     unique per row, and one cookie must address both carts).
   · The first authenticated request that still carries the cookie merges the
     guest carts into the user's carts.
   All cart rows are read / written with the service role AFTER the visitor has
   been resolved here; the browser never sends a cart id we trust.
   ============================================================================= */

export const CART_COOKIE = 'cart_token';
export const MAX_LINE_QTY = 100_000;

const COOKIE_MAX_AGE = 60 * 60 * 24 * 90;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Kind = Enums<'cart_kind'>;
export type CartRow = Tables<'carts'>;
export type Visitor = { user: SessionUser | null; token: string | null };

/** carts.token for a guest cookie value: retail = the cookie itself, bulk = a UUID derived from it. */
export function cartToken(cookieToken: string, kind: Kind): string {
  if (kind === 'retail') return cookieToken;
  const h = createHash('sha256').update(`${cookieToken}:bulk`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function readCookieToken(): Promise<string | null> {
  const raw = (await cookies()).get(CART_COOKIE)?.value;
  return raw && UUID_RE.test(raw) ? raw : null;
}

async function setCookieToken(token: string): Promise<void> {
  (await cookies()).set(CART_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: COOKIE_MAX_AGE,
  });
}

async function clearCookieToken(): Promise<void> {
  try {
    (await cookies()).delete(CART_COOKIE);
  } catch {
    // Server Components cannot write cookies. Harmless: the guest carts no longer exist.
  }
}

/** Move the guest carts behind `token` into the user's carts (quantities add up). */
async function mergeGuestCarts(userId: string, token: string): Promise<void> {
  const supabase = createAdminClient();
  const { data: guestCarts } = await supabase
    .from('carts')
    .select('id, kind, coupon_code')
    .in('token', [cartToken(token, 'retail'), cartToken(token, 'bulk')])
    .is('user_id', null)
    .is('converted_order_id', null);

  for (const guest of guestCarts ?? []) {
    const { data: own } = await supabase
      .from('carts')
      .select('id, coupon_code')
      .eq('user_id', userId)
      .eq('kind', guest.kind)
      .is('converted_order_id', null)
      .maybeSingle();

    if (!own) {
      // Adopt the guest cart. A fresh token means the old cookie can never address it again.
      await supabase.from('carts').update({ user_id: userId, token: randomUUID() }).eq('id', guest.id);
      continue;
    }

    const [{ data: guestItems }, { data: ownItems }] = await Promise.all([
      supabase.from('cart_items').select('*').eq('cart_id', guest.id),
      supabase.from('cart_items').select('*').eq('cart_id', own.id),
    ]);
    for (const item of guestItems ?? []) {
      const same = ownItems?.find((o) => o.variant_id === item.variant_id);
      if (same) {
        await supabase
          .from('cart_items')
          .update({ qty: Math.min(same.qty + item.qty, MAX_LINE_QTY) })
          .eq('id', same.id);
        continue;
      }
      // Keep one matrix group (and one customization) per product in the bulk cart.
      const sibling = ownItems?.find((o) => o.product_id === item.product_id);
      await supabase
        .from('cart_items')
        .update({
          cart_id: own.id,
          ...(sibling ? { bulk_group_id: sibling.bulk_group_id, customization: sibling.customization } : {}),
        })
        .eq('id', item.id);
    }
    if (!own.coupon_code && guest.coupon_code) {
      await supabase.from('carts').update({ coupon_code: guest.coupon_code }).eq('id', own.id);
    }
    await supabase.from('carts').delete().eq('id', guest.id);
  }
}

/**
 * Who is asking: the verified signed-in user, or a guest cookie token.
 * Also performs the one-time guest → user cart merge.
 */
export async function resolveVisitor(): Promise<Visitor> {
  const [user, token] = await Promise.all([getSessionUser().catch(() => null), readCookieToken()]);
  if (user && token && isAdminClientConfigured()) {
    await mergeGuestCarts(user.id, token);
    await clearCookieToken();
    return { user, token: null };
  }
  return { user, token: user ? null : token };
}

/** The visitor's open cart of this kind, or null when they have none yet. */
export async function findCart(visitor: Visitor, kind: Kind): Promise<CartRow | null> {
  if (!visitor.user && !visitor.token) return null;
  const query = createAdminClient().from('carts').select('*').eq('kind', kind).is('converted_order_id', null);
  const { data } = visitor.user
    ? await query.eq('user_id', visitor.user.id).maybeSingle()
    : await query.eq('token', cartToken(visitor.token!, kind)).is('user_id', null).maybeSingle();
  return data ?? null;
}

/** Find or create the visitor's cart. Sets the guest cookie when needed (server actions only). */
export async function ensureCart(visitor: Visitor, kind: Kind): Promise<CartRow> {
  const existing = await findCart(visitor, kind);
  if (existing) return existing;
  const supabase = createAdminClient();

  if (visitor.user) {
    const { data } = await supabase
      .from('carts')
      .insert({ user_id: visitor.user.id, kind })
      .select('*')
      .maybeSingle();
    // A parallel request may have created it first (unique index on user_id + kind).
    const cart = data ?? (await findCart(visitor, kind));
    if (!cart) throw new Error('Could not create the cart.');
    return cart;
  }

  // Guest: reuse the cookie token; mint a new one if there is none or it is already taken
  // (e.g. the cookie outlived a cart that was adopted or converted).
  for (const candidate of [visitor.token, randomUUID()]) {
    if (!candidate) continue;
    const { data } = await supabase
      .from('carts')
      .insert({ token: cartToken(candidate, kind), kind })
      .select('*')
      .maybeSingle();
    if (data) {
      if (candidate !== visitor.token) {
        await setCookieToken(candidate);
        visitor.token = candidate;
      }
      return data;
    }
  }
  throw new Error('Could not create the cart.');
}

async function countFor(userId: string | null, token: string | null): Promise<CartCounts> {
  const counts: CartCounts = { retail: 0, bulk: 0 };
  if (!userId && !token) return counts;
  const query = createAdminClient()
    .from('carts')
    .select('kind, cart_items(qty)')
    .is('converted_order_id', null);
  const { data } = userId
    ? await query.eq('user_id', userId)
    : await query.in('token', [cartToken(token!, 'retail'), cartToken(token!, 'bulk')]).is('user_id', null);
  for (const cart of data ?? []) {
    counts[cart.kind] += (cart.cart_items ?? []).reduce((sum, item) => sum + item.qty, 0);
  }
  return counts;
}

/** Pieces in the (already resolved) visitor's two carts – returned by every cart action. */
export async function countCarts(visitor: Visitor): Promise<CartCounts> {
  return countFor(visitor.user?.id ?? null, visitor.user ? null : visitor.token);
}

/**
 * Number of pieces in the visitor's retail and bulk carts (signed-in user or
 * guest cookie). Used by /api/me for the header badge; being the first request
 * after sign-in, it is also where a guest cart usually gets merged.
 */
export async function getCartCounts(userId: string | null): Promise<CartCounts> {
  if (!isAdminClientConfigured()) return { retail: 0, bulk: 0 };
  const token = await readCookieToken();
  if (userId && token) {
    await mergeGuestCarts(userId, token);
    await clearCookieToken();
  }
  return countFor(userId, userId ? null : token);
}
