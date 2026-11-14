import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';
import { linkSchema } from '@/lib/pagebuilder/types';

export const pricingTableSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  intro: z.string().default(''),
  source: z.enum(['categories', 'custom']).default('categories'),
  columns: z
    .array(z.object({ label: z.string().default('') }))
    .max(6)
    .default([]),
  rows: z
    .array(z.object({ cells: z.string().default('') }))
    .max(40)
    .default([]),
  note: z.string().default(''),
  cta: linkSchema.default({}),
});
export type PricingTableProps = z.infer<typeof pricingTableSchema>;

export const definition = defineBlock({
  type: 'pricing-table',
  label: 'Pricing / MOQ table',
  description: 'MOQ and lead time by category (live from the catalog) or a custom tier-price table.',
  category: 'commerce',
  thumb: 'table',
  schema: pricingTableSchema,
  defaults: { eyebrow: 'MOQ & lead time', title: 'Minimum order quantities', source: 'categories' },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    { type: 'text', name: 'title', label: 'Heading' },
    { type: 'textarea', name: 'intro', label: 'Intro' },
    {
      type: 'select',
      name: 'source',
      label: 'Table data',
      options: [
        { value: 'categories', label: 'MOQ + lead time by category (from catalog)' },
        { value: 'custom', label: 'Custom table' },
      ],
    },
    {
      type: 'list',
      name: 'columns',
      label: 'Columns',
      itemLabel: 'Column',
      titleField: 'label',
      max: 6,
      showIf: { field: 'source', in: ['custom'] },
      fields: [{ type: 'text', name: 'label', label: 'Column heading' }],
    },
    {
      type: 'list',
      name: 'rows',
      label: 'Rows',
      itemLabel: 'Row',
      titleField: 'cells',
      max: 40,
      showIf: { field: 'source', in: ['custom'] },
      fields: [
        {
          type: 'text',
          name: 'cells',
          label: 'Cells separated by |',
          placeholder: 'T-shirts | 100–249 pcs | ₹165',
        },
      ],
    },
    { type: 'textarea', name: 'note', label: 'Footnote' },
    { type: 'link', name: 'cta', label: 'Link' },
  ],
  animations: ['none', 'fade-up'],
  defaultAnimation: 'fade-up',
});
