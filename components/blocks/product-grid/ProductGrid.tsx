import { ProductCard } from '@/components/catalog/ProductCard';
import { HorizontalScroll } from '@/components/motion';
import {
  getFeaturedProducts,
  getProductsByIds,
  listProducts,
  type ProductCardView,
} from '@/lib/data/catalog';
import type { Locale } from '@/lib/i18n/routing';
import { BlockMotion, SectionHeading, TextLink } from '../shared/parts';
import type { BlockProps } from '../types';
import type { ProductGridProps } from './schema';

async function loadProducts(props: ProductGridProps, locale: Locale): Promise<ProductCardView[]> {
  switch (props.source) {
    case 'manual':
      return (await getProductsByIds(props.productIds, locale)).slice(0, props.limit);
    case 'category':
      return (
        await listProducts({ category: props.categorySlug || undefined, pageSize: props.limit }, locale)
      ).items;
    case 'newest':
      return (await listProducts({ sort: 'newest', pageSize: props.limit }, locale)).items;
    default:
      return getFeaturedProducts(locale, props.limit);
  }
}

export async function ProductGrid({ block, props, ctx }: BlockProps<ProductGridProps>) {
  const products = await loadProducts(props, ctx.locale);
  if (products.length === 0) return null;
  return (
    <div className="container">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-6 lg:mb-14">
        <SectionHeading
          eyebrow={props.eyebrow}
          title={props.title}
          intro={props.intro}
          animate={!ctx.isFirst}
        />
        <TextLink link={props.cta} />
      </div>
      <BlockMotion
        block={block}
        disabled={ctx.isFirst}
        className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 xl:grid-cols-4"
      >
        {products.map((product, i) => (
          <ProductCard key={product.id} product={product} priority={ctx.isFirst && i < 2} />
        ))}
      </BlockMotion>
    </div>
  );
}

/**
 * PRODUCT CAROUSEL — default markup is a CSS scroll-snap rail (swipe on phones,
 * zero JS). With `pinned-scroll` the desktop engine pins the section and moves the
 * same track horizontally as you scroll.
 */
export async function ProductCarousel({ block, props, ctx }: BlockProps<ProductGridProps>) {
  const products = await loadProducts(props, ctx.locale);
  if (products.length === 0) return null;
  return (
    <div>
      <div className="container mb-8 flex flex-wrap items-end justify-between gap-6 lg:mb-12">
        <SectionHeading
          eyebrow={props.eyebrow}
          title={props.title}
          intro={props.intro}
          animate={!ctx.isFirst}
        />
        <TextLink link={props.cta} />
      </div>
      <HorizontalScroll disabled={ctx.isFirst || block.animation !== 'pinned-scroll'} label={props.title}>
        {products.map((product) => (
          <div key={product.id} role="listitem" className="w-[70vw] sm:w-[40vw] lg:w-[24rem]">
            <ProductCard product={product} sizes="(min-width: 1024px) 24rem, (min-width: 640px) 40vw, 70vw" />
          </div>
        ))}
      </HorizontalScroll>
    </div>
  );
}
