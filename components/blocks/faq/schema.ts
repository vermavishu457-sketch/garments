import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';
import { linkSchema } from '@/lib/pagebuilder/types';

export const faqSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  intro: z.string().default(''),
  source: z.enum(['library', 'custom']).default('library'),
  /** scope in the FAQ library (Admin → Content → FAQs): global, home, bulk-order, how-to-order, shipping … */
  scope: z.string().default('global'),
  limit: z.coerce.number().int().min(1).max(40).default(8),
  items: z
    .array(z.object({ question: z.string().default(''), answer: z.string().default('') }))
    .max(40)
    .default([]),
  cta: linkSchema.default({}),
});
export type FaqProps = z.infer<typeof faqSchema>;

export const definition = defineBlock({
  type: 'faq',
  label: 'FAQ accordion',
  description: 'Questions and answers with FAQPage structured data.',
  category: 'content',
  thumb: 'faq',
  schema: faqSchema,
  defaults: {
    eyebrow: 'FAQ',
    title: 'Questions buyers ask us',
    source: 'library',
    scope: 'global',
    limit: 8,
  },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    { type: 'text', name: 'title', label: 'Heading' },
    { type: 'textarea', name: 'intro', label: 'Intro' },
    {
      type: 'select',
      name: 'source',
      label: 'Questions from',
      options: [
        { value: 'library', label: 'FAQ library (bilingual, reusable)' },
        { value: 'custom', label: 'Custom (this block only)' },
      ],
    },
    {
      type: 'select',
      name: 'scope',
      label: 'Library group',
      showIf: { field: 'source', in: ['library'] },
      options: [
        { value: 'global', label: 'General' },
        { value: 'home', label: 'Home' },
        { value: 'bulk-order', label: 'Bulk order' },
        { value: 'how-to-order', label: 'How to order & pay' },
        { value: 'shipping', label: 'Shipping' },
        { value: 'returns', label: 'Returns' },
        { value: 'private-label', label: 'Private label' },
        { value: 'uniforms', label: 'Uniforms' },
      ],
    },
    {
      type: 'number',
      name: 'limit',
      label: 'Max questions',
      min: 1,
      max: 40,
      showIf: { field: 'source', in: ['library'] },
    },
    {
      type: 'list',
      name: 'items',
      label: 'Questions',
      itemLabel: 'Question',
      titleField: 'question',
      max: 40,
      showIf: { field: 'source', in: ['custom'] },
      fields: [
        { type: 'text', name: 'question', label: 'Question' },
        { type: 'textarea', name: 'answer', label: 'Answer' },
      ],
    },
    { type: 'link', name: 'cta', label: 'Link' },
  ],
  animations: ['none', 'fade-up', 'stagger'],
  defaultAnimation: 'fade-up',
});
