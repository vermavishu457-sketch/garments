import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';
import { linkSchema } from '@/lib/pagebuilder/types';

export const announcementBarSchema = z.object({
  text: z.string().default(''),
  link: linkSchema.default({}),
  /** ink / brand / soft are promotional; `notice` is the amber strip used for draft / legal notices */
  tone: z.enum(['ink', 'brand', 'soft', 'notice']).default('brand'),
});
export type AnnouncementBarProps = z.infer<typeof announcementBarSchema>;

export const definition = defineBlock({
  type: 'announcement-bar',
  label: 'Announcement bar',
  description: 'A slim strip inside the page for an offer, a notice or a dispatch update.',
  category: 'layout',
  thumb: 'bar',
  schema: announcementBarSchema,
  defaults: { text: 'Write your announcement here.', tone: 'brand' },
  fields: [
    { type: 'textarea', name: 'text', label: 'Text', help: 'Tokens: {brand}, {city}, {phone}, {email}' },
    { type: 'link', name: 'link', label: 'Link (optional)' },
    {
      type: 'select',
      name: 'tone',
      label: 'Colour',
      options: [
        { value: 'brand', label: 'Accent' },
        { value: 'ink', label: 'Dark' },
        { value: 'soft', label: 'Soft tint' },
        { value: 'notice', label: 'Notice (amber)' },
      ],
    },
  ],
  animations: ['none'],
  defaultStyle: { spacing: 'none' },
});
