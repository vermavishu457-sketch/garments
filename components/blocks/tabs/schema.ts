import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';
import { iconSchema, linkSchema } from '@/lib/pagebuilder/types';

/** The zero-JS implementation needs one static CSS class set per tab (see Tabs.tsx). */
export const MAX_TABS = 6;

export const tabsSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  intro: z.string().default(''),
  tabs: z
    .array(
      z.object({
        label: z.string().default(''),
        intro: z.string().default(''),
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
        body: z.string().default(''), // rich text (sanitised on render)
        cta: linkSchema.default({}),
      }),
    )
    .max(MAX_TABS)
    .default([]),
});
export type TabsProps = z.infer<typeof tabsSchema>;

export const definition = defineBlock({
  type: 'tabs',
  label: 'Tabs',
  description: 'Switchable panels (e.g. school / corporate uniforms). Every panel is in the page HTML.',
  category: 'content',
  thumb: 'tabs',
  schema: tabsSchema,
  defaults: {
    eyebrow: 'Eyebrow',
    title: 'Heading',
    tabs: [
      {
        label: 'First tab',
        intro: 'A short introduction for this tab.',
        steps: [
          { icon: 'file-text', title: 'Step one', text: 'Describe this step.' },
          { icon: 'truck', title: 'Step two', text: 'Describe this step.' },
        ],
      },
      { label: 'Second tab', intro: 'A short introduction for this tab.', body: '<p>Write here.</p>' },
    ],
  },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    { type: 'text', name: 'title', label: 'Heading' },
    { type: 'textarea', name: 'intro', label: 'Intro' },
    {
      type: 'list',
      name: 'tabs',
      label: 'Tabs',
      itemLabel: 'Tab',
      titleField: 'label',
      max: MAX_TABS,
      fields: [
        { type: 'text', name: 'label', label: 'Tab label' },
        { type: 'textarea', name: 'intro', label: 'Intro' },
        {
          type: 'list',
          name: 'steps',
          label: 'Steps / points',
          itemLabel: 'Step',
          titleField: 'title',
          max: 12,
          fields: [
            { type: 'icon', name: 'icon', label: 'Icon' },
            { type: 'text', name: 'title', label: 'Title' },
            { type: 'textarea', name: 'text', label: 'Text' },
          ],
        },
        { type: 'richtext', name: 'body', label: 'Text' },
        { type: 'link', name: 'cta', label: 'Button' },
      ],
    },
  ],
  animations: ['none', 'fade-up'],
  defaultAnimation: 'fade-up',
});
