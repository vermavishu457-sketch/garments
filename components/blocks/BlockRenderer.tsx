import 'server-only';

import type { ReactNode } from 'react';
import { getSiteSettings } from '@/lib/data/settings';
import type { SiteSettings } from '@/lib/data/settings-schema';
import type { Locale } from '@/lib/i18n/routing';
import { getBlockDefinition, parseBlockProps } from '@/lib/pagebuilder/registry';
import type { BlockInstance } from '@/lib/pagebuilder/types';
import { fillBrand } from '@/lib/seo/metadata';
import { cn, formatDate } from '@/lib/utils';
import { BlockErrorBoundary } from './BlockErrorBoundary';
import { BLOCK_COMPONENTS } from './registry.server';
import type { BlockContext } from './types';

/**
 * Renders a page's blocks on the server.
 *  · every block's props are validated with Zod first; invalid → skipped (hint in preview)
 *  · each block is isolated: try/catch around its own render (data loading) + an error
 *    boundary for client-side render errors, so one broken block never takes the page down
 *  · block 0 gets `isFirst` (priority image, no entry animation) – it holds the LCP element
 *  · visibility toggles are plain CSS classes; hidden-on-mobile blocks still
 *    exist in the HTML for crawlers but do not download their lazy images
 */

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

/** Replace {brand} / {city} / {state} … tokens in every string prop. */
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

function PreviewNotice({ children }: { children: ReactNode }) {
  return (
    <div className="container my-4 rounded-lg border border-dashed border-amber-400 bg-amber-50 p-4 text-sm text-amber-950">
      {children}
    </div>
  );
}

async function SafeBlock({
  block,
  ctx,
  updatedAt,
}: {
  block: BlockInstance;
  ctx: BlockContext;
  updatedAt?: string;
}) {
  const definition = getBlockDefinition(block.type);
  const Component = BLOCK_COMPONENTS[block.type];
  if (!definition || !Component) {
    return ctx.preview ? <PreviewNotice>Unknown block type “{block.type}”.</PreviewNotice> : null;
  }
  const props = parseBlockProps(block.type, block.props);
  if (!props) {
    return ctx.preview ? (
      <PreviewNotice>“{definition.label}” has invalid settings and is hidden on the live site.</PreviewNotice>
    ) : null;
  }
  try {
    return await Component({ block, props: fillTokens(props, ctx.settings), ctx, updatedAt });
  } catch (error) {
    console.error(`[block:${block.type}] failed to render`, error);
    return ctx.preview ? <PreviewNotice>“{definition.label}” failed to load its data.</PreviewNotice> : null;
  }
}

export async function PageBlocks({
  blocks,
  locale,
  preview = false,
  updatedAt,
}: {
  blocks: BlockInstance[];
  locale: Locale;
  preview?: boolean;
  /** ISO date of the published version – shown by blocks with "Last updated" */
  updatedAt?: string | null;
}) {
  const settings = await getSiteSettings();
  const visible = blocks.filter((b) => b.visibility.desktop || b.visibility.mobile);
  const updatedLabel = updatedAt
    ? `${locale === 'hi' ? 'अंतिम अपडेट' : 'Last updated'}: ${formatDate(updatedAt, locale, 'long')}`
    : undefined;

  return (
    <>
      {visible.map((block, index) => {
        const ctx: BlockContext = { locale, settings, isFirst: index === 0, preview };
        return (
          <section
            key={block.id}
            id={block.style.anchor || undefined}
            data-block={block.type}
            data-block-id={preview ? block.id : undefined}
            className={cn(
              'relative',
              BACKGROUND[block.style.background],
              SPACING[block.style.spacing],
              !block.visibility.mobile && 'hidden lg:block',
              !block.visibility.desktop && 'lg:hidden',
            )}
          >
            {/* No <Suspense> here on purpose: a suspended block would be streamed as a hidden
                segment that needs JavaScript to reveal. Awaiting it inline keeps every block's
                HTML in the document for no-JS visitors and crawlers. */}
            <BlockErrorBoundary label={block.type} preview={preview}>
              <SafeBlock block={block} ctx={ctx} updatedAt={updatedLabel} />
            </BlockErrorBoundary>
          </section>
        );
      })}
    </>
  );
}
