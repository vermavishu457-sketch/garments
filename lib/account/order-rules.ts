/**
 * What a customer may do with an order from the account page (pure, unit-tested).
 * These only decide what the UI offers — the server actions re-check everything.
 */
import type { OrderStatus, SalesChannel } from '@/lib/orders/state-machine';
import type { Enums } from '@/types/database';

export type ReturnKind = Enums<'return_type'>;

const PAYABLE: readonly OrderStatus[] = [
  'pending_payment',
  'confirmed',
  'in_production',
  'qc',
  'packed',
  'dispatched',
  'out_for_delivery',
  'delivered',
];

/**
 * 'pay' (nothing paid yet) · 'balance' (advance paid, rest due) · null (nothing to pay online now).
 * Not offered while a bank transfer is being verified (avoids paying twice), on hold /
 * closed orders, or for cash-on-delivery orders (collected by the courier).
 */
export function payCta(order: {
  status: OrderStatus;
  balance_due: number;
  amount_paid: number;
  payment_method: Enums<'payment_method'> | null;
}): 'pay' | 'balance' | null {
  if (Number(order.balance_due) <= 0) return null;
  if (!PAYABLE.includes(order.status)) return null;
  if (order.payment_method === 'cod') return null;
  return Number(order.amount_paid) > 0 ? 'balance' : 'pay';
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Return / exchange / defect window after delivery (`commerce.return_window_days` in site settings;
 * 0 switches self-service requests off). Bulk orders are made to order, so only a defect claim is offered.
 */
export function returnWindow(input: {
  status: OrderStatus;
  channel: SalesChannel;
  deliveredAt: string | Date | null;
  windowDays: number;
  now?: Date;
}): { open: boolean; kinds: ReturnKind[]; deadline: Date | null } {
  const closed = { open: false, kinds: [] as ReturnKind[], deadline: null };
  if (input.status !== 'delivered' || input.windowDays <= 0 || !input.deliveredAt) return closed;
  const delivered = new Date(input.deliveredAt);
  if (Number.isNaN(delivered.getTime())) return closed;
  const deadline = new Date(delivered.getTime() + input.windowDays * DAY_MS);
  if ((input.now ?? new Date()).getTime() > deadline.getTime()) return { ...closed, deadline };
  return {
    open: true,
    kinds: input.channel === 'b2b' ? ['defect_claim'] : ['return', 'exchange', 'defect_claim'],
    deadline,
  };
}

/** Return requests that are still being handled (a new one is not offered meanwhile). */
export function isOpenReturn(status: Enums<'return_status'>): boolean {
  return status === 'requested' || status === 'approved' || status === 'received';
}
