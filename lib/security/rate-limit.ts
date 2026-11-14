import 'server-only';

import { headers } from 'next/headers';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';

/**
 * Fixed-window rate limiter backed by Postgres (`check_rate_limit` RPC), so limits
 * hold across serverless instances. Falls back to an in-memory window when the
 * database is unavailable (demo mode / local dev).
 *
 *   const limited = await rateLimit('enquiry', { max: 5, windowSeconds: 600 });
 *   if (!limited.ok) return fail('Too many requests. Please try again later.');
 */
const memory = new Map<string, { windowStart: number; count: number }>();

export async function getClientIp(): Promise<string> {
  try {
    const h = await headers();
    return h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'unknown';
  } catch {
    return 'unknown';
  }
}

export type RateLimitResult = { ok: boolean };

export async function rateLimit(
  bucket: string,
  options: { max: number; windowSeconds: number; identifier?: string },
): Promise<RateLimitResult> {
  const identifier = options.identifier ?? (await getClientIp());
  const key = `${bucket}:${identifier}`.slice(0, 200);

  if (isAdminClientConfigured()) {
    try {
      const { data, error } = await createAdminClient().rpc('check_rate_limit', {
        p_key: key,
        p_max: options.max,
        p_window_seconds: options.windowSeconds,
      });
      if (!error && typeof data === 'boolean') return { ok: data };
    } catch {
      // fall through to the in-memory limiter
    }
  }

  const now = Date.now();
  const windowMs = options.windowSeconds * 1000;
  const entry = memory.get(key);
  if (!entry || now - entry.windowStart >= windowMs) {
    memory.set(key, { windowStart: now, count: 1 });
    if (memory.size > 5000) {
      for (const [k, v] of memory) if (now - v.windowStart > windowMs) memory.delete(k);
    }
    return { ok: true };
  }
  entry.count += 1;
  return { ok: entry.count <= options.max };
}

/** Standard limits – tune here, use everywhere. */
export const LIMITS = {
  enquiry: { max: 5, windowSeconds: 10 * 60 },
  quote: { max: 5, windowSeconds: 30 * 60 },
  otp: { max: 5, windowSeconds: 10 * 60 },
  login: { max: 10, windowSeconds: 10 * 60 },
  signup: { max: 5, windowSeconds: 30 * 60 },
  checkout: { max: 10, windowSeconds: 10 * 60 },
  track: { max: 20, windowSeconds: 10 * 60 },
  upload: { max: 20, windowSeconds: 10 * 60 },
  coupon: { max: 15, windowSeconds: 10 * 60 },
  search: { max: 60, windowSeconds: 60 },
  review: { max: 5, windowSeconds: 60 * 60 },
} as const;
