'use server';

import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { userAction } from '@/lib/actions';
import { getSessionUser } from '@/lib/auth/session';
import { isSupabaseConfigured } from '@/lib/env';
import { LIMITS, rateLimit } from '@/lib/security/rate-limit';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, type ActionResult } from '@/lib/utils';

export type ReviewState = {
  signedIn: boolean;
  /** has a delivered order containing this product (database function `has_purchased`) */
  canReview: boolean;
  /** status of the review this buyer already wrote, if any */
  existing: 'pending' | 'approved' | 'rejected' | null;
  name: string | null;
};

const idSchema = z.string().uuid();

/** Per-visitor review eligibility for the (static) product page. Asked only when "Write a review" is opened. */
export async function getReviewStateAction(productId: string): Promise<ActionResult<ReviewState>> {
  const guest: ReviewState = { signedIn: false, canReview: false, existing: null, name: null };
  if (!isSupabaseConfigured || !idSchema.safeParse(productId).success) return ok(guest);
  const user = await getSessionUser().catch(() => null);
  if (!user) return ok(guest);
  // As the signed-in user: RLS + has_purchased() decide, not this code.
  const supabase = await createClient();
  const [purchased, own] = await Promise.all([
    supabase.rpc('has_purchased', { p_product_id: productId }),
    supabase
      .from('product_reviews')
      .select('status')
      .eq('product_id', productId)
      .eq('user_id', user.id)
      .maybeSingle(),
  ]);
  return ok({
    signedIn: true,
    canReview: purchased.data === true,
    existing: own.data?.status ?? null,
    name: user.profile.full_name,
  });
}

const reviewSchema = z.object({
  productId: z.string().uuid(),
  rating: z.coerce.number().int().min(1).max(5),
  title: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => v || null),
  body: z.string().trim().min(10).max(4000),
  name: z
    .string()
    .trim()
    .max(80)
    .optional()
    .transform((v) => v || null),
});

/**
 * Submit a review. Inserted with the buyer's OWN Supabase client, so the RLS
 * policy "verified buyers insert pending" (has_purchased) is what authorises it.
 * It stays `pending` until a moderator approves it in the admin panel.
 */
export async function submitReviewAction(formData: FormData): Promise<ActionResult> {
  return userAction(async (user) => {
    const t = await getTranslations('catalog');
    const limited = await rateLimit('review', { ...LIMITS.review, identifier: user.id });
    if (!limited.ok) return fail(t('reviews.errors.rateLimited'));

    const parsed = reviewSchema.safeParse({
      productId: formData.get('productId'),
      rating: formData.get('rating'),
      title: formData.get('title') ?? undefined,
      body: formData.get('body'),
      name: formData.get('name') ?? undefined,
    });
    if (!parsed.success) {
      const fieldErrors: Record<string, string[]> = {};
      const issues = parsed.error.flatten().fieldErrors;
      if (issues.rating) fieldErrors.rating = [t('reviews.errors.rating')];
      if (issues.body) fieldErrors.body = [t('reviews.errors.body')];
      return fail(t('reviews.errors.invalid'), fieldErrors);
    }

    const supabase = await createClient();
    const { error } = await supabase.from('product_reviews').insert({
      product_id: parsed.data.productId,
      user_id: user.id,
      rating: parsed.data.rating,
      title: parsed.data.title,
      body: parsed.data.body,
      reviewer_name: parsed.data.name ?? user.profile.full_name,
      is_verified_buyer: true,
      status: 'pending',
    });
    if (error) {
      if (error.code === '23505') return fail(t('reviews.errors.duplicate'));
      // 42501 = RLS refused the insert → not a verified buyer of this product
      if (error.code === '42501') return fail(t('reviews.errors.notBuyer'));
      return fail(t('reviews.errors.generic'));
    }
    return ok(undefined, t('reviews.submitted'));
  });
}
