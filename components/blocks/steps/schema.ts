import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';
import { iconSchema, linkSchema } from '@/lib/pagebuilder/types';

export const stepsSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  intro: z.string().default(''),
  layout: z.enum(['row', 'vertical']).default('row'),
  steps: z
    .array(
      z.object({
        icon: iconSchema.default('sparkles'),
        title: z.string().default(''),
        text: z.string().default(''),
      }),
    )
    .max(12)
    .default([]),
  cta: linkSchema.default({}),
  /** emit HowTo structured data (use on "how to place a bulk order") */
  howToSchema: z.boolean().default(false),
});
export type StepsProps = z.infer<typeof stepsSchema>;

export const definition = defineBlock({
  type: 'steps',
  label: 'Numbered steps',
  description: 'Short numbered steps with icons (how to order, bulk order steps). Optional HowTo schema.',
  category: 'content',
  thumb: 'list',
  schema: stepsSchema,
  defaults: {
    eyebrow: 'How it works',
    title: 'Bulk order in a few steps',
    layout: 'row',
    steps: [
      { icon: 'file-text', title: 'Request a quote', text: 'Describe this step.' },
      { icon: 'receipt', title: 'Receive quotation', text: 'Describe this step.' },
      { icon: 'truck', title: 'Dispatch', text: 'Describe this step.' },
    ],
  },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    { type: 'text', name: 'title', label: 'Heading' },
    { type: 'textarea', name: 'intro', label: 'Intro' },
    {
      type: 'select',
      name: 'layout',
      label: 'Layout (desktop)',
      options: [
        { value: 'row', label: 'Grid of cards' },
        { value: 'vertical', label: 'Vertical timeline' },
      ],
    },
    {
      type: 'list',
      name: 'steps',
      label: 'Steps',
      itemLabel: 'Step',
      titleField: 'title',
      max: 12,
      fields: [
        { type: 'icon', name: 'icon', label: 'Icon' },
        { type: 'text', name: 'title', label: 'Title' },
        { type: 'textarea', name: 'text', label: 'Text' },
      ],
    },
    { type: 'link', name: 'cta', label: 'Button' },
    { type: 'boolean', name: 'howToSchema', label: 'Add HowTo structured data' },
  ],
  animations: ['none', 'stagger', 'fade-up'],
  defaultAnimation: 'stagger',
});
