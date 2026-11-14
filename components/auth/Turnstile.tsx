'use client';

import { useEffect, useRef } from 'react';
import { useActionFormState } from '@/components/forms/ActionForm';
import { publicEnv } from '@/lib/env';

type TurnstileApi = {
  render: (container: HTMLElement, options: { sitekey: string }) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

/**
 * The Turnstile script's global, read through a local type. We deliberately do NOT
 * augment the global `Window` interface: the checkout module declares its own
 * (different) shape, and two global declarations of one property do not merge.
 */
function turnstileApi(): TurnstileApi | undefined {
  return (window as unknown as { turnstile?: TurnstileApi }).turnstile;
}

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/**
 * Cloudflare Turnstile widget for forms that send SMS / e-mail. Renders nothing (and
 * loads nothing) unless NEXT_PUBLIC_TURNSTILE_SITE_KEY is set — the server side
 * (`checkBot`) only asks for a token in that case. The widget adds the hidden
 * `cf-turnstile-response` input to the surrounding <form>. Must sit inside <ActionForm>.
 */
export function Turnstile() {
  const siteKey = publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const { pending } = useActionFormState();
  const wasPending = useRef(false);

  useEffect(() => {
    if (!siteKey) return;
    let cancelled = false;
    const mount = () => {
      const api = turnstileApi();
      if (cancelled || !container.current || !api || widgetId.current) return;
      widgetId.current = api.render(container.current, { sitekey: siteKey });
    };
    let script: HTMLScriptElement | null = null;
    if (turnstileApi()) {
      mount();
    } else {
      script = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
      if (!script) {
        script = document.createElement('script');
        script.src = SCRIPT_SRC;
        script.async = true;
        document.head.appendChild(script);
      }
      script.addEventListener('load', mount);
    }
    return () => {
      cancelled = true;
      script?.removeEventListener('load', mount);
      if (widgetId.current) turnstileApi()?.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [siteKey]);

  // A token is single-use: get a fresh one after every submit attempt.
  useEffect(() => {
    if (wasPending.current && !pending && widgetId.current) {
      turnstileApi()?.reset(widgetId.current);
    }
    wasPending.current = pending;
  }, [pending]);

  if (!siteKey) return null;
  return <div ref={container} className="min-h-[65px]" />;
}
