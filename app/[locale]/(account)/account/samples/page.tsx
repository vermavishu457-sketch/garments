import { Shirt } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AccountPageHeader } from '@/components/account/ui';
import { SampleCard } from '@/components/b2b/SampleCard';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/misc';
import { requireUser } from '@/lib/auth/session';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { withPaymentStatus } from '@/lib/quotes/access';
import { isAdminClientConfigured } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: 'b2b' });
  return { title: t('samples.title') };
}

/** /account/samples — paid samples requested from quotations: status, payment, approve / reject. */
export default async function SamplesPage({ params }: Props) {
  const { locale: rawLocale } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const [user, t] = await Promise.all([requireUser(), getTranslations('b2b')]);

  const supabase = await createClient();
  const { data } = await supabase
    .from('samples')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(50);
  const rows = data ?? [];
  // rows are already limited to this user by RLS; payment state is read with the service role
  const samples = isAdminClientConfigured()
    ? await withPaymentStatus(rows)
    : rows.map((sample) => ({ ...sample, paymentStatus: 'none' as const }));

  return (
    <>
      <AccountPageHeader title={t('samples.title')} description={t('samples.intro')} />
      {samples.length === 0 ? (
        <EmptyState
          icon={<Shirt aria-hidden="true" />}
          title={t('samples.emptyTitle')}
          description={t('samples.emptyText')}
          action={
            <Button asChild variant="outline">
              <Link href="/account/quotes">{t('samples.toQuotes')}</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          {samples.map((sample) => (
            <div key={sample.id} className="rounded-xl bg-card shadow-soft">
              <SampleCard sample={sample} locale={locale} />
              {sample.quote_id ? (
                <p className="px-5 pb-4 text-sm">
                  <Link
                    href={`/account/quotes/${sample.quote_id}`}
                    className="font-medium underline decoration-foreground/30 underline-offset-4 hover:decoration-brand"
                  >
                    {t('samples.viewQuote')}
                  </Link>
                </p>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
