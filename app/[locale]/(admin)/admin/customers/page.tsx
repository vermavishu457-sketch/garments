import { Download, Users } from 'lucide-react';
import Link from 'next/link';
import { FilterBar, PageHeader, Pagination, Panel } from '@/components/admin/ui';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { Alert, EmptyState } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { B2B_STATUS_LABELS, listCustomers, type B2bStatus } from '@/lib/admin/customers';
import { withParams, type SearchParams } from '@/lib/admin/list';
import { requirePermission } from '@/lib/auth/session';
import { isSupabaseConfigured } from '@/lib/env';
import { STATE_NAMES } from '@/lib/india/states';
import { isAdminClientConfigured } from '@/lib/supabase/admin';
import { cn, formatDate, formatINR } from '@/lib/utils';

export const metadata = { title: 'Customers' };

const BASE = '/admin/customers';

const B2B_BADGE: Record<B2bStatus, BadgeProps['variant']> = {
  none: 'neutral',
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
};

/** Segments are saved filter combinations: one click instead of three selects. */
const SEGMENTS: Array<{ label: string; query: Record<string, string> }> = [
  { label: 'Everyone', query: {} },
  { label: 'B2B approved', query: { b2b: 'approved' } },
  { label: 'B2B pending', query: { b2b: 'pending' } },
  { label: 'Retail', query: { role: 'customer', b2b: 'none' } },
  { label: 'Have ordered', query: { orders: 'yes' } },
  { label: 'Never ordered', query: { orders: 'no' } },
];

export default async function CustomersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('customers');
  const sp = await searchParams;

  if (!isSupabaseConfigured || !isAdminClientConfigured()) {
    return (
      <>
        <PageHeader title="Customers" />
        <Alert tone="warning" title="Supabase is not connected">
          Add the Supabase keys (including the service role key) to see customers and B2B accounts.
        </Alert>
      </>
    );
  }

  const { rows, total, params, filters, stats, approximate } = await listCustomers(sp);
  const active = { role: filters.role, b2b: filters.b2b, orders: filters.orders, state: filters.state };
  const isSegment = (query: Record<string, string>) =>
    (Object.keys(active) as Array<keyof typeof active>).every(
      (key) => (active[key] ?? '') === (query[key] ?? ''),
    );
  const hasFilters = Boolean(filters.q) || Object.values(active).some(Boolean);

  return (
    <>
      <PageHeader
        title="Customers"
        description="Retail customers and business (B2B) accounts. Staff accounts are managed in Team & roles."
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href={`${BASE}/b2b`}>B2B approvals</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <a href={`/api/admin/export/customers${withParams(sp, { page: undefined, size: undefined })}`}>
                <Download aria-hidden="true" />
                Export CSV
              </a>
            </Button>
          </>
        }
      />

      <nav aria-label="Segments" className="mb-4 flex flex-wrap gap-1.5">
        {SEGMENTS.map((segment) => {
          const current = isSegment(segment.query);
          const query = new URLSearchParams(segment.query).toString();
          return (
            <Link
              key={segment.label}
              href={query ? `${BASE}?${query}` : BASE}
              aria-current={current ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-9 items-center rounded-full border px-3.5 text-sm font-semibold transition-colors',
                current
                  ? 'border-ink bg-ink text-paper'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground',
              )}
            >
              {segment.label}
            </Link>
          );
        })}
      </nav>

      <FilterBar q={filters.q} placeholder="Search name, e-mail, phone, business or GSTIN…">
        <NativeSelect
          name="role"
          defaultValue={filters.role ?? ''}
          aria-label="Account type"
          className="h-10 w-auto"
        >
          <option value="">All accounts</option>
          <option value="customer">Retail customers</option>
          <option value="b2b">B2B accounts</option>
        </NativeSelect>
        <NativeSelect
          name="b2b"
          defaultValue={filters.b2b ?? ''}
          aria-label="B2B status"
          className="h-10 w-auto"
        >
          <option value="">Any B2B status</option>
          {(Object.keys(B2B_STATUS_LABELS) as B2bStatus[]).map((status) => (
            <option key={status} value={status}>
              {status === 'none' ? 'Not applied' : B2B_STATUS_LABELS[status]}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          name="orders"
          defaultValue={filters.orders ?? ''}
          aria-label="Orders"
          className="h-10 w-auto"
        >
          <option value="">With or without orders</option>
          <option value="yes">Have ordered</option>
          <option value="no">Never ordered</option>
        </NativeSelect>
        <NativeSelect
          name="state"
          defaultValue={filters.state ?? ''}
          aria-label="State"
          className="h-10 w-auto max-w-[12rem]"
        >
          <option value="">All states</option>
          {STATE_NAMES.map((state) => (
            <option key={state} value={state}>
              {state}
            </option>
          ))}
        </NativeSelect>
      </FilterBar>

      {approximate ? (
        <Alert tone="info" className="mb-4">
          The orders filter looks at your 300 most recent buyers, so very old buyers may be missing from this
          view.
        </Alert>
      ) : null}

      {rows.length === 0 ? (
        <EmptyState
          icon={<Users aria-hidden="true" />}
          title={hasFilters ? 'No customers match' : 'No customers yet'}
          description={
            hasFilters
              ? 'Try a different search or clear the filters.'
              : 'Accounts appear here when someone signs up or applies for a business account.'
          }
          action={
            hasFilters ? (
              <Button asChild variant="outline" size="sm">
                <Link href={BASE}>Clear filters</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Panel padded={false}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Customer</TableHead>
                <TableHead>Business</TableHead>
                <TableHead>Location</TableHead>
                <TableHead>Account</TableHead>
                <TableHead className="text-right">Orders</TableHead>
                <TableHead className="text-right">Spent</TableHead>
                <TableHead className="text-right">Outstanding</TableHead>
                <TableHead>Joined</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const stat = stats.get(row.id);
                return (
                  <TableRow key={row.id}>
                    <TableCell>
                      <Link href={`${BASE}/${row.id}`} className="font-medium hover:underline">
                        {row.full_name || row.email || row.phone || 'Unnamed account'}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {[row.phone, row.email].filter(Boolean).join(' · ')}
                      </p>
                    </TableCell>
                    <TableCell>
                      {row.business_name ? (
                        <>
                          <p>{row.business_name}</p>
                          {row.gst_number ? (
                            <p className="font-mono text-xs text-muted-foreground">{row.gst_number}</p>
                          ) : null}
                        </>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">
                      {[row.city, row.state].filter(Boolean).join(', ') || (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={B2B_BADGE[row.b2b_status]}>{B2B_STATUS_LABELS[row.b2b_status]}</Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{stat?.orders ?? 0}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(stat?.spent ?? 0)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {stat && stat.outstanding > 0 ? (
                        <span className="font-semibold">{formatINR(stat.outstanding)}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {formatDate(row.created_at)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Panel>
      )}

      <Pagination
        page={params.page}
        pageSize={params.pageSize}
        total={total}
        searchParams={sp}
        basePath={BASE}
      />
    </>
  );
}
