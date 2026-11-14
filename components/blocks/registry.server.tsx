import 'server-only';

import { CategoryGrid } from './category-grid/CategoryGrid';
import { ContactForm } from './contact-form/ContactForm';
import { CtaBanner } from './cta-banner/CtaBanner';
import { EXTRA_BLOCK_COMPONENTS } from './extra/components.server';
import { Faq } from './faq/Faq';
import { FeatureGrid } from './feature-grid/FeatureGrid';
import { Hero } from './hero/Hero';
import { ImageText } from './image-text/ImageText';
import { LogoMarquee } from './logo-marquee/LogoMarquee';
import { PricingTable } from './pricing-table/PricingTable';
import { ProcessTimeline } from './process-timeline/ProcessTimeline';
import { QuoteForm } from './quote-form/QuoteForm';
import { ProductCarousel, ProductGrid } from './product-grid/ProductGrid';
import { Heading, RichText } from './rich-text/RichText';
import { Stats } from './stats/Stats';
import { Steps } from './steps/Steps';
import { Testimonials } from './testimonials/Testimonials';
import type { BlockComponent } from './types';

/**
 * type → server render component. Props reaching a component have already been
 * validated against the block's Zod schema (see BlockRenderer), so the loose
 * typing of this heterogeneous map is safe.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- heterogeneous registry; props are validated with Zod before render
export const BLOCK_COMPONENTS: Record<string, BlockComponent<any>> = {
  hero: Hero,
  heading: Heading,
  'rich-text': RichText,
  'image-text': ImageText,
  'feature-grid': FeatureGrid,
  stats: Stats,
  steps: Steps,
  'process-timeline': ProcessTimeline,
  'product-grid': ProductGrid,
  'product-carousel': ProductCarousel,
  'category-grid': CategoryGrid,
  'pricing-table': PricingTable,
  'logo-marquee': LogoMarquee,
  testimonials: Testimonials,
  faq: Faq,
  'cta-banner': CtaBanner,
  'contact-form': ContactForm,
  'quote-form': QuoteForm,
  ...EXTRA_BLOCK_COMPONENTS,
};
