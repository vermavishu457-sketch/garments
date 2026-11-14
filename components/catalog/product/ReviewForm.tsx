'use client';

import { Star } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { ActionForm, FieldError, SubmitButton } from '@/components/forms/ActionForm';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/misc';
import { Link } from '@/lib/i18n/navigation';
import { getReviewStateAction, submitReviewAction, type ReviewState } from '@/lib/reviews/actions';
import { cn } from '@/lib/utils';

const field =
  'w-full rounded-md border border-input bg-card px-3.5 text-base placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 md:text-sm';

/**
 * "Write a review" island. Eligibility (signed in + has a delivered order with
 * this product) is asked from the server only when the button is pressed, and
 * the insert itself is authorised by RLS — this component decides nothing.
 */
export function ReviewForm({ productId, productHref }: { productId: string; productHref: string }) {
  const t = useTranslations('catalog.reviews');
  const [state, setState] = useState<ReviewState | null>(null);
  const [rating, setRating] = useState(0);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  function open() {
    startTransition(async () => {
      const result = await getReviewStateAction(productId).catch(() => null);
      setState(result?.ok ? result.data : { signedIn: false, canReview: false, existing: null, name: null });
    });
  }

  if (done) return <Alert tone="success" role="status" title={t('submitted')} />;

  if (!state) {
    return (
      <div>
        <Button type="button" variant="outline" loading={pending} onClick={open}>
          {t('write')}
        </Button>
        <p className="mt-2 text-xs text-muted-foreground">{t('verifiedOnly')}</p>
      </div>
    );
  }

  if (!state.signedIn) {
    return (
      <Alert tone="neutral" role="status">
        {t('signInFirst')}{' '}
        <Link
          href={`/login?next=${encodeURIComponent(`${productHref}#reviews`)}`}
          className="font-semibold text-brand-strong underline underline-offset-4"
        >
          {t('signIn')}
        </Link>
      </Alert>
    );
  }
  if (state.existing) {
    return <Alert tone="info" role="status" title={t(`existing_${state.existing}`)} />;
  }
  if (!state.canReview) {
    return <Alert tone="neutral" role="status" title={t('notBuyer')} />;
  }

  return (
    <ActionForm
      action={submitReviewAction}
      refresh={false}
      onSuccess={() => setDone(true)}
      className="space-y-4"
    >
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="rating" value={rating || ''} />
      <div>
        <p id="review-rating-label" className="mb-1.5 text-sm font-medium">
          {t('rating')}
        </p>
        <div role="radiogroup" aria-labelledby="review-rating-label" className="flex gap-1">
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={rating === value}
              aria-label={t('stars', { count: value })}
              onClick={() => setRating(value)}
              className="grid size-11 place-items-center rounded-md transition-colors hover:bg-foreground/5"
            >
              <Star
                className={cn('size-6', value <= rating ? 'fill-brand text-brand' : 'text-ink-300')}
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
        <FieldError name="rating" />
      </div>
      <div>
        <label htmlFor="review-title" className="mb-1.5 block text-sm font-medium">
          {t('titleLabel')}
        </label>
        <input id="review-title" name="title" maxLength={120} className={cn(field, 'h-11')} />
      </div>
      <div>
        <label htmlFor="review-body" className="mb-1.5 block text-sm font-medium">
          {t('bodyLabel')}
        </label>
        <textarea
          id="review-body"
          name="body"
          required
          minLength={10}
          maxLength={4000}
          rows={4}
          placeholder={t('bodyPlaceholder')}
          className={cn(field, 'py-2.5')}
        />
        <FieldError name="body" />
      </div>
      <div>
        <label htmlFor="review-name" className="mb-1.5 block text-sm font-medium">
          {t('nameLabel')}
        </label>
        <input
          id="review-name"
          name="name"
          maxLength={80}
          defaultValue={state.name ?? ''}
          autoComplete="name"
          className={cn(field, 'h-11')}
        />
      </div>
      <p className="text-xs text-muted-foreground">{t('moderation')}</p>
      <SubmitButton variant="brand">{t('submit')}</SubmitButton>
    </ActionForm>
  );
}
