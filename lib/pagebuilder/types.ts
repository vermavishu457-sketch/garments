/**
 * Page-builder data model (isomorphic).
 * A page = ordered array of block instances, stored as JSON in page_versions.blocks.
 * Each page row is locale-specific (pages.locale), so block props hold content in that language.
 */
import { z } from 'zod';

export const ANIMATION_PRESETS = [
  'none',
  'fade-up',
  'stagger',
  'parallax',
  'mask-reveal',
  'pinned-scroll',
  'counter',
  'marquee',
] as const;
export type AnimationPreset = (typeof ANIMATION_PRESETS)[number];

export const ANIMATION_LABELS: Record<AnimationPreset, string> = {
  none: 'None',
  'fade-up': 'Fade up',
  stagger: 'Stagger children',
  parallax: 'Parallax media',
  'mask-reveal': 'Image mask reveal',
  'pinned-scroll': 'Pinned scroll story',
  counter: 'Count-up numbers',
  marquee: 'Marquee',
};

/** Presets that cost real main-thread work on desktop – used for the editor's performance warning. */
export const HEAVY_ANIMATIONS: readonly AnimationPreset[] = ['pinned-scroll', 'parallax', 'mask-reveal'];
export const MAX_HEAVY_BLOCKS_PER_PAGE = 4;

export const BACKGROUNDS = ['default', 'tint', 'card', 'ink', 'brand', 'weave'] as const;
export type BlockBackground = (typeof BACKGROUNDS)[number];
export const SPACINGS = ['none', 'sm', 'md', 'lg'] as const;
export type BlockSpacing = (typeof SPACINGS)[number];
export const ALIGNMENTS = ['left', 'center'] as const;
export type BlockAlign = (typeof ALIGNMENTS)[number];

export const blockStyleSchema = z
  .object({
    background: z.enum(BACKGROUNDS).default('default'),
    spacing: z.enum(SPACINGS).default('md'),
    align: z.enum(ALIGNMENTS).default('left'),
    anchor: z
      .string()
      .regex(/^[a-z0-9-]*$/)
      .max(40)
      .default(''),
  })
  .default({});
export type BlockStyle = z.infer<typeof blockStyleSchema>;

export const blockInstanceSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  props: z.record(z.unknown()).default({}),
  animation: z.enum(ANIMATION_PRESETS).default('none'),
  animationSpeed: z.enum(['slow', 'normal', 'fast']).default('normal'),
  /** seconds; clamped again by the engine (0–0.6) to protect performance */
  animationDelay: z.number().min(0).max(0.6).default(0),
  visibility: z.object({ desktop: z.boolean().default(true), mobile: z.boolean().default(true) }).default({}),
  style: blockStyleSchema,
});
export type BlockInstance = z.infer<typeof blockInstanceSchema>;
export type BlockInstanceInput = z.input<typeof blockInstanceSchema>;

export const blocksSchema = z.array(blockInstanceSchema);

/** Tolerant parse: drops malformed entries instead of failing the whole page. */
export function parseBlocks(value: unknown): BlockInstance[] {
  if (!Array.isArray(value)) return [];
  const result: BlockInstance[] = [];
  for (const entry of value) {
    const parsed = blockInstanceSchema.safeParse(entry);
    if (parsed.success) result.push(parsed.data);
  }
  return result;
}

/* ---- shared prop schemas ------------------------------------------------------ */

export const imageSchema = z.object({
  url: z.string().default(''),
  alt: z.string().default(''),
  width: z.number().optional(),
  height: z.number().optional(),
  blurhash: z.string().nullish(),
  focalX: z.number().min(0).max(1).optional(),
  focalY: z.number().min(0).max(1).optional(),
});
export type ImageValue = z.infer<typeof imageSchema>;
export const emptyImage: ImageValue = { url: '', alt: '' };

export const linkSchema = z.object({
  label: z.string().default(''),
  href: z.string().default(''),
});
export type LinkValue = z.infer<typeof linkSchema>;

/** Icons the editor can pick (mapped to lucide icons in components/blocks/shared/icons.tsx). */
export const ICON_NAMES = [
  'factory',
  'scissors',
  'shirt',
  'ruler',
  'package',
  'truck',
  'badge-check',
  'shield-check',
  'indian-rupee',
  'layers',
  'palette',
  'tag',
  'tags',
  'receipt',
  'clock',
  'map-pin',
  'phone',
  'message-circle',
  'file-text',
  'search',
  'shopping-cart',
  'credit-card',
  'home',
  'clipboard-check',
  'sparkles',
  'users',
  'building',
  'graduation-cap',
  'briefcase',
  'handshake',
  'gauge',
  'droplets',
  'sun',
  'wind',
  'thermometer',
  'star',
  'boxes',
  'pen-tool',
  'printer',
  'needle',
  'wallet',
  'banknote',
  'qr-code',
  'smartphone',
  'rotate-ccw',
  'help-circle',
] as const;
export type IconName = (typeof ICON_NAMES)[number];
export const iconSchema = z.enum(ICON_NAMES).catch('sparkles');
