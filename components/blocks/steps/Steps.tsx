import { JsonLd } from '@/components/seo/JsonLd';
import { howToJsonLd } from '@/lib/seo/jsonld';
import { cn } from '@/lib/utils';
import { BlockIcon } from '../shared/icons';
import { BlockMotion, ButtonLink, SectionHeading } from '../shared/parts';
import type { BlockProps } from '../types';
import type { StepsProps } from './schema';

export function Steps({ block, props, ctx }: BlockProps<StepsProps>) {
  const steps = props.steps.filter((s) => s.title);
  if (steps.length === 0) return null;
  const vertical = props.layout === 'vertical';
  return (
    <div className="container">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-6 lg:mb-14">
        <SectionHeading
          eyebrow={props.eyebrow}
          title={props.title}
          intro={props.intro}
          align={block.style.align}
          animate={!ctx.isFirst}
        />
        <ButtonLink link={props.cta} variant="default" size="default" />
      </div>
      <BlockMotion
        block={block}
        disabled={ctx.isFirst}
        as="ol"
        className={cn(vertical ? 'mx-auto max-w-3xl' : 'grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4')}
      >
        {steps.map((step, i) => (
          <li
            key={`${step.title}-${i}`}
            className={cn(
              'relative',
              vertical
                ? 'flex gap-5 border-l border-border pb-9 pl-8 last:pb-0'
                : 'border-t border-foreground/20 pt-5',
            )}
          >
            {vertical ? (
              <span className="absolute -left-[1.125rem] top-0 grid size-9 place-items-center rounded-full bg-ink font-mono text-xs text-paper [.section-ink_&]:bg-brand [.section-ink_&]:text-brand-foreground">
                {i + 1}
              </span>
            ) : null}
            <div>
              {!vertical ? (
                <div className="mb-5 flex items-center justify-between">
                  <span className="font-mono text-sm text-muted-foreground">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <BlockIcon
                    name={step.icon}
                    className="size-6 text-brand-strong [.section-ink_&]:text-brand"
                  />
                </div>
              ) : null}
              <h3 className="font-sans text-lg font-semibold leading-snug tracking-normal">{step.title}</h3>
              {step.text ? (
                <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">{step.text}</p>
              ) : null}
            </div>
          </li>
        ))}
      </BlockMotion>
      {props.howToSchema ? <JsonLd data={howToJsonLd(props.title, props.intro, steps)} /> : null}
    </div>
  );
}
