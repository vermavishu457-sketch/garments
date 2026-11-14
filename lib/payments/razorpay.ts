import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';
import { publicEnv, serverEnv } from '@/lib/env';

/**
 * Minimal Razorpay REST client (no SDK → smaller serverless bundle).
 * Card data never touches our servers: Razorpay Standard Checkout collects it.
 * An order is marked paid ONLY from the signature-verified webhook
 * (app/api/webhooks/razorpay) — the browser callback is just a UX hint.
 */
const API = 'https://api.razorpay.com/v1';

export function isRazorpayConfigured(): boolean {
  return Boolean(publicEnv.NEXT_PUBLIC_RAZORPAY_KEY_ID && serverEnv().RAZORPAY_KEY_SECRET);
}

function authHeader(): string {
  const id = publicEnv.NEXT_PUBLIC_RAZORPAY_KEY_ID;
  const secret = serverEnv().RAZORPAY_KEY_SECRET;
  if (!id || !secret) throw new Error('Razorpay is not configured.');
  return `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`;
}

async function request<T>(
  path: string,
  init: { method?: 'GET' | 'POST'; body?: unknown; idempotencyKey?: string } = {},
): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: authHeader(),
      'Content-Type': 'application/json',
      ...(init.idempotencyKey ? { 'X-Razorpay-Idempotency': init.idempotencyKey } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as T & {
    error?: { description?: string; code?: string };
  };
  if (!res.ok) {
    throw new Error(`Razorpay ${res.status}: ${json.error?.description ?? 'request failed'}`);
  }
  return json;
}

export const toPaise = (rupees: number): number => Math.round(rupees * 100);
export const fromPaise = (paise: number): number => Math.round(paise) / 100;

export type RazorpayOrder = {
  id: string;
  amount: number;
  amount_paid: number;
  currency: string;
  receipt: string;
  status: string;
};
export type RazorpayPayment = {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';
  method: string;
  email?: string;
  contact?: string;
  error_description?: string | null;
  notes?: Record<string, string>;
};
export type RazorpayRefund = {
  id: string;
  payment_id: string;
  amount: number;
  status: 'pending' | 'processed' | 'failed';
};

/** Create a Razorpay order. `notes` carry our ids so the webhook can reconcile without guessing. */
export function createRazorpayOrder(input: {
  amountRupees: number;
  receipt: string;
  notes: {
    order_id: string;
    order_number: string;
    kind: 'full' | 'advance' | 'balance' | 'sample';
    sample_id?: string;
  };
}): Promise<RazorpayOrder> {
  return request<RazorpayOrder>('/orders', {
    method: 'POST',
    body: {
      amount: toPaise(input.amountRupees),
      currency: 'INR',
      receipt: input.receipt.slice(0, 40),
      notes: input.notes,
      payment_capture: 1,
    },
  });
}

export function fetchRazorpayOrderPayments(razorpayOrderId: string): Promise<{ items: RazorpayPayment[] }> {
  return request<{ items: RazorpayPayment[] }>(`/orders/${razorpayOrderId}/payments`);
}

export function fetchRazorpayPayment(paymentId: string): Promise<RazorpayPayment> {
  return request<RazorpayPayment>(`/payments/${paymentId}`);
}

export function createRazorpayRefund(input: {
  paymentId: string;
  amountRupees: number;
  notes?: Record<string, string>;
  idempotencyKey?: string;
}): Promise<RazorpayRefund> {
  return request<RazorpayRefund>(`/payments/${input.paymentId}/refund`, {
    method: 'POST',
    body: { amount: toPaise(input.amountRupees), speed: 'normal', notes: input.notes ?? {} },
    idempotencyKey: input.idempotencyKey,
  });
}

function hmacEquals(expectedHex: string, receivedHex: string): boolean {
  const a = Buffer.from(expectedHex, 'utf8');
  const b = Buffer.from(receivedHex, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Verify the signature returned to the browser by Checkout (order_id|payment_id signed with the key secret). */
export function verifyCheckoutSignature(input: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  signature: string;
}): boolean {
  const secret = serverEnv().RAZORPAY_KEY_SECRET;
  if (!secret) return false;
  const expected = createHmac('sha256', secret)
    .update(`${input.razorpayOrderId}|${input.razorpayPaymentId}`)
    .digest('hex');
  return hmacEquals(expected, input.signature);
}

/** Verify a webhook: HMAC-SHA256 of the RAW request body with the webhook secret. */
export function verifyWebhookSignature(rawBody: string, signature: string | null): boolean {
  const secret = serverEnv().RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
  return hmacEquals(expected, signature);
}
