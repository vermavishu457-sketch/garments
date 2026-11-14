import { getTranslations } from 'next-intl/server';
import { OrderItems, OrderTotals, ProductionProgress, ShipmentCard } from '@/components/orders/OrderParts';
import { OrderTimeline } from '@/components/orders/OrderTimeline';
import type { OrderView } from '@/lib/checkout/order-view';
import type { Locale } from '@/lib/i18n/routing';

/**
 * Timeline, shipments, production progress, items and totals of one order, built from the
 * shared order components. Server component: used by the confirmation page and returned
 * (as rendered UI) by the public tracking action.
 */
export async function OrderDetails({
  view,
  locale,
  showTotals = true,
}: {
  view: OrderView;
  locale: Locale;
  showTotals?: boolean;
}) {
  const t = await getTranslations({ locale, namespace: 'tracking' });
  const { order, items, events, shipments, job, madeToOrder } = view;
  const heading = 'font-sans text-lg font-semibold tracking-normal';
  return (
    <div className="space-y-8">
      <section
        aria-labelledby="order-timeline"
        className="rounded-xl border border-border bg-card p-5 shadow-soft sm:p-6"
      >
        <h2 id="order-timeline" className={`${heading} mb-5`}>
          {t('sections.timeline')}
        </h2>
        <OrderTimeline
          status={order.status}
          channel={order.channel}
          madeToOrder={madeToOrder}
          events={events}
          locale={locale}
        />
      </section>

      {job && !['cancelled', 'refunded'].includes(order.status) ? (
        <section
          aria-labelledby="order-production"
          className="rounded-xl border border-border bg-card p-5 shadow-soft sm:p-6"
        >
          <h2 id="order-production" className={`${heading} mb-5`}>
            {t('sections.production')}
          </h2>
          <ProductionProgress job={job} locale={locale} />
        </section>
      ) : null}

      {shipments.length > 0 ? (
        <section aria-labelledby="order-shipments" className="space-y-4">
          <h2 id="order-shipments" className={heading}>
            {t('sections.shipments', { count: shipments.length })}
          </h2>
          {shipments.map((shipment) => (
            <ShipmentCard key={shipment.id} shipment={shipment} locale={locale} />
          ))}
        </section>
      ) : null}

      <section
        aria-labelledby="order-items"
        className="rounded-xl border border-border bg-card p-5 shadow-soft sm:p-6"
      >
        <h2 id="order-items" className={`${heading} mb-5`}>
          {t('sections.items')}
        </h2>
        <OrderItems items={items} locale={locale} />
        {showTotals ? (
          <div className="mt-6 border-t border-border pt-6">
            <OrderTotals order={order} locale={locale} />
          </div>
        ) : null}
      </section>
    </div>
  );
}
