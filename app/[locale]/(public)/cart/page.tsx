import { ShoppingBag } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CartLines, type CartGroup } from '@/components/catalog/cart/CartLines';
import { CouponForm } from '@/components/catalog/cart/CouponForm';
import { Button } from '@/components/ui/button';
import { Alert, EmptyState } from '@/components/ui/misc';
import { isApprovedB2B } from '@/lib/auth/session';
import { hasCustomization, parseCustomization } from '@/lib/cart/customization';
import { findCart, resolveVisitor, type Visitor } from '@/lib/cart/server';
import { buildCartView, lineNeedsQuote, type CartKind, type CartView } from '@/lib/cart/service';
import { getCartSummary } from '@/lib/cart/summary';
import { getSiteSettings } from '@/lib/data/settings';
import { isSupabaseConfigured } from '@/lib/env';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { noindexMetadata } from '@/lib/seo/metadata';
import { isAdminClientConfigured } from '@/lib/supabase/admin';
import { cn, formatINR } from '@/lib/utils';

/**
 * /cart — per-visitor, never cached, never indexed. Two separate carts:
 * Retail (single pieces, GST-inclusive prices) and Bulk (matrix lines priced by
 * tier, GST added). All numbers are computed on the server on every render;
 * the client islands only send intents (change quantity, remove, coupon).
 */
type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
};

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'cart' });
  return noindexMetadata(t('title'));
}

function emptyView(kind: CartKind): CartView {
  return { id: null, kind, lines: [], couponCode: null, itemCount: 0, itemsValue: 0, totalWeightGrams: 0 };
}

async function loadCarts(): Promise<{ visitor: Visitor; retail: CartView; bulk: CartView }> {
  const visitor = await resolveVisitor();
  const [retailCart, bulkCart] = await Promise.all([findCart(visitor, 'retail'), findCart(visitor, 'bulk')]);
  const [retail, bulk] = await Promise.all([
    retailCart ? buildCartView(retailCart, visitor) : emptyView('retail'),
    bulkCart ? buildCartView(bulkCart, visitor) : emptyView('bulk'),
  ]);
  return { visitor, retail, bulk };
}

export default async function CartPage({ params, searchParams }: Props) {
  const [{ locale: rawLocale }, sp] = await Promise.all([params, searchParams]);
  const locale = rawLocale as Locale;
  setRequestLocale(locale);

  const connected = isSupabaseConfigured && isAdminClientConfigured();
  const [t, settings, carts] = await Promise.all([
    getTranslations('cart'),
    getSiteSettings(),
    connected
      ? loadCarts()
      : Promise.resolve({
          visitor: { user: null, token: null } as Visitor,
          retail: emptyView('retail'),
          bulk: emptyView('bulk'),
        }),
  ]);
  const { visitor, retail, bulk } = carts;

  const requested = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab;
  // No explicit tab: open the cart that actually has something in it.
  const kind: CartKind =
    requested === 'bulk' || requested === 'retail'
      ? requested
      : retail.lines.length === 0 && bulk.lines.length > 0
        ? 'bulk'
        : 'retail';
  const view = kind === 'bulk' ? bulk : retail;
  const isBulk = kind === 'bulk';
  const summary = await getCartSummary(view, settings, visitor.user?.id ?? null);
  const approved = isApprovedB2B(visitor.user);

  // one card per product; a bulk card is the product's whole size × colour matrix
  const groups: CartGroup[] = [];
  for (const line of view.lines) {
    let group = groups.find((g) => g.productId === line.productId);
    if (!group) {
      const custom = parseCustomization(line.customization);
      group = {
        productId: line.productId,
        name: line.name,
        href: line.href,
        image: line.image,
        totalQty: 0,
        moq: line.moq,
        belowMoq: false,
        customization:
          isBulk && hasCustomization(custom)
            ? [
                custom.logo !== 'none' ? t(`custom.logo_${custom.logo}`) : null,
                custom.woven_label ? t('custom.woven_label') : null,
                custom.hang_tag ? t('custom.hang_tag') : null,
                custom.custom_packaging ? t('custom.custom_packaging') : null,
                custom.files.length > 0 ? t('custom.files', { count: custom.files.length }) : null,
                custom.notes ? t('custom.notes') : null,
              ].filter((label): label is string => label !== null)
            : [],
        lines: [],
      };
      groups.push(group);
    }
    const readyStock = !isBulk && !line.madeToOrder;
    group.totalQty += line.qty;
    group.lines.push({
      id: line.id,
      variantLabel: line.variantLabel,
      qty: line.qty,
      unitPrice: lineNeedsQuote(kind, line) ? null : line.unitPrice,
      max: readyStock ? line.stockQty : null,
      stockIssue: readyStock && line.qty > line.stockQty,
    });
  }
  for (const group of groups) group.belowMoq = isBulk && group.totalQty < group.moq;

  const stockIssue = groups.some((g) => g.lines.some((l) => l.stockIssue));
  const belowMoq = groups.some((g) => g.belowMoq);
  const canCheckoutBulk = approved && !summary.needsQuote && !belowMoq;
  const priced = !isBulk || view.itemsValue > 0;

  const tab = (target: CartKind, label: string, count: number) => (
    <Link
      href={target === 'bulk' ? '/cart?tab=bulk' : '/cart?tab=retail'}
      aria-current={kind === target ? 'page' : undefined}
      className={cn(
        'inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold transition-colors sm:flex-none',
        kind === target
          ? 'bg-card text-foreground shadow-soft'
          : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {label}
      <span
        className={cn(
          'rounded-full px-2 py-0.5 text-xs tabular-nums',
          count > 0 ? 'bg-brand text-brand-foreground' : 'bg-foreground/10',
        )}
      >
        {count}
      </span>
    </Link>
  );
  const row = 'flex items-baseline justify-between gap-4';

  return (
    <div className="container pb-section-sm pt-8 lg:pt-12">
      <h1 className="text-display-md">{t('title')}</h1>

      <nav
        aria-label={t('tabsLabel')}
        className="mt-6 flex max-w-full gap-1 rounded-lg bg-foreground/[0.06] p-1 sm:inline-flex"
      >
        {tab('retail', t('tabs.retail'), retail.itemCount)}
        {tab('bulk', t('tabs.bulk'), bulk.itemCount)}
      </nav>

      {!connected ? (
        <Alert tone="warning" className="mt-6" role="status">
          {t('demo')}
        </Alert>
      ) : null}

      {view.lines.length === 0 ? (
        <EmptyState
          className="mt-8"
          icon={<ShoppingBag aria-hidden="true" />}
          title={isBulk ? t('empty.bulkTitle') : t('empty.retailTitle')}
          description={isBulk ? t('empty.bulkText') : t('empty.retailText')}
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Button asChild variant="brand">
                <Link href={isBulk ? '/products?channel=b2b' : '/products?channel=retail'}>
                  {t('empty.browse')}
                </Link>
              </Button>
              {isBulk ? (
                <Button asChild variant="outline">
                  <Link href="/bulk-order#quote">{t('requestQuote')}</Link>
                </Button>
              ) : null}
            </div>
          }
        />
      ) : (
        <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_23rem] lg:items-start lg:gap-12">
          <section aria-label={isBulk ? t('tabs.bulk') : t('tabs.retail')}>
            <CartLines kind={kind} groups={groups} />
            {isBulk ? <p className="mt-4 text-xs text-muted-foreground">{t('bulkNote')}</p> : null}
          </section>

          <aside
            aria-labelledby="summary-heading"
            className="rounded-xl border border-border bg-card p-5 lg:sticky lg:top-[calc(var(--header-h)+1.5rem)]"
          >
            <h2 id="summary-heading" className="font-sans text-base font-semibold tracking-normal">
              {t('summary.title')}
            </h2>

            {summary.freeShipping ? (
              <div className="mt-4 rounded-lg bg-secondary p-3 text-sm">
                <p className="font-medium">
                  {summary.freeShipping.remaining > 0
                    ? t('summary.freeShippingRemaining', {
                        amount: formatINR(summary.freeShipping.remaining),
                      })
                    : t('summary.freeShippingReached')}
                </p>
                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(
                    (1 - summary.freeShipping.remaining / summary.freeShipping.threshold) * 100,
                  )}
                  aria-label={t('summary.freeShippingLabel', {
                    amount: formatINR(summary.freeShipping.threshold),
                  })}
                  className="mt-2 h-1.5 overflow-hidden rounded-full bg-foreground/10"
                >
                  <div
                    className="h-full origin-left rounded-full bg-success transition-transform duration-500 ease-out-quart"
                    style={{
                      transform: `scaleX(${1 - summary.freeShipping.remaining / summary.freeShipping.threshold})`,
                    }}
                  />
                </div>
              </div>
            ) : null}

            <dl className="mt-4 space-y-2.5 text-sm">
              <div className={row}>
                <dt className="text-muted-foreground">{t('summary.items', { count: view.itemCount })}</dt>
                <dd className="font-medium tabular-nums">{priced ? formatINR(summary.itemsValue) : '—'}</dd>
              </div>
              {summary.customizationCharges > 0 ? (
                <div className={row}>
                  <dt className="text-muted-foreground">{t('summary.customization')}</dt>
                  <dd className="font-medium tabular-nums">{formatINR(summary.customizationCharges)}</dd>
                </div>
              ) : null}
              {summary.coupon ? (
                <div className={row}>
                  <dt className="text-muted-foreground">
                    {t('summary.coupon', { code: summary.coupon.code })}
                  </dt>
                  <dd className="font-medium tabular-nums text-success">
                    {summary.coupon.freeShipping
                      ? t('summary.freeShippingCoupon')
                      : `− ${formatINR(summary.discount)}`}
                  </dd>
                </div>
              ) : null}
              {isBulk && priced ? (
                <div className={row}>
                  <dt className="text-muted-foreground">{t('summary.gstAdded')}</dt>
                  <dd className="font-medium tabular-nums">
                    {formatINR(summary.gstAmount, { paise: true })}
                  </dd>
                </div>
              ) : null}
              <div className={row}>
                <dt className="text-muted-foreground">{t('summary.shipping')}</dt>
                <dd className="text-right text-muted-foreground">
                  {isBulk ? t('summary.shippingBulk') : t('summary.shippingAtCheckout')}
                </dd>
              </div>
              <div className={cn(row, 'border-t border-border pt-3')}>
                <dt className="font-semibold">{t('summary.total')}</dt>
                <dd className="text-xl font-semibold tabular-nums">
                  {priced ? formatINR(summary.total, { paise: !Number.isInteger(summary.total) }) : '—'}
                </dd>
              </div>
            </dl>
            <p className="mt-1.5 text-xs text-muted-foreground">
              {isBulk
                ? summary.needsQuote
                  ? t('summary.needsQuote')
                  : t('summary.gstNoteBulk')
                : t('summary.gstNoteRetail', { amount: formatINR(summary.gstAmount, { paise: true }) })}
            </p>

            <div className="mt-5 border-t border-border pt-5">
              <CouponForm
                kind={kind}
                applied={view.couponCode}
                problem={summary.couponProblem ? t(`coupon.errors.${summary.couponProblem}`) : null}
              />
            </div>

            <div className="mt-5 space-y-3">
              {!isBulk ? (
                stockIssue ? (
                  <Alert tone="danger" role="alert">
                    {t('fixStock')}
                  </Alert>
                ) : (
                  <Button asChild variant="brand" size="lg" className="w-full">
                    <Link href="/checkout">{t('checkout')}</Link>
                  </Button>
                )
              ) : canCheckoutBulk ? (
                <Button asChild variant="brand" size="lg" className="w-full">
                  <Link href="/checkout?cart=bulk">{t('checkoutBulk')}</Link>
                </Button>
              ) : (
                <>
                  {belowMoq ? (
                    <Alert tone="danger" role="alert">
                      {t('fixMoq')}
                    </Alert>
                  ) : null}
                  <Button asChild variant="brand" size="lg" className="w-full">
                    <Link href="/bulk-order?from=cart#quote">{t('requestQuoteForItems')}</Link>
                  </Button>
                  {!approved ? (
                    <p className="text-sm text-muted-foreground">
                      {t('businessPrompt')}{' '}
                      <Link
                        href="/account/business"
                        className="font-semibold text-brand-strong underline underline-offset-4"
                      >
                        {t('businessLink')}
                      </Link>
                    </p>
                  ) : null}
                </>
              )}
              <Button asChild variant="ghost" className="w-full">
                <Link href="/products">{t('continueShopping')}</Link>
              </Button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
