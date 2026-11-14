'use client';

import { useEffect } from 'react';
import { trackPurchase, type AnalyticsItem } from '@/components/analytics/track';

/**
 * Fires the GA4 / Meta "purchase" event once per order per browser (consent-aware: the
 * analytics helpers are no-ops until the visitor accepts analytics cookies). Rendered on the
 * confirmation page only for a fresh order that is real for the customer (paid, COD, or transfer).
 */
export function PurchaseTracker(props: {
  orderNumber: string;
  value: number;
  tax: number;
  shipping: number;
  coupon: string | null;
  items: AnalyticsItem[];
}) {
  const { orderNumber, value, tax, shipping, coupon, items } = props;
  useEffect(() => {
    const key = `purchase:${orderNumber}`;
    try {
      if (window.sessionStorage.getItem(key) || window.localStorage.getItem(key)) return;
      window.localStorage.setItem(key, '1');
    } catch {
      // storage blocked: GA4 still de-duplicates on the transaction id
    }
    trackPurchase({ transactionId: orderNumber, value, tax, shipping, coupon: coupon ?? undefined, items });
    // one event per order: the order number is the only real dependency
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderNumber]);
  return null;
}
