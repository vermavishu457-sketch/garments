import type { AnimationPreset, BlockInstanceInput, BlockStyle } from '@/lib/pagebuilder/types';

export type PageDefault = {
  title: string;
  seoTitle?: string;
  seoDescription?: string;
  /** page-level structured-data toggles (FAQ schema is emitted by the FAQ block itself) */
  noindex?: boolean;
  template?: string;
  blocks: BlockInstanceInput[];
};

export type PageDefaults = { en: PageDefault; hi?: PageDefault };

type BlockOptions = {
  animation?: AnimationPreset;
  style?: Partial<BlockStyle>;
  visibility?: { desktop?: boolean; mobile?: boolean };
  id?: string;
};

/**
 * Compact way to author default page content:
 *   page('home', [ b('hero', { title: '…' }, { style: { background: 'ink' } }), … ])
 * Ids are deterministic (`<slug>-<n>-<type>`) so English and Hindi versions line up.
 */
export function b(
  type: string,
  props: Record<string, unknown>,
  options: BlockOptions = {},
): BlockInstanceInput {
  return {
    id: options.id ?? '',
    type,
    props,
    animation: options.animation,
    style: options.style as BlockInstanceInput['style'],
    visibility: options.visibility,
  };
}

export function withIds(slug: string, blocks: BlockInstanceInput[]): BlockInstanceInput[] {
  return blocks.map((block, i) => ({
    ...block,
    id: block.id || `${slug.replace(/\//g, '-')}-${i + 1}-${block.type}`,
  }));
}

export const img = (name: string, alt: string) => ({
  url: `/placeholders/${name}.svg`,
  alt: `${alt} (placeholder image)`,
});
