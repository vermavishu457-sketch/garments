import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';

export const savedSectionSchema = z.object({
  /** id of a row in `blocks_library` */
  libraryId: z.string().default(''),
});
export type SavedSectionProps = z.infer<typeof savedSectionSchema>;

export const SAVED_SECTION_TYPE = 'saved-section';

export const definition = defineBlock({
  type: SAVED_SECTION_TYPE,
  label: 'Saved reusable section',
  description: 'A section saved to the library. Edit it once and every page that uses it updates.',
  category: 'layout',
  thumb: 'list',
  schema: savedSectionSchema,
  defaults: { libraryId: '' },
  fields: [
    {
      type: 'saved-block',
      name: 'libraryId',
      label: 'Saved section',
      help: 'Content, background, spacing and animation come from the saved section itself.',
    },
  ],
  animations: ['none'],
  // the saved block brings its own background + spacing; this wrapper adds none
  defaultStyle: { spacing: 'none' },
});
