'use client';

import { useEffect, useRef } from 'react';

export type ConsentStrings = { title: string; text: string; accept: string; decline: string };

/**
 * Consent banner. Loaded lazily (after idle) and only when a choice is needed, so it
 * costs nothing on the initial render. Fixed position → no layout shift. On phones it
 * sits above the sticky action bar. Not modal: the site stays fully usable.
 */
export default function ConsentBanner({
  strings,
  focusOnOpen,
  onChoice,
}: {
  strings: ConsentStrings;
  /** true when the visitor opened it from "Cookie settings" (move focus for keyboard users) */
  focusOnOpen: boolean;
  onChoice: (choice: 'granted' | 'denied') => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusOnOpen) ref.current?.focus();
  }, [focusOnOpen]);

  const button =
    'inline-flex min-h-11 flex-1 items-center justify-center rounded-md px-4 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="false"
      aria-labelledby="consent-title"
      aria-describedby="consent-text"
      tabIndex={-1}
      className="no-print fixed inset-x-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-50 mx-auto max-w-md rounded-lg border border-border bg-card p-4 text-card-foreground shadow-[0_12px_40px_-12px_rgb(20_22_26/0.35)] outline-none sm:p-5 lg:inset-x-auto lg:bottom-6 lg:left-6 lg:mx-0"
    >
      <p id="consent-title" className="font-sans text-sm font-semibold">
        {strings.title}
      </p>
      <p id="consent-text" className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
        {strings.text}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onChoice('denied')}
          className={`${button} border border-foreground/25 hover:border-foreground hover:bg-foreground/5`}
        >
          {strings.decline}
        </button>
        <button
          type="button"
          onClick={() => onChoice('granted')}
          className={`${button} bg-primary text-primary-foreground hover:bg-primary/90`}
        >
          {strings.accept}
        </button>
      </div>
    </div>
  );
}
