import { Columns3, List } from 'lucide-react';
import Link from 'next/link';
import { QuoteBoard } from '@/components/admin/quotes/QuoteBoard';
import { FilterBar, PageHeader, Pagination, Panel, QuoteStatusBadge } from '@/components/admin/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { listParams, param, withParams, type SearchParams } from '@/lib/admin/list';
import {
  BOARD_CLOSED_DAYS,
  QUOTE_STATUSES,
  fetchQuotes,
  getQuoteBoard,
  quoteFilters,
} from '@/lib/admin/quotes';
import { requirePermission } from '@/lib/auth/session';
import { QUOTE_STATUS_LABELS } from '@/lib/orders/state-machine';
import { cn, formatDate, formatINR } from '@/lib/utils';

export const metadata = { title: 'Quotes (RFQ)' };

export default async function QuotesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('quotes');
  const sp = await searchParams;
  const view = param(sp, 'view') === 'table' ? 'table' : 'board';
  const filters = quoteFilters(sp);
  const list = listParams(sp);

  const board = view === 'board' ? await getQuoteBoard(filters) : null;
  const table = view === 'table' ? await fetchQuotes(filters, list) : null;
  const staff = board?.staff ?? table?.staff ?? [];
  const hasFilters = Object.values(filters).some(Boolean);

  const toggle = (target: 'board' | 'table', label: string, icon: React.ReactNode) => (
    <Button asChild variant={view === target ? 'default' : 'outline'} size="sm">
      <Link
        href={`/admin/quotes${withParams(sp, { view: target === 'board' ? undefined : 'table', page: undefined })}`}
        aria-current={view === target ? 'page' : undefined}
      >
        {icon}
        {label}
      </Link>
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Quotes (RFQ)"
        description="Every quote request moves through the pipeline: price it, send the quotation, negotiate, then convert it to an order."
        actions={
          <>
            {toggle('board', 'Board', <Columns3 aria-hidden="true" />)}
            {toggle('table', 'Table', <List aria-hidden="true" />)}
          </>
        }
      />

      <FilterBar q={filters.q} placeholder="Quote number, business, contact, phone or GSTIN">
        {view === 'table' ? <input type="hidden" name="view" value="table" /> : null}
        <NativeSelect
          name="assigned"
          defaultValue={filters.assigned ?? ''}
          aria-label="Assigned to"
          className="h-10 w-auto"
        >
          <option value="">Anyone</option>
          <option value="none">Unassigned</option>
          {staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </NativeSelect>
        {view === 'table' ? (
          <>
            <NativeSelect
              name="status"
              defaultValue={filters.status ?? ''}
              aria-label="Status"
              className="h-10 w-auto"
            >
              <option value="">All statuses</option>
              {QUOTE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {QUOTE_STATUS_LABELS[s].en}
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
          </>
        ) : null}
        {hasFilters ? (
          <Button asChild variant="ghost" size="sm" className="h-10">
            <Link href={view === 'table' ? '/admin/quotes?view=table' : '/admin/quotes'}>Clear</Link>
          </Button>
        ) : null}
      </FilterBar>

      {board ? (
        board.cards.length === 0 ? (
          <EmptyState
            title={hasFilters ? 'No quotes match' : 'No quote requests yet'}
            description="Requests from the “Request a quote” form appear here in the New column."
          />
        ) : (
          <QuoteBoard cards={board.cards} closedDays={BOARD_CLOSED_DAYS} />
        )
      ) : null}

      {table ? (
        <>
          {table.rows.length === 0 ? (
            <EmptyState title={hasFilters ? 'No quotes match these filters' : 'No quote requests yet'} />
          ) : (
            <Panel padded={false}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Quote</TableHead>
                    <TableHead>Buyer</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Pieces</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Valid until</TableHead>
                    <TableHead>Owner</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {table.rows.map((quote) => (
                    <TableRow key={quote.id} className={cn(quote.expired && 'text-muted-foreground')}>
                      <TableCell>
                        <Link
                          href={`/admin/quotes/${quote.id}`}
                          className="font-semibold underline-offset-4 hover:underline"
                        >
                          {quote.quoteNumber}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {formatDate(quote.createdAt)} · {quote.ageDays}d
                        </p>
                      </TableCell>
                      <TableCell>
                        <p className="font-medium">{quote.business}</p>
                        <p className="text-xs text-muted-foreground">
                          {[quote.business !== quote.contact ? quote.contact : null, quote.city]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </TableCell>
                      <TableCell>
                        <QuoteStatusBadge status={quote.status} />
                        {quote.expired && quote.status !== 'expired' ? (
                          <Badge variant="neutral" className="ml-1">
                            Expired
                          </Badge>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {quote.pieces.toLocaleString('en-IN')}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {quote.amount === null ? '—' : formatINR(quote.amount)}
                      </TableCell>
                      <TableCell className="text-xs">
                        {quote.validUntil ? formatDate(quote.validUntil) : '—'}
                      </TableCell>
                      <TableCell className="text-xs">{quote.assigneeName ?? 'Unassigned'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Panel>
          )}
          <Pagination
            page={list.page}
            pageSize={list.pageSize}
            total={table.total}
            searchParams={sp}
            basePath="/admin/quotes"
          />
        </>
      ) : null}
    </>
  );
}
