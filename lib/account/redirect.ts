import 'server-only';

import type { NextRequest } from 'next/server';
import { isLocale, type Locale } from '@/lib/i18n/routing';

/**
 * 303 redirect to a same-site path. A relative `Location` is resolved by the browser
 * against the URL it requested, so it stays correct behind proxies / custom domains
 * where `request.url` can carry an internal host. Session cookies written through
 * `cookies()` in the same handler are appended to this response by Next.js.
 */
export function seeOther(path: string): Response {
  return new Response(null, { status: 303, headers: { Location: path, 'Cache-Control': 'no-store' } });
}

/** Language for redirects from the locale-less /auth/* handlers (cookie set by the locale proxy). */
export function cookieLocale(request: NextRequest): Locale {
  const value = request.cookies.get('NEXT_LOCALE')?.value;
  return isLocale(value) ? value : 'en';
}
