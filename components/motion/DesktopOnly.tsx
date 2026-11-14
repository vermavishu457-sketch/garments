'use client';

import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { useIsDesktopMotion, whenIdle } from './use-desktop-motion';

/**
 * desktopOnly(() => import('./Heavy'))
 *
 * Returns a component that downloads and renders `Heavy` ONLY when the device
 * qualifies for desktop motion (≥1024px, fine pointer, no reduced-motion) and
 * only after the page is idle. Phones never request the chunk, so heavy
 * animation code (GSAP, Lenis, Three.js) is absent from the mobile payload.
 * Until then (and on mobile, and with JS off) the `fallback` — real,
 * server-rendered content — stays in place.
 */
export function desktopOnly<P extends object>(
  loader: () => Promise<{ default: ComponentType<P> }>,
): ComponentType<P & { fallback?: ReactNode }> {
  function DesktopOnlyComponent({ fallback = null, ...props }: P & { fallback?: ReactNode }) {
    const enabled = useIsDesktopMotion();
    const [Loaded, setLoaded] = useState<ComponentType<P> | null>(null);

    useEffect(() => {
      if (!enabled) return;
      let alive = true;
      const cancel = whenIdle(() => {
        loader()
          .then((mod) => {
            if (alive) setLoaded(() => mod.default);
          })
          .catch(() => {
            // Enhancement only: if the chunk fails to load the fallback simply stays.
          });
      });
      return () => {
        alive = false;
        cancel();
      };
    }, [enabled]);

    if (!enabled || !Loaded) return <>{fallback}</>;
    return <Loaded {...(props as P)} />;
  }
  DesktopOnlyComponent.displayName = 'DesktopOnly';
  return DesktopOnlyComponent;
}

/** Render children only on desktop-motion devices (use for small, already-bundled extras). */
export function DesktopOnly({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  const enabled = useIsDesktopMotion();
  return <>{enabled ? children : fallback}</>;
}
