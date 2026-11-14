import { ArrowLeft, FileText, PackageCheck, Tags } from 'lucide-react';
import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import type { ReactNode } from 'react';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { Logo } from '@/components/layout/Logo';
import { getSiteSettings } from '@/lib/data/settings';
import { pickMessages } from '@/lib/i18n/messages';
import { Link } from '@/lib/i18n/navigation';
import { pick, type Locale } from '@/lib/i18n/routing';

// Sign-in screens have nothing for search engines.
export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * Lean chrome for login / signup / OTP / password reset: logo, language switcher and a
 * way back to the site. No public header, footer, motion runtime or analytics here.
 * Desktop adds a quiet brand panel; phones get the form straight away.
 */
export default async function AuthLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const [settings, t, messages] = await Promise.all([
    getSiteSettings(),
    getTranslations('auth'),
    getMessages(),
  ]);
  const benefits = [
    { icon: PackageCheck, text: t('layout.benefitOrders') },
    { icon: FileText, text: t('layout.benefitQuotes') },
    { icon: Tags, text: t('layout.benefitWholesale') },
  ];

  return (
    <NextIntlClientProvider locale={locale} messages={pickMessages(messages, ['common', 'forms', 'auth'])}>
      <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <aside className="section-ink texture-weave hidden flex-col justify-between p-12 lg:flex xl:p-16">
          <Logo brand={settings.brand} />
          <div>
            <p className="eyebrow mb-5">{t('layout.eyebrow')}</p>
            <p className="max-w-md font-display text-display-md">
              {pick(locale, settings.brand.tagline_en, settings.brand.tagline_hi)}
            </p>
            <ul className="mt-10 space-y-4">
              {benefits.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-start gap-3 text-sm text-muted-foreground">
                  <Icon className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                  {text}
                </li>
              ))}
            </ul>
          </div>
          <div className="stitch" aria-hidden="true" />
        </aside>

        <div className="flex min-w-0 flex-col">
          <header className="flex items-center justify-between gap-4 px-5 py-4 sm:px-8">
            <div className="lg:hidden">
              <Logo brand={settings.brand} />
            </div>
            <Link
              href="/"
              className="hidden min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground lg:inline-flex"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              {t('layout.backToSite')}
            </Link>
            <LanguageSwitcher />
          </header>

          <main
            id="main"
            className="flex flex-1 items-start justify-center px-5 pb-16 pt-6 sm:px-8 sm:pt-12 lg:items-center lg:pt-6"
          >
            <div className="w-full max-w-md">{children}</div>
          </main>

          <footer className="px-5 pb-6 text-center sm:px-8 lg:hidden">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              {t('layout.backToSite')}
            </Link>
          </footer>
        </div>
      </div>
    </NextIntlClientProvider>
  );
}
