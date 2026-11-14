'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';

const Toaster = dynamic(() => import('./SonnerToaster').then((mod) => mod.SonnerToaster), { ssr: false });

/**
 * Mounts the toast container after the page is idle. Toasts only appear in response to a
 * user action (submitting a form), so nothing is lost, and pages without forms do not pay
 * for the toast library in their initial JavaScript.
 */
export function LazyToaster() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 300));
    const handle = idle(() => setReady(true));
    return () => {
      if (window.cancelIdleCallback) window.cancelIdleCallback(handle);
      window.clearTimeout(handle);
    };
  }, []);
  return ready ? <Toaster /> : null;
}
