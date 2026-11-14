import type { Locale } from '@/lib/i18n/routing';
import type { OrderStatus, SalesChannel } from '@/lib/orders/state-machine';
import type { Tables } from '@/types/database';

/** CONTRACT (implemented by the account module; also used by /track and the order confirmation page). */
export type TimelineEvent = Pick<
  Tables<'order_events'>,
  'id' | 'event_type' | 'to_status' | 'note' | 'created_at'
>;

/** Progress steps (happy path) + the dated list of customer-visible events. Server component. */
export function OrderTimeline(_props: {
  status: OrderStatus;
  channel: SalesChannel;
  madeToOrder: boolean;
  events: TimelineEvent[];
  locale: Locale;
}) {
  return null;
}
