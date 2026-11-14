import { Download } from 'lucide-react';
import Link from 'next/link';
import { FilterBar, OrderStatusBadge, PageHeader, Pagination, Panel, ToneBadge } from '@/components/admin/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { listParams, withParams, type SearchParams } from '@/lib/admin/list';
import {
  PAYMENT_STATES,
  PAYMENT_STATE_LABELS,
  customerOf,
  fetchOrders,
  orderFilters,
  parseAddress,
  paymentStateOf,
  profileMap,
  type PaymentState,
} from '@/lib/admin/orders';
import { requirePermission } from '@/lib/auth/session';
import { STATE_NAMES } from '@/lib/india/states';
import { ORDER_STATUSES, ORDER_STATUS_LABELS, type StatusTone } from '@/lib/orders/state-machine';
import { formatDate, formatINR } from '@/lib/utils';

export const metadata = { title: 'Orders' };

const PAYMENT_TONE: Record<PaymentState, StatusTone> = {
  unpaid: 'warning',
  partial: 'info',
  paid: 'success',
  cod: 'neutral',
};

export default async function OrdersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('orders');
  const sp = await searchParams;
  const list = listParams(sp);
  const filters = orderFilters(sp);
  const { rows, total } = await fetchOrders(filters, list);
  const people = await profileMap(rows.map((o) => o.user_id));
  const hasFilters = Object.values(filters).some(Boolean);

  return (
    <>
      <PageHeader
        title="Orders"
        description="Retail (D2C) and bulk (B2B) orders. Filters stay in the URL, so a filtered view can be shared or exported."
        actions={
          <Button asChild variant="outline" size="sm">
            {/* plain <a>: this is a file download, not a page */}
            <a href={`/admin/orders/export${withParams(sp, { page: undefined, size: undefined })}`}>
              <Download aria-hidden="true" />
              Export CSV
            </a>
          </Button>
        }
      />

      <FilterBar q={filters.q} placeholder="Order number, name, phone or invoice number">
        <NativeSelect
          name="channel"
          defaultValue={filters.channel ?? ''}
          aria-label="Channel"
          className="h-10 w-auto"
        >
          <option value="">All channels</option>
          <option value="d2c">Retail (D2C)</option>
          <option value="b2b">Bulk (B2B)</option>
        </NativeSelect>
        <NativeSelect
          name="status"
          defaultValue={filters.status ?? ''}
          aria-label="Status"
          className="h-10 w-auto"
        >
          <option value="">All statuses</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {ORDER_STATUS_LABELS[s].en}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          name="payment"
          defaultValue={filters.payment ?? ''}
          aria-label="Payment"
          className="h-10 w-auto"
        >
          <option value="">Any payment state</option>
          {PAYMENT_STATES.map((p) => (
            <option key={p} value={p}>
              {PAYMENT_STATE_LABELS[p]}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          name="state"
          defaultValue={filters.state ?? ''}
          aria-label="State"
          className="h-10 w-auto max-w-[11rem]"
        >
          <option value="">All states</option>
          {STATE_NAMES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </NativeSelect>
        <Input
          type="date"
          name="from"
          defaultValue={filters.from}
          aria-label="Placed from"
          className="h-10 w-auto"
        />
        <Input
          type="date"
          name="to"
          defaultValue={filters.to}
          aria-label="Placed until"
          className="h-10 w-auto"
        />
        {hasFilters ? (
          <Button asChild variant="ghost" size="sm" className="h-10">
            <Link href="/admin/orders">Clear</Link>
          </Button>
        ) : null}
      </FilterBar>

      {rows.length === 0 ? (
        <EmptyState
          title={hasFilters ? 'No orders match these filters' : 'No orders yet'}
          description={
            hasFilters
              ? 'Try a wider date range or clear the filters.'
              : 'New orders appear here as soon as they are placed.'
          }
        />
      ) : (
        <Panel padded={false}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Channel</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Payment</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Ship to</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((order) => {
                const customer = customerOf(order, people);
                const address = parseAddress(order.shipping_address);
                const payment = paymentStateOf(order);
                return (
                  <TableRow key={order.id}>
                    <TableCell>
                      <Link
                        href={`/admin/orders/${order.id}`}
                        className="font-semibold underline-offset-4 hover:underline"
                      >
                        {order.order_number}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {formatDate(order.created_at, 'en', 'datetime')}
                      </p>
                    </TableCell>
                    <TableCell>
                      <p className="font-medium">{customer.business ?? customer.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {[customer.business ? customer.name : null, customer.phone]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </p>
                    </TableCell>
                    <TableCell>
                      <Badge variant={order.channel === 'b2b' ? 'default' : 'outline'}>
                        {order.channel === 'b2b' ? 'B2B' : 'D2C'}
                      </Badge>
                      {order.is_demo ? (
                        <Badge variant="warning" className="ml-1">
                          Demo
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <OrderStatusBadge status={order.status} />
                    </TableCell>
                    <TableCell>
                      <ToneBadge tone={PAYMENT_TONE[payment]}>{PAYMENT_STATE_LABELS[payment]}</ToneBadge>
                      {payment === 'partial' ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Due {formatINR(Number(order.balance_due))}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {formatINR(Number(order.total))}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {[address?.city, address?.state ?? order.place_of_supply].filter(Boolean).join(', ') ||
                        '—'}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Panel>
      )}
      <Pagination
        page={list.page}
        pageSize={list.pageSize}
        total={total}
        searchParams={sp}
        basePath="/admin/orders"
      />
    </>
  );
}
