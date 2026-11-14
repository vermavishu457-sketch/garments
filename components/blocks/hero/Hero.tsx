import { Check } from 'lucide-react';
import { Parallax } from '@/components/motion';
import { HeroFabric } from '@/components/motion/HeroFabric';
import { cn } from '@/lib/utils';
import { ButtonLink, TextLink } from '../shared/parts';
import { SiteImage } from '../shared/SiteImage';
import type { BlockProps } from '../types';
import { HeroVideo } from './HeroVideo';
import type { HeroProps } from './schema';

/**
 * HERO — one responsive tree (not separate Desktop/Mobile trees).
 * Why: two trees would duplicate the <h1> and preload two LCP images. Instead the
 * server renders one static hero whose poster image is the LCP element
 * (priority + fetchpriority=high) and whose headline is plain text. Desktop-only
 * extras are layered on afterwards and never block or hide it:
 *   · parallax drift of the poster      → engine (lazy, desktop)
 *   · background video / 3D fabric      → dynamic import after idle, desktop only
 */
export function Hero({ block, props, ctx }: BlockProps<HeroProps>) {
  const parallaxOff = block.animation !== 'parallax';
  const points = props.points.filter((p) => p.text);
  const tall = props.size === 'full';

  const copy = (
    <>
      {props.eyebrow ? <p className="eyebrow mb-5">{props.eyebrow}</p> : null}
      <h1 className={cn('max-w-[18ch] text-balance', tall ? 'text-display-2xl' : 'text-display-xl')}>
        {props.title}
      </h1>
      {props.subtitle ? (
        <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground lg:text-xl">
          {props.subtitle}
        </p>
      ) : null}
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <ButtonLink link={props.primaryCta} variant="brand" size="lg" magnetic />
        <ButtonLink link={props.secondaryCta} variant="outline" size="lg" arrow={false} />
      </div>
      {props.tertiaryLink.label ? <TextLink link={props.tertiaryLink} className="mt-6" /> : null}
    </>
  );

  const pointList =
    points.length > 0 ? (
      <ul className="mt-10 grid gap-x-8 gap-y-3 border-t border-border pt-6 text-sm sm:grid-cols-2 lg:flex lg:flex-wrap">
        {points.map((point) => (
          <li key={point.text} className="flex items-center gap-2 text-muted-foreground">
            <Check className="size-4 shrink-0 text-brand" aria-hidden="true" />
            {point.text}
          </li>
        ))}
      </ul>
    ) : null;

  if (props.variant === 'split') {
    return (
      <div className="container grid items-center gap-10 py-12 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:py-20">
        <div>
          {copy}
          {pointList}
        </div>
        <div className="relative">
          <div
            className="absolute -bottom-4 -right-4 hidden h-2/3 w-2/3 rounded-xl bg-brand lg:block"
            aria-hidden="true"
          />
          <Parallax
            lcp
            disabled={parallaxOff}
            speed={8}
            className="aspect-[4/5] rounded-xl sm:aspect-[5/4] lg:aspect-[4/5]"
          >
            <SiteImage
              image={props.image}
              sizes="(min-width: 1024px) 46vw, 100vw"
              priority={ctx.isFirst}
              quality={85}
            />
          </Parallax>
        </div>
      </div>
    );
  }

  return (
    <div className="relative isolate overflow-hidden">
      <Parallax lcp disabled={parallaxOff} speed={10} className="!absolute inset-0 -z-20">
        <SiteImage image={props.image} sizes="100vw" priority={ctx.isFirst} quality={75} />
      </Parallax>
      {props.variant === 'video' && props.videoUrl ? (
        <HeroVideo src={props.videoUrl} className="absolute inset-0 -z-20 h-full w-full object-cover" />
      ) : null}
      {props.variant === 'fabric' ? (
        <HeroFabric className="pointer-events-none absolute inset-y-0 right-0 -z-10 hidden w-[62%] lg:block" />
      ) : null}
      {/* readable text on any photo: AA contrast is guaranteed by the gradient, not the image */}
      <div
        className="absolute inset-0 -z-10 bg-gradient-to-t from-ink-950 via-ink-950/85 to-ink-950/50 lg:bg-gradient-to-r lg:from-ink-950 lg:via-ink-950/80 lg:to-ink-950/10"
        aria-hidden="true"
      />
      <div
        className={cn(
          'container flex flex-col justify-end pb-12 pt-20 lg:pb-20 lg:pt-28',
          tall
            ? 'min-h-[32rem] lg:min-h-[min(calc(100vh-var(--header-h)),56rem)]'
            : 'min-h-[22rem] lg:min-h-[30rem]',
        )}
      >
        {copy}
        {pointList}
      </div>
    </div>
  );
}
