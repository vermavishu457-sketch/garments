import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CouponForm } from '@/components/admin/catalog/CouponForm';
import { PageHeader, Panel, StatCard } from '@/components/admin/ui';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getCouponForEdit } from '@/lib/admin/catalog/queries';
import { requirePermission } from '@/lib/auth/session';
import { formatDate, formatINR } from '@/lib/utils';

export const metadata = { title: 'Edit coupon' };

export default async function EditCouponPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission('marketing');
  const { id } = await params;
  const found = await getCouponForEdit(id);
  if (!found) notFound();
  const { coupon, redemptions } = found;
  const discountGiven = redemptions.reduce((sum, r) => sum + r.amount, 0);

  return (
    <>
      <PageHeader title={coupon.code} back={{ href: '/admin/coupons', label: 'Coupons' }} />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatCard
          label="Times used"
          value={coupon.used_count}
          hint={coupon.usage_limit === null ? 'No overall limit' : `of ${coupon.usage_limit} allowed`}
          tone={
            coupon.usage_limit !== null && coupon.used_count >= coupon.usage_limit ? 'warning' : 'neutral'
          }
        />
        <StatCard
          label="Discount given"
          value={formatINR(discountGiven)}
          hint={redemptions.length >= 100 ? 'Latest 100 redemptions' : 'All redemptions'}
        />
        <StatCard label="Created" value={formatDate(coupon.created_at, 'en', 'medium')} />
      </div>

      {/* keyed by updated_at so the form shows the stored values after a save */}
      <CouponForm key={coupon.updated_at} coupon={coupon} />

      <Panel
        title="Redemptions"
        description="Orders that used this code (latest 100)."
        className="mt-6"
        padded={false}
      >
        {redemptions.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">This coupon has not been used yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Channel</TableHead>
                <TableHead>Customer contact</TableHead>
                <TableHead className="text-right">Order total</TableHead>
                <TableHead className="text-right">Discount</TableHead>
                <TableHead>Date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {redemptions.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    {row.order ? (
                      <Link href={`/admin/orders/${row.order.id}`} className="font-medium hover:underline">
                        {row.order.order_number}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell>{row.order ? (row.order.channel === 'b2b' ? 'B2B' : 'Retail') : '—'}</TableCell>
                  <TableCell className="text-muted-foreground">{row.contact ?? '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.order ? formatINR(row.order.total) : '—'}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatINR(row.amount)}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                    {formatDate(row.created_at, 'en', 'datetime')}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
    </>
  );
}
