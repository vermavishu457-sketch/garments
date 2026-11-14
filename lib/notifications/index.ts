import 'server-only';

import type { NotificationEvent } from './events';

/**
 * Fire a notification. Safe to `await` anywhere: it never throws, so a mail
 * outage can never fail an order, a payment webhook or an admin action.
 */
export async function notify(event: NotificationEvent): Promise<void> {
  try {
    const { dispatch } = await import('./dispatch');
    await dispatch(event);
  } catch (error) {
    console.error(`[notify] ${event.type} failed`, error);
  }
}

export type { NotificationEvent } from './events';
