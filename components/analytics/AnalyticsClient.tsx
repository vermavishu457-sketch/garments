'use client';

import { usePathname } from 'next/navigation';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  ANALYTICS_CONFIGURED,
  CONSENT_OPEN_EVENT,
  readConsent,
  writeConsent,
  type ConsentChoice,
} from './consent';
import type { ConsentStrings } from './ConsentBanner';

/**
 * Analytics bootstrap — the only analytics code in the initial bundle (≈1 KB).
 * It does nothing until the page has loaded and the main thread is idle. Then:
 *   · consent already given  → download the runtime chunk, which queues the page view
 *                              and loads gtag / Pixel after interaction or idle
 *   · no choice yet          → download and show the banner chunk
 *   · declined               → nothing is downloaded at all
 * Same code path on mobile and desktop; phones just never pay for it up front.
 */
const ConsentBanner = lazy(() => import('./ConsentBanner'));
// First-party RUM, cookieless (no consent needed). Only rendered on Vercel, after idle.
const SpeedInsights = lazy(() =>
  import('@vercel/speed-insights/next').then((mod) => ({ default: mod.SpeedInsights })),
);

type Runtime = typeof import('./runtime');

function afterLoadAndIdle(callback: () => void): () => void {
  let cancelled = false;
  const idle = () => {
    if (cancelled) return;
    if ('requestIdleCallback' in window)
      window.requestIdleCallback(() => !cancelled && callback(), { timeout: 4000 });
    else setTimeout(() => !cancelled && callback(), 1500);
  };
  if (document.readyState === 'complete') idle();
  else window.addEventListener('load', idle, { once: true });
  return () => {
    cancelled = true;
    window.removeEventListener('load', idle);
  };
}

export function AnalyticsClient({
  strings,
  speedInsights,
}: {
  strings: ConsentStrings;
  speedInsights: boolean;
}) {
  const pathname = usePathname();
  const runtime = useRef<Runtime | null>(null);
  const [idle, setIdle] = useState(false);
  const [banner, setBanner] = useState<'closed' | 'auto' | 'requested'>('closed');

  const start = useCallback(async (immediate: boolean) => {
    runtime.current ??= await import('./runtime');
    runtime.current.startAnalytics({ immediate });
  }, []);

  useEffect(() => {
    const cancel = afterLoadAndIdle(() => {
      setIdle(true);
      if (!ANALYTICS_CONFIGURED) return;
      const choice = readConsent();
      if (choice === 'granted') void start(false);
      else if (choice === null) setBanner('auto');
    });
    const open = () => setBanner('requested');
    if (ANALYTICS_CONFIGURED) window.addEventListener(CONSENT_OPEN_EVENT, open);
    return () => {
      cancel();
      window.removeEventListener(CONSENT_OPEN_EVENT, open);
    };
  }, [start]);

  // Client-side navigations: one page_view per URL (no-op without consent).
  useEffect(() => {
    runtime.current?.pageView();
  }, [pathname]);

  const onChoice = useCallback(
    (choice: ConsentChoice) => {
      writeConsent(choice);
      setBanner('closed');
      if (choice === 'granted') void start(true);
      // Declining only needs work if analytics was running in this session.
      else runtime.current?.stopAnalytics();
    },
    [start],
  );

  return (
    <>
      {banner !== 'closed' ? (
        <Suspense fallback={null}>
          <ConsentBanner strings={strings} focusOnOpen={banner === 'requested'} onChoice={onChoice} />
        </Suspense>
      ) : null}
      {speedInsights && idle ? (
        <Suspense fallback={null}>
          <SpeedInsights />
        </Suspense>
      ) : null}
    </>
  );
}
