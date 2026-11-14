import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { CACHE_TAGS, invalidate } from '@/lib/cache';
import { serverEnv } from '@/lib/env';
import { rateLimit } from '@/lib/security/rate-limit';

/**
 * On-demand revalidation for external tools and database webhooks.
 *
 *   POST /api/revalidate
 *   { "secret": "<REVALIDATE_SECRET>", "tags": ["products", "product:classic-tee", "pages"] }
 *
 * The secret may also be sent as `Authorization: Bearer …` or `x-revalidate-secret`
 * (Supabase database webhooks can only add headers). Only known cache tags are
 * accepted, so a leaked secret cannot be used to probe anything else.
 */
export const dynamic = 'force-dynamic';

const STATIC_TAGS = new Set<string>();
for (const value of Object.values(CACHE_TAGS)) {
  if (typeof value === 'string') STATIC_TAGS.add(value);
}
const DYNAMIC_TAG = /^(page|product):[a-z0-9][a-z0-9/_-]{0,120}$/;

const bodySchema = z.object({
  secret: z.string().max(512).optional(),
  tags: z
    .array(
      z
        .string()
        .trim()
        .max(140)
        .refine((tag) => STATIC_TAGS.has(tag) || DYNAMIC_TAG.test(tag), { message: 'Unknown cache tag' }),
    )
    .min(1)
    .max(25),
});

/** Compare digests so the check takes the same time whatever the input length. */
function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

const noStore = { 'Cache-Control': 'no-store' };

export async function POST(request: Request): Promise<Response> {
  const expected = serverEnv().REVALIDATE_SECRET;
  if (!expected) {
    return NextResponse.json(
      { ok: false, error: 'REVALIDATE_SECRET is not configured.' },
      { status: 503, headers: noStore },
    );
  }

  // Slow down secret guessing (per IP).
  const limit = await rateLimit('revalidate', { max: 30, windowSeconds: 60 });
  if (!limit.ok) {
    return NextResponse.json({ ok: false, error: 'Too many requests.' }, { status: 429, headers: noStore });
  }

  const json: unknown = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);
  const bearer = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  const provided =
    (parsed.success ? parsed.data.secret : undefined) ??
    request.headers.get('x-revalidate-secret') ??
    bearer ??
    (json && typeof json === 'object' && 'secret' in json && typeof json.secret === 'string'
      ? json.secret
      : '');

  // Check the secret before reporting validation errors, so the endpoint tells strangers nothing.
  if (!provided || !safeEqual(provided, expected)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401, headers: noStore });
  }
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Invalid body.', issues: parsed.error.flatten().fieldErrors },
      { status: 400, headers: noStore },
    );
  }

  const tags = [...new Set(parsed.data.tags)];
  invalidate(...tags);
  return NextResponse.json(
    { ok: true, revalidated: tags, at: new Date().toISOString() },
    { headers: noStore },
  );
}
