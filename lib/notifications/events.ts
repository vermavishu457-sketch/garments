/**
 * Notification contract. Feature code only ever calls `notify(event)` (./index.ts);
 * the dispatcher (./dispatch.ts) decides who gets what on which channel (email,
 * WhatsApp, in-app), respects opt-ins / preferences and logs every send.
 */
import type { Enums } from '@/types/database';

export type NotificationEvent =
  // orders & payments
  | { type: 'order.placed'; orderId: string }
  | { type: 'order.status'; orderId: string; status: Enums<'order_status'>; note?: string }
  | { type: 'order.dispatched'; orderId: string; shipmentId: string }
  | { type: 'order.production'; orderId: string; stage: Enums<'production_status'> }
  | { type: 'payment.received'; orderId: string; paymentId: string }
  | { type: 'payment.submitted'; orderId: string; paymentId: string }
  | { type: 'payment.rejected'; orderId: string; paymentId: string; reason?: string }
  | { type: 'payment.overdue'; orderId: string }
  | { type: 'refund.processed'; orderId: string; refundId: string }
  | { type: 'return.requested'; returnId: string }
  | { type: 'return.status'; returnId: string }
  | { type: 'review.request'; orderId: string }
  // one-time code (COD confirmation). The code is sent to the customer and NEVER logged in clear text.
  | { type: 'order.otp'; orderId: string; code: string; purpose: 'cod_confirm' }
  // quotes & samples
  | { type: 'quote.received'; quoteId: string }
  | { type: 'quote.sent'; quoteId: string }
  | { type: 'quote.accepted'; quoteId: string; orderId: string }
  | { type: 'quote.rejected'; quoteId: string }
  | { type: 'quote.message'; quoteId: string; messageId: string; from: 'buyer' | 'staff' }
  | { type: 'sample.status'; sampleId: string }
  // enquiries
  | { type: 'enquiry.received'; enquiryId: string }
  | { type: 'enquiry.reply'; enquiryId: string; replyId: string }
  // accounts
  | { type: 'b2b.applied'; userId: string }
  | { type: 'b2b.approved'; userId: string }
  | { type: 'b2b.rejected'; userId: string; reason?: string }
  // marketing (consent required)
  | { type: 'cart.abandoned'; cartId: string };

export type NotificationEventType = NotificationEvent['type'];
