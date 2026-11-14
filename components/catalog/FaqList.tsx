import { Plus } from 'lucide-react';
import { JsonLd } from '@/components/seo/JsonLd';
import type { FaqView } from '@/lib/data/catalog';
import { faqJsonLd } from '@/lib/seo/jsonld';

/**
 * Q&A list — native <details>, zero JavaScript, answers are in the HTML for
 * crawlers and AI assistants. Emits FAQPage JSON-LD for exactly these items.
 */
export function FaqList({ title, items }: { title: string; items: FaqView[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="faq-heading" className="grid gap-8 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
      <h2 id="faq-heading" className="text-display-md">
        {title}
      </h2>
      <div className="border-t border-border">
        {items.map((item) => (
          <details key={item.id} className="group border-b border-border">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-6 py-4 text-left text-base font-semibold transition-colors hover:text-brand-strong [&::-webkit-details-marker]:hidden">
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
      </div>
      <JsonLd data={faqJsonLd(items)} />
    </section>
  );
}
