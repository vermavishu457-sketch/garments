'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import type { MotionEngine } from './engine';
import { useIsDesktopMotion, whenIdle } from './use-desktop-motion';

/**
 * Mounted once in the public layout. ~1 KB on its own.
 * On desktop-motion devices it dynamically imports ./engine (GSAP + ScrollTrigger
 * + Lenis) after the page is idle and lets it enhance the server-rendered
 * `[data-motion]` elements. On phones / touch / reduced-motion it does nothing,
 * so no animation JavaScript is ever downloaded there.
 */
export function MotionRuntime() {
  const enabled = useIsDesktopMotion();
  const pathname = usePathname();
  const engineRef = useRef<MotionEngine | null>(null);
  const firstPath = useRef(pathname);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const cancel = whenIdle(() => {
      import('./engine')
        .then((mod) => mod.startEngine())
        .then((engine) => {
          if (!alive) {
            engine.destroy();
            return;
          }
          engineRef.current = engine;
          engine.scan();
        })
        .catch(() => {
          // Enhancement only – the static page is already complete.
        });
    });
    return () => {
      alive = false;
      cancel();
      engineRef.current?.destroy();
      engineRef.current = null;
    };
  }, [enabled]);

  useEffect(() => {
    if (firstPath.current === pathname) return;
    firstPath.current = pathname;
    engineRef.current?.routeChanged();
  }, [pathname]);

  return null;
}
