/**
 * Order status state machine (pure, unit-tested).
 * Every status change in the app goes through `canTransition` (lib/orders/service.ts),
 * so customers always see a consistent timeline.
 */
import type { Enums } from '@/types/database';

export type OrderStatus = Enums<'order_status'>;
export type SalesChannel = Enums<'sales_channel'>;

export const ORDER_STATUSES: readonly OrderStatus[] = [
  'pending_payment',
  'payment_verification',
  'confirmed',
  'in_production',
  'qc',
  'packed',
  'dispatched',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'returned',
  'refunded',
  'on_hold',
];

const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending_payment: ['payment_verification', 'confirmed', 'cancelled', 'on_hold'],
  payment_verification: ['confirmed', 'pending_payment', 'cancelled', 'on_hold'],
  confirmed: ['in_production', 'packed', 'cancelled', 'on_hold', 'refunded'],
  in_production: ['qc', 'cancelled', 'on_hold'],
  qc: ['packed', 'in_production', 'on_hold'],
  packed: ['dispatched', 'cancelled', 'on_hold'],
  dispatched: ['out_for_delivery', 'delivered', 'returned', 'on_hold'],
  out_for_delivery: ['delivered', 'returned', 'dispatched'],
  delivered: ['returned', 'refunded'],
  cancelled: ['refunded'],
  returned: ['refunded', 'dispatched'],
  refunded: [],
  // from on_hold an order goes back to where it was (orders.status_before_hold) or is cancelled
  on_hold: [
    'pending_payment',
    'payment_verification',
    'confirmed',
    'in_production',
    'qc',
    'packed',
    'dispatched',
    'cancelled',
  ],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return from !== to && TRANSITIONS[from].includes(to);
}

export function nextStatuses(from: OrderStatus): OrderStatus[] {
  return TRANSITIONS[from];
}

export const TERMINAL_STATUSES: readonly OrderStatus[] = ['delivered', 'cancelled', 'returned', 'refunded'];
export const ACTIVE_STATUSES: readonly OrderStatus[] = ORDER_STATUSES.filter(
  (s) => !TERMINAL_STATUSES.includes(s),
);

/** A customer may cancel on their own only before production / dispatch starts. */
export function customerCanCancel(status: OrderStatus, channel: SalesChannel): boolean {
  if (channel === 'b2b') return status === 'pending_payment' || status === 'payment_verification';
  return ['pending_payment', 'payment_verification', 'confirmed'].includes(status);
}

export function isPaidStatus(status: OrderStatus): boolean {
  return !['pending_payment', 'payment_verification', 'cancelled'].includes(status);
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, { en: string; hi: string }> = {
  pending_payment: { en: 'Awaiting payment', hi: 'भुगतान बाकी' },
  payment_verification: { en: 'Verifying payment', hi: 'भुगतान की जाँच हो रही है' },
  confirmed: { en: 'Confirmed', hi: 'ऑर्डर कन्फ़र्म' },
  in_production: { en: 'In production', hi: 'उत्पादन में' },
  qc: { en: 'Quality check', hi: 'क्वालिटी चेक' },
  packed: { en: 'Packed', hi: 'पैक हो गया' },
  dispatched: { en: 'Dispatched', hi: 'भेज दिया गया' },
  out_for_delivery: { en: 'Out for delivery', hi: 'डिलीवरी के लिए निकला' },
  delivered: { en: 'Delivered', hi: 'डिलीवर हो गया' },
  cancelled: { en: 'Cancelled', hi: 'रद्द' },
  returned: { en: 'Returned', hi: 'वापस आया' },
  refunded: { en: 'Refunded', hi: 'रिफ़ंड हो गया' },
  on_hold: { en: 'On hold', hi: 'होल्ड पर' },
};

export type StatusTone = 'neutral' | 'info' | 'warning' | 'success' | 'danger';
export const ORDER_STATUS_TONE: Record<OrderStatus, StatusTone> = {
  pending_payment: 'warning',
  payment_verification: 'warning',
  confirmed: 'info',
  in_production: 'info',
  qc: 'info',
  packed: 'info',
  dispatched: 'info',
  out_for_delivery: 'info',
  delivered: 'success',
  cancelled: 'danger',
  returned: 'danger',
  refunded: 'neutral',
  on_hold: 'warning',
};

/** The happy-path steps shown as a progress timeline to the customer. */
export function timelineSteps(channel: SalesChannel, madeToOrder: boolean): OrderStatus[] {
  if (channel === 'b2b' || madeToOrder) {
    return ['pending_payment', 'confirmed', 'in_production', 'qc', 'packed', 'dispatched', 'delivered'];
  }
  return ['pending_payment', 'confirmed', 'packed', 'dispatched', 'out_for_delivery', 'delivered'];
}

/** Index of the furthest reached step (−1 when the order left the happy path). */
export function timelineIndex(steps: OrderStatus[], status: OrderStatus): number {
  const direct = steps.indexOf(status);
  if (direct >= 0) return direct;
  if (status === 'payment_verification') return 0;
  if (status === 'out_for_delivery') return steps.indexOf('dispatched');
  if (status === 'qc') return steps.indexOf('confirmed');
  if (status === 'in_production') return steps.indexOf('confirmed');
  return -1;
}

/* ---- production stages ------------------------------------------------------- */
export type ProductionStatus = Enums<'production_status'>;
export const PRODUCTION_STAGES: readonly ProductionStatus[] = [
  'queued',
  'cutting',
  'stitching',
  'finishing',
  'qc',
  'packing',
  'ready',
];
export const PRODUCTION_LABELS: Record<ProductionStatus, { en: string; hi: string }> = {
  queued: { en: 'Queued', hi: 'कतार में' },
  cutting: { en: 'Cutting', hi: 'कटिंग' },
  stitching: { en: 'Stitching', hi: 'सिलाई' },
  finishing: { en: 'Finishing', hi: 'फ़िनिशिंग' },
  qc: { en: 'Quality check', hi: 'क्वालिटी चेक' },
  packing: { en: 'Packing', hi: 'पैकिंग' },
  ready: { en: 'Ready to dispatch', hi: 'भेजने के लिए तैयार' },
};
/** Default progress % when a job enters a stage (admin can fine-tune). */
export const PRODUCTION_PROGRESS: Record<ProductionStatus, number> = {
  queued: 0,
  cutting: 15,
  stitching: 45,
  finishing: 70,
  qc: 85,
  packing: 95,
  ready: 100,
};

/** Order status implied by a production stage. */
export function orderStatusForProduction(stage: ProductionStatus): OrderStatus {
  if (stage === 'qc') return 'qc';
  if (stage === 'packing' || stage === 'ready') return 'packed';
  return 'in_production';
}

export const QUOTE_STATUS_LABELS: Record<Enums<'quote_status'>, { en: string; hi: string }> = {
  new: { en: 'Received', hi: 'प्राप्त हुआ' },
  in_review: { en: 'In review', hi: 'समीक्षा में' },
  quoted: { en: 'Quotation sent', hi: 'कोटेशन भेजा गया' },
  negotiating: { en: 'Negotiating', hi: 'बातचीत जारी' },
  accepted: { en: 'Accepted', hi: 'स्वीकृत' },
  rejected: { en: 'Rejected', hi: 'अस्वीकृत' },
  expired: { en: 'Expired', hi: 'समय समाप्त' },
  converted: { en: 'Converted to order', hi: 'ऑर्डर बन गया' },
};
