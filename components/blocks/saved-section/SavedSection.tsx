import { getSavedBlock } from '@/lib/data/blocks-library';
import type { SiteSettings } from '@/lib/data/settings-schema';
import { parseBlockProps } from '@/lib/pagebuilder/registry';
import type { BlockInstance } from '@/lib/pagebuilder/types';
import { fillBrand } from '@/lib/seo/metadata';
import { cn } from '@/lib/utils';
import type { BlockProps } from '../types';
import { SAVED_SECTION_TYPE, type SavedSectionProps } from './schema';

/* Same class maps and token filling as BlockRenderer (which keeps them private). The saved
   block's own background / spacing are applied on an inner wrapper because the outer
   <section> belongs to this placeholder instance. */
const BACKGROUND: Record<BlockInstance['style']['background'], string> = {
  default: '',
  tint: 'bg-paper-200',
  card: 'bg-card',
  ink: 'section-ink',
  brand: 'section-brand',
  weave: 'bg-paper-200 texture-weave',
};
const SPACING: Record<BlockInstance['style']['spacing'], string> = {
  none: '',
  sm: 'py-section-sm',
  md: 'py-section',
  lg: 'py-[clamp(5.5rem,12vw,12rem)]',
};

function fillTokens<T>(value: T, settings: SiteSettings): T {
  if (typeof value === 'string') return (value.includes('{') ? fillBrand(value, settings) : value) as T;
  if (Array.isArray(value)) return value.map((item) => fillTokens(item, settings)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = fillTokens(item, settings);
    return out as T;
  }
  return value;
}

function Hint({ preview, children }: { preview: boolean; children: string }) {
  return preview ? <div className="container py-6 text-sm text-muted-foreground">{children}</div> : null;
}

/**
 * SAVED SECTION — renders a block stored in `blocks_library` through the normal registry,
 * with the same Zod validation as any other block.
 *  · the component registry is imported lazily: registry.server → extra → this file would
 *    otherwise be a circular import
 *  · a library entry that is itself a saved-section is never rendered, so a section can
 *    not include itself (directly or through a chain) and loop forever
 */
export async function SavedSection({ block, props, ctx, updatedAt }: BlockProps<SavedSectionProps>) {
  if (!props.libraryId)
    return <Hint preview={ctx.preview}>Saved section: choose a section from the library.</Hint>;
  const saved = await getSavedBlock(props.libraryId);
  if (!saved) {
    return <Hint preview={ctx.preview}>Saved section: this library entry no longer exists.</Hint>;
  }
  const inner = saved.block;
  if (inner.type === SAVED_SECTION_TYPE) {
    return (
      <Hint preview={ctx.preview}>Saved section: a saved section cannot contain another saved section.</Hint>
    );
  }
  const innerProps = parseBlockProps(inner.type, inner.props);
  const { BLOCK_COMPONENTS } = await import('../registry.server');
  const Component = BLOCK_COMPONENTS[inner.type];
  if (!Component || !innerProps) {
    return (
      <Hint preview={ctx.preview}>{`Saved section “${saved.name}” has invalid settings and is hidden.`}</Hint>
    );
  }
  // Keep this instance's id (unique on the page, used for element ids) with the saved block's settings.
  const rendered = await Component({
    block: { ...inner, id: block.id },
    props: fillTokens(innerProps, ctx.settings),
    ctx,
    updatedAt,
  });
  if (!rendered) return null;
  return (
    <div
      id={inner.style.anchor || undefined}
      data-saved-section={saved.id}
      className={cn('relative', BACKGROUND[inner.style.background], SPACING[inner.style.spacing])}
    >
      {rendered}
    </div>
  );
}
