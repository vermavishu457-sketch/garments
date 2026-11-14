import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';
import { linkSchema } from '@/lib/pagebuilder/types';

export const categoryGridSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  intro: z.string().default(''),
  limit: z.coerce.number().int().min(1).max(24).default(12),
  showMoq: z.boolean().default(true),
  cta: linkSchema.default({}),
});
export type CategoryGridProps = z.infer<typeof categoryGridSchema>;

export const definition = defineBlock({
  type: 'category-grid',
  label: 'Category grid',
  description: 'What we manufacture: all active categories with image and MOQ.',
  category: 'commerce',
  thumb: 'grid',
  schema: categoryGridSchema,
  defaults: {
    eyebrow: 'What we manufacture',
    title: 'Made to order, in every size run',
    limit: 12,
    showMoq: true,
  },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    { type: 'text', name: 'title', label: 'Heading' },
    { type: 'textarea', name: 'intro', label: 'Intro' },
    { type: 'number', name: 'limit', label: 'Max categories', min: 1, max: 24 },
    { type: 'boolean', name: 'showMoq', label: 'Show MOQ on cards' },
    { type: 'link', name: 'cta', label: 'Link below grid' },
  ],
  animations: ['none', 'stagger', 'fade-up'],
  defaultAnimation: 'stagger',
  mediaHeavy: true,
});
