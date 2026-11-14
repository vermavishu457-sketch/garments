'use client';

import { useEffect, useRef } from 'react';
import { publicEnv } from '@/lib/env';

type TurnstileOptions = {
  sitekey: string;
  language?: string;
  callback?: (token: string) => void;
  'expired-callback'?: () => void;
  'error-callback'?: () => void;
};

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let scriptPromise: Promise<void> | null = null;

function loadScript(): Promise<void> {
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
    if (existing && 'turnstile' in window) return resolve();
    const script = existing ?? document.createElement('script');
    script.addEventListener('load', () => resolve());
    script.addEventListener('error', () => {
      scriptPromise = null;
      reject(new Error('Turnstile failed to load'));
    });
    if (!existing) {
      script.src = SCRIPT_SRC;
      script.async = true;
      document.head.appendChild(script);
    }
  });
  return scriptPromise;
}

/**
 * Cloudflare Turnstile for forms that submit through a callback instead of
 * <ActionForm> (the RFQ wizard). Renders nothing unless
 * NEXT_PUBLIC_TURNSTILE_SITE_KEY is set; the server (checkBot) then requires the
 * token. The third-party script loads only when this box mounts (review step).
 */
export function TurnstileBox({
  onToken,
  locale,
  className,
}: {
  onToken: (token: string) => void;
  locale?: string;
  className?: string;
}) {
  const siteKey = publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const holder = useRef<HTMLDivElement>(null);
  const callback = useRef(onToken);
  useEffect(() => {
    callback.current = onToken;
  }, [onToken]);

  useEffect(() => {
    const element = holder.current;
    if (!siteKey || !element) return;
    let alive = true;
    let widgetId: string | null = null;
    // The global is declared (with a narrower options type) by the enquiry form's widget.
    const api = () =>
      (
        window as unknown as {
          turnstile?: {
            render: (el: HTMLElement, o: TurnstileOptions) => string;
            remove: (id: string) => void;
          };
        }
      ).turnstile;
    loadScript()
      .then(() => {
        if (!alive) return;
        widgetId =
          api()?.render(element, {
            sitekey: siteKey,
            language: locale,
            callback: (token) => callback.current(token),
            'expired-callback': () => callback.current(''),
            'error-callback': () => callback.current(''),
          }) ?? null;
      })
      .catch(() => {
        // the server answers with a clear "could not verify" message when the token is missing
      });
    return () => {
      alive = false;
      if (widgetId) api()?.remove(widgetId);
    };
  }, [siteKey, locale]);

  if (!siteKey) return null;
  return <div ref={holder} className={className ?? 'min-h-[65px]'} />;
}
