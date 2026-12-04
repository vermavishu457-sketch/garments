/**
 * proxy.ts (Next.js 16 name for middleware.ts)
 *
 *  1. Admin-managed 301/302 redirects (`redirects` table, cached 60 s).
 *  2. Locale routing: `/…` = English, `/hi/…` = Hindi (next-intl).
 *  3. Auth: `/account/*` needs a signed-in user, `/admin/*` needs role admin|staff.
 *     Public pages do NO auth work here, so they stay static and fast.
 *     (Pages and server actions re-check on the server — this is only the first gate.)
 */
import { createServerClient } from '@supabase/ssr';
import createIntlMiddleware from 'next-intl/middleware';
import { NextResponse, type NextRequest } from 'next/server';
import { localePath, routing, splitLocale } from '@/lib/i18n/routing';
import { TALLY_PATH, TALLY_PUBLIC } from '@/lib/tally/access';
import type { Database } from '@/types/database';

const handleI18n = createIntlMiddleware(routing);

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const AUTH_PAGES = ['/login', '/signup', '/otp', '/forgot-password'];

/* ---- redirects cache -------------------------------------------------------- */
type RedirectRule = { to: string; status: number };
let redirectCache: { at: number; rules: Map<string, RedirectRule> } | null = null;

async function lookupRedirect(path: string): Promise<RedirectRule | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  const now = Date.now();
  if (!redirectCache || now - redirectCache.at > 60_000) {
    const rules = new Map<string, RedirectRule>();
    try {
      const res = await fetch(
        `${SUPABASE_URL}/rest/v1/redirects?select=from_path,to_path,status_code&is_active=eq.true&limit=2000`,
        {
          headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
          signal: AbortSignal.timeout(1500),
        },
      );
      if (res.ok) {
        const rows = (await res.json()) as Array<{ from_path: string; to_path: string; status_code: number }>;
        for (const row of rows) rules.set(row.from_path, { to: row.to_path, status: row.status_code });
      }
    } catch {
      // Redirects are best-effort; never block a request because the lookup failed.
    }
    redirectCache = { at: now, rules };
  }
  return redirectCache.rules.get(path) ?? redirectCache.rules.get(path.replace(/\/$/, '')) ?? null;
}

function redirectWithCookies(request: NextRequest, from: NextResponse, to: string): NextResponse {
  const response = NextResponse.redirect(new URL(to, request.url));
  for (const cookie of from.cookies.getAll()) response.cookies.set(cookie);
  return response;
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const { locale, path } = splitLocale(pathname);

  const rule = await lookupRedirect(path);
  if (rule) {
    const target = rule.to.startsWith('http') ? rule.to : localePath(locale, rule.to);
    return NextResponse.redirect(new URL(target, request.url), rule.status);
  }

  const response = handleI18n(request);

  const isAccount = path === '/account' || path.startsWith('/account/');
  // /admin/tally is PUBLIC FOR NOW (lib/tally/access.ts → TALLY_PUBLIC): anonymous visitors
  // only get the browser-local books; cloud data stays behind RLS. The page itself decides
  // cloud vs local mode from the session. It still gets the session refresh below (the page's
  // Server Component cannot write refreshed auth cookies); only the login / role gate is skipped.
  const isTally = TALLY_PUBLIC && (path === TALLY_PATH || path.startsWith(`${TALLY_PATH}/`));
  const isAdmin = !isTally && (path === '/admin' || path.startsWith('/admin/'));
  const isAuthPage = AUTH_PAGES.some((p) => path === p || path.startsWith(`${p}/`));
  if (!isAccount && !isAdmin && !isAuthPage && !isTally) return response;

  const loginUrl = `${localePath(locale, '/login')}?next=${encodeURIComponent(pathname + search)}`;

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    // Demo mode: there is no auth backend yet.
    return isAuthPage || isTally ? response : redirectWithCookies(request, response, loginUrl);
  }

  const supabase = createServerClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value, options } of cookiesToSet) {
          request.cookies.set(name, value);
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // getUser() validates the JWT with Supabase Auth and refreshes an expired session.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Public tally: session refreshed (cookies on `response`), no gate.
  if (isTally) return response;

  if (!user) {
    return isAuthPage ? response : redirectWithCookies(request, response, loginUrl);
  }

  if (isAuthPage) {
    const next = request.nextUrl.searchParams.get('next');
    const safeNext =
      next && next.startsWith('/') && !next.startsWith('//') ? next : localePath(locale, '/account');
    return redirectWithCookies(request, response, safeNext);
  }

  if (isAdmin) {
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
    if (!profile || (profile.role !== 'admin' && profile.role !== 'staff')) {
      return redirectWithCookies(request, response, `${localePath(locale, '/account')}?denied=admin`);
    }
  }

  return response;
}

export const config = {
  // Everything except API routes, Next internals and files with an extension
  // (sitemap.xml, robots.txt, llms.txt, images …).
  matcher: ['/((?!api|auth|_next|_vercel|.*\\..*).*)'],
};
