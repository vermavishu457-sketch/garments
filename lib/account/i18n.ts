import 'server-only';

import { getLocale, getTranslations } from 'next-intl/server';
import type { z } from 'zod';
import { parseInput } from '@/lib/actions';
import { isLocale, type Locale } from '@/lib/i18n/routing';
import { fail, type ActionResult } from '@/lib/utils';

export type Translator = Awaited<ReturnType<typeof getTranslations>>;

/**
 * Translator for a server action. The form posts its page locale in a hidden
 * `locale` field; without it we fall back to the request locale set by the proxy.
 */
export async function actionI18n(
  namespace: 'auth' | 'account',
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

/**
 * Zod validation with translated field errors.
 *  · our own schemas use message KEYS ('errors.phoneInvalid') → `t(key)`
 *  · shared schemas with English prose (lib/validation/india.ts) → `fieldErrors.<field>` when it exists
 */
export function parseForm<S extends z.ZodTypeAny>(
  schema: S,
  input: FormData | unknown,
  t: Translator,
): { ok: true; data: z.infer<S> } | { ok: false; error: ActionResult<never> } {
  const parsed = parseInput(schema, input);
  if (parsed.ok) return parsed;
  const raw = parsed.error.ok ? {} : (parsed.error.fieldErrors ?? {});
  const fieldErrors: Record<string, string[]> = {};
  for (const [field, messages] of Object.entries(raw)) {
    fieldErrors[field] = messages.map((message) => {
      if (message.startsWith('errors.') && t.has(message)) return t(message);
      const byField = `fieldErrors.${field}`;
      return t.has(byField) ? t(byField) : message;
    });
  }
  return { ok: false, error: fail(t('errors.checkFields'), fieldErrors) };
}
