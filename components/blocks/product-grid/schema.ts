import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';
import { linkSchema } from '@/lib/pagebuilder/types';

export const productGridSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  intro: z.string().default(''),
  source: z.enum(['featured', 'category', 'manual', 'newest']).default('featured'),
  categorySlug: z.string().default(''),
  productIds: z.array(z.string()).max(24).default([]),
  limit: z.coerce.number().int().min(1).max(24).default(8),
  cta: linkSchema.default({}),
});
export type ProductGridProps = z.infer<typeof productGridSchema>;

const fields = [
  { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
  { type: 'text', name: 'title', label: 'Heading' },
  { type: 'textarea', name: 'intro', label: 'Intro' },
  {
    type: 'select',
    name: 'source',
    label: 'Products',
    options: [
      { value: 'featured', label: 'Featured products' },
      { value: 'newest', label: 'Newest products' },
      { value: 'category', label: 'From one category' },
      { value: 'manual', label: 'Hand-picked' },
    ],
  },
  {
    type: 'category',
    name: 'categorySlug',
    label: 'Category',
    showIf: { field: 'source', in: ['category'] },
  },
  {
    type: 'products',
    name: 'productIds',
    label: 'Products',
    max: 24,
    showIf: { field: 'source', in: ['manual'] },
  },
  { type: 'number', name: 'limit', label: 'How many', min: 1, max: 24 },
  { type: 'link', name: 'cta', label: 'Link' },
] satisfies Parameters<typeof defineBlock>[0]['fields'];

export const definition = defineBlock({
  type: 'product-grid',
  label: 'Product grid',
  description: 'Grid of products: featured, by category or hand-picked.',
  category: 'commerce',
  thumb: 'products',
  schema: productGridSchema,
  defaults: {
    eyebrow: 'Catalog',
    title: 'Featured products',
    source: 'featured',
    limit: 8,
    cta: { label: 'View all products', href: '/products' },
  },
  fields,
  animations: ['none', 'stagger', 'fade-up'],
  defaultAnimation: 'stagger',
  mediaHeavy: true,
});

export const carouselDefinition = defineBlock({
  type: 'product-carousel',
  label: 'Product carousel',
  description: 'Horizontal product showcase: scroll-driven on desktop, swipe on mobile.',
  category: 'commerce',
  thumb: 'carousel',
  schema: productGridSchema,
  defaults: {
    eyebrow: 'Catalog',
    title: 'Best sellers',
    source: 'featured',
    limit: 10,
    cta: { label: 'View all products', href: '/products' },
  },
  fields,
  animations: ['none', 'pinned-scroll', 'fade-up'],
  defaultAnimation: 'pinned-scroll',
  mediaHeavy: true,
});
