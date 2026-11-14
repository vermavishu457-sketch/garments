import { NextResponse, type NextRequest } from 'next/server';
import { isLocale, localePath, type Locale } from '@/lib/i18n/routing';
import { readUnsubscribeToken } from '@/lib/notifications/links';
import { setMarketingSubscription } from '@/lib/notifications/suppression';
import { rateLimit } from '@/lib/security/rate-limit';

/**
 * Marketing unsubscribe endpoint. The signed token in `t` identifies the address — no login, and it
 * cannot be forged or used to probe which addresses exist.
 *
 *   GET  /api/unsubscribe?t=…&l=hi          link in marketing mails → unsubscribes, then shows the
 *                                           confirmation page (which offers "subscribe again")
 *   POST /api/unsubscribe?t=…               RFC 8058 one-click (List-Unsubscribe-Post header) → 200
 *   POST (form: t, l, action, from=page)    buttons on the confirmation page → 303 back to the page
 *
 * Only the 'marketing' category is affected; transactional mail (orders, payments, quotes) continues.
 */
export const dynamic = 'force-dynamic';

type Status = 'unsubscribed' | 'resubscribed' | 'invalid' | 'error';

function confirmationPage(
  request: NextRequest,
  locale: Locale,
  status: Status,
  token?: string | null,
): NextResponse {
  const url = new URL(localePath(locale, '/unsubscribe'), request.url);
  url.searchParams.set('status', status);
  if (token && status !== 'invalid') url.searchParams.set('t', token);
  // 303: a POST from the page's form must come back as a GET
  return NextResponse.redirect(url, 303);
}

async function apply(token: string | null, action: 'unsubscribe' | 'resubscribe'): Promise<Status> {
  let email: string | null = null;
  try {
    email = readUnsubscribeToken(token);
  } catch {
    return 'error'; // APP_SECRET missing in production
  }
  if (!email) return 'invalid';
  // Keyed by the address, not the IP: mail providers send one-click requests for many users from the
  // same servers, while one valid link has no reason to be used more than a few times.
  const limited = await rateLimit('unsubscribe', { max: 20, windowSeconds: 600, identifier: email });
  if (!limited.ok) return 'error';
  const done = await setMarketingSubscription(email, action === 'resubscribe').catch(() => false);
  if (!done) return 'error';
  return action === 'resubscribe' ? 'resubscribed' : 'unsubscribed';
}

const localeOf = (value: unknown): Locale => (isLocale(value) ? value : 'en');

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const token = params.get('t');
  const status = await apply(token, 'unsubscribe');
  return confirmationPage(request, localeOf(params.get('l')), status, token);
}

export async function POST(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const form = await request.formData().catch(() => null);
  const field = (name: string): string | null => {
    const value = form?.get(name);
    return typeof value === 'string' ? value : null;
  };
  const token = params.get('t') ?? field('t');
  const action = field('action') === 'resubscribe' ? 'resubscribe' : 'unsubscribe';
  const status = await apply(token, action);

  // Submitted from our confirmation page → send the visitor back to it.
  if (field('from') === 'page') {
    return confirmationPage(request, localeOf(field('l') ?? params.get('l')), status, token);
  }
  // One-click unsubscribe from the mail client: it only looks at the status code.
  const ok = status === 'unsubscribed' || status === 'resubscribed';
  return NextResponse.json(
    { ok, status },
    { status: ok ? 200 : status === 'invalid' ? 400 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
