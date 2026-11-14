import { ChevronRight } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { OrderStatusBadge } from '@/components/orders/StatusBadge';
import type { OrderListRow } from '@/lib/account/data';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { formatDate, formatINR } from '@/lib/utils';

/** Orders as tappable rows: number + date, channel, status, total and balance due. */
export async function OrderList({ rows, locale }: { rows: OrderListRow[]; locale: Locale }) {
  const t = await getTranslations('account');
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-soft">
      {rows.map((order) => (
        <li key={order.id}>
          <Link
            href={`/account/orders/${order.id}`}
            className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 p-4 transition-colors hover:bg-foreground/[0.03] sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:p-5"
          >
            <div className="min-w-0">
              <p className="font-semibold">{order.order_number}</p>
              <p className="text-sm text-muted-foreground">
                {formatDate(order.created_at, locale)} · {t(`orders.channel.${order.channel}`)}
              </p>
            </div>
            <div className="justify-self-end sm:justify-self-start">
              <OrderStatusBadge status={order.status} locale={locale} />
            </div>
            <div className="text-sm sm:text-right">
              <p className="font-semibold tabular-nums">{formatINR(Number(order.total))}</p>
              {Number(order.balance_due) > 0 && order.status !== 'cancelled' ? (
                <p className="tabular-nums text-brand-strong">
                  {t('orders.balanceDue', { amount: formatINR(Number(order.balance_due)) })}
                </p>
              ) : null}
            </div>
            <ChevronRight className="size-4 justify-self-end text-muted-foreground" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
