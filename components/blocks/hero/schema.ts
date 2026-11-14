import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';
import { emptyImage, imageSchema, linkSchema } from '@/lib/pagebuilder/types';

export const heroSchema = z.object({
  variant: z.enum(['image', 'video', 'split', 'fabric']).default('image'),
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  subtitle: z.string().default(''),
  image: imageSchema.default(emptyImage),
  /** short, muted, looping MP4/WebM – desktop only; the image is the poster and the LCP element */
  videoUrl: z.string().default(''),
  primaryCta: linkSchema.default({}),
  secondaryCta: linkSchema.default({}),
  tertiaryLink: linkSchema.default({}),
  points: z
    .array(z.object({ text: z.string().default('') }))
    .max(4)
    .default([]),
  size: z.enum(['full', 'compact']).default('full'),
});
export type HeroProps = z.infer<typeof heroSchema>;

export const definition = defineBlock({
  type: 'hero',
  label: 'Hero',
  description: 'Large headline with factory image / video, calls to action and trust points.',
  category: 'hero',
  thumb: 'hero',
  schema: heroSchema,
  defaults: {
    variant: 'image',
    eyebrow: 'Garment manufacturer',
    title: 'Your headline goes here',
    subtitle: 'One or two sentences that say what you make and who you make it for.',
    image: { url: '/placeholders/factory-hero.svg', alt: 'Factory floor (placeholder image)' },
    primaryCta: { label: 'Get a bulk quote', href: '/bulk-order#quote' },
    secondaryCta: { label: 'Browse catalog', href: '/products' },
    size: 'full',
  },
  fields: [
    {
      type: 'select',
      name: 'variant',
      label: 'Layout',
      options: [
        { value: 'image', label: 'Full-width image' },
        { value: 'video', label: 'Full-width video (desktop) + poster image' },
        { value: 'split', label: 'Split: text + image' },
        { value: 'fabric', label: '3D fabric (desktop) + poster image' },
      ],
    },
    {
      type: 'select',
      name: 'size',
      label: 'Height',
      options: [
        { value: 'full', label: 'Tall (home page)' },
        { value: 'compact', label: 'Compact (inner pages)' },
      ],
    },
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    { type: 'textarea', name: 'title', label: 'Headline (H1)', help: 'Tokens: {brand}, {city}, {state}' },
    { type: 'textarea', name: 'subtitle', label: 'Sub-headline' },
    {
      type: 'image',
      name: 'image',
      label: 'Image / video poster',
      help: 'This is the LCP element. Use a real factory photo, at least 2000px wide.',
    },
    {
      type: 'video',
      name: 'videoUrl',
      label: 'Background video URL',
      help: 'Short (<10 s), muted, compressed MP4. Plays on desktop only.',
      showIf: { field: 'variant', in: ['video'] },
    },
    { type: 'link', name: 'primaryCta', label: 'Primary button' },
    { type: 'link', name: 'secondaryCta', label: 'Secondary button' },
    { type: 'link', name: 'tertiaryLink', label: 'Text link' },
    {
      type: 'list',
      name: 'points',
      label: 'Trust points',
      itemLabel: 'Point',
      titleField: 'text',
      max: 4,
      fields: [{ type: 'text', name: 'text', label: 'Text' }],
    },
  ],
  animations: ['none', 'parallax'],
  defaultAnimation: 'parallax',
  defaultStyle: { spacing: 'none', background: 'ink' },
  mediaHeavy: true,
});
