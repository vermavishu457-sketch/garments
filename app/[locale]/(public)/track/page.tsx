import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { WhatsAppIcon } from '@/components/blocks/shared/icons';
import { getSiteSettings } from '@/lib/data/settings';
import { pickMessages } from '@/lib/i18n/messages';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { buildMetadata } from '@/lib/seo/metadata';
import { whatsappLink } from '@/lib/utils';
import { TrackForm } from './TrackForm';

/**
 * /track — public order tracking with order number + phone, no login.
 * The page is static and indexable (it contains no order data); results are rendered
 * by a rate-limited server action (lib/checkout/track-action.tsx).
 */
type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const [t, settings] = await Promise.all([
    getTranslations({ locale, namespace: 'tracking' }),
    getSiteSettings(),
  ]);
  return buildMetadata({
    settings,
    locale: locale as Locale,
    path: '/track',
    title: t('meta.title'),
    description: t('meta.description', { brand: settings.brand.name }),
  });
}

export default async function TrackPage({ params }: Props) {
  const { locale: rawLocale } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const [t, settings, messages] = await Promise.all([
    getTranslations('tracking'),
    getSiteSettings(),
    getMessages(),
  ]);

  return (
    <div className="container py-section-sm">
      <div className="mx-auto max-w-4xl">
        <header className="mb-8 max-w-2xl">
          <p className="eyebrow">{t('page.eyebrow')}</p>
          <h1 className="mt-3 text-display-md">{t('page.title')}</h1>
          <p className="mt-4 text-muted-foreground">{t('page.intro')}</p>
        </header>

        <NextIntlClientProvider locale={locale} messages={pickMessages(messages, ['common', 'tracking'])}>
          <TrackForm />
        </NextIntlClientProvider>

        <section
          aria-labelledby="track-help"
          className="mt-12 grid gap-6 border-t border-border pt-8 sm:grid-cols-3"
        >
          <h2 id="track-help" className="sr-only">
            {t('help.title')}
          </h2>
          <div>
            <h3 className="font-sans text-base font-semibold tracking-normal">{t('help.whereTitle')}</h3>
            <p className="mt-1.5 text-sm text-muted-foreground">{t('help.whereText')}</p>
          </div>
          <div>
            <h3 className="font-sans text-base font-semibold tracking-normal">{t('help.accountTitle')}</h3>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {t('help.accountText')}{' '}
              <Link href="/account/orders" className="font-semibold text-brand-strong hover:underline">
                {t('help.accountLink')}
              </Link>
            </p>
          </div>
          <div>
            <h3 className="font-sans text-base font-semibold tracking-normal">{t('help.contactTitle')}</h3>
            <p className="mt-1.5 text-sm text-muted-foreground">{t('help.contactText')}</p>
            {settings.contact.whatsapp ? (
              <a
                href={whatsappLink(settings.contact.whatsapp, t('help.whatsappText'))}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#0f7a41] hover:underline"
              >
                <WhatsAppIcon className="size-4" />
                {t('help.whatsappCta')}
              </a>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
