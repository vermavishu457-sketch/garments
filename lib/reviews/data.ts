import 'server-only';

import { unstable_cache } from 'next/cache';
import { CACHE_TAGS } from '@/lib/cache';
import type { ReviewSummary } from '@/lib/seo/jsonld';
import { createPublicClient } from '@/lib/supabase/public';
import { round2 } from '@/lib/utils';

export type ReviewView = {
  id: string;
  rating: number;
  title: string | null;
  body: string;
  /** display name the buyer chose, or null → the UI shows "Verified buyer" */
  author: string | null;
  date: string;
};

export type ProductReviews = {
  count: number;
  average: number;
  /** how many reviews gave 5, 4, 3, 2, 1 stars */
  distribution: [number, number, number, number, number];
  items: ReviewView[];
};

const EMPTY: ProductReviews = { count: 0, average: 0, distribution: [0, 0, 0, 0, 0], items: [] };

/**
 * Approved reviews of a product. Read with the anon client (RLS: only
 * `status = 'approved'` rows are public), cached and revalidated with the
 * `reviews` tag when a moderator approves / rejects. Demo mode has no reviews:
 * we never show invented ones.
 */
export const getProductReviews = unstable_cache(
  async (productId: string): Promise<ProductReviews> => {
    const supabase = createPublicClient();
    if (!supabase) return EMPTY;
    const { data, error } = await supabase
      .from('product_reviews')
      .select('id, rating, title, body, reviewer_name, created_at')
      .eq('product_id', productId)
      .eq('status', 'approved')
      .eq('is_verified_buyer', true)
      .order('created_at', { ascending: false })
      .limit(200);
    if (error || !data || data.length === 0) return EMPTY;
    const distribution: ProductReviews['distribution'] = [0, 0, 0, 0, 0];
    for (const row of data) distribution[5 - row.rating] = (distribution[5 - row.rating] ?? 0) + 1;
    return {
      count: data.length,
      average: round2(data.reduce((sum, row) => sum + row.rating, 0) / data.length),
      distribution,
      items: data.map((row) => ({
        id: row.id,
        rating: row.rating,
        title: row.title,
        body: row.body,
        author: row.reviewer_name,
        date: row.created_at,
      })),
    };
  },
  ['product-reviews'],
  { tags: [CACHE_TAGS.reviews], revalidate: 3600 },
);

/** Shape expected by `productJsonLd`; null when there is nothing real to mark up. */
export function toReviewSummary(reviews: ProductReviews, fallbackAuthor: string): ReviewSummary | null {
  if (reviews.count === 0) return null;
  return {
    average: reviews.average,
    count: reviews.count,
    reviews: reviews.items.map((r) => ({
      author: r.author || fallbackAuthor,
      rating: r.rating,
      body: r.body,
      date: r.date,
    })),
  };
}
