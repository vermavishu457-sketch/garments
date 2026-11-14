/**
 * Analytics runtime — a separate chunk that is only downloaded after the page is
 * idle AND (the visitor has already consented OR has just answered the banner).
 *
 * Vendor scripts (gtag.js, fbevents.js) are injected as async <script> tags after
 * the first interaction or a second idle period, so they can never block
 * rendering or compete with the LCP image.
 */
import { GA_ID, PIXEL_ID } from './consent';
import { initQueues, trackEvent, trackPageView } from './track';

let scriptsRequested = false;
let vitalsStarted = false;

function injectScript(src: string): void {
  if (document.querySelector(`script[src="${src}"]`)) return;
  const script = document.createElement('script');
  script.src = src;
  script.async = true;
  document.head.appendChild(script);
}

function loadVendorScripts(): void {
  if (scriptsRequested) return;
  scriptsRequested = true;
  if (GA_ID) injectScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`);
  if (PIXEL_ID) injectScript('https://connect.facebook.net/en_US/fbevents.js');
  reportWebVitals();
}

/** Core Web Vitals from real visitors → GA4 events (LCP, CLS, INP), in the format Google documents. */
function reportWebVitals(): void {
  if (vitalsStarted || !GA_ID) return;
  vitalsStarted = true;
  void import('web-vitals').then(({ onCLS, onINP, onLCP }) => {
    const send = (metric: { name: string; id: string; value: number; delta: number; rating: string }) =>
      trackEvent(metric.name, {
        // CLS is a small decimal; GA4 values are more useful as integers
        value: Math.round(metric.name === 'CLS' ? metric.delta * 1000 : metric.delta),
        metric_id: metric.id,
        metric_value: metric.value,
        metric_delta: metric.delta,
        metric_rating: metric.rating,
        non_interaction: true,
      });
    onCLS(send);
    onINP(send);
    onLCP(send);
  });
}

const INTERACTION_EVENTS = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;

function onFirstInteractionOrIdle(callback: () => void): void {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    for (const name of INTERACTION_EVENTS) window.removeEventListener(name, run);
    callback();
  };
  for (const name of INTERACTION_EVENTS) window.addEventListener(name, run, { once: true, passive: true });
  // No interaction (e.g. the visitor is reading): wait a moment, then use an idle slot.
  window.setTimeout(() => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 4000 });
    else run();
  }, 3000);
}

/**
 * Consent is granted. `immediate` = the visitor has just pressed "Accept"
 * (that click is the interaction), otherwise wait for interaction / idle.
 */
export function startAnalytics(options: { immediate?: boolean } = {}): void {
  if (GA_ID) (window as unknown as Record<string, unknown>)[`ga-disable-${GA_ID}`] = false;
  initQueues();
  // Covers a visitor who withdrew consent earlier in this session and accepts again.
  window.gtag?.('consent', 'update', { analytics_storage: 'granted' });
  window.fbq?.('consent', 'grant');
  trackPageView();
  if (options.immediate) loadVendorScripts();
  else onFirstInteractionOrIdle(loadVendorScripts);
}

function expireCookie(name: string): void {
  const host = window.location.hostname;
  const domains = ['', `; Domain=${host}`, `; Domain=.${host.split('.').slice(-2).join('.')}`];
  for (const domain of domains) {
    document.cookie = `${name}=; Max-Age=0; Path=/${domain}`;
  }
}

/** Consent withdrawn ("Essential only"): stop sending and remove the analytics cookies. */
export function stopAnalytics(): void {
  if (GA_ID) (window as unknown as Record<string, unknown>)[`ga-disable-${GA_ID}`] = true;
  window.gtag?.('consent', 'update', { analytics_storage: 'denied' });
  window.fbq?.('consent', 'revoke');
  for (const cookie of document.cookie.split(';')) {
    const name = cookie.split('=')[0]?.trim() ?? '';
    if (name === '_ga' || name.startsWith('_ga_') || name === '_gid' || name === '_fbp' || name === '_fbc') {
      expireCookie(name);
    }
  }
}

/** Client-side navigation. No-op without consent; de-duplicated per URL. */
export function pageView(): void {
  trackPageView();
}
