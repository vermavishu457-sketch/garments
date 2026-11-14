import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';
import { emptyImage, iconSchema, imageSchema, linkSchema } from '@/lib/pagebuilder/types';

export const processTimelineSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  intro: z.string().default(''),
  steps: z
    .array(
      z.object({
        title: z.string().default(''),
        text: z.string().default(''),
        icon: iconSchema.default('sparkles'),
        image: imageSchema.default(emptyImage),
      }),
    )
    .max(10)
    .default([]),
  cta: linkSchema.default({}),
});
export type ProcessTimelineProps = z.infer<typeof processTimelineSchema>;

export const definition = defineBlock({
  type: 'process-timeline',
  label: 'Process timeline',
  description: 'Step-by-step story. Pinned scroll on desktop, simple vertical steps on mobile.',
  category: 'content',
  thumb: 'timeline',
  schema: processTimelineSchema,
  defaults: {
    eyebrow: 'Our process',
    title: 'From fabric roll to finished garment',
    steps: [
      {
        title: 'Step one',
        text: 'Describe this step.',
        icon: 'layers',
        image: { url: '/placeholders/process-1.svg', alt: 'Placeholder image' },
      },
      {
        title: 'Step two',
        text: 'Describe this step.',
        icon: 'scissors',
        image: { url: '/placeholders/process-2.svg', alt: 'Placeholder image' },
      },
    ],
  },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    { type: 'text', name: 'title', label: 'Heading' },
    { type: 'textarea', name: 'intro', label: 'Intro' },
    {
      type: 'list',
      name: 'steps',
      label: 'Steps',
      itemLabel: 'Step',
      titleField: 'title',
      max: 10,
      fields: [
        { type: 'text', name: 'title', label: 'Title' },
        { type: 'textarea', name: 'text', label: 'Description' },
        { type: 'icon', name: 'icon', label: 'Icon' },
        { type: 'image', name: 'image', label: 'Photo' },
      ],
    },
    { type: 'link', name: 'cta', label: 'Link' },
  ],
  animations: ['none', 'pinned-scroll', 'stagger', 'fade-up'],
  defaultAnimation: 'pinned-scroll',
  defaultStyle: { background: 'ink' },
  mediaHeavy: true,
});
