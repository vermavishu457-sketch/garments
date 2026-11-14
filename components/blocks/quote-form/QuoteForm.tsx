import { SectionHeading } from '../shared/parts';
import type { BlockProps } from '../types';
import type { QuoteFormProps } from './schema';

/** Placeholder – replaced by the real multi-step RFQ form. */
export function QuoteForm({ props, ctx }: BlockProps<QuoteFormProps>) {
  return (
    <div className="container">
      <SectionHeading
        eyebrow={props.eyebrow}
        title={props.title}
        intro={props.intro}
        animate={!ctx.isFirst}
      />
    </div>
  );
}
