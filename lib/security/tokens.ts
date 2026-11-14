import 'server-only';

import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { appSecret } from '@/lib/env';

/** HMAC-signed, expiring tokens: draft-preview links, unsubscribe links, guest order access. */
export function signToken(payload: Record<string, string | number>, ttlSeconds: number): string {
  const body = Buffer.from(
    JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds }),
  ).toString('base64url');
  const signature = createHmac('sha256', appSecret()).update(body).digest('base64url');
  return `${body}.${signature}`;
}

export function verifyToken<T extends Record<string, string | number>>(
  token: string | null | undefined,
): (T & { exp: number }) | null {
  if (!token) return null;
  const [body, signature] = token.split('.');
  if (!body || !signature) return null;
  const expected = createHmac('sha256', appSecret()).update(body).digest('base64url');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T & { exp: number };
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** 6-digit one-time code + its hash (store only the hash in `order_otps`). */
export function generateOtp(): { code: string; hash: string } {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  return { code, hash: hashOtp(code) };
}

export function hashOtp(code: string): string {
  return createHmac('sha256', appSecret()).update(code).digest('hex');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
