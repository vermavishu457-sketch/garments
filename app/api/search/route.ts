import { NextResponse, type NextRequest } from 'next/server';
import { searchProducts } from '@/lib/data/catalog';
import { isLocale } from '@/lib/i18n/routing';
import { LIMITS, rateLimit } from '@/lib/security/rate-limit';

/**
 * Instant search suggestions for the catalog search box.
 * GET /api/search?q=hood&locale=hi → { suggestions: [{ name, href, category, image, price }] }
 * Postgres full-text + pg_trgm (`search_products` RPC); rate limited per IP;
 * a short private cache makes repeated keystrokes (backspace, retyping) free.
 */
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 80);
  const localeParam = request.nextUrl.searchParams.get('locale');
  const locale = isLocale(localeParam) ? localeParam : 'en';
  if (q.length < 2) return NextResponse.json({ suggestions: [] });

  const limited = await rateLimit('search', LIMITS.search);
  if (!limited.ok) {
    return NextResponse.json(
      { suggestions: [], error: 'rate_limited' },
      { status: 429, headers: { 'Retry-After': String(LIMITS.search.windowSeconds) } },
    );
  }

  const suggestions = await searchProducts(q, locale, 6).catch(() => []);
  return NextResponse.json(
    { suggestions },
    { headers: { 'Cache-Control': 'private, max-age=30', 'X-Robots-Tag': 'noindex' } },
  );
}
