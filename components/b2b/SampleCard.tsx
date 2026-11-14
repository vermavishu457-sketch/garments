import { getTranslations } from 'next-intl/server';
import QRCode from 'qrcode';
import { Badge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/misc';
import { getSiteSettings } from '@/lib/data/settings';
import type { Locale } from '@/lib/i18n/routing';
import type { Sample } from '@/lib/quotes/access';
import { formatDate, formatINR, round2 } from '@/lib/utils';
import { SamplePaymentForm, SampleResponseForm } from './SampleForms';
import { SAMPLE_STATUS_VARIANT } from './status';

export type SampleWithPayment = Sample & { paymentStatus: 'none' | 'pending' | 'captured' | 'rejected' };

/**
 * One sample: status, charges, how to pay (bank / UPI details from Site settings
 * + UTR form) and approve / reject once it has been dispatched.
 */
export async function SampleCard({
  sample,
  locale,
  token,
}: {
  sample: SampleWithPayment;
  locale: Locale;
  /** guest quote token (omit in the account area) */
  token?: string;
}) {
  const [t, settings] = await Promise.all([getTranslations('b2b.sample'), getSiteSettings()]);
  const { bank, brand } = settings;
  const total = round2(Number(sample.sample_charge) + Number(sample.shipping_charge));
  const awaitingPayment = sample.status === 'requested' && total > 0;
  const hasBank = Boolean(bank.account_number || bank.upi_id);

  let qr: string | null = null;
  if (awaitingPayment && sample.paymentStatus !== 'pending' && bank.upi_id) {
    const upi = `upi://pay?pa=${encodeURIComponent(bank.upi_id)}&pn=${encodeURIComponent(
      bank.account_name || brand.name,
    )}&am=${total.toFixed(2)}&cu=INR&tn=${encodeURIComponent(sample.sample_number)}`;
    qr = await QRCode.toString(upi, { type: 'svg', margin: 1, width: 148 }).catch(() => null);
  }

  return (
    <article className="rounded-lg border border-border p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-sans text-base font-semibold tracking-normal">{sample.product_name}</h3>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {[
              sample.sample_number,
              formatDate(sample.created_at, locale),
              sample.variant_label,
              t('pieces', { count: sample.qty }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <Badge variant={SAMPLE_STATUS_VARIANT[sample.status]}>{t(`status.${sample.status}`)}</Badge>
      </div>

      <dl className="mt-4 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
        <div className="flex justify-between gap-3 sm:block">
          <dt className="text-muted-foreground">{t('charge')}</dt>
          <dd className="font-medium tabular-nums">{formatINR(Number(sample.sample_charge))}</dd>
        </div>
        <div className="flex justify-between gap-3 sm:block">
          <dt className="text-muted-foreground">{t('shipping')}</dt>
          <dd className="font-medium tabular-nums">{formatINR(Number(sample.shipping_charge))}</dd>
        </div>
        <div className="flex justify-between gap-3 sm:block">
          <dt className="text-muted-foreground">{t('total')}</dt>
          <dd className="font-semibold tabular-nums">{formatINR(total)}</dd>
        </div>
      </dl>
      {total > 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">
          {sample.refundable_against_order ? t('refundable') : t('notRefundable')}
        </p>
      ) : null}

      {sample.courier || sample.awb ? (
        <p className="mt-3 text-sm">
          {t('tracking')}:{' '}
          <span className="font-medium">{[sample.courier, sample.awb].filter(Boolean).join(' · ')}</span>
        </p>
      ) : null}
      {sample.feedback ? (
        <p className="mt-3 text-sm text-muted-foreground">
          {t('yourFeedback')}: {sample.feedback}
        </p>
      ) : null}

      {sample.status === 'requested' && total <= 0 ? (
        <Alert tone="info" className="mt-4">
          {t('noCharge')}
        </Alert>
      ) : null}

      {awaitingPayment ? (
        sample.paymentStatus === 'pending' ? (
          <Alert tone="info" role="status" className="mt-4" title={t('verifyingTitle')}>
            {t('verifyingText')}
          </Alert>
        ) : (
          <div className="mt-4 space-y-4 rounded-lg bg-secondary/60 p-4">
            {sample.paymentStatus === 'rejected' ? (
              <Alert tone="warning">{t('paymentRejected')}</Alert>
            ) : null}
            <p className="text-sm font-semibold">{t('payTitle', { amount: formatINR(total) })}</p>
            {hasBank ? (
              <div className="flex flex-wrap items-start gap-5">
                {qr ? (
                  <div className="shrink-0">
                    {/* SVG generated on the server by the `qrcode` package from our own UPI ID */}
                    <div
                      role="img"
                      aria-label={t('qrAlt', { amount: formatINR(total) })}
                      className="size-[148px] overflow-hidden rounded-md bg-white p-1"
                      dangerouslySetInnerHTML={{ __html: qr }}
                    />
                    <p className="mt-1.5 text-center text-xs text-muted-foreground">{t('scan')}</p>
                  </div>
                ) : null}
                <dl className="grid min-w-0 flex-1 grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                  {(
                    [
                      [t('bank.upi'), bank.upi_id],
                      [t('bank.name'), bank.account_name],
                      [t('bank.account'), bank.account_number],
                      [t('bank.ifsc'), bank.ifsc],
                      [t('bank.bank'), [bank.bank_name, bank.branch].filter(Boolean).join(', ')],
                      [t('bank.reference'), sample.sample_number],
                    ] as const
                  )
                    .filter(([, value]) => value)
                    .map(([label, value]) => (
                      <div key={label} className="contents">
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd className="break-all font-medium">{value}</dd>
                      </div>
                    ))}
                </dl>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t('bankMissing')}</p>
            )}
            <SamplePaymentForm sampleId={sample.id} token={token} locale={locale} />
          </div>
        )
      ) : null}

      {sample.status === 'dispatched' ? (
        <div className="mt-4 rounded-lg bg-secondary/60 p-4">
          <p className="mb-3 text-sm font-semibold">{t('respondTitle')}</p>
          <SampleResponseForm sampleId={sample.id} token={token} locale={locale} />
        </div>
      ) : null}
    </article>
  );
}
