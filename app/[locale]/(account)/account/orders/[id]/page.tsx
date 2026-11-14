import { Download, RotateCcw } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CancelOrderForm, FeedbackForm, ReturnRequestForm } from '@/components/account/OrderActions';
import { AccountPageHeader, Section } from '@/components/account/ui';
import { OrderItems, OrderTotals, ProductionProgress, ShipmentCard } from '@/components/orders/OrderParts';
import { OrderTimeline } from '@/components/orders/OrderTimeline';
import { OrderStatusBadge, ToneBadge } from '@/components/orders/StatusBadge';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/misc';
import { getOrderDetail } from '@/lib/account/data';
import { isOpenReturn, payCta, returnWindow } from '@/lib/account/order-rules';
import { requireUser } from '@/lib/auth/session';
import { getProductsByIds } from '@/lib/data/catalog';
import { getSiteSettings } from '@/lib/data/settings';
import { invoiceUrl } from '@/lib/documents/urls';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { customerCanCancel, type StatusTone } from '@/lib/orders/state-machine';
import { formatDate, formatINR } from '@/lib/utils';
import { addressSnapshotSchema, formatAddress } from '@/lib/validation/india';
import type { Enums, Json } from '@/types/database';

type Props = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: 'account' });
  return { title: t('order.metaTitle') };
}

const PAYMENT_TONE: Record<Enums<'payment_status'>, StatusTone> = {
  created: 'neutral',
  pending: 'warning',
  captured: 'success',
  failed: 'danger',
  rejected: 'danger',
  refunded: 'neutral',
};

const RETURN_TONE: Record<Enums<'return_status'>, StatusTone> = {
  requested: 'warning',
  approved: 'info',
  rejected: 'danger',
  received: 'info',
  refunded: 'success',
  exchanged: 'success',
  closed: 'neutral',
};

/**
 * /account/orders/[id] — everything about one order: timeline, production, shipments,
 * items, totals, payments, addresses, documents, and what the customer can do next
 * (pay, cancel, return / exchange / defect claim, feedback, reorder).
 * Read as the signed-in user (RLS) and filtered on their id → someone else's order is a 404.
 */
export default async function OrderDetailPage({ params }: Props) {
  const { locale: rawLocale, id } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const user = await requireUser();
  const [detail, settings, t] = await Promise.all([
    getOrderDetail(user.id, id),
    getSiteSettings(),
    getTranslations('account'),
  ]);
  if (!detail) notFound();
  const { order, items, events, payments, shipments, productionJob, returns, feedback, deliveredAt } = detail;

  const pay = payCta(order);
  const canCancel = customerCanCancel(order.status, order.channel);
  const returnPolicy = returnWindow({
    status: order.status,
    channel: order.channel,
    deliveredAt,
    windowDays: settings.commerce.return_window_days,
  });
  const hasOpenReturn = returns.some((r) => isOpenReturn(r.status));
  const verifying = payments.some((p) => p.status === 'pending');

  // Reorder: link to the products that are still published (the product page adds to the right cart).
  const productIds = [...new Set(items.map((i) => i.product_id).filter((v): v is string => Boolean(v)))];
  const reorderProducts =
    productIds.length > 0 ? await getProductsByIds(productIds, locale).catch(() => []) : [];

  const documents = [
    order.gst_invoice_number
      ? { label: t('invoices.tax'), number: order.gst_invoice_number, href: invoiceUrl(order.id, 'tax') }
      : null,
    order.proforma_number
      ? {
          label: t('invoices.proforma'),
          number: order.proforma_number,
          href: invoiceUrl(order.id, 'proforma'),
        }
      : null,
  ].filter((doc): doc is { label: string; number: string; href: string } => doc !== null);

  return (
    <>
      <AccountPageHeader
        back={{ href: '/account/orders', label: t('order.back') }}
        title={t('order.title', { number: order.order_number })}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <OrderStatusBadge status={order.status} locale={locale} />
            <span>{t('order.placedOn', { date: formatDate(order.created_at, locale, 'long') })}</span>
            <span>· {t(`orders.channel.${order.channel}`)}</span>
          </span>
        }
        action={
          pay ? (
            <Button asChild variant="brand" size="lg">
              <Link href={`/checkout/pay/${order.id}`}>
                {t(pay === 'balance' ? 'order.payBalance' : 'order.payNow', {
                  amount: formatINR(Number(order.balance_due)),
                })}
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="space-y-6">
        {verifying || order.status === 'payment_verification' ? (
          <Alert tone="warning" role="status" title={t('order.verifyingTitle')}>
            {t('order.verifyingText', { hours: settings.commerce.payment_reconcile_hours })}
          </Alert>
        ) : null}
        {order.status === 'cancelled' && order.cancelled_reason ? (
          <Alert tone="danger" title={t('order.cancelledTitle')}>
            {order.cancelled_reason}
          </Alert>
        ) : null}
        {order.payment_method === 'cod' && Number(order.balance_due) > 0 && order.status !== 'cancelled' ? (
          <Alert tone="info">{t('order.codNote', { amount: formatINR(Number(order.balance_due)) })}</Alert>
        ) : null}

        <Section
          title={t('order.timeline.title')}
          description={
            order.expected_dispatch_date &&
            !['delivered', 'cancelled', 'returned', 'refunded'].includes(order.status)
              ? t('order.expectedDispatch', { date: formatDate(order.expected_dispatch_date, locale) })
              : undefined
          }
        >
          <OrderTimeline
            status={order.status}
            channel={order.channel}
            madeToOrder={Boolean(productionJob)}
            events={events}
            locale={locale}
          />
        </Section>

        {productionJob ? (
          <Section title={t('order.production.title')}>
            <ProductionProgress job={productionJob} locale={locale} />
          </Section>
        ) : null}

        {shipments.length > 0 ? (
          <Section title={t('order.shipment.title')}>
            <div className="space-y-4">
              {shipments.map((shipment) => (
                <ShipmentCard key={shipment.id} shipment={shipment} locale={locale} />
              ))}
            </div>
          </Section>
        ) : null}

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <Section title={t('order.items.title', { count: items.length })}>
            <OrderItems items={items} locale={locale} />
            {order.customer_notes ? (
              <p className="mt-4 border-t border-border pt-4 text-sm">
                <span className="font-medium">{t('order.notes')}: </span>
                <span className="text-muted-foreground">{order.customer_notes}</span>
              </p>
            ) : null}
          </Section>
          <Section title={t('order.totals.title')}>
            <OrderTotals order={order} locale={locale} />
            {order.payment_terms || order.credit_due_date ? (
              <p className="mt-4 border-t border-border pt-4 text-sm text-muted-foreground">
                {[
                  order.payment_terms,
                  order.credit_due_date
                    ? t('order.creditDue', { date: formatDate(order.credit_due_date, locale) })
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            ) : null}
          </Section>
        </div>

        <Section title={t('order.payments.title')}>
          {payments.length > 0 ? (
            <ul className="divide-y divide-border">
              {payments.map((payment) => (
                <li
                  key={payment.id}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 text-sm">
                    <p className="font-medium">
                      {t(`order.paymentMethod.${payment.method}`)} ·{' '}
                      {t(`order.payments.kind.${payment.kind}`)}
                    </p>
                    <p className="text-muted-foreground">
                      {formatDate(payment.paid_at ?? payment.created_at, locale, 'datetime')}
                      {payment.utr_number ? ` · ${t('order.payments.utr')} ${payment.utr_number}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <ToneBadge tone={PAYMENT_TONE[payment.status]}>
                      {t(`order.payments.status.${payment.status}`)}
                    </ToneBadge>
                    <p className="font-semibold tabular-nums">
                      {formatINR(Number(payment.amount), { paise: true })}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t('order.payments.none')}</p>
          )}
        </Section>

        <div className="grid gap-6 md:grid-cols-2">
          <AddressCard title={t('order.shippingAddress')} value={order.shipping_address} />
          <AddressCard
            title={t('order.billingAddress')}
            value={order.billing_address ?? order.shipping_address}
            gstLabel={t('order.gstin')}
            gstNumber={order.buyer_gst_number}
          />
        </div>

        <Section title={t('order.documents.title')}>
          {documents.length > 0 ? (
            <ul className="flex flex-wrap gap-3">
              {documents.map((doc) => (
                <li key={doc.href}>
                  <Button asChild variant="outline">
                    {/* API route: plain <a>, opens the PDF in a new tab */}
                    <a href={doc.href} target="_blank" rel="noopener noreferrer">
                      <Download aria-hidden="true" />
                      {doc.label} · {doc.number}
                    </a>
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t('order.documents.none')}</p>
          )}
        </Section>

        {reorderProducts.length > 0 ? (
          <Section
            title={
              <span className="inline-flex items-center gap-2">
                <RotateCcw className="size-4" aria-hidden="true" />
                {t('order.reorder.title')}
              </span>
            }
            description={t('order.reorder.text')}
          >
            <ul className="flex flex-wrap gap-2">
              {reorderProducts.map((product) => (
                <li key={product.id}>
                  <Button asChild variant="outline">
                    <Link href={product.href}>{product.name}</Link>
                  </Button>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}

        {returns.length > 0 ? (
          <Section title={t('order.return.historyTitle')}>
            <ul className="divide-y divide-border">
              {returns.map((request) => (
                <li key={request.id} className="py-3 text-sm first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">
                      {t(`order.return.kinds.${request.type}`)} · {formatDate(request.created_at, locale)}
                    </p>
                    <ToneBadge tone={RETURN_TONE[request.status]}>
                      {t(`order.return.status.${request.status}`)}
                    </ToneBadge>
                  </div>
                  <p className="mt-1 text-muted-foreground">{request.reason}</p>
                  {request.resolution_notes ? <p className="mt-1">{request.resolution_notes}</p> : null}
                </li>
              ))}
            </ul>
          </Section>
        ) : null}

        {returnPolicy.open && !hasOpenReturn ? (
          <Section
            id="return"
            title={t('order.return.title')}
            description={
              returnPolicy.deadline
                ? t('order.return.until', { date: formatDate(returnPolicy.deadline, locale) })
                : undefined
            }
          >
            <ReturnRequestForm
              orderId={order.id}
              kinds={returnPolicy.kinds}
              items={items.map((item) => ({
                id: item.id,
                name: item.name,
                variantLabel: item.variant_label,
                qty: item.qty,
              }))}
            />
          </Section>
        ) : null}

        {order.status === 'delivered' ? (
          <Section id="feedback" title={t('order.feedback.title')}>
            {feedback ? (
              <p className="text-sm text-muted-foreground">
                {t('order.feedback.thanks', { rating: feedback.rating })}
              </p>
            ) : (
              <FeedbackForm orderId={order.id} />
            )}
          </Section>
        ) : null}

        {canCancel ? (
          <Section id="cancel" title={t('order.cancel.title')} description={t('order.cancel.text')}>
            <CancelOrderForm orderId={order.id} />
          </Section>
        ) : null}
      </div>
    </>
  );
}

/** Address snapshot stored on the order (jsonb → parsed; nothing is shown for an unknown shape). */
function AddressCard({
  title,
  value,
  gstLabel,
  gstNumber,
}: {
  title: string;
  value: Json;
  gstLabel?: string;
  gstNumber?: string | null;
}) {
  const parsed = addressSnapshotSchema.safeParse(value);
  if (!parsed.success) return null;
  const address = parsed.data;
  const gst = gstNumber ?? address.gst_number;
  return (
    <Section title={title}>
      <address className="text-sm not-italic leading-relaxed">
        <p className="font-medium">{address.business_name || address.name}</p>
        {address.business_name ? <p>{address.name}</p> : null}
        <p className="text-muted-foreground">{formatAddress(address)}</p>
        <p className="text-muted-foreground">+91 {address.phone}</p>
        {gst && gstLabel ? (
          <p className="mt-1 text-muted-foreground">
            {gstLabel}: {gst}
          </p>
        ) : null}
      </address>
    </Section>
  );
}
