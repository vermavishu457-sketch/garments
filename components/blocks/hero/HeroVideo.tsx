'use client';

import { useEffect, useState } from 'react';
import { useIsDesktopMotion, whenIdle } from '@/components/motion/use-desktop-motion';

/**
 * Desktop-only background video. Nothing is rendered on the server or on phones:
 * the poster <img> underneath stays the LCP element. On qualifying desktops the
 * <video> is mounted after idle and fades in once it can play.
 */
export function HeroVideo({ src, className }: { src: string; className?: string }) {
  const enabled = useIsDesktopMotion();
  const [mounted, setMounted] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    return whenIdle(() => setMounted(true));
  }, [enabled]);

  if (!enabled || !mounted) return null;
  return (
    <video
      className={className}
      style={{ opacity: ready ? 1 : 0, transition: 'opacity 800ms ease' }}
      src={src}
      autoPlay
      muted
      loop
      playsInline
      preload="metadata"
      aria-hidden="true"
      tabIndex={-1}
      onCanPlay={() => setReady(true)}
    />
  );
}
