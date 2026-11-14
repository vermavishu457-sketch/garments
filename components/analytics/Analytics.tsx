import { getTranslations } from 'next-intl/server';
import { AnalyticsClient } from './AnalyticsClient';
import { ANALYTICS_CONFIGURED, PIXEL_ID } from './consent';

/**
 * Consent-aware analytics, mounted once in the public layout.
 *
 *  · Nothing third-party loads before consent. GA4 (Consent Mode v2, default denied) and the
 *    Meta Pixel are injected only after "Accept" AND after the first interaction or an idle
 *    period — never render-blocking, never in the initial JavaScript.
 *  · Page views are tracked on route change; LCP / CLS / INP from real visitors go to GA4.
 *  · Vercel Speed Insights (first-party, cookieless) is rendered lazily, on Vercel only.
 *  · No IDs configured and not on Vercel → this renders nothing and ships no JavaScript.
 *
 * Other modules track events with `@/components/analytics/track` (no-ops without consent).
 */
export async function Analytics({ locale }: { locale: 'en' | 'hi' }) {
  const speedInsights = process.env.VERCEL === '1';
  if (!ANALYTICS_CONFIGURED && !speedInsights) return null;

  const [t, th] = await Promise.all([
    getTranslations({ locale, namespace: 'common' }),
    getTranslations({ locale, namespace: 'howto' }),
  ]);
  // The banner text must name everything it switches on: add the Pixel sentence only when one is configured.
  const text = PIXEL_ID ? `${t('consent.text')} ${th('consent.pixelNote')}` : t('consent.text');

  return (
    <AnalyticsClient
      speedInsights={speedInsights}
      strings={{
        title: t('consent.title'),
        text,
        accept: t('consent.accept'),
        decline: t('consent.decline'),
      }}
    />
  );
}
