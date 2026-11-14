import { BadgeCheck, Star } from 'lucide-react';
import Link from 'next/link';
import { SetupNotice } from '@/components/admin/catalog/SetupNotice';
import { PageHeader, Pagination } from '@/components/admin/ui';
import { ActionButton } from '@/components/forms/ActionForm';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/misc';
import { moderateReview } from '@/lib/admin/catalog/marketing-actions';
import { catalogDb, listReviews } from '@/lib/admin/catalog/queries';
import type { SearchParams } from '@/lib/admin/list';
import { requirePermission } from '@/lib/auth/session';
import { cn, formatDate } from '@/lib/utils';

export const metadata = { title: 'Reviews' };

const TABS = [
  ['pending', 'To moderate'],
  ['approved', 'Published'],
  ['rejected', 'Hidden'],
] as const;

function Stars({ rating }: { rating: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          aria-hidden="true"
          className={cn('size-4', n <= rating ? 'fill-amber-500 text-amber-500' : 'text-foreground/20')}
        />
      ))}
    </span>
  );
}

export default async function ReviewsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('marketing');
  const sp = await searchParams;
  const { rows, total, list, status, counts } = await listReviews(sp);

  return (
    <>
      <PageHeader
        title="Reviews"
        description="Reviews are written only by customers who bought the product. Nothing appears on the site until you approve it here; you cannot write or edit a review."
      />
      {catalogDb() ? null : <SetupNotice />}

      <nav
        aria-label="Review status"
        className="mb-5 inline-flex max-w-full gap-1 overflow-x-auto rounded-lg bg-foreground/[0.06] p-1"
      >
        {TABS.map(([key, label]) => (
          <Link
            key={key}
            href={key === 'pending' ? '/admin/reviews' : `/admin/reviews?status=${key}`}
            aria-current={status === key ? 'page' : undefined}
            className={cn(
              'inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-md px-4 py-2 text-sm font-semibold text-muted-foreground',
              status === key && 'bg-card text-foreground shadow-soft',
            )}
          >
            {label}
            <span className="text-xs font-normal tabular-nums">{counts[key]}</span>
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <EmptyState
          title={
            status === 'pending'
              ? 'No reviews waiting'
              : status === 'approved'
                ? 'No published reviews yet'
                : 'No hidden reviews'
          }
          description={
            status === 'pending'
              ? 'New reviews from verified buyers appear here for approval.'
              : status === 'approved'
                ? 'Approved reviews are shown on the product page and in its rating.'
                : 'Rejected or unpublished reviews are kept here and can be approved later.'
          }
        />
      ) : (
        <ul className="space-y-3">
          {rows.map((review) => (
            <li key={review.id} className="rounded-xl border border-border bg-card p-5 shadow-soft">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Stars rating={review.rating} />
                    {review.is_verified_buyer ? (
                      <Badge variant="success">
                        <BadgeCheck className="size-3.5" aria-hidden="true" />
                        Verified buyer
                      </Badge>
                    ) : (
                      <Badge variant="warning">Purchase not verified</Badge>
                    )}
                    <span className="text-xs text-muted-foreground">
                      {formatDate(review.created_at, 'en', 'datetime')}
                    </span>
                  </div>
                  <p className="mt-2 text-sm">
                    <span className="text-muted-foreground">Product: </span>
                    {review.product ? (
                      <Link
                        href={`/admin/products/${review.product.id}`}
                        className="font-medium hover:underline"
                      >
                        {review.product.name_en}
                      </Link>
                    ) : (
                      'Deleted product'
                    )}
                  </p>
                  {review.title ? <p className="mt-3 font-semibold">{review.title}</p> : null}
                  <p className="mt-1 max-w-3xl whitespace-pre-line text-sm leading-relaxed">{review.body}</p>
                  <p className="mt-3 text-xs text-muted-foreground">
                    By {review.reviewer_name || review.buyer?.name || 'Customer'}
                    {review.buyer?.email ? ` · ${review.buyer.email}` : ''}
                    {review.buyer?.phone ? ` · ${review.buyer.phone}` : ''}
                    {review.moderated_at
                      ? ` · moderated ${formatDate(review.moderated_at, 'en', 'medium')}`
                      : ''}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {status !== 'approved' ? (
                    <ActionButton
                      size="sm"
                      variant="default"
                      action={moderateReview.bind(null, review.id, 'approved')}
                    >
                      Approve
                    </ActionButton>
                  ) : null}
                  {status === 'pending' ? (
                    <ActionButton
                      size="sm"
                      variant="outline"
                      action={moderateReview.bind(null, review.id, 'rejected')}
                      confirm="Reject this review? It will not be shown on the site."
                    >
                      Reject
                    </ActionButton>
                  ) : null}
                  {status === 'approved' ? (
                    <ActionButton
                      size="sm"
                      variant="outline"
                      action={moderateReview.bind(null, review.id, 'rejected')}
                      confirm="Unpublish this review? It is removed from the product page and its rating."
                    >
                      Unpublish
                    </ActionButton>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pagination
        page={list.page}
        pageSize={list.pageSize}
        total={total}
        searchParams={sp}
        basePath="/admin/reviews"
      />
    </>
  );
}
