import 'server-only';

import { loadBase, type Base } from './context';
import type { NotificationEvent, NotificationEventType } from './events';
import type { Handler } from './handler-utils';
import {
  b2bApplied,
  b2bApproved,
  b2bRejected,
  enquiryReceived,
  enquiryReply,
  quoteAccepted,
  quoteMessage,
  quoteReceived,
  quoteRejected,
  quoteSent,
  sampleStatus,
} from './handlers-b2b';
import {
  cartAbandoned,
  orderDispatched,
  orderOtp,
  orderPlaced,
  orderProduction,
  orderStatus,
  paymentOverdue,
  paymentReceived,
  paymentRejected,
  paymentSubmitted,
  refundProcessed,
  returnRequested,
  returnStatus,
  reviewRequest,
} from './handlers-orders';
import { logMessage } from './log';
import { redactedEventPayload } from './routing';

/**
 * Event → handler. The mapped type makes a missing handler a compile error, so every event in
 * ./events.ts is always routed somewhere.
 *
 *   who gets what            customer                                   staff
 *   order.placed             confirmation (e-mail, WhatsApp, in-app)    alert
 *   payment.received         receipt / advance received (+ invoice PDF) –
 *   payment.submitted        –                                          verify UTR
 *   payment.rejected/overdue e-mail, WhatsApp, in-app                   –
 *   order.status             status / delivered                         –
 *   order.production         production update                          –
 *   order.dispatched         courier + AWB / LR + tracking (+ invoice)  –
 *   refund.processed         refund confirmation                        –
 *   return.requested/status  status update                              new request
 *   review.request           e-mail (marketing consent)                 –
 *   order.otp                code by e-mail (never logged)              –
 *   quote.received           acknowledgement + guest link               alert
 *   quote.sent               quotation + PDF                            –
 *   quote.accepted           order created + proforma                   alert
 *   quote.rejected           –                                          alert
 *   quote.message            staff → buyer                              buyer → staff
 *   sample.status            requested / paid / dispatched              requested / paid / verdict
 *   enquiry.received/reply   auto-reply / the staff reply               alert
 *   b2b.applied              –                                          alert
 *   b2b.approved/rejected    e-mail, WhatsApp, in-app                   –
 *   cart.abandoned           e-mail (reminder consent)                  –
 */
const handlers: { [T in NotificationEventType]: Handler<T> } = {
  'order.placed': orderPlaced,
  'order.status': orderStatus,
  'order.dispatched': orderDispatched,
  'order.production': orderProduction,
  'payment.received': paymentReceived,
  'payment.submitted': paymentSubmitted,
  'payment.rejected': paymentRejected,
  'payment.overdue': paymentOverdue,
  'refund.processed': refundProcessed,
  'return.requested': returnRequested,
  'return.status': returnStatus,
  'review.request': reviewRequest,
  'order.otp': orderOtp,
  'quote.received': quoteReceived,
  'quote.sent': quoteSent,
  'quote.accepted': quoteAccepted,
  'quote.rejected': quoteRejected,
  'quote.message': quoteMessage,
  'sample.status': sampleStatus,
  'enquiry.received': enquiryReceived,
  'enquiry.reply': enquiryReply,
  'b2b.applied': b2bApplied,
  'b2b.approved': b2bApproved,
  'b2b.rejected': b2bRejected,
  'cart.abandoned': cartAbandoned,
};

/**
 * Deliver one notification event on every channel it applies to (e-mail, WhatsApp, in-app) and
 * log each attempt in `message_log`. Never throws: a broken template or provider outage is logged
 * and swallowed so it cannot fail the order / payment / admin action that fired the event.
 */
export async function dispatch(event: NotificationEvent): Promise<void> {
  let base: Base | null = null;
  try {
    base = await loadBase(event);
    if (!base) {
      // Demo mode (no Supabase service role): nothing to load, nowhere to log.
      if (process.env.NODE_ENV !== 'production') console.info('[notify] (demo mode, not sent)', event.type);
      return;
    }
    const handler = handlers[event.type] as (base: Base, event: NotificationEvent) => Promise<void>;
    await handler(base, event);
  } catch (error) {
    console.error(`[notify] ${event.type} failed`, error);
    if (base) {
      await logMessage({
        channel: 'email',
        template: `dispatch:${event.type}`,
        recipient: 'n/a',
        status: 'failed',
        error: error instanceof Error ? error.message : 'Unknown dispatcher error',
        payload: redactedEventPayload(event),
      });
    }
  }
}
