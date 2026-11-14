import type { Metadata, Viewport } from 'next';
import { Fraunces, Inter, Noto_Sans_Devanagari } from 'next/font/google';
import { notFound } from 'next/navigation';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import type { ReactNode } from 'react';
import { LazyToaster } from '@/components/ui/LazyToaster';
import { getSiteSettings } from '@/lib/data/settings';
import { SITE_URL } from '@/lib/env';
import { pickMessages } from '@/lib/i18n/messages';
import { localeHtmlLang, routing } from '@/lib/i18n/routing';
import '../globals.css';

/* Fonts: self-hosted by next/font (no layout shift, no third-party request), subset, swap. */
const display = Fraunces({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
  axes: ['opsz'],
});
/* Body font is NOT preloaded: on a slow connection it would compete with the LCP image. Text
   paints immediately in the metric-matched fallback and swaps without layout shift. */
const sans = Inter({ subsets: ['latin'], variable: '--font-sans', display: 'swap', preload: false });
/* Devanagari is NOT preloaded: only Hindi pages contain glyphs that trigger its download. */
const devanagari = Noto_Sans_Devanagari({
  subsets: ['devanagari'],
  variable: '--font-deva',
  display: 'swap',
  weight: ['400', '500', '600', '700'],
  preload: false,
});

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings();
  return {
    metadataBase: new URL(SITE_URL),
    applicationName: settings.brand.name,
    title: { default: settings.brand.name, template: `%s | ${settings.brand.name}` },
    formatDetection: { telephone: false },
    verification: {
      google: settings.seo.google_site_verification ?? undefined,
      other: settings.seo.bing_site_verification
        ? { 'msvalidate.01': settings.seo.bing_site_verification }
        : undefined,
    },
  };
}

export const viewport: Viewport = {
  themeColor: '#14161a',
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const messages = await getMessages();

  return (
    <html
      lang={localeHtmlLang[locale]}
      className={`${display.variable} ${sans.variable} ${devanagari.variable}`}
    >
      <body>
        {/* Only the namespaces client components need → small RSC payload on every page. */}
        <NextIntlClientProvider
          locale={locale}
          messages={pickMessages(messages, ['common', 'forms', 'cart'])}
        >
          {children}
          <LazyToaster />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
