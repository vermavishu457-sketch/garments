import { SectionHeading } from '../shared/parts';
import type { BlockProps } from '../types';
import type { ContactFormProps } from './schema';

/** Placeholder – replaced by the real enquiry form. */
export function ContactForm({ props, ctx }: BlockProps<ContactFormProps>) {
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
