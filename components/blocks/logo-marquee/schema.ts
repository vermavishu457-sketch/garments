import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';

export const logoMarqueeSchema = z.object({
  title: z.string().default(''),
  source: z.enum(['clients', 'text']).default('clients'),
  items: z
    .array(z.object({ text: z.string().default('') }))
    .max(30)
    .default([]),
  speed: z.coerce.number().min(15).max(90).default(40),
});
export type LogoMarqueeProps = z.infer<typeof logoMarqueeSchema>;

export const definition = defineBlock({
  type: 'logo-marquee',
  label: 'Logo marquee',
  description: 'Scrolling strip of real client logos (hidden when none) or text items such as fabrics.',
  category: 'proof',
  thumb: 'marquee',
  schema: logoMarqueeSchema,
  defaults: { title: '', source: 'clients', speed: 40 },
  fields: [
    { type: 'text', name: 'title', label: 'Small heading' },
    {
      type: 'select',
      name: 'source',
      label: 'Show',
      options: [
        { value: 'clients', label: 'Client logos (Admin → Content → Client logos; real, with permission)' },
        { value: 'text', label: 'Text items (fabrics, product types …)' },
      ],
    },
    {
      type: 'list',
      name: 'items',
      label: 'Text items',
      itemLabel: 'Item',
      titleField: 'text',
      max: 30,
      showIf: { field: 'source', in: ['text'] },
      fields: [{ type: 'text', name: 'text', label: 'Text' }],
    },
    { type: 'number', name: 'speed', label: 'Loop duration (seconds)', min: 15, max: 90 },
  ],
  animations: ['none', 'marquee'],
  defaultAnimation: 'marquee',
  defaultStyle: { spacing: 'sm' },
});
