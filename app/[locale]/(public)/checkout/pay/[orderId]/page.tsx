import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { BankTransferForm, CopyButton } from '@/components/checkout/BankTransferForm';
import { PayOnline } from '@/components/checkout/PayOnline';
import { OrderStatusBadge } from '@/components/orders/StatusBadge';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/misc';
import { getSessionUser } from '@/lib/auth/session';
import { getAccessibleOrder, orderPaths } from '@/lib/checkout/access';
import { bankTransferAvailable } from '@/lib/checkout/methods';
import { loadOrderView } from '@/lib/checkout/order-view';
import { amountDueNow } from '@/lib/checkout/orders';
import { getSiteSettings } from '@/lib/data/settings';
import { isSupabaseConfigured } from '@/lib/env';
import { pickMessages } from '@/lib/i18n/messages';
import { Link, redirect } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { isRazorpayConfigured } from '@/lib/payments/razorpay';
import { paymentKindFor } from '@/lib/payments/reconcile';
import { isValidVpa, upiPayLink, upiQrDataUrl } from '@/lib/payments/upi';
import { noindexMetadata } from '@/lib/seo/metadata';
import { isAdminClientConfigured } from '@/lib/supabase/admin';
import { formatINR } from '@/lib/utils';

/**
 * /checkout/pay/[orderId] — pay for an existing order: retry a failed online payment,
 * pay a B2B advance or balance, or pay by bank transfer / UPI to our account.
 * Access: the signed-in owner (or staff), or a guest holding the signed link (?t=…).
 * The amount is always decided here on the server (amountDueNow).
 */
type Props = {
  params: Promise<{ locale: string; orderId: string }>;
  searchParams: Promise<{ t?: string | string[] }>;
};

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'checkout' });
  return noindexMetadata(t('pay.title'));
}

const money = (value: number) => formatINR(value, { paise: !Number.isInteger(value) });

export default async function PayPage({ params, searchParams }: Props) {
  const [{ locale: rawLocale, orderId }, sp] = await Promise.all([params, searchParams]);
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  if (!isSupabaseConfigured || !isAdminClientConfigured()) notFound();

  const token = (Array.isArray(sp.t) ? sp.t[0] : sp.t) ?? null;
  const user = await getSessionUser();
  const order = await getAccessibleOrder({ id: orderId }, token, user);
  if (!order) {
    // A link without a (valid) token: the owner can still open it after signing in.
    if (!user) redirect({ href: `/login?next=${encodeURIComponent(`/checkout/pay/${orderId}`)}`, locale });
    notFound();
  }

  const [t, settings, view] = await Promise.all([
    getTranslations('checkout'),
    getSiteSettings(),
    loadOrderView(order),
  ]);
  const paths = orderPaths(order, { withToken: Boolean(token) || order.user_id === null });
  const due = amountDueNow(order);
  const kind = paymentKindFor(order);
  const { bank, commerce, brand } = settings;

  const awaitingCod =
    order.payment_method === 'cod' && order.status === 'pending_payment' && !order.cod_confirmed_at;
  const verifying = order.status === 'payment_verification';
  const closed = ['cancelled', 'refunded', 'returned'].includes(order.status);
  const canPayOnline = isRazorpayConfigured() && due > 0 && !verifying;
  const canTransfer = bankTransferAvailable(bank) && due > 0;
  const hasUpi = isValidVpa(bank.upi_id);
  const hasBank = Boolean(bank.account_number && bank.ifsc);

  const upiLink =
    canTransfer && hasUpi
      ? upiPayLink({
          vpa: bank.upi_id,
          payee: bank.account_name || brand.legal_name || brand.name,
          amount: due,
          note: order.order_number,
        })
      : null;
  const qr = upiLink ? await upiQrDataUrl(upiLink) : null;

  const bankRows: Array<{ label: string; value: string; copy?: boolean }> = hasBank
    ? [
        { label: t('bank.accountName'), value: bank.account_name },
        { label: t('bank.accountNumber'), value: bank.account_number, copy: true },
        { label: t('bank.ifsc'), value: bank.ifsc, copy: true },
        { label: t('bank.bankName'), value: [bank.bank_name, bank.branch].filter(Boolean).join(', ') },
      ].filter((row) => row.value)
    : [];

  const amountLabel =
    kind === 'advance'
      ? t('pay.amountAdvance', { percent: Number(order.advance_percent) })
      : kind === 'balance'
        ? t('pay.amountBalance')
        : t('pay.amountFull');
  const card = 'rounded-xl border border-border bg-card p-5 shadow-soft sm:p-6';
  const heading = 'font-sans text-lg font-semibold tracking-normal';

  const online = canPayOnline ? (
    <section key="online" aria-labelledby="pay-online" className={card}>
      <h2 id="pay-online" className={heading}>
        {t('pay.onlineTitle')}
      </h2>
      <p className="mb-5 mt-1 text-sm text-muted-foreground">{t('pay.onlineText')}</p>
      <PayOnline
        orderId={order.id}
        token={paths.token}
        label={t('place.pay', { amount: money(due) })}
        confirmationUrl={paths.confirmation}
      />
    </section>
  ) : null;

  const transfer = canTransfer ? (
    <section key="transfer" aria-labelledby="pay-transfer" className={card}>
      <h2 id="pay-transfer" className={heading}>
        {t('bank.title')}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {t('bank.intro', { amount: money(due), order: order.order_number })}
      </p>

      <div className="mt-5 grid gap-6 md:grid-cols-[auto_minmax(0,1fr)]">
        {qr && upiLink ? (
          <div className="flex flex-col items-center gap-3 md:items-start">
            {/* Server-rendered SVG data URL: no QR library ships to the browser. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={qr}
              alt={t('bank.qrAlt', { amount: money(due) })}
              width={184}
              height={184}
              className="rounded-lg border border-border bg-white p-2"
              style={{ width: 184, height: 184 }}
            />
            <Button asChild variant="outline" size="sm" className="md:hidden">
              <a href={upiLink}>{t('bank.openUpiApp')}</a>
            </Button>
            <p className="text-xs text-muted-foreground">{t('bank.qrHint')}</p>
          </div>
        ) : null}
        <dl className="min-w-0 divide-y divide-border self-start rounded-lg border border-border text-sm">
          {hasUpi ? (
            <div className="flex items-center justify-between gap-3 px-4 py-2.5">
              <dt className="text-muted-foreground">{t('bank.upiId')}</dt>
              <dd className="flex min-w-0 items-center gap-1 font-semibold">
                <span className="truncate">{bank.upi_id}</span>
                <CopyButton value={bank.upi_id} label={t('bank.copy', { field: t('bank.upiId') })} />
              </dd>
            </div>
          ) : null}
          {bankRows.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-3 px-4 py-2.5">
              <dt className="text-muted-foreground">{row.label}</dt>
              <dd className="flex min-w-0 items-center gap-1 text-right font-semibold">
                <span className="break-all">{row.value}</span>
                {row.copy ? (
                  <CopyButton value={row.value} label={t('bank.copy', { field: row.label })} />
                ) : null}
              </dd>
            </div>
          ))}
          <div className="flex items-center justify-between gap-3 px-4 py-2.5">
            <dt className="text-muted-foreground">{t('bank.reference')}</dt>
            <dd className="flex items-center gap-1 font-semibold">
              {order.order_number}
              <CopyButton value={order.order_number} label={t('bank.copy', { field: t('bank.reference') })} />
            </dd>
          </div>
        </dl>
      </div>

      <div className="mt-6 border-t border-border pt-6">
        <h3 className="font-sans text-base font-semibold tracking-normal">{t('bank.form.title')}</h3>
        <p className="mb-4 mt-1 text-sm text-muted-foreground">
          {t('bank.form.text', { hours: commerce.payment_reconcile_hours })}
        </p>
        <BankTransferForm
          orderId={order.id}
          token={paths.token}
          amountDue={due}
          defaultMethod={hasUpi ? 'upi' : 'bank_transfer'}
          hasUpi={hasUpi}
          hasBank={hasBank}
        />
      </div>
    </section>
  ) : null;

  // The method chosen at checkout comes first.
  const panels = order.payment_method === 'razorpay' ? [online, transfer] : [transfer, online];
  const messages = pickMessages(await getMessages(), ['common', 'checkout']);

  return (
    <div className="container py-section-sm">
      <div className="mx-auto max-w-3xl space-y-6">
        <header>
          <p className="eyebrow">{t('pay.eyebrow')}</p>
          <h1 className="mt-3 text-display-md">{t('pay.title')}</h1>
          <p className="mt-3 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            {t('pay.orderNumber', { number: order.order_number })}
            <OrderStatusBadge status={order.status} locale={locale} />
          </p>
        </header>

        <section aria-label={t('pay.amountDue')} className="section-ink rounded-xl p-5 sm:p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-sm text-muted-foreground">{due > 0 ? amountLabel : t('pay.amountDue')}</p>
              <p className="mt-1 font-display text-display-md tabular-nums">{money(due)}</p>
            </div>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
              <dt className="text-muted-foreground">{t('pay.orderTotal')}</dt>
              <dd className="text-right tabular-nums">{money(Number(order.total))}</dd>
              <dt className="text-muted-foreground">{t('pay.paidSoFar')}</dt>
              <dd className="text-right tabular-nums">{money(Number(order.amount_paid))}</dd>
            </dl>
          </div>
        </section>

        {closed ? (
          <Alert tone="neutral" title={t('pay.closedTitle')}>
            {t('pay.closedText')}
          </Alert>
        ) : awaitingCod ? (
          <Alert tone="info" title={t('pay.codTitle')}>
            {t('pay.codText')}{' '}
            <Link href={paths.confirmation} className="font-semibold underline">
              {t('pay.viewOrder')}
            </Link>
          </Alert>
        ) : due <= 0 ? (
          <Alert tone="success" title={t('pay.nothingDueTitle')}>
            {order.payment_method === 'cod' ? t('pay.codCollect') : t('pay.nothingDueText')}{' '}
            <Link href={paths.confirmation} className="font-semibold underline">
              {t('pay.viewOrder')}
            </Link>
          </Alert>
        ) : null}

        {verifying && view.pendingPayment ? (
          <Alert tone="info" role="status" title={t('pay.verifyingTitle')}>
            {t('pay.verifyingText', {
              amount: money(Number(view.pendingPayment.amount)),
              utr: view.pendingPayment.utr_number ?? '—',
              hours: commerce.payment_reconcile_hours,
            })}
          </Alert>
        ) : null}
        {view.lastAttemptFailed && due > 0 && !verifying ? (
          <Alert tone="warning" title={t('pay.failedTitle')}>
            {t('pay.failedText')}
          </Alert>
        ) : null}

        {!closed && !awaitingCod && due > 0 ? (
          <NextIntlClientProvider locale={locale} messages={messages}>
            {online || transfer ? (
              panels
            ) : (
              <Alert tone="warning" title={t('payment.noneTitle')}>
                {t('payment.noneText')}
              </Alert>
            )}
          </NextIntlClientProvider>
        ) : null}

        <p className="text-sm text-muted-foreground">
          <Link href={paths.confirmation} className="font-semibold text-brand-strong hover:underline">
            {t('pay.backToOrder')}
          </Link>
        </p>
      </div>
    </div>
  );
}
