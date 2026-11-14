import { BadgeCheck, Hourglass } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { BusinessForm } from '@/components/account/BusinessForm';
import { AccountPageHeader, Section } from '@/components/account/ui';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/misc';
import { BUSINESS_TYPES, MONTHLY_VOLUMES, type BusinessType } from '@/lib/account/schemas';
import { requireUser } from '@/lib/auth/session';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { formatINR } from '@/lib/utils';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: 'account' });
  return { title: t('business.title') };
}

/**
 * /account/business — "Register as Business / Retailer".
 *   none      application form
 *   pending   under review (details shown read-only)
 *   approved  wholesale pricing unlocked (+ credit limit / terms when the admin set them)
 *   rejected  can correct the details and apply again
 * The status and role are only ever changed by an admin; see applyForBusinessAction.
 */
export default async function BusinessPage({ params }: Props) {
  const { locale: rawLocale } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const [user, t] = await Promise.all([requireUser(), getTranslations('account')]);
  const profile = user.profile;
  const status = profile.b2b_status;

  const volume = MONTHLY_VOLUMES.find((v) => v.value === profile.expected_monthly_volume);
  const isKnownType = (value: string | null): value is BusinessType =>
    (BUSINESS_TYPES as readonly string[]).includes(value ?? '');
  const details = [
    { label: t('business.fields.name'), value: profile.business_name },
    { label: t('business.fields.gstin'), value: profile.gst_number },
    { label: t('business.fields.pan'), value: profile.pan },
    {
      label: t('business.fields.type'),
      value: isKnownType(profile.business_type) ? t(`business.types.${profile.business_type}`) : null,
    },
    { label: t('business.fields.city'), value: [profile.city, profile.state].filter(Boolean).join(', ') },
    {
      label: t('business.fields.volume'),
      value: volume ? t(`business.volumes.${volume.key}`) : profile.expected_monthly_volume,
    },
  ].filter((row): row is { label: string; value: string } => Boolean(row.value));

  const detailList = (
    <dl className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
      {details.map((row) => (
        <div key={row.label}>
          <dt className="text-xs text-muted-foreground">{row.label}</dt>
          <dd className="font-medium [overflow-wrap:anywhere]">{row.value}</dd>
        </div>
      ))}
    </dl>
  );

  return (
    <>
      <AccountPageHeader title={t('business.title')} description={t('business.intro')} />

      {status === 'pending' ? (
        <div className="space-y-6">
          <Alert tone="warning" role="status" title={t('business.pending.title')}>
            <span className="flex items-start gap-2">
              <Hourglass className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {t('business.pending.text')}
            </span>
          </Alert>
          <Section title={t('business.submittedDetails')}>{detailList}</Section>
        </div>
      ) : null}

      {status === 'approved' ? (
        <div className="space-y-6">
          <Alert tone="success" role="status" title={t('business.approved.title')}>
            <span className="flex items-start gap-2">
              <BadgeCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {t('business.approved.text')}
            </span>
          </Alert>
          {/* credit is optional: shown only when the admin has granted it */}
          {Number(profile.credit_limit) > 0 || profile.credit_terms_days > 0 ? (
            <Section title={t('business.credit.title')}>
              <dl className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
                {Number(profile.credit_limit) > 0 ? (
                  <div>
                    <dt className="text-xs text-muted-foreground">{t('business.credit.limit')}</dt>
                    <dd className="font-display text-2xl font-medium tabular-nums">
                      {formatINR(Number(profile.credit_limit))}
                    </dd>
                  </div>
                ) : null}
                {profile.credit_terms_days > 0 ? (
                  <div>
                    <dt className="text-xs text-muted-foreground">{t('business.credit.terms')}</dt>
                    <dd className="font-display text-2xl font-medium">
                      {t('business.credit.net', { days: profile.credit_terms_days })}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </Section>
          ) : null}
          <Section title={t('business.submittedDetails')}>{detailList}</Section>
          <div className="flex flex-wrap gap-3">
            <Button asChild variant="brand">
              <Link href="/products">{t('business.approved.browse')}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/bulk-order">{t('business.approved.quote')}</Link>
            </Button>
          </div>
        </div>
      ) : null}

      {status === 'none' || status === 'rejected' ? (
        <div className="space-y-6">
          {status === 'rejected' ? (
            <Alert tone="danger" role="status" title={t('business.rejected.title')}>
              {t('business.rejected.text')}
            </Alert>
          ) : (
            <ul className="grid gap-3 text-sm sm:grid-cols-3">
              {(['pricing', 'checkout', 'credit'] as const).map((key) => (
                <li key={key} className="rounded-lg border border-border bg-card p-4">
                  <p className="font-semibold">{t(`business.benefits.${key}.title`)}</p>
                  <p className="mt-1 text-muted-foreground">{t(`business.benefits.${key}.text`)}</p>
                </li>
              ))}
            </ul>
          )}
          <Section title={t('business.formTitle')} description={t('business.formIntro')}>
            <BusinessForm
              reapply={status === 'rejected'}
              initial={{
                business_name: profile.business_name,
                gst_number: profile.gst_number,
                pan: profile.pan,
                business_type: profile.business_type,
                city: profile.city,
                state: profile.state,
                expected_monthly_volume: profile.expected_monthly_volume,
              }}
            />
          </Section>
        </div>
      ) : null}
    </>
  );
}
