import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';

export const quoteFormSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  intro: z.string().default(''),
});
export type QuoteFormProps = z.infer<typeof quoteFormSchema>;

export const definition = defineBlock({
  type: 'quote-form',
  label: 'Quote request form (RFQ)',
  description:
    'Multi-step bulk quote request: business details, products, size-colour matrix, customization, files.',
  category: 'forms',
  thumb: 'form',
  schema: quoteFormSchema,
  defaults: {
    eyebrow: 'Request a quote',
    title: 'Tell us what you need',
    intro: 'We reply with a written quotation: price per piece, GST, shipping, lead time and payment terms.',
  },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    { type: 'text', name: 'title', label: 'Heading' },
    { type: 'textarea', name: 'intro', label: 'Intro' },
  ],
  animations: ['none', 'fade-up'],
  defaultStyle: { anchor: 'quote', background: 'tint' },
});
