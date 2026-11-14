'use client';

import { MapPin } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Google Maps facade. The embed is a heavy third-party iframe, so it is never in the
 * server HTML:
 *  · desktop (≥1024px, not in data-saver mode): created when the box scrolls near the viewport
 *  · phones / data saver / no IntersectionObserver: created only when "Show map" is pressed
 * Without JavaScript the address and the "Open in Google Maps" link beside it still work.
 */
export function MapEmbed({
  src,
  title,
  loadLabel,
  note,
}: {
  src: string;
  title: string;
  loadLabel: string;
  note: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el || loaded || !('IntersectionObserver' in window)) return;
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (saveData || !window.matchMedia('(min-width: 1024px)').matches) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setLoaded(true);
      },
      { rootMargin: '300px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [loaded]);

  return (
    <div
      ref={box}
      className="texture-twill relative aspect-[4/3] overflow-hidden rounded-xl border border-border bg-paper-200 lg:aspect-auto lg:h-full lg:min-h-[26rem]"
    >
      {loaded ? (
        <iframe
          src={src}
          title={title}
          loading="lazy"
          allowFullScreen
          referrerPolicy="no-referrer-when-downgrade"
          className="absolute inset-0 h-full w-full border-0"
        />
      ) : (
        <div className="absolute inset-0 grid place-items-center p-6 text-center text-ink">
          <div>
            <MapPin className="mx-auto size-8 text-brand-strong" strokeWidth={1.5} aria-hidden="true" />
            <Button
              type="button"
              className="mt-4 bg-ink text-paper hover:bg-ink/90"
              onClick={() => setLoaded(true)}
            >
              {loadLabel}
            </Button>
            <p className="mt-3 text-xs text-ink-500">{note}</p>
          </div>
        </div>
      )}
    </div>
  );
}
