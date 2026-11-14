import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';
import { iconSchema, linkSchema } from '@/lib/pagebuilder/types';

export const featureGridSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  intro: z.string().default(''),
  columns: z.enum(['2', '3', '4']).default('3'),
  variant: z.enum(['cards', 'lines']).default('lines'),
  items: z
    .array(
      z.object({
        icon: iconSchema.default('sparkles'),
        title: z.string().default(''),
        text: z.string().default(''),
        link: linkSchema.default({}),
      }),
    )
    .max(16)
    .default([]),
  cta: linkSchema.default({}),
});
export type FeatureGridProps = z.infer<typeof featureGridSchema>;

export const definition = defineBlock({
  type: 'feature-grid',
  label: 'Feature grid / icon cards',
  description: 'Reasons, services or fabrics as icon cards.',
  category: 'content',
  thumb: 'grid',
  schema: featureGridSchema,
  defaults: {
    eyebrow: 'Why buy from us',
    title: 'Heading',
    columns: '3',
    variant: 'lines',
    items: [
      { icon: 'factory', title: 'Feature one', text: 'Short description.' },
      { icon: 'badge-check', title: 'Feature two', text: 'Short description.' },
      { icon: 'truck', title: 'Feature three', text: 'Short description.' },
    ],
  },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    { type: 'text', name: 'title', label: 'Heading' },
    { type: 'textarea', name: 'intro', label: 'Intro' },
    {
      type: 'select',
      name: 'columns',
      label: 'Columns (desktop)',
      options: [
        { value: '2', label: '2' },
        { value: '3', label: '3' },
        { value: '4', label: '4' },
      ],
    },
    {
      type: 'select',
      name: 'variant',
      label: 'Style',
      options: [
        { value: 'lines', label: 'Ruled lines (editorial)' },
        { value: 'cards', label: 'Cards' },
      ],
    },
    {
      type: 'list',
      name: 'items',
      label: 'Items',
      itemLabel: 'Item',
      titleField: 'title',
      max: 16,
      fields: [
        { type: 'icon', name: 'icon', label: 'Icon' },
        { type: 'text', name: 'title', label: 'Title' },
        { type: 'textarea', name: 'text', label: 'Text' },
        { type: 'link', name: 'link', label: 'Link (optional)' },
      ],
    },
    { type: 'link', name: 'cta', label: 'Link below grid' },
  ],
  animations: ['none', 'stagger', 'fade-up'],
  defaultAnimation: 'stagger',
});
