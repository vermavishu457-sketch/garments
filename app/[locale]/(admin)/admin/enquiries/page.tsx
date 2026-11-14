import { Download, Inbox } from 'lucide-react';
import Link from 'next/link';
import { FilterBar, PageHeader, Pagination, Panel, ToneBadge } from '@/components/admin/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from '@/components/ui/input';
import { Alert, EmptyState } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  ENQUIRY_STATUSES,
  ENQUIRY_STATUS_LABELS,
  ENQUIRY_STATUS_TONE,
  ENQUIRY_TYPES,
  ENQUIRY_TYPE_LABELS,
  enquiryStatusCounts,
  listAssignableStaff,
  listEnquiries,
} from '@/lib/admin/enquiries';
import { withParams, type SearchParams } from '@/lib/admin/list';
import { requirePermission } from '@/lib/auth/session';
import { isSupabaseConfigured } from '@/lib/env';
import { isAdminClientConfigured } from '@/lib/supabase/admin';
import { cn, formatDate, truncate } from '@/lib/utils';

export const metadata = { title: 'Enquiries' };

const BASE = '/admin/enquiries';

export default async function EnquiriesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await requirePermission('enquiries');
  const sp = await searchParams;

  if (!isSupabaseConfigured || !isAdminClientConfigured()) {
    return (
      <>
        <PageHeader title="Enquiries" />
        <Alert tone="warning" title="Supabase is not connected">
          Add the Supabase keys (including the service role key) to see and answer enquiries.
        </Alert>
      </>
    );
  }

  const [{ rows, total, params, filters, assignees }, counts, staff] = await Promise.all([
    listEnquiries(sp, user.id),
    enquiryStatusCounts(),
    listAssignableStaff('enquiries'),
  ]);
  const exportHref = `/api/admin/export/enquiries${withParams(sp, { page: undefined, size: undefined })}`;
  const tabs: Array<{ label: string; status?: string; count?: number }> = [
    { label: 'Inbox' },
    ...ENQUIRY_STATUSES.map((status) => ({
      label: ENQUIRY_STATUS_LABELS[status],
      status,
      count: counts[status],
    })),
  ];

  return (
    <>
      <PageHeader
        title="Enquiries"
        description="Messages from the contact, bulk, catalogue and dealership forms. Reply by e-mail or WhatsApp, assign to a colleague and close when done."
        actions={
          <Button asChild variant="outline" size="sm">
            <a href={exportHref}>
              <Download aria-hidden="true" />
              Export CSV
            </a>
          </Button>
        }
      />

      <nav aria-label="Status" className="mb-4 flex flex-wrap gap-1.5">
        {tabs.map((tab) => {
          const active = filters.status === tab.status;
          return (
            <Link
              key={tab.label}
              href={`${BASE}${withParams(sp, { status: tab.status, page: undefined })}`}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors',
                active
                  ? 'border-ink bg-ink text-paper'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground',
              )}
            >
              {tab.label}
              {tab.count !== undefined ? (
                <span
                  className={cn('text-xs tabular-nums', active ? 'text-paper/70' : 'text-muted-foreground')}
                >
                  {tab.count}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      <FilterBar q={filters.q} placeholder="Search name, e-mail, phone or message…">
        {filters.status ? <input type="hidden" name="status" value={filters.status} /> : null}
        <NativeSelect name="type" defaultValue={filters.type ?? ''} aria-label="Type" className="h-10 w-auto">
          <option value="">All types</option>
          {ENQUIRY_TYPES.map((type) => (
            <option key={type} value={type}>
              {ENQUIRY_TYPE_LABELS[type]}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          name="assigned"
          defaultValue={filters.assigned ?? ''}
          aria-label="Assigned to"
          className="h-10 w-auto"
        >
          <option value="">Anyone</option>
          <option value="me">Assigned to me</option>
          <option value="none">Unassigned</option>
          {staff
            .filter((s) => s.id !== user.id)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
        </NativeSelect>
        <Input
          type="date"
          name="from"
          defaultValue={filters.from}
          aria-label="Received from"
          className="h-10 w-auto"
        />
        <Input
          type="date"
          name="to"
          defaultValue={filters.to}
          aria-label="Received until"
          className="h-10 w-auto"
        />
      </FilterBar>

      {rows.length === 0 ? (
        <EmptyState
          icon={<Inbox aria-hidden="true" />}
          title="No enquiries here"
          description={
            Object.values(filters).some(Boolean)
              ? 'Nothing matches these filters. Clear them to see the whole inbox.'
              : 'New messages from the website forms will appear here, with a notification.'
          }
          action={
            Object.values(filters).some(Boolean) ? (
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
                <TableHead>Received</TableHead>
                <TableHead>From</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="min-w-[16rem]">Message</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Assigned</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id} className={row.status === 'new' ? 'bg-amber-50/40' : undefined}>
                  <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                    {formatDate(row.created_at, 'en', 'datetime')}
                  </TableCell>
                  <TableCell>
                    <Link
                      href={`${BASE}/${row.id}`}
                      className={cn(
                        'hover:underline',
                        row.status === 'new' ? 'font-semibold' : 'font-medium',
                      )}
                    >
                      {row.name}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {[row.phone, row.email].filter(Boolean).join(' · ')}
                    </p>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{ENQUIRY_TYPE_LABELS[row.type]}</Badge>
                  </TableCell>
                  <TableCell className="max-w-md text-sm">
                    <Link href={`${BASE}/${row.id}`} className="line-clamp-2 hover:underline">
                      {truncate(row.message, 180)}
                    </Link>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {row.utm_source ? (
                      <span title={[row.utm_medium, row.utm_campaign].filter(Boolean).join(' / ')}>
                        {row.utm_source}
                      </span>
                    ) : (
                      (row.source ?? '—')
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {row.assigned_to ? (
                      (assignees.get(row.assigned_to) ?? 'Staff')
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <ToneBadge tone={ENQUIRY_STATUS_TONE[row.status]}>
                      {ENQUIRY_STATUS_LABELS[row.status]}
                    </ToneBadge>
                  </TableCell>
                </TableRow>
              ))}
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
