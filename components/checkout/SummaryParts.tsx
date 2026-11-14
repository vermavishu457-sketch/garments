'use client';

import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import type { CheckoutSummary } from '@/lib/checkout/types';
import type { Locale } from '@/lib/i18n/routing';
import { cn, formatDate, formatINR } from '@/lib/utils';

const money = (value: number) => formatINR(value, { paise: !Number.isInteger(value) });

export function SummaryItems({ summary }: { summary: CheckoutSummary }) {
  const t = useTranslations('checkout');
  return (
    <ul className="divide-y divide-border">
      {summary.lines.map((line) => (
        <li key={line.id} className="flex gap-3 py-3 first:pt-0">
          <span className="relative block size-14 shrink-0 overflow-hidden rounded-md bg-paper-200">
            {line.image ? (
              <Image
                src={line.image}
                alt=""
                fill
                sizes="56px"
                unoptimized={line.image.endsWith('.svg')}
                className="object-cover"
              />
            ) : null}
          </span>
          <div className="min-w-0 flex-1 text-sm">
            <p className="truncate font-medium">{line.name}</p>
            <p className="text-muted-foreground">
              {line.variantLabel} · {t('summary.qty', { qty: line.qty })}
            </p>
            {line.outOfStock ? (
              <p className="text-xs font-medium text-destructive">{t('summary.outOfStock')}</p>
            ) : line.madeToOrder ? (
              <p className="text-xs text-muted-foreground">{t('summary.madeToOrder')}</p>
            ) : null}
          </div>
          <p className="shrink-0 text-sm font-medium tabular-nums">
            {line.unitPrice > 0 ? money(line.lineValue) : t('summary.onQuote')}
          </p>
        </li>
      ))}
    </ul>
  );
}

function Row({
  label,
  value,
  strong,
  muted,
  hint,
}: {
  label: string;
  value: string;
  strong?: boolean;
  muted?: boolean;
  hint?: string | null;
}) {
  return (
    <div className={cn('flex items-baseline justify-between gap-4', strong && 'text-base font-semibold')}>
      <dt className={cn(muted && 'text-muted-foreground')}>
        {label}
        {hint ? <span className="block text-xs font-normal text-muted-foreground">{hint}</span> : null}
      </dt>
      <dd className="shrink-0 tabular-nums">{value}</dd>
    </div>
  );
}

/** Customer-facing totals: what the items cost, what is added / taken off, what is payable. */
export function SummaryTotals({ summary }: { summary: CheckoutSummary }) {
  const t = useTranslations('checkout');
  const b2b = summary.channel === 'b2b';
  const { shipping } = summary;
  const shippingValue = !shipping.serviceable
    ? '—'
    : shipping.isFree
      ? t('summary.free')
      : money(shipping.charge);
  return (
    <dl className="space-y-2 text-sm">
      <Row
        label={t(b2b ? 'summary.itemsExGst' : 'summary.items', { count: summary.itemCount })}
        value={money(summary.itemsValue)}
        muted
      />
      {summary.charges > 0 ? (
        <Row label={t('summary.customization')} value={money(summary.charges)} muted />
      ) : null}
      {summary.discount > 0 ? (
        <Row
          label={t('summary.discount', { code: summary.coupon?.code ?? '' })}
          value={`− ${money(summary.discount)}`}
          muted
        />
      ) : null}
      <Row
        label={t(b2b ? 'summary.freight' : 'summary.shipping')}
        value={shippingValue}
        hint={shipping.known ? null : t('summary.shippingEstimate')}
        muted
      />
      {summary.codFee > 0 ? <Row label={t('summary.codFee')} value={money(summary.codFee)} muted /> : null}
      {b2b ? <Row label={t('summary.gst')} value={money(summary.tax.gst)} muted /> : null}
      <div className="border-t border-border pt-3">
        <Row
          label={t('summary.total')}
          value={money(summary.total)}
          hint={b2b ? null : t('summary.inclGst', { gst: money(summary.tax.gst) })}
          strong
        />
      </div>
      {b2b && summary.advanceDue < summary.total ? (
        <div className="space-y-2 rounded-lg bg-brand-soft px-3 py-2.5">
          <Row
            label={t('summary.advanceNow', { percent: summary.advancePercent })}
            value={money(summary.advanceDue)}
            strong
          />
          <Row
            label={t('summary.balanceLater')}
            value={money(Math.max(0, summary.total - summary.advanceDue))}
            muted
          />
        </div>
      ) : null}
    </dl>
  );
}

/** GST breakup for the review step: taxable value, CGST + SGST or IGST by place of supply. */
export function TaxBreakup({ summary }: { summary: CheckoutSummary }) {
  const t = useTranslations('checkout');
  const { tax } = summary;
  return (
    <div className="rounded-lg border border-border bg-paper-100/60 p-4">
      <p className="text-sm font-semibold">{t('tax.title')}</p>
      <dl className="mt-3 space-y-1.5 text-sm">
        <Row label={t('tax.taxable')} value={money(tax.taxable)} muted />
        {tax.isInterState ? (
          <Row label={t('tax.igst')} value={money(tax.igst)} muted />
        ) : (
          <>
            <Row label={t('tax.cgst')} value={money(tax.cgst)} muted />
            <Row label={t('tax.sgst')} value={money(tax.sgst)} muted />
          </>
        )}
        <div className="border-t border-border pt-2">
          <Row label={t('tax.total')} value={money(summary.total)} strong />
        </div>
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">
        {tax.placeOfSupply
          ? t(tax.isInterState ? 'tax.noteInter' : 'tax.noteIntra', { state: tax.placeOfSupply })
          : t('tax.noteUnknown')}
      </p>
    </div>
  );
}

/** Standard delivery card: charge, free-shipping progress and the estimated delivery window. */
export function ShippingMethod({ summary }: { summary: CheckoutSummary }) {
  const t = useTranslations('checkout');
  const locale = useLocale() as Locale;
  const { shipping } = summary;
  const b2b = summary.channel === 'b2b';
  const showEta = shipping.known && shipping.serviceable && !b2b && !summary.hasMadeToOrder;
  return (
    <div
      className={cn(
        'rounded-lg border p-4',
        shipping.serviceable ? 'border-ink bg-card' : 'border-destructive/40 bg-red-50',
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-semibold">{t(b2b ? 'shipping.transport' : 'shipping.standard')}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {!shipping.serviceable
              ? t('shipping.unserviceable')
              : showEta
                ? t('shipping.eta', {
                    from: formatDate(shipping.etaMin, locale, 'medium'),
                    to: formatDate(shipping.etaMax, locale, 'medium'),
                  })
                : b2b || summary.hasMadeToOrder
                  ? t('shipping.afterProduction')
                  : t('shipping.enterPincode')}
          </p>
        </div>
        {shipping.serviceable ? (
          <p className="shrink-0 font-semibold tabular-nums">
            {shipping.isFree ? t('summary.free') : money(shipping.charge)}
          </p>
        ) : null}
      </div>
      {shipping.serviceable &&
      !shipping.isFree &&
      shipping.freeAbove !== null &&
      shipping.amountToFree > 0 ? (
        <p className="mt-3 rounded-md bg-brand-soft px-3 py-2 text-xs font-medium text-brand-strong">
          {t('shipping.addForFree', { amount: money(shipping.amountToFree) })}
        </p>
      ) : null}
      {shipping.isFree && shipping.freeAbove !== null ? (
        <p className="mt-3 text-xs font-medium text-emerald-800">
          {t('shipping.freeUnlocked', { amount: money(shipping.freeAbove) })}
        </p>
      ) : null}
    </div>
  );
}
