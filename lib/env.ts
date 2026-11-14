/**
 * Central, typed access to environment variables.
 * - `publicEnv` is safe in Client Components (NEXT_PUBLIC_* only).
 * - `serverEnv()` must only be called on the server; secrets never reach the browser.
 * Nothing here throws at import time: without Supabase keys the site runs in demo mode.
 */
import { z } from 'zod';

const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : undefined));

const publicSchema = z.object({
  NEXT_PUBLIC_SITE_URL: optional,
  NEXT_PUBLIC_SUPABASE_URL: optional,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: optional,
  NEXT_PUBLIC_RAZORPAY_KEY_ID: optional,
  NEXT_PUBLIC_GA_MEASUREMENT_ID: optional,
  NEXT_PUBLIC_META_PIXEL_ID: optional,
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: optional,
  NEXT_PUBLIC_SENTRY_DSN: optional,
});

// NEXT_PUBLIC_* must be referenced statically so the bundler can inline them.
export const publicEnv = publicSchema.parse({
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_RAZORPAY_KEY_ID: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
  NEXT_PUBLIC_GA_MEASUREMENT_ID: process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID,
  NEXT_PUBLIC_META_PIXEL_ID: process.env.NEXT_PUBLIC_META_PIXEL_ID,
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
  NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
});

export const SITE_URL = (
  publicEnv.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : undefined) ??
  'http://localhost:3000'
).replace(/\/$/, '');

/** True when the public Supabase keys exist. When false the site runs in read-only DEMO MODE. */
export const isSupabaseConfigured = Boolean(
  publicEnv.NEXT_PUBLIC_SUPABASE_URL && publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

const serverSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: optional,
  RAZORPAY_KEY_SECRET: optional,
  RAZORPAY_WEBHOOK_SECRET: optional,
  SHIPPING_PROVIDER: z.enum(['shiprocket', 'delhivery', 'manual']).catch('manual'),
  SHIPROCKET_EMAIL: optional,
  SHIPROCKET_PASSWORD: optional,
  SHIPROCKET_PICKUP_LOCATION: optional,
  SHIPROCKET_WEBHOOK_TOKEN: optional,
  DELHIVERY_API_TOKEN: optional,
  DELHIVERY_PICKUP_NAME: optional,
  DELHIVERY_WEBHOOK_TOKEN: optional,
  RESEND_API_KEY: optional,
  EMAIL_FROM: optional,
  EMAIL_REPLY_TO: optional,
  STAFF_ALERT_EMAILS: optional,
  WHATSAPP_CLOUD_API_TOKEN: optional,
  WHATSAPP_PHONE_NUMBER_ID: optional,
  ANTHROPIC_API_KEY: optional,
  AI_TRANSLATE_MODEL: optional,
  APP_SECRET: optional,
  CRON_SECRET: optional,
  REVALIDATE_SECRET: optional,
  TURNSTILE_SECRET_KEY: optional,
  SENTRY_DSN: optional,
});

export type ServerEnv = z.infer<typeof serverSchema>;
let cachedServerEnv: ServerEnv | null = null;

export function serverEnv(): ServerEnv {
  if (typeof window !== 'undefined') {
    throw new Error('serverEnv() was called in the browser. Secrets are server-only.');
  }
  cachedServerEnv ??= serverSchema.parse(process.env);
  return cachedServerEnv;
}

/** Secret used for HMAC-signed links (draft preview, guest order/quote access). */
export function appSecret(): string {
  const secret = serverEnv().APP_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('APP_SECRET is required in production (see .env.example).');
  }
  return 'dev-only-insecure-secret';
}
