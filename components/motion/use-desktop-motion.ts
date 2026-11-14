'use client';

import { useSyncExternalStore } from 'react';

/**
 * THE single definition of "desktop motion":
 *   viewport ≥ 1024px  AND  fine pointer (mouse/trackpad)  AND  no reduced-motion preference.
 * Everything animated with JavaScript is gated behind this query.
 */
export const DESKTOP_MOTION_QUERY =
  '(min-width: 1024px) and (pointer: fine) and (prefers-reduced-motion: no-preference)';

function subscribe(onChange: () => void): () => void {
  const mql = window.matchMedia(DESKTOP_MOTION_QUERY);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
}

function getSnapshot(): boolean {
  return window.matchMedia(DESKTOP_MOTION_QUERY).matches;
}

/** Always false on the server and during hydration → server HTML is the static (mobile-safe) version. */
function getServerSnapshot(): boolean {
  return false;
}

export function useIsDesktopMotion(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Run `fn` when the browser is idle (after load), with a timeout fallback for Safari. */
export function whenIdle(fn: () => void, timeout = 2000): () => void {
  let cancelled = false;
  let handle: number | undefined;
  const run = () => {
    if (cancelled) return;
    if ('requestIdleCallback' in window) {
      handle = window.requestIdleCallback(() => !cancelled && fn(), { timeout });
    } else {
      handle = setTimeout(() => !cancelled && fn(), 200) as unknown as number;
    }
  };
  if (document.readyState === 'complete') run();
  else window.addEventListener('load', run, { once: true });
  return () => {
    cancelled = true;
    window.removeEventListener('load', run);
    if (handle !== undefined) {
      if ('cancelIdleCallback' in window) window.cancelIdleCallback(handle);
      clearTimeout(handle);
    }
  };
}
