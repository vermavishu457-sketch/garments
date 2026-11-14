import { Package } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { OrderList } from '@/components/account/OrderList';
import { AccountPageHeader, Pager } from '@/components/account/ui';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/misc';
import { ORDERS_PAGE_SIZE, listOrders } from '@/lib/account/data';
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
  return { title: t('orders.title') };
}

/** /account/orders — retail and bulk orders, newest first, 10 per page. */
export default async function OrdersPage({ params, searchParams }: Props) {
  const { locale: rawLocale } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const [user, query, t] = await Promise.all([requireUser(), searchParams, getTranslations('account')]);
  const requested = Number.parseInt(
    String(Array.isArray(query.page) ? query.page[0] : (query.page ?? '1')),
    10,
  );
  const page = Number.isFinite(requested) && requested > 0 ? Math.min(requested, 10_000) : 1;
  const { rows, total } = await listOrders(user.id, page);
  const pageCount = Math.max(1, Math.ceil(total / ORDERS_PAGE_SIZE));

  return (
    <>
      <AccountPageHeader title={t('orders.title')} description={t('orders.intro')} />
      {rows.length > 0 ? (
        <>
          <OrderList rows={rows} locale={locale} />
          <Pager
            page={page}
            pageCount={pageCount}
            basePath="/account/orders"
            labels={{
              previous: t('orders.previous'),
              next: t('orders.next'),
              nav: t('orders.pagination'),
              status: t('orders.pageStatus', { page, pages: pageCount }),
            }}
          />
        </>
      ) : page > 1 ? (
        <EmptyState
          title={t('orders.noMore')}
          action={
            <Button asChild variant="outline">
              <Link href="/account/orders">{t('orders.backToFirst')}</Link>
            </Button>
          }
        />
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
    </>
  );
}
