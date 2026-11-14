import 'server-only';

import type { NotificationEvent } from './events';

/** Placeholder dispatcher – replaced by the full email / WhatsApp / in-app implementation. */
export async function dispatch(event: NotificationEvent): Promise<void> {
  if (process.env.NODE_ENV !== 'production') console.info('[notify]', event);
}
