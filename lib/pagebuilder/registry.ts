/**
 * Block registry (isomorphic): every block type's definition — Zod schema,
 * defaults, editor fields, metadata. Used by the server renderer to validate
 * props and by the admin editor to build forms and the block picker.
 *
 * To add a block: create components/blocks/<type>/schema.ts + component, add the
 * definition here and the component in components/blocks/registry.server.tsx.
 */
import { definition as categoryGrid } from '@/components/blocks/category-grid/schema';
import { definition as contactForm } from '@/components/blocks/contact-form/schema';
import { definition as ctaBanner } from '@/components/blocks/cta-banner/schema';
import { definition as faq } from '@/components/blocks/faq/schema';
import { definition as featureGrid } from '@/components/blocks/feature-grid/schema';
import { definition as hero } from '@/components/blocks/hero/schema';
import { definition as imageText } from '@/components/blocks/image-text/schema';
import { definition as logoMarquee } from '@/components/blocks/logo-marquee/schema';
import { definition as pricingTable } from '@/components/blocks/pricing-table/schema';
import { definition as quoteForm } from '@/components/blocks/quote-form/schema';
import { definition as processTimeline } from '@/components/blocks/process-timeline/schema';
import {
  carouselDefinition as productCarousel,
  definition as productGrid,
} from '@/components/blocks/product-grid/schema';
import { headingDefinition as heading, definition as richText } from '@/components/blocks/rich-text/schema';
import { definition as stats } from '@/components/blocks/stats/schema';
import { definition as steps } from '@/components/blocks/steps/schema';
import { definition as testimonials } from '@/components/blocks/testimonials/schema';
import { EXTRA_BLOCK_DEFINITIONS } from '@/components/blocks/extra/definitions';
import { uid } from '@/lib/utils';
import type { BlockDefinition } from './define';
import { blockInstanceSchema, type BlockInstance } from './types';

export const BLOCK_DEFINITIONS: BlockDefinition[] = [
  hero,
  heading,
  richText,
  imageText,
  featureGrid,
  stats,
  steps,
  processTimeline,
  productGrid,
  productCarousel,
  categoryGrid,
  pricingTable,
  logoMarquee,
  testimonials,
  faq,
  ctaBanner,
  contactForm,
  quoteForm,
  ...EXTRA_BLOCK_DEFINITIONS,
] as BlockDefinition[];

const BY_TYPE = new Map(BLOCK_DEFINITIONS.map((d) => [d.type, d]));

export function getBlockDefinition(type: string): BlockDefinition | undefined {
  return BY_TYPE.get(type);
}

/** A new block instance with the definition's defaults (used by the editor's "+ Add section"). */
export function createBlock(type: string, overrides: Record<string, unknown> = {}): BlockInstance {
  const definition = BY_TYPE.get(type);
  if (!definition) throw new Error(`Unknown block type: ${type}`);
  return blockInstanceSchema.parse({
    id: uid('blk'),
    type,
    props: { ...(definition.defaults as Record<string, unknown>), ...overrides },
    animation: definition.defaultAnimation ?? 'none',
    style: definition.defaultStyle ?? {},
  });
}

/** Validate + normalise a block's props. Returns null when the type is unknown or props are invalid. */
export function parseBlockProps(type: string, props: unknown): Record<string, unknown> | null {
  const definition = BY_TYPE.get(type);
  if (!definition) return null;
  const parsed = definition.schema.safeParse(props ?? {});
  return parsed.success ? (parsed.data as Record<string, unknown>) : null;
}
