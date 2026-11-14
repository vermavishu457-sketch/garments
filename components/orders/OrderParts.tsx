import { ExternalLink } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { SiteImage } from '@/components/blocks/shared/SiteImage';
import type { Locale } from '@/lib/i18n/routing';
import { PRODUCTION_LABELS, PRODUCTION_STAGES, type StatusTone } from '@/lib/orders/state-machine';
import { cn, formatDate, formatINR } from '@/lib/utils';
import type { Enums, Tables } from '@/types/database';
import { ToneBadge } from './StatusBadge';

/** CONTRACT (implemented by the account module; also used by /track, order confirmation and e-mails' web views). */

/* jsonb columns are untyped: parse before use, show nothing when the shape is unknown. */
const customizationSchema = z
  .object({
    logo: z.enum(['none', 'print', 'embroidery']).optional(),
    woven_label: z.boolean().optional(),
    hang_tag: z.boolean().optional(),
    custom_packaging: z.boolean().optional(),
    notes: z.string().optional(),
  })
  .passthrough();

const trackingEventsSchema = z.array(
  z.object({
    at: z.string(),
    status: z.string(),
    location: z.string().nullish(),
    description: z.string().nullish(),
  }),
);

/** Line items with image, variant, qty, unit price and customization summary. */
export async function OrderItems({ items, locale }: { items: Tables<'order_items'>[]; locale: Locale }) {
  const t = await getTranslations({ locale, namespace: 'account' });
  return (
    <ul className="divide-y divide-border">
      {items.map((item) => {
        const custom = customizationSchema.safeParse(item.customization);
        const c = custom.success ? custom.data : {};
        const chips = [
          c.logo === 'print' ? t('order.items.logoPrint') : null,
          c.logo === 'embroidery' ? t('order.items.logoEmbroidery') : null,
          c.woven_label ? t('order.items.wovenLabel') : null,
          c.hang_tag ? t('order.items.hangTag') : null,
          c.custom_packaging ? t('order.items.customPackaging') : null,
        ].filter((chip): chip is string => Boolean(chip));
        return (
          <li key={item.id} className="flex gap-4 py-4 first:pt-0 last:pb-0">
            <div className="relative size-16 shrink-0 overflow-hidden rounded-md border border-border bg-secondary sm:size-20">
              <SiteImage image={item.image ? { url: item.image, alt: '' } : null} sizes="80px" quality={60} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                <p className="font-semibold leading-snug">{item.name}</p>
                <p className="font-semibold tabular-nums">{formatINR(Number(item.line_total))}</p>
              </div>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {[item.variant_label, item.sku ? `${t('order.items.sku')} ${item.sku}` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <p className="mt-1 text-sm tabular-nums">
                {t('order.items.qtyPrice', { qty: item.qty, price: formatINR(Number(item.unit_price)) })}
                {Number(item.gst_percent) > 0 ? (
                  <span className="text-muted-foreground">
                    {' '}
                    · {t('order.items.plusGst', { percent: Number(item.gst_percent) })}
                  </span>
                ) : null}
              </p>
              {chips.length > 0 || c.notes ? (
                <div className="mt-2 space-y-1.5">
                  {chips.length > 0 ? (
                    <ul className="flex flex-wrap gap-1.5" aria-label={t('order.items.customization')}>
                      {chips.map((chip) => (
                        <li
                          key={chip}
                          className="rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand-strong"
                        >
                          {chip}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {c.notes ? <p className="text-xs text-muted-foreground">{c.notes}</p> : null}
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Totals with tax breakup (CGST+SGST or IGST), paid and balance due. */
export async function OrderTotals({
  order,
  locale,
}: {
  order: Pick<
    Tables<'orders'>,
    | 'subtotal'
    | 'discount'
    | 'coupon_code'
    | 'shipping_charge'
    | 'cod_fee'
    | 'cgst_amount'
    | 'sgst_amount'
    | 'igst_amount'
    | 'gst_amount'
    | 'total'
    | 'amount_paid'
    | 'amount_refunded'
    | 'balance_due'
    | 'channel'
    | 'advance_due'
    | 'payment_method'
  >;
  locale: Locale;
}) {
  const t = await getTranslations({ locale, namespace: 'account' });
  const n = (value: number | null) => Number(value ?? 0);
  const money = (value: number | null) => formatINR(n(value), { paise: true });
  const rows: Array<{ label: string; value: string; muted?: boolean }> = [
    { label: t('order.totals.subtotal'), value: money(order.subtotal) },
  ];
  if (n(order.discount) > 0) {
    rows.push({
      label: order.coupon_code
        ? t('order.totals.discountCoupon', { code: order.coupon_code })
        : t('order.totals.discount'),
      value: `− ${money(order.discount)}`,
    });
  }
  rows.push({
    label: t('order.totals.shipping'),
    value: n(order.shipping_charge) > 0 ? money(order.shipping_charge) : t('order.totals.free'),
  });
  if (n(order.cod_fee) > 0) rows.push({ label: t('order.totals.codFee'), value: money(order.cod_fee) });
  // Same state as the seller → CGST + SGST; other states → IGST (decided when the order was placed).
  if (n(order.igst_amount) > 0) {
    rows.push({ label: t('order.totals.igst'), value: money(order.igst_amount), muted: true });
  } else {
    if (n(order.cgst_amount) > 0)
      rows.push({ label: t('order.totals.cgst'), value: money(order.cgst_amount), muted: true });
    if (n(order.sgst_amount) > 0)
      rows.push({ label: t('order.totals.sgst'), value: money(order.sgst_amount), muted: true });
  }

  const showAdvance =
    order.channel === 'b2b' && n(order.advance_due) > 0 && n(order.advance_due) < n(order.total);

  return (
    <dl className="space-y-2 text-sm">
      {rows.map((row) => (
        <div key={row.label} className="flex items-baseline justify-between gap-4">
          <dt className={row.muted ? 'text-muted-foreground' : undefined}>{row.label}</dt>
          <dd className="tabular-nums">{row.value}</dd>
        </div>
      ))}
      <div className="flex items-baseline justify-between gap-4 border-t border-border pt-3 text-base font-semibold">
        <dt>{t('order.totals.total')}</dt>
        <dd className="tabular-nums">{money(order.total)}</dd>
      </div>
      {showAdvance ? (
        <div className="flex items-baseline justify-between gap-4 text-muted-foreground">
          <dt>{t('order.totals.advance')}</dt>
          <dd className="tabular-nums">{money(order.advance_due)}</dd>
        </div>
      ) : null}
      <div className="flex items-baseline justify-between gap-4">
        <dt>{t('order.totals.paid')}</dt>
        <dd className="tabular-nums">{money(order.amount_paid)}</dd>
      </div>
      {n(order.amount_refunded) > 0 ? (
        <div className="flex items-baseline justify-between gap-4">
          <dt>{t('order.totals.refunded')}</dt>
          <dd className="tabular-nums">{money(order.amount_refunded)}</dd>
        </div>
      ) : null}
      <div
        className={cn(
          'flex items-baseline justify-between gap-4 font-semibold',
          n(order.balance_due) > 0 ? 'text-brand-strong' : 'text-foreground',
        )}
      >
        <dt>{t('order.totals.balance')}</dt>
        <dd className="tabular-nums">{money(order.balance_due)}</dd>
      </div>
      {order.payment_method ? (
        <div className="flex items-baseline justify-between gap-4 border-t border-border pt-3 text-muted-foreground">
          <dt>{t('order.totals.method')}</dt>
          <dd>{t(`order.paymentMethod.${order.payment_method}`)}</dd>
        </div>
      ) : null}
    </dl>
  );
}

const SHIPMENT_TONE: Record<Enums<'shipment_status'>, StatusTone> = {
  pending: 'neutral',
  label_created: 'neutral',
  pickup_scheduled: 'info',
  in_transit: 'info',
  out_for_delivery: 'info',
  delivered: 'success',
  delivery_failed: 'danger',
  rto_initiated: 'warning',
  rto_delivered: 'warning',
  cancelled: 'neutral',
};

/** Courier / transporter, AWB or LR number, tracking link and tracking events. */
export async function ShipmentCard({ shipment, locale }: { shipment: Tables<'shipments'>; locale: Locale }) {
  const t = await getTranslations({ locale, namespace: 'account' });
  const isTransport = shipment.mode === 'transport';
  const parsed = trackingEventsSchema.safeParse(shipment.tracking_events);
  const events = (parsed.success ? parsed.data : []).sort((a, b) => b.at.localeCompare(a.at));
  // only ever link out to a real web address (the column is free text from the courier API / staff)
  const trackingUrl =
    shipment.tracking_url && /^https?:\/\//i.test(shipment.tracking_url) ? shipment.tracking_url : null;

  const facts: Array<{ label: string; value: string }> = (
    isTransport
      ? [
          { label: t('order.shipment.transporter'), value: shipment.transporter_name },
          { label: t('order.shipment.lr'), value: shipment.lr_number },
          { label: t('order.shipment.eway'), value: shipment.eway_bill_number },
        ]
      : [
          { label: t('order.shipment.courier'), value: shipment.courier },
          { label: t('order.shipment.awb'), value: shipment.awb },
        ]
  )
    .concat([
      { label: t('order.shipment.shippedOn'), value: formatDate(shipment.shipped_at, locale) || null },
      { label: t('order.shipment.deliveredOn'), value: formatDate(shipment.delivered_at, locale) || null },
    ])
    .filter((fact): fact is { label: string; value: string } => Boolean(fact.value));

  const renderEvent = (event: (typeof events)[number], i: number) => (
    <li key={`${event.at}-${i}`} className="grid gap-0.5 text-sm sm:grid-cols-[11rem_1fr] sm:gap-4">
      <time dateTime={event.at} className="text-xs text-muted-foreground sm:pt-0.5 sm:text-sm">
        {formatDate(event.at, locale, 'datetime') || event.at}
      </time>
      <p>
        <span className="font-medium">{event.description || event.status}</span>
        {event.location ? <span className="text-muted-foreground"> · {event.location}</span> : null}
      </p>
    </li>
  );

  return (
    <div className="rounded-lg border border-border p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-semibold">
          {isTransport ? t('order.shipment.byTransport') : t('order.shipment.byCourier')}
        </p>
        <ToneBadge tone={SHIPMENT_TONE[shipment.status]}>
          {t(`order.shipment.status.${shipment.status}`)}
        </ToneBadge>
      </div>

      {facts.length > 0 ? (
        <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt className="text-xs text-muted-foreground">{fact.label}</dt>
              <dd className="font-medium [overflow-wrap:anywhere]">{fact.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">{t('order.shipment.detailsSoon')}</p>
      )}

      {shipment.status === 'delivery_failed' && shipment.failure_reason ? (
        <p className="mt-3 text-sm text-destructive">{shipment.failure_reason}</p>
      ) : null}

      {trackingUrl ? (
        <a
          href={trackingUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-strong underline-offset-4 hover:underline"
        >
          {t('order.shipment.track')}
          <ExternalLink className="size-3.5" aria-hidden="true" />
        </a>
      ) : null}

      {events.length > 0 ? (
        <div className="mt-4 border-t border-border pt-4">
          <ol className="space-y-2.5">{events.slice(0, 4).map(renderEvent)}</ol>
          {events.length > 4 ? (
            <details className="mt-2.5">
              <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-brand-strong">
                {t('order.shipment.moreEvents', { count: events.length - 4 })}
              </summary>
              <ol className="mt-1 space-y-2.5">{events.slice(4).map(renderEvent)}</ol>
            </details>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Production stage + progress bar for B2B / made-to-order orders. */
export async function ProductionProgress({
  job,
  locale,
}: {
  job: Tables<'production_jobs'>;
  locale: Locale;
}) {
  const t = await getTranslations({ locale, namespace: 'account' });
  const percent = Math.min(100, Math.max(0, Math.round(job.progress_percent)));
  const stageIndex = PRODUCTION_STAGES.indexOf(job.status);
  const labelId = `production-${job.id}`;

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p id={labelId} className="font-semibold">
          {t('order.production.stage', { stage: PRODUCTION_LABELS[job.status][locale] })}
        </p>
        <p className="text-sm tabular-nums text-muted-foreground">
          {t('order.production.percent', { percent })}
        </p>
      </div>
      <div
        role="progressbar"
        aria-labelledby={labelId}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="mt-3 h-2.5 overflow-hidden rounded-full bg-secondary"
      >
        <div className="h-full rounded-full bg-brand" style={{ width: `${percent}%` }} />
      </div>

      <ol className="mt-4 flex flex-wrap gap-x-1.5 gap-y-2 text-xs">
        {PRODUCTION_STAGES.map((stage, i) => (
          <li
            key={stage}
            aria-current={i === stageIndex ? 'step' : undefined}
            className={cn(
              'rounded-full border px-2.5 py-1 font-semibold',
              i < stageIndex && 'border-transparent bg-ink text-paper',
              i === stageIndex && 'border-brand bg-brand-soft text-brand-strong',
              i > stageIndex && 'border-border text-muted-foreground',
            )}
          >
            {PRODUCTION_LABELS[stage][locale]}
          </li>
        ))}
      </ol>

      {job.planned_end || job.actual_end ? (
        <p className="mt-4 text-sm text-muted-foreground">
          {job.actual_end
            ? t('order.production.completedOn', { date: formatDate(job.actual_end, locale) })
            : t('order.production.plannedEnd', { date: formatDate(job.planned_end, locale) })}
        </p>
      ) : null}
      {job.notes ? <p className="mt-2 text-sm">{job.notes}</p> : null}
    </div>
  );
}
