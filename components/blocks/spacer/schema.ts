import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';

export const spacerSchema = z.object({
  size: z.enum(['sm', 'md', 'lg', 'xl']).default('md'),
  line: z.enum(['none', 'rule', 'stitch']).default('none'),
});
export type SpacerProps = z.infer<typeof spacerSchema>;

export const definition = defineBlock({
  type: 'spacer',
  label: 'Spacer / divider',
  description: 'Vertical breathing room, optionally with a ruled or stitched line.',
  category: 'layout',
  thumb: 'spacer',
  schema: spacerSchema,
  defaults: { size: 'md', line: 'none' },
  fields: [
    {
      type: 'select',
      name: 'size',
      label: 'Height',
      options: [
        { value: 'sm', label: 'Small' },
        { value: 'md', label: 'Medium' },
        { value: 'lg', label: 'Large' },
        { value: 'xl', label: 'Extra large' },
      ],
    },
    {
      type: 'select',
      name: 'line',
      label: 'Divider line',
      options: [
        { value: 'none', label: 'None (space only)' },
        { value: 'rule', label: 'Thin rule' },
        { value: 'stitch', label: 'Stitched thread' },
      ],
    },
  ],
  animations: ['none'],
  defaultStyle: { spacing: 'none' },
});
