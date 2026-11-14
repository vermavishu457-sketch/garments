import { defineRouting } from 'next-intl/routing';

export const locales = ['en', 'hi'] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = 'en';

export const localeNames: Record<Locale, string> = { en: 'English', hi: 'हिन्दी' };
export const localeHtmlLang: Record<Locale, string> = { en: 'en-IN', hi: 'hi-IN' };

/**
 * English lives at `/…`, Hindi at `/hi/…` (real, stored translations – not a
 * browser script). No automatic Accept-Language redirects: URLs are stable for
 * crawlers, and the header switcher keeps the visitor on the equivalent page.
 * The choice is remembered in the NEXT_LOCALE cookie and on the profile.
 */
export const routing = defineRouting({
  locales,
  defaultLocale,
  localePrefix: 'as-needed',
  localeDetection: false,
  localeCookie: { name: 'NEXT_LOCALE', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' },
});

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (locales as readonly string[]).includes(value);
}

/** '/hi/products/x' → { locale: 'hi', path: '/products/x' } */
export function splitLocale(pathname: string): { locale: Locale; path: string } {
  const match = /^\/(en|hi)(?=\/|$)/.exec(pathname);
  if (!match) return { locale: defaultLocale, path: pathname || '/' };
  return { locale: match[1] as Locale, path: pathname.slice(match[0].length) || '/' };
}

/** Build a locale-prefixed path: ('hi', '/products') → '/hi/products'; ('en', '/products') → '/products' */
export function localePath(locale: Locale, path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  if (locale === defaultLocale) return clean;
  return clean === '/' ? `/${locale}` : `/${locale}${clean}`;
}

/** Pick the localized value with English fallback: pick(locale, name_en, name_hi) */
export function pick<T>(locale: Locale, en: T, hi: T | null | undefined): T {
  if (locale === 'hi' && hi !== null && hi !== undefined && hi !== '') return hi;
  return en;
}
