import { cn } from '@/lib/utils';
import { BlockIcon } from '../shared/icons';
import { BlockMotion, SectionHeading, TextLink } from '../shared/parts';
import type { BlockProps } from '../types';
import type { FeatureGridProps } from './schema';

const COLS = {
  '2': 'md:grid-cols-2',
  '3': 'md:grid-cols-2 lg:grid-cols-3',
  '4': 'sm:grid-cols-2 lg:grid-cols-4',
} as const;

export function FeatureGrid({ block, props, ctx }: BlockProps<FeatureGridProps>) {
  const items = props.items.filter((i) => i.title);
  const cards = props.variant === 'cards';
  return (
    <div className="container">
      <SectionHeading
        eyebrow={props.eyebrow}
        title={props.title}
        intro={props.intro}
        align={block.style.align}
        animate={!ctx.isFirst}
        className="mb-10 lg:mb-14"
      />
      <BlockMotion
        block={block}
        disabled={ctx.isFirst}
        as="ul"
        className={cn(
          'grid',
          COLS[props.columns],
          cards ? 'gap-4' : 'gap-x-10 gap-y-0 border-t border-border',
        )}
      >
        {items.map((item, i) => (
          <li
            key={`${item.title}-${i}`}
            className={cn(
              'flex flex-col',
              cards
                ? 'rounded-xl border border-border bg-card p-6 text-card-foreground shadow-soft transition-transform duration-300 ease-out-quart lg:hover:-translate-y-1'
                : 'border-b border-border py-7',
            )}
          >
            <div className="flex items-start gap-4">
              <span
                className={cn(
                  'grid size-11 shrink-0 place-items-center rounded-full',
                  cards
                    ? 'bg-brand-soft text-brand-strong'
                    : 'border border-border text-brand-strong [.section-ink_&]:text-brand',
                )}
              >
                <BlockIcon name={item.icon} className="size-5" />
              </span>
              <div>
                <h3 className="font-sans text-lg font-semibold leading-snug tracking-normal">{item.title}</h3>
                {item.text ? (
                  <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">{item.text}</p>
                ) : null}
                <TextLink link={item.link} className="mt-3" />
              </div>
            </div>
          </li>
        ))}
      </BlockMotion>
      {props.cta.label ? (
        <div className={cn('mt-10', block.style.align === 'center' && 'text-center')}>
          <TextLink link={props.cta} />
        </div>
      ) : null}
    </div>
  );
}
