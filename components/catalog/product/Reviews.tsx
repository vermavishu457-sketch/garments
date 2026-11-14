import { BadgeCheck, Star } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import type { Locale } from '@/lib/i18n/routing';
import type { ProductReviews } from '@/lib/reviews/data';
import { cn, formatDate } from '@/lib/utils';
import { ReviewForm } from './ReviewForm';

export function Stars({ rating, className }: { rating: number; className?: string }) {
  return (
    <span className={cn('inline-flex gap-0.5', className)} aria-hidden="true">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={cn('size-4', n <= Math.round(rating) ? 'fill-brand text-brand' : 'text-ink-300')}
        />
      ))}
    </span>
  );
}

/**
 * Reviews: only approved reviews from verified buyers are listed (server-rendered),
 * and nothing is shown as a rating when there are none — we never invent reviews.
 */
export async function Reviews({
  reviews,
  productId,
  productHref,
  locale,
}: {
  reviews: ProductReviews;
  productId: string;
  productHref: string;
  locale: Locale;
}) {
  const t = await getTranslations('catalog.reviews');
  return (
    <section
      id="reviews"
      aria-labelledby="reviews-heading"
      className="container mt-section-sm scroll-mt-[calc(var(--header-h)+1rem)] border-t border-border pt-section-sm"
    >
      <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
        <div>
          <h2 id="reviews-heading" className="text-display-md">
            {t('title')}
          </h2>
          {reviews.count > 0 ? (
            <div className="mt-5">
              <p className="flex items-center gap-3">
                <span className="font-display text-5xl font-medium tabular-nums">
                  {reviews.average.toFixed(1)}
                </span>
                <span>
                  <Stars rating={reviews.average} />
                  <span className="mt-1 block text-sm text-muted-foreground">
                    {t('basedOn', { count: reviews.count })}
                  </span>
                </span>
              </p>
              <ul className="mt-5 max-w-xs space-y-1.5 text-xs text-muted-foreground">
                {reviews.distribution.map((n, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <span className="w-3 tabular-nums">{5 - i}</span>
                    <span
                      className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary"
                      aria-hidden="true"
                    >
                      <span
                        className="block h-full rounded-full bg-brand"
                        style={{ width: `${(n / reviews.count) * 100}%` }}
                      />
                    </span>
                    <span className="w-6 text-right tabular-nums">{n}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="mt-4 text-muted-foreground">{t('empty')}</p>
          )}
          <div className="mt-8 max-w-md">
            <ReviewForm productId={productId} productHref={productHref} />
          </div>
        </div>

        {reviews.count > 0 ? (
          <ul className="border-t border-border">
            {reviews.items.slice(0, 30).map((review) => (
              <li key={review.id} className="border-b border-border py-6">
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Stars rating={review.rating} />
                  <span className="sr-only">{t('stars', { count: review.rating })}</span>
                  {review.title ? <span className="font-semibold">{review.title}</span> : null}
                </p>
                <p className="mt-2.5 max-w-2xl whitespace-pre-line leading-relaxed text-ink-700">
                  {review.body}
                </p>
                <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{review.author || t('anonymous')}</span>
                  <span className="inline-flex items-center gap-1 text-success">
                    <BadgeCheck className="size-3.5" aria-hidden="true" />
                    {t('verified')}
                  </span>
                  <time dateTime={review.date}>{formatDate(review.date, locale, 'medium')}</time>
                </p>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
