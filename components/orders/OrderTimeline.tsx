import { Check } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import type { Locale } from '@/lib/i18n/routing';
import {
  ORDER_STATUS_LABELS,
  timelineIndex,
  timelineSteps,
  type OrderStatus,
  type SalesChannel,
} from '@/lib/orders/state-machine';
import { cn, formatDate } from '@/lib/utils';
import type { Tables } from '@/types/database';

/** CONTRACT (implemented by the account module; also used by /track and the order confirmation page). */
export type TimelineEvent = Pick<
  Tables<'order_events'>,
  'id' | 'event_type' | 'to_status' | 'note' | 'created_at'
>;

/**
 * Progress steps (happy path) + the dated list of customer-visible events. Server component.
 * Pure HTML/CSS: a vertical list on phones, a horizontal track from `sm` up. When the order
 * left the happy path (cancelled, returned, refunded, on hold) no step is highlighted and the
 * current status is stated in words instead.
 */
export async function OrderTimeline({
  status,
  channel,
  madeToOrder,
  events,
  locale,
}: {
  status: OrderStatus;
  channel: SalesChannel;
  madeToOrder: boolean;
  events: TimelineEvent[];
  locale: Locale;
}) {
  const t = await getTranslations({ locale, namespace: 'account' });
  const steps = timelineSteps(channel, madeToOrder);
  const current = timelineIndex(steps, status);
  const offPath = current < 0;
  const sorted = [...events].sort((a, b) => b.created_at.localeCompare(a.created_at));

  return (
    <div>
      {offPath ? (
        <p className="mb-4 rounded-md border border-border bg-secondary px-3 py-2 text-sm font-medium">
          {t('order.timeline.offPath', { status: ORDER_STATUS_LABELS[status][locale] })}
        </p>
      ) : null}

      <ol className="flex flex-col sm:flex-row" aria-label={t('order.timeline.progress')}>
        {steps.map((step, i) => {
          const state = offPath
            ? 'upcoming'
            : i < current || status === 'delivered'
              ? 'done'
              : i === current
                ? 'current'
                : 'upcoming';
          return (
            <li
              key={step}
              aria-current={state === 'current' ? 'step' : undefined}
              className="relative flex flex-1 items-start gap-3 pb-5 last:pb-0 sm:flex-col sm:items-center sm:gap-2 sm:pb-0 sm:text-center"
            >
              {i < steps.length - 1 ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute left-[0.6875rem] top-7 h-[calc(100%-2rem)] w-px sm:left-[calc(50%+1rem)] sm:top-[0.6875rem] sm:h-px sm:w-[calc(100%-2rem)]',
                    state === 'done' ? 'bg-ink' : 'bg-border',
                  )}
                />
              ) : null}
              <span
                className={cn(
                  'relative grid size-[1.375rem] shrink-0 place-items-center rounded-full border text-[0.6875rem] font-bold tabular-nums',
                  state === 'done' && 'border-ink bg-ink text-paper',
                  state === 'current' && 'border-brand bg-brand text-brand-foreground ring-4 ring-brand/20',
                  state === 'upcoming' && 'border-input bg-card text-muted-foreground',
                )}
              >
                {state === 'done' ? <Check className="size-3" strokeWidth={3} aria-hidden="true" /> : i + 1}
              </span>
              <span
                className={cn(
                  'pt-0.5 text-sm leading-snug sm:px-1 sm:pt-0',
                  state === 'upcoming' ? 'text-muted-foreground' : 'font-semibold',
                )}
              >
                {t(`order.steps.${step}`)}
                {state !== 'upcoming' ? (
                  <span className="sr-only"> ({t(`order.timeline.${state}`)})</span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ol>

      {sorted.length > 0 ? (
        <div className="mt-6 border-t border-border pt-5">
          <h3 className="font-sans text-sm font-semibold">{t('order.timeline.updates')}</h3>
          <ol className="mt-3 space-y-3">
            {sorted.map((event) => {
              const typeKey = `order.eventTypes.${event.event_type}`;
              const title = event.to_status
                ? ORDER_STATUS_LABELS[event.to_status][locale]
                : t(t.has(typeKey) ? typeKey : 'order.eventTypes.update');
              return (
                <li key={event.id} className="grid gap-0.5 text-sm sm:grid-cols-[11rem_1fr] sm:gap-4">
                  <time
                    dateTime={event.created_at}
                    className="text-xs text-muted-foreground sm:pt-0.5 sm:text-sm"
                  >
                    {formatDate(event.created_at, locale, 'datetime')}
                  </time>
                  <div>
                    <p className="font-medium">{title}</p>
                    {event.note && event.note !== title ? (
                      <p className="text-muted-foreground">{event.note}</p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      ) : null}
    </div>
  );
}
