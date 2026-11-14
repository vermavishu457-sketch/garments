import 'server-only';

import { getLocale, getTranslations } from 'next-intl/server';
import { isLocale, type Locale } from '@/lib/i18n/routing';

export type Translator = Awaited<ReturnType<typeof getTranslations>>;

/**
 * Translator for a checkout / tracking server action. Forms post their page locale
 * (`locale` field); without it we fall back to the request locale set by the proxy.
 */
export async function actionI18n(
  namespace: 'checkout' | 'tracking',
  localeHint?: unknown,
): Promise<{ locale: Locale; t: Translator }> {
  let locale: Locale = 'en';
  if (isLocale(localeHint)) {
    locale = localeHint;
  } else {
    try {
      const requestLocale = await getLocale();
      if (isLocale(requestLocale)) locale = requestLocale;
    } catch {
      // outside a locale-aware request: English
    }
  }
  return { locale, t: await getTranslations({ locale, namespace }) };
}

/** Zod messages in our schemas are message KEYS ('errors.phone'); translate the ones that exist. */
export function translateFieldErrors(
  fieldErrors: Record<string, string[] | undefined>,
  t: Translator,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [field, messages] of Object.entries(fieldErrors)) {
    if (!messages?.length) continue;
    out[field] = messages.map((message) => (t.has(message) ? t(message) : message));
  }
  return out;
}
