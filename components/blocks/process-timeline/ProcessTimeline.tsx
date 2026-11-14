import { PinnedStory, Stagger } from '@/components/motion';
import { BlockIcon } from '../shared/icons';
import { SectionHeading, TextLink } from '../shared/parts';
import { SiteImage } from '../shared/SiteImage';
import type { BlockProps } from '../types';
import type { ProcessTimelineProps } from './schema';

/**
 * PROCESS TIMELINE — one tree, two behaviours.
 *  · Server HTML / mobile / no-JS: an ordered list of steps stacked vertically
 *    (every step fully visible; images lazy-load).
 *  · Desktop with `pinned-scroll`: the engine pins the stage and cross-fades the
 *    same <li> panels as you scroll (ScrollTrigger scrub), with a step rail and
 *    progress bar. It only switches layout while the section is still below the
 *    fold, so there is no visible jump and no CLS.
 * A separate Mobile tree is unnecessary: the stacked list IS the mobile design.
 */
export function ProcessTimeline({ block, props, ctx }: BlockProps<ProcessTimelineProps>) {
  const steps = props.steps.filter((s) => s.title);
  if (steps.length === 0) return null;
  const pinned = block.animation === 'pinned-scroll' && !ctx.isFirst;
  const staggered = block.animation === 'stagger' || block.animation === 'fade-up';

  const panels = steps.map((step, i) => (
    <li
      key={`${step.title}-${i}`}
      data-pin-panel
      className="grid items-center gap-6 py-6 first:pt-0 lg:grid-cols-2 lg:gap-16 lg:py-10"
    >
      <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-ink-800 lg:aspect-[5/4] lg:max-h-[62vh]">
        <SiteImage image={step.image} sizes="(min-width: 1024px) 44vw, 92vw" />
        <span className="absolute left-4 top-4 rounded-full bg-ink-950/70 px-3 py-1 font-mono text-xs text-paper backdrop-blur-sm">
          {String(i + 1).padStart(2, '0')} / {String(steps.length).padStart(2, '0')}
        </span>
      </div>
      <div className="lg:pr-10">
        <span className="mb-5 grid size-12 place-items-center rounded-full border border-border text-brand">
          <BlockIcon name={step.icon} className="size-6" />
        </span>
        <h3 className="text-display-md">{step.title}</h3>
        <p className="mt-4 max-w-md text-lg leading-relaxed text-muted-foreground">{step.text}</p>
      </div>
    </li>
  ));

  return (
    <PinnedStory disabled={!pinned}>
      <div className="container">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-6 lg:mb-4">
          <SectionHeading
            eyebrow={props.eyebrow}
            title={props.title}
            intro={props.intro}
            animate={!ctx.isFirst}
          />
          <TextLink link={props.cta} />
        </div>
      </div>
      <div data-pin-stage className="container">
        {/* step rail + progress bar: only displayed once the engine pins the section */}
        <div
          data-pin-rail
          aria-hidden="true"
          className="absolute inset-x-0 bottom-6 z-10 mx-auto max-w-[1440px] flex-col gap-3 px-10"
        >
          <div className="flex justify-between gap-2 text-xs font-medium text-muted-foreground">
            {steps.map((step, i) => (
              <span
                key={`${step.title}-rail-${i}`}
                data-pin-step
                className="transition-colors duration-300 data-[active]:text-foreground"
              >
                {String(i + 1).padStart(2, '0')} {step.title}
              </span>
            ))}
          </div>
          <div className="h-px w-full bg-border">
            <div data-pin-progress className="h-px w-full origin-left bg-brand" />
          </div>
        </div>
        {staggered ? (
          <Stagger as="ol" className="divide-y divide-border lg:divide-y-0">
            {panels}
          </Stagger>
        ) : (
          <ol className="divide-y divide-border lg:divide-y-0">{panels}</ol>
        )}
      </div>
    </PinnedStory>
  );
}
