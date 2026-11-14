import { getTranslations } from 'next-intl/server';
import { SiteImage } from '@/components/blocks/shared/SiteImage';
import { Badge } from '@/components/ui/badge';
import type { ProductCardView } from '@/lib/data/catalog';
import { Link } from '@/lib/i18n/navigation';
import { cn, formatINR } from '@/lib/utils';

/**
 * Product card used by the catalog grid, product blocks and "related products".
 * Server component, no JS. Desktop hover (image swap + lift) is pure CSS and the
 * second image is `display:none` below lg, so phones never download it.
 */
export async function ProductCard({
  product,
  sizes = '(min-width: 1280px) 22vw, (min-width: 768px) 30vw, 46vw',
  priority = false,
  className,
  headingLevel: Heading = 'h3',
}: {
  product: ProductCardView;
  sizes?: string;
  priority?: boolean;
  className?: string;
  /** 'h2' when the cards sit directly under the page's h1 (catalog grid) */
  headingLevel?: 'h2' | 'h3';
}) {
  const t = await getTranslations('catalog');
  const discount =
    product.minPrice && product.minMrp && product.minMrp > product.minPrice
      ? Math.round(((product.minMrp - product.minPrice) / product.minMrp) * 100)
      : 0;

  return (
    <article className={cn('group relative flex flex-col', className)}>
      <Link
        href={product.href}
        className="relative block aspect-[4/5] overflow-hidden rounded-lg bg-paper-200"
        data-cursor={t('card.view')}

        tabIndex={-1}
        aria-hidden="true"
      >
        <SiteImage
          image={product.image}
          sizes={sizes}
          priority={priority}
          className="transition-transform duration-700 ease-out-expo lg:group-hover:scale-[1.04]"
        />
        {product.hoverImage ? (
          <div className="absolute inset-0 hidden opacity-0 transition-opacity duration-500 lg:block lg:group-hover:opacity-100">
            <SiteImage image={{ ...product.hoverImage, alt: '' }} sizes={sizes} />
          </div>
        ) : null}
        <div className="absolute left-2.5 top-2.5 flex flex-col items-start gap-1.5">
          {product.isDemo ? <Badge variant="warning">{t('card.demo')}</Badge> : null}
          {product.madeToOrder ? <Badge variant="default">{t('card.madeToOrder')}</Badge> : null}
          {discount >= 5 && product.retailEnabled ? <Badge variant="brand">−{discount}%</Badge> : null}
        </div>
      </Link>

      <div className="mt-3.5 flex flex-1 flex-col gap-1">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {product.categoryName}
        </p>
        <Heading className="font-sans text-[0.9375rem] font-semibold leading-snug tracking-normal">
          <Link href={product.href} className="hover:text-brand-strong">
            {product.name}
          </Link>
        </Heading>
        <p className="text-xs text-muted-foreground">
          {[product.fabric?.split(',')[0], product.gsm ? `${product.gsm} GSM` : null]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <div className="mt-auto flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 pt-2">
          {product.retailEnabled && product.minPrice !== null ? (
            <p className="text-base font-semibold tabular-nums">
              {formatINR(product.minPrice)}
              {product.minMrp && product.minMrp > product.minPrice ? (
                <span className="ml-1.5 text-xs font-normal text-muted-foreground line-through">
                  {formatINR(product.minMrp)}
                </span>
              ) : null}
            </p>
          ) : (
            <p className="text-sm font-semibold">{t('card.bulkOnly')}</p>
          )}
          {product.b2bEnabled ? (
            <p className="text-xs font-medium text-muted-foreground">
              {t('card.moq', { count: product.moq })}
            </p>
          ) : null}
        </div>
      </div>
    </article>
  );
}
