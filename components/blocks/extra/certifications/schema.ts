import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';

export const certificationsSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  intro: z.string().default(''),
});
export type CertificationsProps = z.infer<typeof certificationsSchema>;

export const definition = defineBlock({
  type: 'certifications',
  label: 'Certifications',
  description:
    'Certifications and registrations you actually hold, read from Site settings. Hidden when the list is empty.',
  category: 'proof',
  thumb: 'grid',
  schema: certificationsSchema,
  defaults: { eyebrow: 'Certifications', title: 'Certifications and registrations' },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    {
      type: 'text',
      name: 'title',
      label: 'Heading',
      help: 'The list itself is managed in Admin → Settings → Legal → Certifications. Add only certificates you hold.',
    },
    { type: 'textarea', name: 'intro', label: 'Intro' },
  ],
  animations: ['none', 'stagger', 'fade-up'],
  defaultAnimation: 'stagger',
});
