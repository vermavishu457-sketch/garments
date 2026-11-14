'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import type { QuoteWizard } from './QuoteWizard';

function FormSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="min-h-[34rem] rounded-xl border border-border bg-card p-5 shadow-soft sm:p-8"
    >
      <div className="h-2 w-full rounded-full bg-foreground/10" />
      <div className="mt-8 h-7 w-2/3 rounded bg-foreground/10" />
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-11 rounded-md bg-foreground/[0.06]" />
        ))}
      </div>
    </div>
  );
}

const Wizard = dynamic(() => import('./QuoteWizard').then((mod) => mod.QuoteWizard), {
  ssr: false,
  loading: FormSkeleton,
});

/**
 * The multi-step RFQ wizard is the largest client component on the public site (≈30 kB gzip
 * with its validation). It sits well below the fold on the bulk-order page, so it is NOT part
 * of the page's initial JavaScript: it loads when the visitor scrolls near it, arrives through
 * a "#quote" link, or the browser goes idle — whichever comes first. The reserved height keeps
 * the layout stable while it loads.
 */
export function QuoteWizardLazy(props: ComponentProps<typeof QuoteWizard>) {
  const holder = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);

  useEffect(() => {
    const load = () => setShow(true);
    if (window.location.hash === '#quote') {
      load();
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) load();
      },
      { rootMargin: '900px 0px' },
    );
    if (holder.current) observer.observe(holder.current);
    window.addEventListener('hashchange', load);
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 2500));
    const handle = idle(load, { timeout: 5000 });
    return () => {
      observer.disconnect();
      window.removeEventListener('hashchange', load);
      if (window.cancelIdleCallback) window.cancelIdleCallback(handle);
      window.clearTimeout(handle);
    };
  }, []);

  return <div ref={holder}>{show ? <Wizard {...props} /> : <FormSkeleton />}</div>;
}
