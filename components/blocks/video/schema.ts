import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';
import { emptyImage, imageSchema } from '@/lib/pagebuilder/types';

export const videoSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  intro: z.string().default(''),
  source: z.enum(['file', 'youtube']).default('file'),
  /** MP4 / WebM file URL (media library) or a YouTube link / video id */
  url: z.string().default(''),
  poster: imageSchema.default(emptyImage),
  /** WebVTT caption files */
  captionsEn: z.string().default(''),
  captionsHi: z.string().default(''),
  transcript: z.string().default(''),
  /** phones get the poster + transcript only (no player) */
  desktopOnly: z.boolean().default(false),
});
export type VideoProps = z.infer<typeof videoSchema>;

export const definition = defineBlock({
  type: 'video',
  label: 'Video',
  description: 'Factory walkthrough or product video with poster, captions and transcript. Loads on tap.',
  category: 'proof',
  thumb: 'video',
  schema: videoSchema,
  defaults: {
    eyebrow: 'Video',
    title: 'A walk through our factory',
    source: 'file',
    url: '',
    poster: { url: '/placeholders/factory-floor.svg', alt: 'Video poster (placeholder image)' },
    desktopOnly: false,
  },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    { type: 'text', name: 'title', label: 'Heading' },
    { type: 'textarea', name: 'intro', label: 'Intro' },
    {
      type: 'select',
      name: 'source',
      label: 'Video source',
      options: [
        { value: 'file', label: 'Uploaded file (MP4 / WebM)' },
        { value: 'youtube', label: 'YouTube' },
      ],
    },
    {
      // one field for both sources: the media picker for files, or paste a YouTube link
      type: 'video',
      name: 'url',
      label: 'Video file or YouTube link',
      placeholder: 'https://www.youtube.com/watch?v=…',
      help: 'File: compressed MP4 (H.264), ideally under 20 MB. Nothing loads until the visitor presses play; YouTube plays from youtube-nocookie.com.',
    },
    {
      type: 'image',
      name: 'poster',
      label: 'Poster image',
      help: 'Shown before the video plays. The section stays hidden until a video is added.',
    },
    {
      type: 'url',
      name: 'captionsEn',
      label: 'English captions (.vtt URL)',
      showIf: { field: 'source', in: ['file'] },
    },
    {
      type: 'url',
      name: 'captionsHi',
      label: 'Hindi captions (.vtt URL)',
      showIf: { field: 'source', in: ['file'] },
    },
    {
      type: 'textarea',
      name: 'transcript',
      label: 'Transcript',
      help: 'Plain text of what is said and shown. Helps search engines and buyers who cannot play sound.',
    },
    {
      type: 'boolean',
      name: 'desktopOnly',
      label: 'Desktop only (phones see the poster and transcript)',
    },
  ],
  animations: ['none', 'fade-up', 'mask-reveal'],
  defaultAnimation: 'fade-up',
  mediaHeavy: true,
});
