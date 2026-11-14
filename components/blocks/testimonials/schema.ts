import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';

export const testimonialsSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  limit: z.coerce.number().int().min(1).max(12).default(6),
});
export type TestimonialsProps = z.infer<typeof testimonialsSchema>;

export const definition = defineBlock({
  type: 'testimonials',
  label: 'Testimonials',
  description: 'Approved, real testimonials only. The section stays hidden until some exist.',
  category: 'proof',
  thumb: 'quotes',
  schema: testimonialsSchema,
  defaults: { eyebrow: 'Clients', title: 'What our buyers say', limit: 6 },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    {
      type: 'text',
      name: 'title',
      label: 'Heading',
      help: 'Testimonials are managed in Admin → Content → Testimonials (approved + permission confirmed).',
    },
    { type: 'number', name: 'limit', label: 'Max testimonials', min: 1, max: 12 },
  ],
  animations: ['none', 'stagger', 'fade-up'],
  defaultAnimation: 'stagger',
});
