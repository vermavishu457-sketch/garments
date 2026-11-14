import { ChevronRight, FileText } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AccountPageHeader } from '@/components/account/ui';
import { QUOTE_STATUS_VARIANT, effectiveQuoteStatus } from '@/components/b2b/status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/misc';
import { requireUser } from '@/lib/auth/session';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { parseQuoteItems } from '@/lib/quotes/schema';
import { createClient } from '@/lib/supabase/server';
import { formatDate, formatINR } from '@/lib/utils';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: 'b2b' });
  return { title: t('quotes.title') };
}

/** /account/quotes — the buyer's quote requests: number, date, status, amount, validity. */
export default async function QuotesPage({ params }: Props) {
  const { locale: rawLocale } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const [user, t] = await Promise.all([requireUser(), getTranslations('b2b')]);

  // As the signed-in user: RLS guarantees only their own rows come back.
  const supabase = await createClient();
  const { data } = await supabase
    .from('quotes')
    .select('id, quote_number, created_at, status, quoted_amount, quote_valid_until, quoted_at, items')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(100);
  const quotes = data ?? [];

  return (
    <>
      <AccountPageHeader
        title={t('quotes.title')}
        description={t('quotes.intro')}
        action={
          <Button asChild variant="brand">
            <Link href="/bulk-order#quote">{t('quotes.new')}</Link>
          </Button>
        }
      />
      {quotes.length === 0 ? (
        <EmptyState
          icon={<FileText aria-hidden="true" />}
          title={t('quotes.emptyTitle')}
          description={t('quotes.emptyText')}
          action={
            <Button asChild variant="brand">
              <Link href="/bulk-order#quote">{t('quotes.new')}</Link>
            </Button>
          }
        />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-soft">
          {quotes.map((quote) => {
            const status = effectiveQuoteStatus(quote);
            const pieces = parseQuoteItems(quote.items).reduce(
              (sum, item) => sum + item.matrix.reduce((s, cell) => s + cell.qty, 0),
              0,
            );
            // prices appear only after the quotation has been sent
            const priced = Boolean(quote.quoted_at) && quote.quoted_amount !== null;
            return (
              <li key={quote.id}>
                <Link
                  href={`/account/quotes/${quote.id}`}
                  className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 p-4 transition-colors hover:bg-foreground/[0.03] sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:p-5"
                >
                  <div className="min-w-0">
                    <p className="font-semibold">{quote.quote_number}</p>
                    <p className="text-sm text-muted-foreground">
                      {formatDate(quote.created_at, locale)} · {t('rfq.matrix.pieces', { count: pieces })}
                    </p>
                  </div>
                  <div className="justify-self-end sm:justify-self-start">
                    <Badge variant={QUOTE_STATUS_VARIANT[status]}>{t(`status.${status}`)}</Badge>
                  </div>
                  <div className="text-sm sm:text-right">
                    {priced ? (
                      <>
                        <p className="font-semibold tabular-nums">{formatINR(Number(quote.quoted_amount))}</p>
                        {quote.quote_valid_until ? (
                          <p className="text-muted-foreground">
                            {t('quote.validUntil', { date: formatDate(quote.quote_valid_until, locale) })}
                          </p>
                        ) : null}
                      </>
                    ) : (
                      <p className="text-muted-foreground">{t('quotes.awaiting')}</p>
                    )}
                  </div>
                  <ChevronRight
                    className="size-4 justify-self-end text-muted-foreground"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
