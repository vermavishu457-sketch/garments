'use client';

import { Ruler, X } from 'lucide-react';
import { useId, useRef, type ReactNode } from 'react';

/**
 * Size chart in a native <dialog>: focus trapping, Escape and the backdrop come
 * from the browser, and the chart itself (`children`, rendered on the server)
 * stays in the page HTML for crawlers even while the dialog is closed.
 */
export function SizeChartDialog({
  label,
  title,
  closeLabel,
  children,
}: {
  label: string;
  title: string;
  closeLabel: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  return (
    <>
      <button
        type="button"
        onClick={() => ref.current?.showModal()}
        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-foreground underline decoration-foreground/30 underline-offset-4 transition-colors hover:decoration-brand"
      >
        <Ruler className="size-4" aria-hidden="true" />
        {label}
      </button>
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        data-lenis-prevent
        // a click on the backdrop lands on the <dialog> element itself
        onClick={(event) => event.target === event.currentTarget && ref.current?.close()}
        className="m-auto max-h-[88dvh] w-[calc(100vw-2rem)] max-w-2xl rounded-xl border border-border bg-card p-0 text-card-foreground shadow-lift backdrop:bg-ink-950/60"
      >
        <div className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <h2 id={titleId} className="font-sans text-lg font-semibold tracking-normal">
              {title}
            </h2>
            <button
              type="button"
              onClick={() => ref.current?.close()}
              aria-label={closeLabel}
              className="-mr-2 -mt-2 grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
          <div className="mt-4">{children}</div>
        </div>
      </dialog>
    </>
  );
}
