/**
 * Block definition contract (isomorphic – safe to import in the editor).
 *
 * Every block lives in components/blocks/<type>/ with:
 *   schema.ts   → `definition` (Zod schema for props, defaults, editor fields, metadata)
 *   <Name>.tsx  → server render component (plus Desktop.tsx / Mobile.tsx when the trees differ)
 *   editor.tsx  → optional custom editor (otherwise the form is generated from `fields`)
 *
 * The render components are registered separately in components/blocks/registry.server.tsx
 * so the client-side editor never bundles server code.
 */
import type { z } from 'zod';
import type { AnimationPreset, BlockStyle } from './types';

export type FieldOption = { value: string; label: string };

type BaseField = {
  name: string;
  label: string;
  help?: string;
  placeholder?: string;
  /** show only when another field has one of these values */
  showIf?: { field: string; in: string[] };
};

export type FieldDef =
  | (BaseField & { type: 'text' | 'textarea' | 'richtext' | 'url' | 'video' })
  | (BaseField & { type: 'number'; min?: number; max?: number; step?: number })
  | (BaseField & { type: 'boolean' })
  | (BaseField & { type: 'select'; options: FieldOption[] })
  | (BaseField & { type: 'image' })
  | (BaseField & { type: 'link' })
  | (BaseField & { type: 'icon' })
  | (BaseField & { type: 'category' })
  | (BaseField & { type: 'products'; max?: number })
  | (BaseField & { type: 'saved-block' })
  | (BaseField & { type: 'html' })
  | (BaseField & {
      type: 'list';
      itemLabel: string;
      /** field inside each item used as its title in the editor */
      titleField?: string;
      max?: number;
      fields: FieldDef[];
    });

export type BlockCategory = 'hero' | 'content' | 'commerce' | 'proof' | 'forms' | 'layout';

export const BLOCK_CATEGORY_LABELS: Record<BlockCategory, string> = {
  hero: 'Hero',
  content: 'Content',
  commerce: 'Products & pricing',
  proof: 'Trust & proof',
  forms: 'Forms',
  layout: 'Layout & utility',
};

/** Tiny wireframe description used to draw the block-picker thumbnail. */
export type ThumbKind =
  | 'hero'
  | 'text'
  | 'media-text'
  | 'grid'
  | 'stats'
  | 'products'
  | 'carousel'
  | 'timeline'
  | 'gallery'
  | 'video'
  | 'marquee'
  | 'quotes'
  | 'faq'
  | 'cta'
  | 'form'
  | 'table'
  | 'tabs'
  | 'list'
  | 'map'
  | 'bar'
  | 'code'
  | 'spacer';

export type BlockDefinition<S extends z.ZodTypeAny = z.ZodTypeAny> = {
  type: string;
  label: string;
  description: string;
  category: BlockCategory;
  thumb: ThumbKind;
  schema: S;
  /** props for a freshly inserted block (English). */
  defaults: z.input<S>;
  fields: FieldDef[];
  /** animation presets this block knows how to apply */
  animations: AnimationPreset[];
  defaultAnimation?: AnimationPreset;
  defaultStyle?: Partial<BlockStyle>;
  /** true when the block renders large media (counts toward the performance warning) */
  mediaHeavy?: boolean;
  /** only admins may add/edit (e.g. custom HTML) */
  adminOnly?: boolean;
};

export function defineBlock<S extends z.ZodTypeAny>(definition: BlockDefinition<S>): BlockDefinition<S> {
  return definition;
}
