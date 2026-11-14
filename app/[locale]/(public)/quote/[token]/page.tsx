import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { QuoteDetail } from '@/components/b2b/QuoteDetail';
import { Alert } from '@/components/ui/misc';
import { quotePdfUrl } from '@/lib/documents/urls';
import { pickMessages } from '@/lib/i18n/messages';
import { localePath, type Locale } from '@/lib/i18n/routing';
import { documentToken } from '@/lib/pdf/access';
import { loadQuoteExtras, loadSavedAddresses, resolveBuyerQuote } from '@/lib/quotes/access';
import { expireQuoteIfDue } from '@/lib/quotes/service';

type Props = { params: Promise<{ locale: string; token: string }> };

// Private page behind an unguessable token: always rendered per request, never indexed.
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: 'b2b' });
  return { title: t('quote.title'), robots: { index: false, follow: false } };
}

/**
 * /quote/[token] — a guest's private link to their quote (quotes.access_token).
 * Same view as the account page. Guests can message, request a sample and
 * decline; accepting needs an account, because the order must belong to one.
 */
export default async function GuestQuotePage({ params }: Props) {
  const { locale: rawLocale, token } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);

  const access = await resolveBuyerQuote({ token });
  if (!access) notFound();
  const quote = (await expireQuoteIfDue(access.quote))
    ? { ...access.quote, status: 'expired' as const }
    : access.quote;
  // A quote that already belongs to another account can still be viewed with the link,
  // but only its owner (or a guest claiming an unowned quote) may accept it.
  const canActAsOwner = Boolean(access.user) && (!quote.user_id || quote.user_id === access.user?.id);
  const [t, messages, extras, saved] = await Promise.all([
    getTranslations('b2b'),
    getMessages(),
    loadQuoteExtras(quote),
    canActAsOwner ? loadSavedAddresses(access.user?.id) : Promise.resolve([]),
  ]);
  const here = localePath(locale, `/quote/${token}`);

  return (
    <div className="container max-w-5xl py-section-sm">
      <p className="eyebrow mb-4">{t('quote.eyebrow')}</p>
      <h1 className="text-display-md">{t('quote.heading', { number: quote.quote_number })}</h1>
      {access.user ? null : (
        <Alert tone="neutral" className="mt-6">
          {t('quote.guestNote')}
        </Alert>
      )}
      <div className="mt-8">
        {/* the public layout only ships common / forms / cart strings to client components */}
        <NextIntlClientProvider messages={pickMessages(messages, ['common', 'forms', 'b2b'])}>
          <QuoteDetail
            quote={quote}
            extras={extras}
            locale={locale}
            quoteRef={{ token }}
            signedIn={canActAsOwner}
            loginHref={`/login?next=${encodeURIComponent(here)}`}
            // short-lived signed link: the PDF route has no session to check for a guest
            pdfHref={
              quote.quoted_at ? quotePdfUrl(quote.id, documentToken('quote', quote.id, 60 * 60)) : null
            }
            saved={saved}
            addressDefaults={{
              name: quote.contact_name,
              phone: quote.contact_phone,
              city: quote.city,
              state: quote.state,
            }}
          />
        </NextIntlClientProvider>
      </div>
    </div>
  );
}
