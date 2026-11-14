import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';
import { linkSchema } from '@/lib/pagebuilder/types';

export const blogListSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  intro: z.string().default(''),
  limit: z.coerce.number().int().min(1).max(12).default(3),
  cta: linkSchema.default({}),
});
export type BlogListProps = z.infer<typeof blogListSchema>;

export const definition = defineBlock({
  type: 'blog-list',
  label: 'Blog list',
  description: 'Latest published articles. The section stays hidden until at least one post exists.',
  category: 'content',
  thumb: 'list',
  schema: blogListSchema,
  defaults: {
    eyebrow: 'Blog',
    title: 'Guides for buyers',
    limit: 3,
    cta: { label: 'All articles', href: '/blog' },
  },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    { type: 'text', name: 'title', label: 'Heading' },
    { type: 'textarea', name: 'intro', label: 'Intro' },
    { type: 'number', name: 'limit', label: 'How many posts', min: 1, max: 12 },
    { type: 'link', name: 'cta', label: 'Link' },
  ],
  animations: ['none', 'stagger', 'fade-up'],
  defaultAnimation: 'stagger',
});
