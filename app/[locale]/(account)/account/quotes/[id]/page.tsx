import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AccountPageHeader } from '@/components/account/ui';
import { QuoteDetail } from '@/components/b2b/QuoteDetail';
import { requireUser } from '@/lib/auth/session';
import { quotePdfUrl } from '@/lib/documents/urls';
import type { Locale } from '@/lib/i18n/routing';
import { loadQuoteExtras, loadSavedAddresses, resolveBuyerQuote } from '@/lib/quotes/access';
import { expireQuoteIfDue } from '@/lib/quotes/service';

type Props = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: 'b2b' });
  return { title: t('quote.title') };
}

/** /account/quotes/[id] — quotation, accept / negotiate / reject, samples and the original request. */
export default async function QuotePage({ params }: Props) {
  const { locale: rawLocale, id } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const [user, t] = await Promise.all([requireUser(), getTranslations('b2b')]);

  // Ownership is checked on the server: the quote must belong to the signed-in user.
  const access = await resolveBuyerQuote({ quoteId: id });
  if (!access) notFound();
  const quote = (await expireQuoteIfDue(access.quote))
    ? { ...access.quote, status: 'expired' as const }
    : access.quote;
  const [extras, saved] = await Promise.all([loadQuoteExtras(quote), loadSavedAddresses(user.id)]);

  return (
    <>
      <AccountPageHeader
        title={t('quote.heading', { number: quote.quote_number })}
        back={{ href: '/account/quotes', label: t('quotes.title') }}
      />
      <QuoteDetail
        quote={quote}
        extras={extras}
        locale={locale}
        quoteRef={{ quoteId: quote.id }}
        signedIn
        loginHref="/login"
        pdfHref={quote.quoted_at ? quotePdfUrl(quote.id) : null}
        saved={saved}
        addressDefaults={{
          name: quote.contact_name,
          phone: quote.contact_phone,
          city: quote.city,
          state: quote.state,
        }}
      />
    </>
  );
}
