import { Star } from 'lucide-react';
import { getTestimonials } from '@/lib/data/content';
import { BlockMotion, SectionHeading } from '../shared/parts';
import type { BlockProps } from '../types';
import type { TestimonialsProps } from './schema';

export async function Testimonials({ block, props, ctx }: BlockProps<TestimonialsProps>) {
  const items = (await getTestimonials(ctx.locale)).slice(0, props.limit);
  // Hidden until real, approved testimonials exist.
  if (items.length === 0) {
    return ctx.preview ? (
      <div className="container text-sm text-muted-foreground">
        Testimonials: hidden on the live site until real, approved testimonials exist.
      </div>
    ) : null;
  }
  return (
    <div className="container">
      <SectionHeading
        eyebrow={props.eyebrow}
        title={props.title}
        animate={!ctx.isFirst}
        className="mb-10 lg:mb-14"
      />
      {/* swipe rail on phones (CSS scroll-snap), grid on desktop */}
      <BlockMotion
        block={block}
        disabled={ctx.isFirst}
        className="snap-rail md:mx-0 md:grid md:grid-cols-2 md:gap-5 md:overflow-visible md:px-0 lg:grid-cols-3"
      >
        {items.map((item) => (
          <figure
            key={item.id}
            className="flex w-[82vw] flex-col rounded-xl border border-border bg-card p-6 text-card-foreground md:w-auto"
          >
            {item.rating ? (
              <div className="mb-4 flex gap-0.5 text-brand" role="img" aria-label={`${item.rating} / 5`}>
                {Array.from({ length: item.rating }).map((_, i) => (
                  <Star key={i} className="size-4 fill-current" aria-hidden="true" />
                ))}
              </div>
            ) : null}
            <blockquote className="flex-1 font-display text-xl leading-snug">“{item.quote}”</blockquote>
            <figcaption className="mt-6 border-t border-border pt-4 text-sm">
              <span className="font-semibold">{item.name}</span>
              <span className="block text-muted-foreground">
                {[item.designation, item.company, item.city].filter(Boolean).join(' · ')}
              </span>
            </figcaption>
          </figure>
        ))}
      </BlockMotion>
    </div>
  );
}
