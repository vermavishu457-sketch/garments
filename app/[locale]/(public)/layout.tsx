import { setRequestLocale } from 'next-intl/server';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Analytics } from '@/components/analytics/Analytics';
import { Footer } from '@/components/layout/Footer';
import { Header } from '@/components/layout/Header';
import { AnnouncementBar, DemoRibbon, MobileActionBar, WhatsAppFloat } from '@/components/layout/SiteChrome';
import { MotionRuntime } from '@/components/motion/MotionRuntime';
import { getSiteSettings } from '@/lib/data/settings';
import type { Locale } from '@/lib/i18n/routing';

export default async function PublicLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const [settings, t] = await Promise.all([getSiteSettings(), getTranslations('common')]);

  return (
    <>
      <a href="#main" className="skip-link">
        {t('skipToContent')}
      </a>
      <DemoRibbon settings={settings} />
      <AnnouncementBar settings={settings} locale={locale} />
      <Header locale={locale} settings={settings} />
      <main id="main" tabIndex={-1} className="outline-none">
        {children}
      </main>
      <Footer locale={locale} settings={settings} />
      <MobileActionBar settings={settings} />
      <WhatsAppFloat settings={settings} />
      {/* Desktop-only animation bootstrap (≈1 KB). Loads GSAP/Lenis after idle; nothing on phones. */}
      <MotionRuntime />
      {/* Consent-aware analytics: nothing third-party loads before consent + interaction. */}
      <Analytics locale={locale} />
    </>
  );
}
