import 'server-only';

import { serverEnv } from '@/lib/env';
import { safeEqual } from './tokens';

/**
 * Guard for /api/cron/* routes. Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`.
 * Returns a 401 Response when the caller is not authorised, otherwise null.
 */
export function rejectIfNotCron(request: Request): Response | null {
  const secret = serverEnv().CRON_SECRET;
  const header = request.headers.get('authorization') ?? '';
  if (!secret || !safeEqual(header, `Bearer ${secret}`)) {
    return new Response('Unauthorized', { status: 401 });
  }
  return null;
}
