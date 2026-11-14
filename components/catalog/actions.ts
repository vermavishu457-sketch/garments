'use server';

import { z } from 'zod';
import { isStaffRole } from '@/lib/auth/permissions';
import { getSessionUser, isApprovedB2B } from '@/lib/auth/session';
import { getProductsByIds, getTiersUnrestricted } from '@/lib/data/catalog';
import { isSupabaseConfigured } from '@/lib/env';
import { isLocale } from '@/lib/i18n/routing';
import type { PriceTier } from '@/lib/pricing/tiers';
import { LIMITS, rateLimit } from '@/lib/security/rate-limit';
import { ok, type ActionResult } from '@/lib/utils';

/**
 * Per-visitor data for the (static, cached) product page. The page HTML is the
 * same for everyone; these small actions add what depends on who is looking.
 */

export type WholesaleAccess = {
  signedIn: boolean;
  /** approved B2B buyer or staff */
  approved: boolean;
  /** full tier table – only ever sent when `approved` */
  tiers: PriceTier[] | null;
};

const idSchema = z.string().uuid();

/** Wholesale tiers for approved B2B buyers / staff. The check happens here, on the server. */
export async function getWholesaleAccessAction(productId: string): Promise<ActionResult<WholesaleAccess>> {
  const none: WholesaleAccess = { signedIn: false, approved: false, tiers: null };
  if (!isSupabaseConfigured || !idSchema.safeParse(productId).success) return ok(none);
  const user = await getSessionUser().catch(() => null);
  if (!user) return ok(none);
  const approved = isApprovedB2B(user) || isStaffRole(user.profile.role);
  return ok({
    signedIn: true,
    approved,
    tiers: approved ? await getTiersUnrestricted(productId) : null,
  });
}

export type RecentProduct = {
  id: string;
  href: string;
  name: string;
  category: string;
  image: string | null;
  price: number | null;
  moq: number | null;
};

const recentSchema = z.array(idSchema).max(12);

/** Cards for the "recently viewed" strip (ids come from the visitor's localStorage). Published products only. */
export async function getRecentlyViewedAction(ids: string[], locale: string): Promise<RecentProduct[]> {
  const parsed = recentSchema.safeParse(ids);
  if (!parsed.success || parsed.data.length === 0) return [];
  if (!(await rateLimit('recent', LIMITS.search)).ok) return [];
  const products = await getProductsByIds(parsed.data, isLocale(locale) ? locale : 'en');
  return products.map((p) => ({
    id: p.id,
    href: p.href,
    name: p.name,
    category: p.categoryName,
    image: p.image?.url ?? null,
    price: p.retailEnabled ? p.minPrice : null,
    moq: p.b2bEnabled ? p.moq : null,
  }));
}
