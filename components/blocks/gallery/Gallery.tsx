import { Expand, X } from 'lucide-react';
import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import { ImageMask } from '@/components/motion';
import { cn } from '@/lib/utils';
import { BlockMotion, SectionHeading, TextLink } from '../shared/parts';
import { SiteImage } from '../shared/SiteImage';
import type { BlockProps } from '../types';
import type { GalleryProps } from './schema';

const RATIO = { landscape: 'aspect-[4/3]', square: 'aspect-square', portrait: 'aspect-[4/5]' } as const;
const COLS = {
  '2': 'md:grid-cols-2',
  '3': 'md:grid-cols-2 lg:grid-cols-3',
  '4': 'md:grid-cols-2 lg:grid-cols-4',
} as const;

/**
 * GALLERY / FACTORY TOUR — one responsive tree (no separate Mobile component).
 * The same <ul> is a CSS scroll-snap swipe rail on phones and a grid from `md` up,
 * so captions exist once in the HTML and no image is downloaded twice.
 *  · desktop: hover zoom (CSS) + stagger / per-photo mask reveal through the motion engine
 *  · full-screen view: the native Popover API (`popover` + `popovertarget`) — opens,
 *    closes on Esc / outside tap and traps nothing, all without a line of JavaScript.
 *    The large image is lazy and sits in a closed popover, so it is only fetched when opened.
 */
export async function Gallery({ block, props, ctx }: BlockProps<GalleryProps>) {
  const items = props.images.filter((item) => item.image.url);
  if (items.length === 0) {
    return ctx.preview ? (
      <div className="container text-sm text-muted-foreground">Gallery: add photos to show this section.</div>
    ) : null;
  }
  const t = await getTranslations('forms.blocks.gallery');
  const mask = block.animation === 'mask-reveal' && !ctx.isFirst;
  const idBase = `gallery-${block.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const sizes =
    props.columns === '2'
      ? '(min-width: 768px) 46vw, 78vw'
      : props.columns === '3'
        ? '(min-width: 1024px) 31vw, (min-width: 768px) 46vw, 78vw'
        : '(min-width: 1024px) 23vw, (min-width: 768px) 46vw, 78vw';
  const frame = cn('rounded-lg bg-ink-800', RATIO[props.ratio]);

  return (
    <div className="container">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-6 lg:mb-14">
        <SectionHeading
          eyebrow={props.eyebrow}
          title={props.title}
          intro={props.intro}
          align={block.style.align}
          as={ctx.isFirst ? 'h1' : 'h2'}
          animate={!ctx.isFirst}
        />
        <TextLink link={props.cta} />
      </div>

      <BlockMotion
        block={block}
        disabled={ctx.isFirst || mask}
        as="ul"
        className={cn(
          'snap-rail md:mx-0 md:grid md:gap-x-4 md:gap-y-8 md:overflow-visible md:px-0 md:pb-0',
          COLS[props.columns],
        )}
      >
        {items.map((item, i) => {
          const picture = (
            <SiteImage
              image={item.image}
              sizes={sizes}
              priority={ctx.isFirst && i === 0}
              className="transition-transform duration-700 ease-out-expo lg:group-hover:scale-105"
            />
          );
          const media = mask ? (
            <ImageMask className={frame} speed={block.animationSpeed} delay={Math.min(i * 0.06, 0.3)}>
              <div className="relative h-full w-full">{picture}</div>
            </ImageMask>
          ) : (
            <div className={cn('relative overflow-hidden', frame)}>{picture}</div>
          );
          return (
            <li key={`${item.image.url}-${i}`} className="w-[78vw] sm:w-[46vw] md:w-auto">
              <figure>
                {props.lightbox ? (
                  <button
                    type="button"
                    popoverTarget={`${idBase}-${i}`}
                    data-cursor={t('view')}
                    aria-label={
                      item.caption
                        ? t('open', { caption: item.caption })
                        : t('openUntitled', { number: i + 1 })
                    }
                    className="group relative block w-full text-left"
                  >
                    {media}
                    <span
                      className="absolute right-3 top-3 grid size-9 place-items-center rounded-full bg-ink-950/70 text-paper backdrop-blur-sm transition-opacity duration-300 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-visible:opacity-100"
                      aria-hidden="true"
                    >
                      <Expand className="size-4" />
                    </span>
                  </button>
                ) : (
                  <div className="group">{media}</div>
                )}
                {item.caption ? (
                  <figcaption className="mt-3 flex items-baseline gap-3 text-[0.9375rem] leading-snug">
                    <span className="font-mono text-xs text-muted-foreground">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    {item.caption}
                  </figcaption>
                ) : null}
              </figure>
            </li>
          );
        })}
      </BlockMotion>

      {props.lightbox
        ? items.map((item, i) => (
            // `hidden` + `[&:popover-open]:block`: stays hidden in the rare browser without the
            // Popover API instead of spilling into the page (the photo is still shown in the grid).
            <div
              key={`${item.image.url}-full-${i}`}
              id={`${idBase}-${i}`}
              popover="auto"
              role="dialog"
              aria-label={item.caption || item.image.alt || t('openUntitled', { number: i + 1 })}
              className="m-auto hidden w-[min(94vw,76rem)] rounded-xl border-0 bg-ink-950 p-3 text-paper shadow-lift backdrop:bg-ink-950/85 [&:popover-open]:block"
            >
              <figure>
                <div className="relative h-[min(76dvh,70vw)] min-h-[16rem] w-full">
                  <Image
                    src={item.image.url}
                    alt={item.image.alt}
                    fill
                    sizes="94vw"
                    quality={85}
                    unoptimized={item.image.url.endsWith('.svg')}
                    className="object-contain"
                  />
                </div>
                <figcaption className="flex min-h-11 items-center justify-between gap-4 pl-2 pt-2 text-sm">
                  <span>
                    <span className="mr-3 font-mono text-xs text-paper/60">
                      {i + 1} / {items.length}
                    </span>
                    {item.caption}
                  </span>
                  <button
                    type="button"
                    popoverTarget={`${idBase}-${i}`}
                    popoverTargetAction="hide"
                    aria-label={t('close')}
                    className="grid size-11 shrink-0 place-items-center rounded-full bg-paper/10 transition-colors hover:bg-paper/20"
                  >
                    <X className="size-5" aria-hidden="true" />
                  </button>
                </figcaption>
              </figure>
            </div>
          ))
        : null}
    </div>
  );
}
