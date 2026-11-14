import { ArrowRight, Building2, FileText, Package } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { OrderList } from '@/components/account/OrderList';
import { AccountPageHeader } from '@/components/account/ui';
import { Button } from '@/components/ui/button';
import { Alert, EmptyState } from '@/components/ui/misc';
import { getAccountOverview } from '@/lib/account/data';
import { requireUser } from '@/lib/auth/session';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: 'account' });
  return { title: t('overview.metaTitle') };
}

const B2B_TONE = { none: 'neutral', pending: 'warning', approved: 'success', rejected: 'danger' } as const;

/** /account — greeting, recent orders, open quotes, business-account status, quick links. */
export default async function AccountOverviewPage({ params, searchParams }: Props) {
  const { locale: rawLocale } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const [user, query, t] = await Promise.all([requireUser(), searchParams, getTranslations('account')]);
  const { recentOrders, orderCount, openQuotes } = await getAccountOverview(user.id);
  const firstName = user.profile.full_name?.trim().split(/\s+/)[0];
  const b2bStatus = user.profile.b2b_status;

  const quickLinks = [
    { href: '/products', label: t('overview.links.catalog') },
    { href: '/bulk-order', label: t('overview.links.bulkQuote') },
    { href: '/how-to-order', label: t('overview.links.howToOrder') },
    { href: '/account/addresses', label: t('overview.links.addresses') },
    { href: '/account/invoices', label: t('overview.links.invoices') },
    { href: '/account/profile', label: t('overview.links.profile') },
  ];

  return (
    <>
      {query.denied === 'admin' ? (
        <Alert tone="warning" role="alert" title={t('overview.deniedTitle')} className="mb-6">
          {t('overview.deniedText')}
        </Alert>
      ) : null}

      <AccountPageHeader
        title={firstName ? t('overview.greeting', { name: firstName }) : t('overview.greetingPlain')}
        description={t('overview.intro')}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatLink
          href="/account/orders"
          icon={<Package aria-hidden="true" />}
          value={orderCount}
          label={t('overview.stats.orders')}
        />
        <StatLink
          href="/account/quotes"
          icon={<FileText aria-hidden="true" />}
          value={openQuotes}
          label={t('overview.stats.openQuotes')}
        />
        <StatLink
          href="/account/business"
          icon={<Building2 aria-hidden="true" />}
          value={t(`business.statusShort.${b2bStatus}`)}
          label={t('overview.stats.business')}
        />
      </div>

      <Alert tone={B2B_TONE[b2bStatus]} title={t(`overview.b2b.${b2bStatus}.title`)} className="mt-6">
        <p>{t(`overview.b2b.${b2bStatus}.text`)}</p>
        <Link
          href="/account/business"
          className="mt-1 inline-flex min-h-11 items-center gap-1.5 font-semibold underline-offset-4 hover:underline"
        >
          {t(`overview.b2b.${b2bStatus}.cta`)}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </Alert>

      <section className="mt-10">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="font-sans text-lg font-semibold tracking-normal">{t('overview.recentOrders')}</h2>
          {orderCount > recentOrders.length ? (
            <Link
              href="/account/orders"
              className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-strong underline-offset-4 hover:underline"
            >
              {t('overview.viewAll')}
            </Link>
          ) : null}
        </div>
        {recentOrders.length > 0 ? (
          <OrderList rows={recentOrders} locale={locale} />
        ) : (
          <EmptyState
            icon={<Package aria-hidden="true" />}
            title={t('orders.emptyTitle')}
            description={t('orders.emptyText')}
            action={
              <Button asChild variant="brand">
                <Link href="/products">{t('orders.emptyCta')}</Link>
              </Button>
            }
          />
        )}
      </section>

      <section className="mt-10">
        <h2 className="mb-4 font-sans text-lg font-semibold tracking-normal">{t('overview.quickLinks')}</h2>
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {quickLinks.map((link) => (
            <li key={link.href}>
              <Link
                href={link.href}
                className="flex min-h-12 items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 text-sm font-medium transition-colors hover:border-foreground/40"
              >
                {link.label}
                <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function StatLink({
  href,
  icon,
  value,
  label,
}: {
  href: string;
  icon: React.ReactNode;
  value: number | string;
  label: string;
}) {
  return (
    <Link
      href={href}
      className="flex items-center gap-4 rounded-xl border border-border bg-card p-5 shadow-soft transition-colors hover:border-foreground/40"
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-secondary text-foreground [&_svg]:size-5">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block truncate font-display text-2xl font-medium tabular-nums leading-tight">
          {value}
        </span>
        <span className="block text-sm text-muted-foreground">{label}</span>
      </span>
    </Link>
  );
}
