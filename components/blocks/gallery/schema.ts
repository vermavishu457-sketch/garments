import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';
import { emptyImage, imageSchema, linkSchema } from '@/lib/pagebuilder/types';

export const gallerySchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  intro: z.string().default(''),
  images: z
    .array(z.object({ image: imageSchema.default(emptyImage), caption: z.string().default('') }))
    .max(24)
    .default([]),
  columns: z.enum(['2', '3', '4']).default('3'),
  ratio: z.enum(['landscape', 'square', 'portrait']).default('landscape'),
  /** tap / click an image to see it large (zero JavaScript – native popover) */
  lightbox: z.boolean().default(true),
  cta: linkSchema.default({}),
});
export type GalleryProps = z.infer<typeof gallerySchema>;

export const definition = defineBlock({
  type: 'gallery',
  label: 'Gallery / factory tour',
  description: 'Captioned photos: grid on desktop, swipe rail on phones, optional full-screen view.',
  category: 'proof',
  thumb: 'gallery',
  schema: gallerySchema,
  defaults: {
    eyebrow: 'Factory tour',
    title: 'Inside the factory',
    columns: '3',
    ratio: 'landscape',
    lightbox: true,
    images: [1, 2, 3].map((n) => ({
      image: { url: `/placeholders/gallery-${n}.svg`, alt: 'Placeholder image' },
      caption: `Caption ${n}`,
    })),
  },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    { type: 'text', name: 'title', label: 'Heading' },
    { type: 'textarea', name: 'intro', label: 'Intro' },
    {
      type: 'list',
      name: 'images',
      label: 'Photos',
      itemLabel: 'Photo',
      titleField: 'caption',
      max: 24,
      fields: [
        { type: 'image', name: 'image', label: 'Photo', help: 'Real photos of your own unit only.' },
        { type: 'text', name: 'caption', label: 'Caption' },
      ],
    },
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
      name: 'ratio',
      label: 'Photo shape',
      options: [
        { value: 'landscape', label: 'Landscape 4:3' },
        { value: 'square', label: 'Square' },
        { value: 'portrait', label: 'Portrait 4:5' },
      ],
    },
    { type: 'boolean', name: 'lightbox', label: 'Open photos full screen on tap / click' },
    { type: 'link', name: 'cta', label: 'Link' },
  ],
  animations: ['none', 'stagger', 'fade-up', 'mask-reveal'],
  defaultAnimation: 'stagger',
  mediaHeavy: true,
});
