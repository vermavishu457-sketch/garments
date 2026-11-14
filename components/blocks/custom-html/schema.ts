import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';

export const customHtmlSchema = z.object({
  html: z.string().max(50_000).default(''),
  /** keep the markup inside the page container (off = full width) */
  contained: z.boolean().default(true),
});
export type CustomHtmlProps = z.infer<typeof customHtmlSchema>;

export const definition = defineBlock({
  type: 'custom-html',
  label: 'Custom HTML',
  description: 'Embed or hand-written markup. Sanitised: no scripts, forms or event handlers. Admins only.',
  category: 'layout',
  thumb: 'code',
  schema: customHtmlSchema,
  defaults: { html: '<p>Custom HTML</p>', contained: true },
  fields: [
    {
      type: 'html',
      name: 'html',
      label: 'HTML',
      help: 'Scripts, forms and inline event handlers are removed. iframes are allowed only from YouTube, Vimeo and Google Maps.',
    },
    { type: 'boolean', name: 'contained', label: 'Keep inside the page width' },
  ],
  animations: ['none', 'fade-up'],
  adminOnly: true,
});
