import { Plus } from 'lucide-react';
import { JsonLd } from '@/components/seo/JsonLd';
import { getFaqs } from '@/lib/data/catalog';
import { faqJsonLd } from '@/lib/seo/jsonld';
import { BlockMotion, SectionHeading, TextLink } from '../shared/parts';
import type { BlockProps } from '../types';
import type { FaqProps } from './schema';

/**
 * FAQ — native <details>/<summary>: accessible, keyboard friendly, zero JavaScript,
 * and the answers are in the HTML for crawlers and AI assistants. Emits FAQPage JSON-LD.
 */
export async function Faq({ block, props, ctx }: BlockProps<FaqProps>) {
  const items =
    props.source === 'custom'
      ? props.items
          .filter((i) => i.question && i.answer)
          .map((i, n) => ({ id: `c${n}`, question: i.question, answer: i.answer }))
      : (await getFaqs(props.scope, ctx.locale)).slice(0, props.limit);
  if (items.length === 0) return null;

  return (
    <div className="container grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
      <div>
        <SectionHeading
          eyebrow={props.eyebrow}
          title={props.title}
          intro={props.intro}
          animate={!ctx.isFirst}
        />
        <TextLink link={props.cta} className="mt-6" />
      </div>
      <BlockMotion block={block} disabled={ctx.isFirst} className="border-t border-border">
        {items.map((item) => (
          <details key={item.id} className="group border-b border-border">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-left text-base font-semibold transition-colors hover:text-brand-strong lg:text-lg [&::-webkit-details-marker]:hidden [.section-ink_&]:hover:text-brand">
              {item.question}
              <Plus
                className="size-5 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-45"
                aria-hidden="true"
              />
            </summary>
            <p className="max-w-2xl whitespace-pre-line pb-6 pr-10 leading-relaxed text-muted-foreground">
              {item.answer}
            </p>
          </details>
        ))}
      </BlockMotion>
      <JsonLd data={faqJsonLd(items)} />
    </div>
  );
}
