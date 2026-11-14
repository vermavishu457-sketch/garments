'use client';

import { useLocale } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { confirmRazorpayPaymentAction, getPaymentStatusAction } from '@/lib/checkout/actions';
import type { RazorpayCheckoutData } from '@/lib/checkout/types';
import { getPathname } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';

/**
 * Razorpay Standard Checkout, loaded on demand (nothing from Razorpay is on the page
 * until the customer presses Pay). Card / UPI / bank details are entered inside
 * Razorpay's own iframe and never reach our servers.
 *
 * After the success callback we ask OUR server to confirm with Razorpay; while the
 * bank is still capturing we show "confirming your payment" and poll the order.
 */
const SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js';
const POLL_INTERVAL_MS = 3000;
const POLL_ATTEMPTS = 40; // ≈ 2 minutes

type RazorpaySuccess = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};
type RazorpayInstance = {
  open: () => void;
  on: (event: 'payment.failed', handler: (response: { error?: { description?: string } }) => void) => void;
};
type RazorpayOptions = {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  prefill: { name: string; email: string; contact: string };
  notes: Record<string, string>;
  theme: { color: string };
  retry: { enabled: boolean; max_count: number };
  modal: { ondismiss: () => void; confirm_close: boolean };
  handler: (response: RazorpaySuccess) => void;
};
declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

let scriptPromise: Promise<boolean> | null = null;
function loadRazorpay(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  scriptPromise ??= new Promise<boolean>((resolve) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => {
      scriptPromise = null; // allow a retry on the next click
      script.remove();
      resolve(false);
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export type RazorpayPhase = 'idle' | 'opening' | 'open' | 'confirming' | 'timeout';

export function useRazorpay(messages: { loadFailed: string; failed: string }) {
  const locale = useLocale() as Locale;
  const [phase, setPhase] = useState<RazorpayPhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const go = useCallback(
    (path: string) => {
      // full navigation: the header cart badge and all server data are re-read
      window.location.assign(getPathname({ href: path, locale }));
    },
    [locale],
  );

  /** Poll our order until it is paid (the webhook / reconcile job may beat the browser). */
  const waitForPayment = useCallback(
    async (data: Pick<RazorpayCheckoutData, 'orderId' | 'token'>): Promise<void> => {
      setPhase('confirming');
      for (let attempt = 0; attempt < POLL_ATTEMPTS && alive.current; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
        const result = await getPaymentStatusAction({
          orderId: data.orderId,
          token: data.token,
          deep: attempt % 3 === 2,
        }).catch(() => null);
        if (result?.ok && result.data.status === 'paid') return go(result.data.confirmationUrl);
      }
      if (alive.current) setPhase('timeout');
    },
    [go],
  );

  const pay = useCallback(
    async (data: RazorpayCheckoutData, options: { onDismiss?: () => void } = {}) => {
      setError(null);
      setPhase('opening');
      if (!(await loadRazorpay()) || !window.Razorpay) {
        setPhase('idle');
        setError(messages.loadFailed);
        return;
      }
      const checkout = new window.Razorpay({
        key: data.keyId,
        amount: data.amount,
        currency: data.currency,
        name: data.name,
        description: data.description,
        order_id: data.razorpayOrderId,
        prefill: data.prefill,
        notes: data.notes,
        theme: { color: '#14161a' },
        retry: { enabled: true, max_count: 3 },
        modal: {
          confirm_close: true,
          ondismiss: () => {
            setPhase((current) => (current === 'open' ? 'idle' : current));
            options.onDismiss?.();
          },
        },
        handler: (response) => {
          void (async () => {
            setPhase('confirming');
            const confirmed = await confirmRazorpayPaymentAction({
              orderId: data.orderId,
              token: data.token,
              ...response,
            }).catch(() => null);
            if (confirmed?.ok && confirmed.data.status === 'paid') return go(confirmed.data.confirmationUrl);
            if (confirmed && !confirmed.ok) setError(confirmed.error);
            // captured late, or our confirmation call failed: the webhook will still record it
            await waitForPayment(data);
          })();
        },
      });
      // Razorpay keeps its window open after a failed attempt so the customer can retry there.
      checkout.on('payment.failed', (response) => setError(response.error?.description || messages.failed));
      setPhase('open');
      checkout.open();
    },
    [go, messages.failed, messages.loadFailed, waitForPayment],
  );

  return { phase, error, pay, waitForPayment, go };
}
