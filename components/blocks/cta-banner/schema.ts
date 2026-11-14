import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';
import { linkSchema } from '@/lib/pagebuilder/types';

export const ctaBannerSchema = z.object({
  title: z.string().default(''),
  text: z.string().default(''),
  primaryCta: linkSchema.default({}),
  secondaryCta: linkSchema.default({}),
  showWhatsApp: z.boolean().default(true),
  showPhone: z.boolean().default(false),
});
export type CtaBannerProps = z.infer<typeof ctaBannerSchema>;

export const definition = defineBlock({
  type: 'cta-banner',
  label: 'CTA banner',
  description: 'Closing call to action with buttons, WhatsApp and phone.',
  category: 'content',
  thumb: 'cta',
  schema: ctaBannerSchema,
  defaults: {
    title: 'Ready to place a bulk order?',
    text: 'Tell us what you need. We reply with a written quotation.',
    primaryCta: { label: 'Get a bulk quote', href: '/bulk-order#quote' },
    showWhatsApp: true,
  },
  fields: [
    { type: 'textarea', name: 'title', label: 'Heading' },
    { type: 'textarea', name: 'text', label: 'Text' },
    { type: 'link', name: 'primaryCta', label: 'Primary button' },
    { type: 'link', name: 'secondaryCta', label: 'Secondary button' },
    {
      type: 'boolean',
      name: 'showWhatsApp',
      label: 'Show WhatsApp button',
      help: 'Number comes from Site settings.',
    },
    { type: 'boolean', name: 'showPhone', label: 'Show call button' },
  ],
  animations: ['none', 'fade-up'],
  defaultAnimation: 'fade-up',
  defaultStyle: { background: 'brand' },
});
