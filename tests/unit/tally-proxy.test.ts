/**
 * proxy.ts and the public /admin/tally page (review-security): the page stays open
 * without signing in (TALLY_PUBLIC), but a signed-in visitor's Supabase session must
 * still be refreshed and its cookies written by the proxy, as on every other signed-in
 * route (the page's Server Component cannot write refreshed cookies).
 */
import { NextRequest, NextResponse } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ user: null as { id: string } | null, getUserCalls: 0 }));

vi.mock('@supabase/ssr', () => ({
  createServerClient: (
    _url: string,
    _key: string,
    opts: { cookies: { setAll(c: { name: string; value: string; options?: object }[]): void } },
  ) => ({
    auth: {
      async getUser() {
        state.getUserCalls++;
        // What auth-js does when the access token expired: refresh and write the new tokens.
        if (state.user)
          opts.cookies.setAll([{ name: 'sb-test-auth-token', value: 'refreshed', options: { path: '/' } }]);
        return { data: { user: state.user } };
      },
    },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: 'customer' } }) }) }),
    }),
  }),
}));
vi.mock('next-intl/middleware', () => ({ default: () => () => NextResponse.next() }));

let proxy: (request: NextRequest) => Promise<Response>;

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key');
  vi.stubGlobal(
    'fetch',
    async () => new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }),
  );
  ({ proxy } = await import('@/proxy'));
});
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  state.user = null;
  state.getUserCalls = 0;
});

describe('proxy: /admin/tally (public for now)', () => {
  it('refreshes a signed-in session and writes the new cookies', async () => {
    state.user = { id: 'u1' };
    const res = await proxy(new NextRequest('http://localhost/admin/tally'));
    expect(state.getUserCalls).toBe(1);
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('set-cookie') ?? '').toContain('sb-test-auth-token=refreshed');
  });

  it('still opens for anonymous visitors and for signed-in non-staff (no login / admin redirect)', async () => {
    let res = await proxy(new NextRequest('http://localhost/admin/tally'));
    expect(res.headers.get('location')).toBeNull();
    state.user = { id: 'customer' };
    res = await proxy(new NextRequest('http://localhost/hi/admin/tally'));
    expect(res.headers.get('location')).toBeNull();
  });

  it('other /admin pages keep their gate', async () => {
    const res = await proxy(new NextRequest('http://localhost/admin/orders'));
    expect(res.headers.get('location')).toContain('/login');
    state.user = { id: 'customer' };
    const res2 = await proxy(new NextRequest('http://localhost/admin/orders'));
    expect(res2.headers.get('location')).toContain('denied=admin');
  });
});
