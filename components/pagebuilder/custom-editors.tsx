'use client';

import type { ComponentType } from 'react';
import type { BlockInstance } from '@/lib/pagebuilder/types';
import type { BlockIssue } from '@/lib/pagebuilder/validation';

/**
 * Registry hook for hand-written block editors.
 *
 * By default the properties form is GENERATED from the block definition's
 * `fields`. A block that needs something the generator cannot express ships
 * `components/blocks/<type>/editor.tsx` (default export: a client component
 * with `CustomBlockEditorProps`) and is registered here:
 *
 *   import dynamic from 'next/dynamic';
 *   const CUSTOM_BLOCK_EDITORS = {
 *     'size-chart': dynamic(() => import('@/components/blocks/size-chart/editor')),
 *   };
 *
 * The custom editor only edits `props`; animation / spacing / visibility stay
 * in the shared "Design" tab, and validation + undo work the same way.
 */
export type CustomBlockEditorProps = {
  block: BlockInstance;
  /** props with the schema's defaults applied (falls back to the raw props while they are invalid) */
  values: Record<string, unknown>;
  /** replace the block's props; pass a `coalesce` key while typing so it becomes one undo step */
  onChange: (props: Record<string, unknown>, coalesce?: string) => void;
  issues: BlockIssue[];
  isAdmin: boolean;
};

const CUSTOM_BLOCK_EDITORS: Record<string, ComponentType<CustomBlockEditorProps>> = {};

export function hasCustomBlockEditor(type: string): boolean {
  return Object.hasOwn(CUSTOM_BLOCK_EDITORS, type);
}

/** Renders the registered custom editor for the block's type (nothing when there is none). */
export function CustomBlockEditor(props: CustomBlockEditorProps) {
  const Editor = CUSTOM_BLOCK_EDITORS[props.block.type];
  return Editor ? <Editor {...props} /> : null;
}
