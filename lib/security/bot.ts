import 'server-only';

import { publicEnv, serverEnv } from '@/lib/env';
import { getClientIp } from './rate-limit';

/**
 * Bot protection for public forms (enquiry, RFQ, OTP, checkout):
 *   1. honeypot field `company_website` must be empty
 *   2. the form must have been open for at least 2.5 s (`form_started_at` hidden field)
 *   3. Cloudflare Turnstile token, when TURNSTILE keys are configured
 * Combine with rateLimit().
 */
export const HONEYPOT_FIELD = 'company_website';
export const FORM_TIME_FIELD = 'form_started_at';
export const TURNSTILE_FIELD = 'cf-turnstile-response';

export const isTurnstileEnabled = Boolean(publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY);

export type BotCheckInput = {
  honeypot?: string | null;
  startedAt?: string | number | null;
  turnstileToken?: string | null;
};

export async function checkBot(
  input: BotCheckInput,
): Promise<{ ok: boolean; reason?: 'honeypot' | 'too_fast' | 'captcha' }> {
  if (input.honeypot && input.honeypot.trim() !== '') return { ok: false, reason: 'honeypot' };

  const started = Number(input.startedAt);
  if (Number.isFinite(started) && started > 0 && Date.now() - started < 2500)
    return { ok: false, reason: 'too_fast' };

  const secret = serverEnv().TURNSTILE_SECRET_KEY;
  if (isTurnstileEnabled && secret) {
    if (!input.turnstileToken) return { ok: false, reason: 'captcha' };
    try {
      const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ secret, response: input.turnstileToken, remoteip: await getClientIp() }),
        signal: AbortSignal.timeout(5000),
      });
      const data = (await res.json()) as { success?: boolean };
      if (!data.success) return { ok: false, reason: 'captcha' };
    } catch {
      return { ok: false, reason: 'captcha' };
    }
  }
  return { ok: true };
}

export function botFieldsFromFormData(formData: FormData): BotCheckInput {
  return {
    honeypot: formData.get(HONEYPOT_FIELD)?.toString() ?? null,
    startedAt: formData.get(FORM_TIME_FIELD)?.toString() ?? null,
    turnstileToken: formData.get(TURNSTILE_FIELD)?.toString() ?? null,
  };
}
