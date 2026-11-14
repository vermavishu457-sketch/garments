import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';

export const mapSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  intro: z.string().default(''),
  /** phone, WhatsApp, e-mail, address and hours beside the map (off = address + hours only come from the map column) */
  showDetails: z.boolean().default(true),
});
export type MapProps = z.infer<typeof mapSchema>;

export const definition = defineBlock({
  type: 'map',
  label: 'Map',
  description: 'Factory address and working hours from Site settings with a Google Map that loads on demand.',
  category: 'content',
  thumb: 'map',
  schema: mapSchema,
  defaults: { eyebrow: 'Visit us', title: 'Find the factory', showDetails: true },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    { type: 'text', name: 'title', label: 'Heading' },
    {
      type: 'textarea',
      name: 'intro',
      label: 'Intro',
      help: 'Address, hours and the map itself come from Admin → Settings → Contact (Google Maps embed URL).',
    },
    { type: 'boolean', name: 'showDetails', label: 'Show phone, WhatsApp and e-mail with the address' },
  ],
  animations: ['none', 'fade-up'],
  defaultAnimation: 'fade-up',
});
