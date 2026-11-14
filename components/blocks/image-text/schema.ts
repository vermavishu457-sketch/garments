import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';
import { emptyImage, imageSchema, linkSchema } from '@/lib/pagebuilder/types';

export const imageTextSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  body: z.string().default(''), // rich text (sanitised on render)
  bullets: z
    .array(z.object({ text: z.string().default('') }))
    .max(10)
    .default([]),
  image: imageSchema.default(emptyImage),
  imagePosition: z.enum(['left', 'right']).default('right'),
  imageRatio: z.enum(['portrait', 'landscape', 'square']).default('portrait'),
  primaryCta: linkSchema.default({}),
  secondaryLink: linkSchema.default({}),
});
export type ImageTextProps = z.infer<typeof imageTextSchema>;

export const definition = defineBlock({
  type: 'image-text',
  label: 'Image + text',
  description: 'Photo beside a heading, rich text, bullet list and buttons.',
  category: 'content',
  thumb: 'media-text',
  schema: imageTextSchema,
  defaults: {
    eyebrow: 'Eyebrow',
    title: 'Heading',
    body: '<p>Write a short paragraph here.</p>',
    image: { url: '/placeholders/factory-floor.svg', alt: 'Placeholder image' },
    imagePosition: 'right',
    imageRatio: 'portrait',
  },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    { type: 'text', name: 'title', label: 'Heading' },
    { type: 'richtext', name: 'body', label: 'Text' },
    {
      type: 'list',
      name: 'bullets',
      label: 'Bullet points',
      itemLabel: 'Point',
      titleField: 'text',
      max: 10,
      fields: [{ type: 'text', name: 'text', label: 'Text' }],
    },
    { type: 'image', name: 'image', label: 'Image' },
    {
      type: 'select',
      name: 'imagePosition',
      label: 'Image side (desktop)',
      options: [
        { value: 'right', label: 'Right' },
        { value: 'left', label: 'Left' },
      ],
    },
    {
      type: 'select',
      name: 'imageRatio',
      label: 'Image shape',
      options: [
        { value: 'portrait', label: 'Portrait 4:5' },
        { value: 'landscape', label: 'Landscape 4:3' },
        { value: 'square', label: 'Square' },
      ],
    },
    { type: 'link', name: 'primaryCta', label: 'Button' },
    { type: 'link', name: 'secondaryLink', label: 'Text link' },
  ],
  animations: ['none', 'fade-up', 'parallax', 'mask-reveal'],
  defaultAnimation: 'mask-reveal',
  mediaHeavy: true,
});
