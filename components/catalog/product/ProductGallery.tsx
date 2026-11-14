'use client';

import { useState, type MouseEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Product gallery — ONE set of images, two behaviours, decided by CSS:
 *
 *  · Phones / tablets: a CSS scroll-snap rail you swipe (the next photo peeks in).
 *    Nothing below runs: no listeners fire without a mouse, no animation JS.
 *  · Desktop (lg+): thumbnails on the left switch the main image with an opacity
 *    cross-fade; hovering zooms it. The zoom is a CSS transform on a wrapper —
 *    the mouse handler only moves the transform-origin via CSS variables
 *    (no React re-render, no layout work).
 *
 * The image elements are rendered on the server (`slides` / `thumbs`), so the
 * first photo is in the HTML with `priority` and is never hidden or delayed.
 */
export function ProductGallery({
  slides,
  thumbs,
  thumbLabels,
  label,
}: {
  slides: ReactNode[];
  thumbs: ReactNode[];
  thumbLabels: string[];
  label: string;
}) {
  const [active, setActive] = useState(0);

  function moveOrigin(event: MouseEvent<HTMLDivElement>) {
    const el = event.currentTarget;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--zx', `${((event.clientX - rect.left) / rect.width) * 100}%`);
    el.style.setProperty('--zy', `${((event.clientY - rect.top) / rect.height) * 100}%`);
  }

  return (
    <div className={cn(slides.length > 1 && 'lg:grid lg:grid-cols-[4.5rem_1fr] lg:gap-4')}>
      {slides.length > 1 ? (
        <ul className="hidden lg:flex lg:flex-col lg:gap-3">
          {thumbs.map((thumb, i) => (
            <li key={i}>
              <button
                type="button"
                aria-label={thumbLabels[i]}
                aria-current={i === active ? 'true' : undefined}
                onClick={() => setActive(i)}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                className="relative block aspect-[4/5] w-full overflow-hidden rounded-md bg-paper-200 opacity-60 ring-ink ring-offset-2 ring-offset-background transition-opacity duration-200 hover:opacity-100 aria-[current=true]:opacity-100 aria-[current=true]:ring-2"
              >
                {thumb}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div
        role="group"
        aria-roledescription="carousel"
        aria-label={label}
        onMouseMove={moveOrigin}
        className="snap-rail group/zoom lg:relative lg:!mx-0 lg:!block lg:aspect-[4/5] lg:cursor-zoom-in lg:!overflow-hidden lg:rounded-xl lg:bg-paper-200 lg:!p-0"
      >
        {slides.map((slide, i) => (
          <div
            key={i}
            data-active={i === active}
            className={cn(
              'relative aspect-[4/5] overflow-hidden rounded-xl bg-paper-200',
              slides.length > 1 ? 'w-[86%] sm:w-[60%]' : 'w-full',
              // desktop: stacked, only the active one is shown (cross-fade)
              'lg:absolute lg:inset-0 lg:aspect-auto lg:!w-auto lg:rounded-none lg:opacity-0 lg:transition-opacity lg:duration-500 lg:ease-out-quart lg:data-[active=true]:z-10 lg:data-[active=true]:opacity-100 motion-reduce:lg:transition-none',
            )}
          >
            <div className="absolute inset-0 lg:transition-transform lg:duration-300 lg:ease-out-quart lg:[transform-origin:var(--zx,50%)_var(--zy,50%)] lg:group-hover/zoom:scale-[1.85] motion-reduce:lg:transition-none">
              {slide}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
