import { Reveal } from '@/components/motion';
import { sanitizeRichText } from '@/lib/sanitize';
import { cn } from '@/lib/utils';
import { BlockIcon } from '../shared/icons';
import { ButtonLink, SectionHeading } from '../shared/parts';
import type { BlockProps } from '../types';
import { MAX_TABS, type TabsProps } from './schema';

/**
 * Per-tab class sets, written out in full because Tailwind only generates classes it
 * can read as literals. `peer/tN` names the radio; `peer-checked/tN:` styles its label
 * and reveals its panel through the general-sibling selector.
 */
const TAB = [
  {
    input: 'peer/t0',
    label:
      'peer-checked/t0:border-foreground peer-checked/t0:bg-foreground peer-checked/t0:text-background peer-focus-visible/t0:outline',
    panel: 'peer-checked/t0:block',
  },
  {
    input: 'peer/t1',
    label:
      'peer-checked/t1:border-foreground peer-checked/t1:bg-foreground peer-checked/t1:text-background peer-focus-visible/t1:outline',
    panel: 'peer-checked/t1:block',
  },
  {
    input: 'peer/t2',
    label:
      'peer-checked/t2:border-foreground peer-checked/t2:bg-foreground peer-checked/t2:text-background peer-focus-visible/t2:outline',
    panel: 'peer-checked/t2:block',
  },
  {
    input: 'peer/t3',
    label:
      'peer-checked/t3:border-foreground peer-checked/t3:bg-foreground peer-checked/t3:text-background peer-focus-visible/t3:outline',
    panel: 'peer-checked/t3:block',
  },
  {
    input: 'peer/t4',
    label:
      'peer-checked/t4:border-foreground peer-checked/t4:bg-foreground peer-checked/t4:text-background peer-focus-visible/t4:outline',
    panel: 'peer-checked/t4:block',
  },
  {
    input: 'peer/t5',
    label:
      'peer-checked/t5:border-foreground peer-checked/t5:bg-foreground peer-checked/t5:text-background peer-focus-visible/t5:outline',
    panel: 'peer-checked/t5:block',
  },
] as const;

/**
 * TABS — zero JavaScript on every device, so no Desktop/Mobile split is needed.
 * Each tab is a visually hidden radio input + a <label> styled as a pill; CSS shows the
 * panel that follows the checked radio. That gives:
 *  · every panel in the server HTML (crawlers and AI assistants read all of them)
 *  · keyboard support for free: Tab reaches the group, arrow keys switch tabs
 *  · the first tab open by default with no hydration and no layout shift
 */
export function Tabs({ block, props, ctx }: BlockProps<TabsProps>) {
  const tabs = props.tabs.filter((tab) => tab.label).slice(0, MAX_TABS);
  if (tabs.length === 0) return null;
  const uid = `tabs-${block.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const single = tabs.length === 1;

  return (
    <div className="container">
      <SectionHeading
        eyebrow={props.eyebrow}
        title={props.title}
        intro={props.intro}
        align={block.style.align}
        as={ctx.isFirst ? 'h1' : 'h2'}
        animate={!ctx.isFirst}
        className="mb-8 lg:mb-12"
      />
      <Reveal
        disabled={ctx.isFirst || block.animation === 'none'}
        speed={block.animationSpeed}
        delay={block.animationDelay}
        className="flex flex-wrap gap-2"
      >
        {single
          ? null
          : tabs.map((tab, i) => (
              <input
                key={`input-${i}`}
                type="radio"
                name={uid}
                id={`${uid}-tab-${i}`}
                defaultChecked={i === 0}
                aria-controls={`${uid}-panel-${i}`}
                className={cn('sr-only', TAB[i]!.input)}
              />
            ))}
        {single
          ? null
          : tabs.map((tab, i) => (
              <label
                key={`label-${i}`}
                htmlFor={`${uid}-tab-${i}`}
                id={`${uid}-label-${i}`}
                className={cn(
                  'inline-flex min-h-11 cursor-pointer select-none items-center rounded-full border border-border px-5 text-sm font-semibold text-muted-foreground outline-2 outline-offset-2 outline-ring transition-colors duration-200 hover:border-foreground hover:text-foreground',
                  TAB[i]!.label,
                )}
              >
                {tab.label}
              </label>
            ))}
        {tabs.map((tab, i) => {
          const steps = tab.steps.filter((step) => step.title);
          const html = sanitizeRichText(tab.body);
          return (
            <div
              key={`panel-${i}`}
              id={`${uid}-panel-${i}`}
              role="group"
              aria-labelledby={single ? undefined : `${uid}-label-${i}`}
              className={cn('w-full basis-full', single ? '' : cn('mt-6 hidden lg:mt-8', TAB[i]!.panel))}
            >
              {tab.intro ? (
                <p className="max-w-3xl text-lg leading-relaxed text-muted-foreground">{tab.intro}</p>
              ) : null}
              {steps.length > 0 ? (
                <ol className="mt-8 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
                  {steps.map((step, n) => (
                    <li key={`${step.title}-${n}`} className="border-t border-foreground/20 pt-5">
                      <div className="mb-5 flex items-center justify-between">
                        <span className="font-mono text-sm text-muted-foreground">
                          {String(n + 1).padStart(2, '0')}
                        </span>
                        <BlockIcon
                          name={step.icon}
                          className="size-6 text-brand-strong [.section-ink_&]:text-brand"
                        />
                      </div>
                      <h3 className="font-sans text-lg font-semibold leading-snug tracking-normal">
                        {step.title}
                      </h3>
                      {step.text ? (
                        <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">
                          {step.text}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              ) : null}
              {html ? (
                <div className="prose-site mt-8 max-w-3xl" dangerouslySetInnerHTML={{ __html: html }} />
              ) : null}
              {tab.cta.label ? (
                <div className="mt-8">
                  <ButtonLink link={tab.cta} variant="default" />
                </div>
              ) : null}
            </div>
          );
        })}
      </Reveal>
    </div>
  );
}
