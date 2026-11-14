/**
 * Central, typed access to environment variables.
 * - `publicEnv` is safe in Client Components (NEXT_PUBLIC_* only).
 * - `serverEnv()` must only be called on the server; secrets never reach the browser.
 * Nothing here throws at import time: without Supabase keys the site runs in demo mode.
 */
/** Trimmed value, or undefined when unset / blank. */
function read(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

// This module is imported by Client Components, so it deliberately has NO dependencies
// (a schema library here would be shipped to every visitor's browser).
// NEXT_PUBLIC_* must be referenced statically so the bundler can inline them.
export const publicEnv = {
  NEXT_PUBLIC_SITE_URL: read(process.env.NEXT_PUBLIC_SITE_URL),
  NEXT_PUBLIC_SUPABASE_URL: read(process.env.NEXT_PUBLIC_SUPABASE_URL),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: read(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
  NEXT_PUBLIC_RAZORPAY_KEY_ID: read(process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID),
  NEXT_PUBLIC_GA_MEASUREMENT_ID: read(process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID),
  NEXT_PUBLIC_META_PIXEL_ID: read(process.env.NEXT_PUBLIC_META_PIXEL_ID),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: read(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY),
  NEXT_PUBLIC_SENTRY_DSN: read(process.env.NEXT_PUBLIC_SENTRY_DSN),
};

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

const SERVER_KEYS = [
  'SUPABASE_SERVICE_ROLE_KEY',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'SHIPROCKET_EMAIL',
  'SHIPROCKET_PASSWORD',
  'SHIPROCKET_PICKUP_LOCATION',
  'SHIPROCKET_WEBHOOK_TOKEN',
  'DELHIVERY_API_TOKEN',
  'DELHIVERY_PICKUP_NAME',
  'DELHIVERY_WEBHOOK_TOKEN',
  'RESEND_API_KEY',
  'EMAIL_FROM',
  'EMAIL_REPLY_TO',
  'STAFF_ALERT_EMAILS',
  'WHATSAPP_CLOUD_API_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
  'ANTHROPIC_API_KEY',
  'AI_TRANSLATE_MODEL',
  'APP_SECRET',
  'CRON_SECRET',
  'REVALIDATE_SECRET',
  'TURNSTILE_SECRET_KEY',
  'SENTRY_DSN',
] as const;

export type ShippingProviderName = 'shiprocket' | 'delhivery' | 'manual';
export type ServerEnv = { [K in (typeof SERVER_KEYS)[number]]: string | undefined } & {
  SHIPPING_PROVIDER: ShippingProviderName;
};

let cachedServerEnv: ServerEnv | null = null;

export function serverEnv(): ServerEnv {
  if (typeof window !== 'undefined') {
    throw new Error('serverEnv() was called in the browser. Secrets are server-only.');
  }
  if (!cachedServerEnv) {
    const provider = read(process.env.SHIPPING_PROVIDER);
    const env = {
      SHIPPING_PROVIDER: provider === 'shiprocket' || provider === 'delhivery' ? provider : 'manual',
    } as ServerEnv;
    for (const key of SERVER_KEYS) env[key] = read(process.env[key]);
    cachedServerEnv = env;
  }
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
