'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

export type Device = 'desktop' | 'tablet' | 'mobile';

/** Logical viewport widths. Desktop grows with the available space but never below 1280. */
const WIDTH: Record<Device, number> = { desktop: 1280, tablet: 820, mobile: 390 };
const PADDING = 16;

/**
 * Live canvas: an <iframe> showing the REAL page (/preview/<id>, rendered by the
 * same server components as the public site) from the autosaved draft.
 *
 * The iframe always gets a true device width, then is scaled down with a CSS
 * transform to fit the column. That way "Desktop" really renders the desktop
 * layout (≥1024px breakpoints, desktop animations) even when the middle column
 * is only 800px wide.
 */
export function Canvas({
  src,
  device,
  frameRef,
}: {
  src: string;
  device: Device;
  frameRef: RefObject<HTMLIFrameElement | null>;
}) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const element = boxRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setBox({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const available = Math.max(0, box.width - PADDING * 2);
  const width = device === 'desktop' ? Math.max(WIDTH.desktop, available) : WIDTH[device];
  const scale = available > 0 ? Math.min(1, available / width) : 1;
  const visibleHeight = Math.max(0, box.height - PADDING * 2);

  return (
    <div ref={boxRef} className="relative h-full min-h-0 flex-1 overflow-hidden bg-paper-300">
      <div
        className="mx-auto overflow-hidden rounded-lg border border-border bg-white shadow-soft"
        style={{ width: width * scale, height: visibleHeight, marginTop: PADDING }}
      >
        <iframe
          ref={frameRef}
          src={src}
          title="Live preview of the page draft"
          className="block origin-top-left border-0 bg-white"
          style={{
            width,
            height: scale > 0 ? visibleHeight / scale : visibleHeight,
            transform: `scale(${scale})`,
          }}
        />
      </div>
      {scale < 1 ? (
        <p className="pointer-events-none absolute bottom-1 right-3 text-[0.6875rem] text-muted-foreground">
          {width}px wide, shown at {Math.round(scale * 100)}%
        </p>
      ) : null}
    </div>
  );
}
