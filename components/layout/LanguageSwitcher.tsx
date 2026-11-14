'use client';

import { useLocale } from 'next-intl';
import { savePreferredLanguage } from '@/lib/i18n/actions';
import { Link, usePathname } from '@/lib/i18n/navigation';
import { localeNames, locales } from '@/lib/i18n/routing';
import { cn } from '@/lib/utils';

/**
 * English | हिन्दी — keeps the visitor on the equivalent page. Plain links, so it
 * works without JavaScript and crawlers can follow it. The choice is stored in the
 * NEXT_LOCALE cookie (proxy) and on the profile (server action).
 * The labels use the system font so English pages never download the Devanagari webfont.
 */
export function LanguageSwitcher({
  className,
  tone = 'light',
}: {
  className?: string;
  tone?: 'light' | 'dark';
}) {
  const current = useLocale();
  const pathname = usePathname();
  return (
    <div
      role="group"
      aria-label="Language / भाषा"
      className={cn('flex items-center gap-1 text-sm', className)}
      style={{ fontFamily: 'system-ui, sans-serif' }}
    >
      {locales.map((locale, i) => (
        <span key={locale} className="flex items-center gap-1">
          {i > 0 ? (
            <span aria-hidden="true" className="opacity-30">
              |
            </span>
          ) : null}
          <Link
            href={pathname}
            locale={locale}
            hrefLang={locale}
            lang={locale}
            aria-current={current === locale ? 'true' : undefined}
            onClick={() => void savePreferredLanguage(locale)}
            className={cn(
              'rounded px-1.5 py-1 transition-colors',
              current === locale
                ? 'font-semibold underline decoration-brand decoration-2 underline-offset-4'
                : tone === 'dark'
                  ? 'text-paper/70 hover:text-paper'
                  : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {localeNames[locale]}
          </Link>
        </span>
      ))}
    </div>
  );
}
