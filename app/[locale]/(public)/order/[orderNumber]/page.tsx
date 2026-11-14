import { CircleCheck, Clock, FileText, PackageSearch, TriangleAlert } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { WhatsAppIcon } from '@/components/blocks/shared/icons';
import { CodConfirm } from '@/components/checkout/CodConfirm';
import { OrderDetails } from '@/components/checkout/OrderDetails';
import { PaymentWatcher } from '@/components/checkout/PaymentWatcher';
import { PurchaseTracker } from '@/components/checkout/PurchaseTracker';
import { OrderStatusBadge } from '@/components/orders/StatusBadge';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/misc';
import { getSessionUser } from '@/lib/auth/session';
import { getAccessibleOrder, orderPaths } from '@/lib/checkout/access';
import { loadOrderView } from '@/lib/checkout/order-view';
import { amountDueNow, isAwaitingRecentOnlinePayment, isFreshPurchase } from '@/lib/checkout/orders';
import { getSiteSettings } from '@/lib/data/settings';
import { invoiceUrl } from '@/lib/documents/urls';
import { isSupabaseConfigured } from '@/lib/env';
import { pickMessages } from '@/lib/i18n/messages';
import { Link, redirect } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { isPaidStatus } from '@/lib/orders/state-machine';
import { noindexMetadata } from '@/lib/seo/metadata';
import { isAdminClientConfigured } from '@/lib/supabase/admin';
import { cn, formatDate, formatINR, round2, whatsappLink } from '@/lib/utils';
import { addressSnapshotSchema, formatAddress } from '@/lib/validation/india';

/**
 * /order/[orderNumber] — order confirmation ("thank you") page. Never indexed.
 * Access: the signed-in owner (or staff), or the signed link (?t=…) a guest gets after
 * checkout and in order messages. Also hosts the COD one-time-code step and watches a
 * payment that is still being confirmed.
 */
type Props = {
  params: Promise<{ locale: string; orderNumber: string }>;
  searchParams: Promise<{ t?: string | string[] }>;
};

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, orderNumber } = await params;
  const t = await getTranslations({ locale, namespace: 'checkout' });
  return noindexMetadata(t('order.metaTitle', { number: decodeURIComponent(orderNumber).slice(0, 30) }));
}

const money = (value: number) => formatINR(value, { paise: !Number.isInteger(value) });

export default async function OrderConfirmationPage({ params, searchParams }: Props) {
  const [{ locale: rawLocale, orderNumber: rawNumber }, sp] = await Promise.all([params, searchParams]);
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  if (!isSupabaseConfigured || !isAdminClientConfigured()) notFound();

  const orderNumber = decodeURIComponent(rawNumber);
  const token = (Array.isArray(sp.t) ? sp.t[0] : sp.t) ?? null;
  const user = await getSessionUser();
  const order = await getAccessibleOrder({ orderNumber }, token, user);
  if (!order) {
    if (!user) redirect({ href: `/login?next=${encodeURIComponent(`/order/${orderNumber}`)}`, locale });
    notFound();
  }

  const [t, settings, view] = await Promise.all([
    getTranslations('checkout'),
    getSiteSettings(),
    loadOrderView(order),
  ]);
  const paths = orderPaths(order, { withToken: Boolean(token) || order.user_id === null });
  const due = amountDueNow(order);
  const b2b = order.channel === 'b2b';
  const address = addressSnapshotSchema.safeParse(order.shipping_address);
  const isOwner = Boolean(user && order.user_id === user.id);

  const awaitingCod =
    order.payment_method === 'cod' && order.status === 'pending_payment' && !order.cod_confirmed_at;
  const awaitingOnline = order.status === 'pending_payment' && order.payment_method === 'razorpay';
  const awaitingTransfer = order.status === 'pending_payment' && !awaitingCod && !awaitingOnline && due > 0;
  const verifying = order.status === 'payment_verification';
  const cancelled = ['cancelled', 'refunded'].includes(order.status);
  // A payment made in the last half hour may still be on its way from the bank: keep checking.
  const watchPayment = isAwaitingRecentOnlinePayment(order);

  // "Thank you" only fits an order that is confirmed and still with us; later stages get a neutral update.
  const inHand = ['confirmed', 'in_production', 'qc', 'packed'].includes(order.status);
  const state = cancelled
    ? 'cancelled'
    : awaitingCod
      ? 'cod'
      : awaitingOnline
        ? 'unpaid'
        : awaitingTransfer
          ? 'transfer'
          : verifying
            ? 'verifying'
            : inHand
              ? 'confirmed'
              : 'update';
  const tone: 'danger' | 'pending' | 'ok' =
    state === 'cancelled'
      ? 'danger'
      : state === 'confirmed' || (state === 'update' && !['returned', 'on_hold'].includes(order.status))
        ? 'ok'
        : 'pending';
  const Icon = tone === 'ok' ? CircleCheck : tone === 'danger' ? TriangleAlert : Clock;

  const packStep = t('order.next.pack', { days: settings.shipping.dispatch_days });
  const fulfilStep = b2b || view.madeToOrder ? t('order.next.production') : packStep;
  const nextSteps: string[] =
    state === 'cod'
      ? [
          t('order.next.codConfirm'),
          fulfilStep,
          t('order.next.track'),
          t('order.next.codPay', { amount: money(Number(order.total)) }),
        ]
      : state === 'unpaid' || state === 'transfer'
        ? [t('order.next.pay'), fulfilStep, t('order.next.track')]
        : state === 'verifying'
          ? [
              t('order.next.verify', { hours: settings.commerce.payment_reconcile_hours }),
              fulfilStep,
              t('order.next.track'),
            ]
          : state === 'confirmed'
            ? b2b || view.madeToOrder
              ? [t('order.next.production'), t('order.next.updates'), t('order.next.track')]
              : [packStep, t('order.next.track'), t('order.next.invoice')]
            : [];

  const card = 'rounded-xl border border-border bg-card p-5 shadow-soft sm:p-6';
  const heading = 'font-sans text-lg font-semibold tracking-normal';
  const messages = pickMessages(await getMessages(), ['common', 'checkout']);
  const invoiceToken = paths.token ?? undefined;

  return (
    <div className="container py-section-sm">
      <div className="mx-auto max-w-4xl space-y-8">
        <header className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <span
            className={cn(
              'grid size-14 shrink-0 place-items-center rounded-full',
              tone === 'ok' && 'bg-emerald-100 text-emerald-800',
              tone === 'pending' && 'bg-amber-100 text-amber-900',
              tone === 'danger' && 'bg-red-100 text-red-900',
            )}
          >
            <Icon className="size-7" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="eyebrow">{t('order.eyebrow')}</p>
            <h1 className="mt-3 text-display-md">{t(`order.title.${state}`)}</h1>
            <p className="mt-3 max-w-2xl text-muted-foreground">
              {t(`order.lead.${state}`, {
                name: address.success ? address.data.name.split(' ')[0]! : '',
                hours: settings.commerce.payment_reconcile_hours,
              })}
            </p>
            <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <span>
                {t('order.number')} <strong className="font-semibold">{order.order_number}</strong>
              </span>
              <span className="text-muted-foreground">
                {formatDate(order.created_at, locale, 'datetime')}
              </span>
              <OrderStatusBadge status={order.status} locale={locale} />
            </p>
          </div>
        </header>

        <NextIntlClientProvider locale={locale} messages={messages}>
          {state === 'cod' ? (
            <section aria-labelledby="cod-confirm" className={cn(card, 'border-amber-300')}>
              <h2 id="cod-confirm" className={heading}>
                {t('cod.title')}
              </h2>
              <p className="mb-5 mt-1 text-sm text-muted-foreground">{t('cod.text')}</p>
              <CodConfirm orderId={order.id} token={paths.token} />
            </section>
          ) : null}
          {watchPayment ? <PaymentWatcher orderId={order.id} token={paths.token} /> : null}
          {isFreshPurchase(order) ? (
            <PurchaseTracker
              orderNumber={order.order_number}
              value={Number(order.total)}
              tax={Number(order.gst_amount)}
              shipping={Number(order.shipping_charge)}
              coupon={order.coupon_code}
              items={view.items
                .filter((item) => item.product_id)
                .map((item) => ({
                  id: item.sku ?? item.product_id!,
                  name: item.name,
                  variant: item.variant_label ?? undefined,
                  price: round2(Number(item.unit_price) * (1 + Number(item.gst_percent) / 100)),
                  quantity: item.qty,
                }))}
            />
          ) : null}
        </NextIntlClientProvider>

        {(state === 'unpaid' || state === 'transfer') && due > 0 ? (
          <section
            className={cn(
              card,
              'flex flex-col gap-4 border-amber-300 sm:flex-row sm:items-center sm:justify-between',
            )}
          >
            <div>
              <p className="font-semibold">{t('order.payNowTitle', { amount: money(due) })}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {t(state === 'transfer' ? 'order.payNowTransfer' : 'order.payNowOnline')}
              </p>
            </div>
            <Button asChild variant="brand" size="lg" className="shrink-0">
              <Link href={paths.pay}>
                {t(state === 'transfer' ? 'order.payNowCtaTransfer' : 'order.payNowCta')}
              </Link>
            </Button>
          </section>
        ) : null}
        {state === 'verifying' && view.pendingPayment ? (
          <Alert tone="info" role="status" title={t('pay.verifyingTitle')}>
            {t('pay.verifyingText', {
              amount: money(Number(view.pendingPayment.amount)),
              utr: view.pendingPayment.utr_number ?? '—',
              hours: settings.commerce.payment_reconcile_hours,
            })}
          </Alert>
        ) : null}
        {isPaidStatus(order.status) && !cancelled && due > 0 && order.payment_method !== 'cod' ? (
          <section className={cn(card, 'flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between')}>
            <div>
              <p className="font-semibold">{t('order.balanceTitle', { amount: money(due) })}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t('order.balanceText')}</p>
            </div>
            <Button asChild variant="outline" size="lg" className="shrink-0">
              <Link href={paths.pay}>{t('order.balanceCta')}</Link>
            </Button>
          </section>
        ) : null}

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0">
            <OrderDetails view={view} locale={locale} />
          </div>

          <aside className="space-y-6">
            {nextSteps.length > 0 ? (
              <section aria-labelledby="order-next" className={card}>
                <h2 id="order-next" className={heading}>
                  {t('order.next.title')}
                </h2>
                <ol className="mt-4 space-y-3 text-sm">
                  {nextSteps.map((step, index) => (
                    <li key={step} className="flex gap-3">
                      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink text-xs font-semibold text-paper">
                        {index + 1}
                      </span>
                      <span className="text-muted-foreground">{step}</span>
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}

            {address.success ? (
              <section aria-labelledby="order-address" className={card}>
                <h2 id="order-address" className={heading}>
                  {t('order.deliverTo')}
                </h2>
                <address className="mt-3 text-sm not-italic text-muted-foreground">
                  <span className="block font-semibold text-foreground">{address.data.name}</span>
                  {formatAddress(address.data)}
                  <span className="block">{address.data.phone}</span>
                  {order.buyer_gst_number ? (
                    <span className="mt-2 block">
                      {t('order.gstin')} {order.buyer_gst_number}
                    </span>
                  ) : null}
                </address>
              </section>
            ) : null}

            <section aria-labelledby="order-help" className={card}>
              <h2 id="order-help" className={heading}>
                {t('order.helpTitle')}
              </h2>
              <div className="mt-4 grid gap-3">
                <Button asChild variant="outline">
                  <Link href={isOwner ? `/account/orders/${order.id}` : '/track'}>
                    <PackageSearch aria-hidden="true" />
                    {t(isOwner ? 'order.viewInAccount' : 'order.trackCta')}
                  </Link>
                </Button>
                {order.gst_invoice_number ? (
                  <Button asChild variant="outline">
                    <a
                      href={invoiceUrl(order.id, 'tax', invoiceToken)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <FileText aria-hidden="true" />
                      {t('order.invoice')}
                    </a>
                  </Button>
                ) : b2b && order.proforma_number ? (
                  <Button asChild variant="outline">
                    <a
                      href={invoiceUrl(order.id, 'proforma', invoiceToken)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <FileText aria-hidden="true" />
                      {t('order.proforma')}
                    </a>
                  </Button>
                ) : null}
                {settings.contact.whatsapp ? (
                  <Button asChild variant="whatsapp">
                    <a
                      href={whatsappLink(
                        settings.contact.whatsapp,
                        t('order.whatsappText', { number: order.order_number }),
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <WhatsAppIcon className="size-4" />
                      {t('order.whatsappCta')}
                    </a>
                  </Button>
                ) : null}
              </div>
              {!isOwner ? (
                <p className="mt-4 text-xs text-muted-foreground">
                  {t('order.trackHint', { number: order.order_number })}
                </p>
              ) : null}
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
}
