import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth/session';
import { isStaffRole } from '@/lib/auth/permissions';
import { getCartCounts } from '@/lib/cart/server';

/** Per-visitor header state for the static public pages (cart count, signed-in?). Never cached. */
export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getSessionUser().catch(() => null);
  const cart = await getCartCounts(user?.id ?? null).catch(() => ({ retail: 0, bulk: 0 }));
  return NextResponse.json(
    { signedIn: Boolean(user), isStaff: isStaffRole(user?.profile.role), cart },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
