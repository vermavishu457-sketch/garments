/**
 * Analytics helpers for the rest of the app (client components only).
 *
 *   import { trackEvent, trackAddToCart, trackPurchase } from '@/components/analytics/track';
 *
 * Every function is a NO-OP until the visitor has accepted analytics and an ID is
 * configured, so callers never need to check consent. Calls made after consent but
 * before the vendor scripts have loaded are queued (dataLayer / fbq queue) and sent
 * once they load — nothing here downloads a script (see runtime.ts for that).
 */
import { GA_ID, hasAnalyticsConsent, PIXEL_ID } from './consent';

export { hasAnalyticsConsent, openCookieSettings } from './consent';

type Params = Record<string, unknown>;
type FbqCall = (...args: unknown[]) => void;
type Fbq = FbqCall & {
  callMethod?: FbqCall;
  queue: unknown[];
  push: FbqCall;
  loaded: boolean;
  version: string;
};

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

let initialised = false;

/**
 * Create the gtag / fbq command queues (idempotent). Called only with consent.
 * Google Consent Mode v2: everything defaults to DENIED and only analytics storage
 * is granted — the banner asks for analytics, so ad signals stay off.
 */
export function initQueues(): void {
  if (initialised || typeof window === 'undefined') return;
  initialised = true;

  if (GA_ID) {
    window.dataLayer = window.dataLayer ?? [];
    window.gtag = function gtag() {
      // gtag.js only understands the raw `arguments` object, not an array.
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer?.push(arguments);
    };
    window.gtag('consent', 'default', {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied',
    });
    window.gtag('consent', 'update', { analytics_storage: 'granted' });
    window.gtag('js', new Date());
    // Page views are sent by us on every route change (App Router navigations are client-side).
    window.gtag('config', GA_ID, { send_page_view: false });
  }

  if (PIXEL_ID && !window.fbq) {
    // Same queueing stub as Meta's snippet: calls are stored until fbevents.js takes over.
    const fbq: Fbq = Object.assign(
      (...args: unknown[]) => {
        if (fbq.callMethod) fbq.callMethod(...args);
        else fbq.queue.push(args);
      },
      { queue: [] as unknown[], loaded: true, version: '2.0', push: (..._args: unknown[]) => {} },
    );
    fbq.push = fbq;
    window.fbq = fbq;
    window._fbq = fbq;
    fbq('consent', 'grant');
    fbq('init', PIXEL_ID);
  }
}

function ready(): boolean {
  if (typeof window === 'undefined' || !hasAnalyticsConsent()) return false;
  initQueues();
  return true;
}

/** GA4 event (recommended or custom name). No-op without consent. */
export function trackEvent(name: string, params: Params = {}): void {
  if (!ready()) return;
  window.gtag?.('event', name, params);
}

/** Meta Pixel standard event. No-op without consent or without a pixel ID. */
export function trackPixel(name: string, params: Params = {}): void {
  if (!ready()) return;
  window.fbq?.('track', name, params);
}

let lastPage = '';

/** Sent on first load (after consent) and on every client-side navigation. De-duplicated per URL. */
export function trackPageView(): void {
  if (!ready()) return;
  const page = window.location.pathname + window.location.search;
  if (page === lastPage) return;
  lastPage = page;
  window.gtag?.('event', 'page_view', {
    page_location: window.location.href,
    page_path: page,
    page_title: document.title,
  });
  window.fbq?.('track', 'PageView');
}

/* ---- e-commerce helpers (GA4 recommended events + the matching Meta events) ---- */

export type AnalyticsItem = {
  /** SKU or product id */
  id: string;
  name: string;
  category?: string;
  variant?: string;
  /** unit price in INR */
  price: number;
  quantity?: number;
};

const gaItems = (items: AnalyticsItem[]) =>
  items.map((item) => ({
    item_id: item.id,
    item_name: item.name,
    item_category: item.category,
    item_variant: item.variant,
    price: item.price,
    quantity: item.quantity ?? 1,
  }));

const total = (items: AnalyticsItem[]) =>
  Math.round(items.reduce((sum, item) => sum + item.price * (item.quantity ?? 1), 0) * 100) / 100;

const pixelContents = (items: AnalyticsItem[], value: number) => ({
  content_type: 'product',
  content_ids: items.map((item) => item.id),
  contents: items.map((item) => ({ id: item.id, quantity: item.quantity ?? 1 })),
  value,
  currency: 'INR',
});

export function trackViewItem(item: AnalyticsItem): void {
  trackEvent('view_item', { currency: 'INR', value: item.price, items: gaItems([item]) });
  trackPixel('ViewContent', { ...pixelContents([item], item.price), content_name: item.name });
}

export function trackAddToCart(item: AnalyticsItem): void {
  const value = total([item]);
  trackEvent('add_to_cart', { currency: 'INR', value, items: gaItems([item]) });
  trackPixel('AddToCart', pixelContents([item], value));
}

export function trackRemoveFromCart(item: AnalyticsItem): void {
  trackEvent('remove_from_cart', { currency: 'INR', value: total([item]), items: gaItems([item]) });
}

export function trackViewCart(items: AnalyticsItem[]): void {
  trackEvent('view_cart', { currency: 'INR', value: total(items), items: gaItems(items) });
}

export function trackBeginCheckout(items: AnalyticsItem[], coupon?: string): void {
  const value = total(items);
  trackEvent('begin_checkout', { currency: 'INR', value, coupon, items: gaItems(items) });
  trackPixel('InitiateCheckout', { ...pixelContents(items, value), num_items: items.length });
}

export function trackAddPaymentInfo(items: AnalyticsItem[], paymentType: string): void {
  trackEvent('add_payment_info', {
    currency: 'INR',
    value: total(items),
    payment_type: paymentType,
    items: gaItems(items),
  });
  trackPixel('AddPaymentInfo');
}

export function trackPurchase(order: {
  /** order number – GA4 de-duplicates purchases on it */
  transactionId: string;
  /** order total in INR, including GST and shipping */
  value: number;
  tax?: number;
  shipping?: number;
  coupon?: string;
  items: AnalyticsItem[];
}): void {
  trackEvent('purchase', {
    transaction_id: order.transactionId,
    currency: 'INR',
    value: order.value,
    tax: order.tax,
    shipping: order.shipping,
    coupon: order.coupon,
    items: gaItems(order.items),
  });
  trackPixel('Purchase', pixelContents(order.items, order.value));
}

/** Bulk quote request, contact / dealership enquiry, catalog download … */
export function trackLead(form: string, params: Params = {}): void {
  trackEvent('generate_lead', { form, currency: 'INR', ...params });
  trackPixel('Lead', { content_name: form });
}

export function trackSearch(term: string): void {
  trackEvent('search', { search_term: term });
  trackPixel('Search', { search_string: term });
}

/** WhatsApp / call button taps – the main conversion for many B2B buyers. */
export function trackContactClick(channel: 'whatsapp' | 'phone' | 'email', location?: string): void {
  trackEvent('contact_click', { channel, location });
  trackPixel('Contact', { channel });
}
