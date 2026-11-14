import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';

export const statsSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  source: z.enum(['settings', 'custom']).default('settings'),
  items: z
    .array(
      z.object({
        value: z.coerce.number().default(0),
        suffix: z.string().default(''),
        label: z.string().default(''),
      }),
    )
    .max(8)
    .default([]),
});
export type StatsProps = z.infer<typeof statsSchema>;

export const definition = defineBlock({
  type: 'stats',
  label: 'Stats counter',
  description: 'Factory credibility numbers (years, capacity, machines, team). Real numbers only.',
  category: 'proof',
  thumb: 'stats',
  schema: statsSchema,
  defaults: { source: 'settings', items: [] },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    { type: 'text', name: 'title', label: 'Heading' },
    {
      type: 'select',
      name: 'source',
      label: 'Numbers from',
      options: [
        { value: 'settings', label: 'Site settings → Factory stats (recommended)' },
        { value: 'custom', label: 'Custom (this block only)' },
      ],
      help: 'Use real figures. Stats without a value are hidden.',
    },
    {
      type: 'list',
      name: 'items',
      label: 'Custom stats',
      itemLabel: 'Stat',
      titleField: 'label',
      max: 8,
      showIf: { field: 'source', in: ['custom'] },
      fields: [
        { type: 'number', name: 'value', label: 'Number', min: 0 },
        { type: 'text', name: 'suffix', label: 'Suffix', placeholder: '+' },
        { type: 'text', name: 'label', label: 'Label' },
      ],
    },
  ],
  animations: ['none', 'counter', 'fade-up'],
  defaultAnimation: 'counter',
  defaultStyle: { spacing: 'sm', background: 'ink' },
});
