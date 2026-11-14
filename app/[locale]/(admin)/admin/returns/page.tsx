import Link from 'next/link';
import { FilterBar, PageHeader, Pagination, Panel, ToneBadge } from '@/components/admin/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { listParams, type SearchParams } from '@/lib/admin/list';
import {
  RETURN_STATUSES,
  RETURN_STATUS_LABELS,
  RETURN_STATUS_TONE,
  RETURN_TYPES,
  RETURN_TYPE_LABELS,
  fetchReturns,
  returnFilters,
} from '@/lib/admin/returns';
import { requirePermission } from '@/lib/auth/session';
import { formatDate, truncate } from '@/lib/utils';

export const metadata = { title: 'Returns' };

export default async function ReturnsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('orders');
  const sp = await searchParams;
  const list = listParams(sp);
  const filters = returnFilters(sp);
  const { rows, total } = await fetchReturns(filters, list);
  const hasFilters = Boolean(filters.q || filters.status || filters.type);

  return (
    <>
      <PageHeader
        title="Returns, exchanges & claims"
        description="Requests raised by customers from their order page. The customer is notified at every step."
      />
      <FilterBar q={filters.q} placeholder="Order number">
        <NativeSelect
          name="status"
          defaultValue={filters.status ?? ''}
          aria-label="Status"
          className="h-10 w-auto"
        >
          <option value="">All statuses</option>
          {RETURN_STATUSES.map((s) => (
            <option key={s} value={s}>
              {RETURN_STATUS_LABELS[s]}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="type" defaultValue={filters.type ?? ''} aria-label="Type" className="h-10 w-auto">
          <option value="">All types</option>
          {RETURN_TYPES.map((t) => (
            <option key={t} value={t}>
              {RETURN_TYPE_LABELS[t]}
            </option>
          ))}
        </NativeSelect>
        {hasFilters ? (
          <Button asChild variant="ghost" size="sm" className="h-10">
            <Link href="/admin/returns">Clear</Link>
          </Button>
        ) : null}
      </FilterBar>

      {rows.length === 0 ? (
        <EmptyState title={hasFilters ? 'No requests match' : 'No return requests'} />
      ) : (
        <Panel padded={false}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Requested</TableHead>
                <TableHead>Order</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((request) => (
                <TableRow key={request.id}>
                  <TableCell className="whitespace-nowrap">
                    <Link
                      href={`/admin/returns/${request.id}`}
                      className="font-semibold underline-offset-4 hover:underline"
                    >
                      {formatDate(request.created_at)}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Link
                      href={`/admin/orders/${request.orders.id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {request.orders.order_number}
                    </Link>
                  </TableCell>
                  <TableCell>{request.customer}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{RETURN_TYPE_LABELS[request.type]}</Badge>
                  </TableCell>
                  <TableCell className="max-w-[22rem] text-xs text-muted-foreground">
                    {truncate(request.reason, 110)}
                  </TableCell>
                  <TableCell>
                    <ToneBadge tone={RETURN_STATUS_TONE[request.status]}>
                      {RETURN_STATUS_LABELS[request.status]}
                    </ToneBadge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}
      <Pagination
        page={list.page}
        pageSize={list.pageSize}
        total={total}
        searchParams={sp}
        basePath="/admin/returns"
      />
    </>
  );
}
