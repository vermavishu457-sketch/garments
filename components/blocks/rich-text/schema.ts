import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';
import { linkSchema } from '@/lib/pagebuilder/types';

export const richTextSchema = z.object({
  html: z.string().default(''),
  width: z.enum(['narrow', 'wide']).default('narrow'),
});
export type RichTextProps = z.infer<typeof richTextSchema>;

export const definition = defineBlock({
  type: 'rich-text',
  label: 'Rich text',
  description: 'Formatted text: headings, lists, links, tables. For policies and long-form content.',
  category: 'content',
  thumb: 'text',
  schema: richTextSchema,
  defaults: { html: '<h2>Heading</h2><p>Start writing…</p>', width: 'narrow' },
  fields: [
    { type: 'richtext', name: 'html', label: 'Content' },
    {
      type: 'select',
      name: 'width',
      label: 'Width',
      options: [
        { value: 'narrow', label: 'Narrow (reading width)' },
        { value: 'wide', label: 'Wide' },
      ],
    },
  ],
  animations: ['none', 'fade-up'],
});

export const headingSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  text: z.string().default(''),
  level: z.enum(['h1', 'h2']).default('h2'),
  /** "Last updated" line – good for policies and for AI-search freshness signals */
  showUpdated: z.boolean().default(false),
  cta: linkSchema.default({}),
});
export type HeadingProps = z.infer<typeof headingSchema>;

export const headingDefinition = defineBlock({
  type: 'heading',
  label: 'Heading + paragraph',
  description: 'Section or page title with an optional intro paragraph.',
  category: 'content',
  thumb: 'text',
  schema: headingSchema,
  defaults: { title: 'Heading', text: '', level: 'h2' },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    { type: 'textarea', name: 'title', label: 'Heading' },
    { type: 'textarea', name: 'text', label: 'Paragraph' },
    {
      type: 'select',
      name: 'level',
      label: 'Heading level',
      options: [
        { value: 'h1', label: 'H1 (page title)' },
        { value: 'h2', label: 'H2 (section)' },
      ],
    },
    { type: 'boolean', name: 'showUpdated', label: 'Show "Last updated" date' },
    { type: 'link', name: 'cta', label: 'Button' },
  ],
  animations: ['none', 'fade-up'],
  defaultStyle: { spacing: 'sm' },
});
