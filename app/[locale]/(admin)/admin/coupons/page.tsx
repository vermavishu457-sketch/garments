import { Plus, Trash } from 'lucide-react';
import Link from 'next/link';
import { SetupNotice } from '@/components/admin/catalog/SetupNotice';
import { FilterBar, PageHeader, Pagination } from '@/components/admin/ui';
import { ActionButton } from '@/components/forms/ActionForm';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { deleteCoupon, setCouponActive } from '@/lib/admin/catalog/marketing-actions';
import { catalogDb, listCoupons } from '@/lib/admin/catalog/queries';
import { param, type SearchParams } from '@/lib/admin/list';
import { requirePermission } from '@/lib/auth/session';
import { formatDate, formatINR } from '@/lib/utils';
import type { Tables } from '@/types/database';

export const metadata = { title: 'Coupons' };

type Coupon = Tables<'coupons'>;

function couponState(coupon: Coupon, now: number): { label: string; variant: BadgeProps['variant'] } {
  if (!coupon.is_active) return { label: 'Inactive', variant: 'neutral' };
  if (coupon.ends_at && new Date(coupon.ends_at).getTime() < now)
    return { label: 'Expired', variant: 'danger' };
  if (coupon.usage_limit !== null && coupon.used_count >= coupon.usage_limit)
    return { label: 'Used up', variant: 'warning' };
  if (coupon.starts_at && new Date(coupon.starts_at).getTime() > now)
    return { label: 'Scheduled', variant: 'info' };
  return { label: 'Live', variant: 'success' };
}

function discountLabel(coupon: Coupon): string {
  if (coupon.type === 'free_shipping') return 'Free shipping';
  if (coupon.type === 'flat') return `${formatINR(Number(coupon.value))} off`;
  const cap = coupon.max_discount === null ? '' : ` (max ${formatINR(Number(coupon.max_discount))})`;
  return `${Number(coupon.value)}% off${cap}`;
}

export default async function CouponsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('marketing');
  const sp = await searchParams;
  const { rows, total, list, now } = await listCoupons(sp);
  const state = param(sp, 'state');
  const hasFilters = Boolean(list.q || state);
  const add = (
    <Button asChild variant="brand" size="sm">
      <Link href="/admin/coupons/new">
        <Plus aria-hidden="true" />
        Add coupon
      </Link>
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Coupons"
        description="Discount codes for checkout. Limits and dates are enforced on the server when an order is placed."
        actions={add}
      />
      {catalogDb() ? null : <SetupNotice />}

      <FilterBar q={list.q} placeholder="Code or note">
        <NativeSelect name="state" defaultValue={state ?? ''} aria-label="State" className="h-10 w-auto">
          <option value="">All coupons</option>
          <option value="live">Live now</option>
          <option value="expired">Expired</option>
          <option value="inactive">Inactive</option>
        </NativeSelect>
        {hasFilters ? (
          <Button asChild variant="ghost" size="sm" className="h-10">
            <Link href="/admin/coupons">Reset</Link>
          </Button>
        ) : null}
      </FilterBar>

      {rows.length === 0 ? (
        <EmptyState
          title={hasFilters ? 'No coupons match these filters' : 'No coupons yet'}
          description={
            hasFilters
              ? 'Change or reset the filters.'
              : 'Create a code for a campaign, a first order or free shipping.'
          }
          action={hasFilters ? undefined : add}
        />
      ) : (
        <div className="rounded-xl border border-border bg-card shadow-soft">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Discount</TableHead>
                <TableHead className="text-right">Min order</TableHead>
                <TableHead className="text-right">Used</TableHead>
                <TableHead>Channel</TableHead>
                <TableHead>Valid</TableHead>
                <TableHead>State</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((coupon) => {
                const badge = couponState(coupon, now);
                return (
                  <TableRow key={coupon.id}>
                    <TableCell>
                      <Link
                        href={`/admin/coupons/${coupon.id}`}
                        className="font-mono font-semibold hover:underline"
                      >
                        {coupon.code}
                      </Link>
                      {coupon.description ? (
                        <p className="max-w-[18rem] truncate text-xs text-muted-foreground">
                          {coupon.description}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {discountLabel(coupon)}
                      {coupon.first_order_only ? (
                        <p className="text-xs text-muted-foreground">First order only</p>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {Number(coupon.min_order_value) > 0 ? formatINR(Number(coupon.min_order_value)) : '—'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {coupon.used_count}
                      <span className="text-muted-foreground"> / {coupon.usage_limit ?? '∞'}</span>
                    </TableCell>
                    <TableCell>
                      {coupon.channel === 'd2c' ? 'Retail' : coupon.channel === 'b2b' ? 'B2B' : 'Both'}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {coupon.starts_at ? formatDate(coupon.starts_at, 'en', 'medium') : 'Now'} →{' '}
                      {coupon.ends_at ? formatDate(coupon.ends_at, 'en', 'medium') : 'no end'}
                    </TableCell>
                    <TableCell>
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <ActionButton
                          variant="ghost"
                          size="sm"
                          action={setCouponActive.bind(null, coupon.id, !coupon.is_active)}
                          confirm={
                            coupon.is_active ? `Stop ${coupon.code} from working at checkout?` : undefined
                          }
                        >
                          {coupon.is_active ? 'Deactivate' : 'Activate'}
                        </ActionButton>
                        <ActionButton
                          variant="ghost"
                          size="icon-sm"
                          action={deleteCoupon.bind(null, coupon.id)}
                          confirm={`Delete the coupon ${coupon.code}? This cannot be undone.`}
                          aria-label={`Delete ${coupon.code}`}
                        >
                          <Trash aria-hidden="true" />
                        </ActionButton>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      <Pagination
        page={list.page}
        pageSize={list.pageSize}
        total={total}
        searchParams={sp}
        basePath="/admin/coupons"
      />
    </>
  );
}
