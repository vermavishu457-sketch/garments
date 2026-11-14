'use client';

import { useEffect, useRef } from 'react';
import { useActionFormState } from '@/components/forms/ActionForm';
import { publicEnv } from '@/lib/env';

type TurnstileApi = {
  render: (element: HTMLElement, options: { sitekey: string; language?: string }) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};
/** Read through a local cast (not a global `Window` augmentation) so this file stands alone. */
const turnstile = () => (window as unknown as { turnstile?: TurnstileApi }).turnstile;

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let scriptPromise: Promise<void> | null = null;

function loadScript(): Promise<void> {
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('Turnstile failed to load'));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

/**
 * Cloudflare Turnstile for <ActionForm> forms. Renders nothing unless
 * NEXT_PUBLIC_TURNSTILE_SITE_KEY is set (checkBot() on the server then requires the token).
 * Unlike the auth-form widget, the third-party script is requested only when the visitor
 * first focuses a field: these forms sit on static marketing pages where most visitors
 * never type anything. The single-use token is refreshed after every submit attempt.
 */
export function Turnstile({ locale }: { locale?: string }) {
  const siteKey = publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const holder = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const wasPending = useRef(false);
  const { pending } = useActionFormState();

  useEffect(() => {
    const element = holder.current;
    const form = element?.closest('form');
    if (!siteKey || !element || !form) return;
    let alive = true;
    const start = () => {
      loadScript()
        .then(() => {
          const api = turnstile();
          if (!alive || widgetId.current || !api) return;
          widgetId.current = api.render(element, { sitekey: siteKey, language: locale });
        })
        .catch(() => {
          // The server answers with a clear "could not verify" message if the token is missing.
        });
    };
    form.addEventListener('focusin', start, { once: true });
    return () => {
      alive = false;
      form.removeEventListener('focusin', start);
      if (widgetId.current) turnstile()?.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [siteKey, locale]);

  useEffect(() => {
    if (wasPending.current && !pending && widgetId.current) turnstile()?.reset(widgetId.current);
    wasPending.current = pending;
  }, [pending]);

  if (!siteKey) return null;
  return <div ref={holder} className="min-h-[65px]" />;
}
