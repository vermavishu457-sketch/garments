'use client';

import { useEffect, useRef } from 'react';
import { publicEnv } from '@/lib/env';

/**
 * Cloudflare Turnstile widget (only rendered when NEXT_PUBLIC_TURNSTILE_SITE_KEY is set).
 * It adds the hidden `cf-turnstile-response` input to the surrounding <form>, which
 * lib/security/bot.ts verifies. Tokens are single-use: remount it (change `key`) after a failed submit.
 */
type TurnstileApi = {
  render: (element: HTMLElement, options: { sitekey: string; theme: 'light'; size: 'flexible' }) => string;
  remove: (widgetId: string) => void;
};
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let scriptPromise: Promise<void> | null = null;
function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('turnstile failed to load'));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export function Turnstile() {
  const ref = useRef<HTMLDivElement>(null);
  const siteKey = publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

  useEffect(() => {
    if (!siteKey || !ref.current) return;
    let widgetId: string | null = null;
    let cancelled = false;
    const element = ref.current;
    loadTurnstile()
      .then(() => {
        if (cancelled || !window.turnstile) return;
        widgetId = window.turnstile.render(element, { sitekey: siteKey, theme: 'light', size: 'flexible' });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
    };
  }, [siteKey]);

  if (!siteKey) return null;
  return <div ref={ref} className="min-h-[65px]" />;
}
