import Link from 'next/link';
import { FilterBar, PageHeader, Pagination, Panel, ToneBadge } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { listParams, type SearchParams } from '@/lib/admin/list';
import {
  SAMPLE_STATUSES,
  SAMPLE_STATUS_LABELS,
  SAMPLE_STATUS_TONE,
  fetchSamples,
  sampleBuyer,
  sampleFilters,
} from '@/lib/admin/samples';
import { requirePermission } from '@/lib/auth/session';
import { formatDate, formatINR } from '@/lib/utils';

export const metadata = { title: 'Samples' };

export default async function SamplesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('quotes');
  const sp = await searchParams;
  const list = listParams(sp);
  const filters = sampleFilters(sp);
  const { rows, total } = await fetchSamples(filters, list);
  const hasFilters = Boolean(filters.q || filters.status);

  return (
    <>
      <PageHeader
        title="Samples"
        description="Paid samples requested before a bulk order: set the charge, confirm payment, dispatch, then record the buyer's verdict."
      />
      <FilterBar q={filters.q} placeholder="Sample number, product or AWB">
        <NativeSelect
          name="status"
          defaultValue={filters.status ?? ''}
          aria-label="Status"
          className="h-10 w-auto"
        >
          <option value="">All statuses</option>
          {SAMPLE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {SAMPLE_STATUS_LABELS[s]}
            </option>
          ))}
        </NativeSelect>
        {hasFilters ? (
          <Button asChild variant="ghost" size="sm" className="h-10">
            <Link href="/admin/samples">Clear</Link>
          </Button>
        ) : null}
      </FilterBar>

      {rows.length === 0 ? (
        <EmptyState
          title={hasFilters ? 'No samples match' : 'No sample requests yet'}
          description="Buyers request samples from their quote or account page."
        />
      ) : (
        <Panel padded={false}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Sample</TableHead>
                <TableHead>Product</TableHead>
                <TableHead>Buyer</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Charge</TableHead>
                <TableHead>Tracking</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((sample) => {
                const buyer = sampleBuyer(sample);
                return (
                  <TableRow key={sample.id}>
                    <TableCell>
                      <Link
                        href={`/admin/samples/${sample.id}`}
                        className="font-semibold underline-offset-4 hover:underline"
                      >
                        {sample.sample_number}
                      </Link>
                      <p className="text-xs text-muted-foreground">{formatDate(sample.created_at)}</p>
                    </TableCell>
                    <TableCell>
                      <p className="font-medium">{sample.product_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {[sample.variant_label, `${sample.qty} pc${sample.qty === 1 ? '' : 's'}`]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </TableCell>
                    <TableCell>
                      <p>{buyer.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {[buyer.phone, sample.quote?.quote_number].filter(Boolean).join(' · ')}
                      </p>
                    </TableCell>
                    <TableCell>
                      <ToneBadge tone={SAMPLE_STATUS_TONE[sample.status]}>
                        {SAMPLE_STATUS_LABELS[sample.status]}
                      </ToneBadge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatINR(Number(sample.sample_charge) + Number(sample.shipping_charge))}
                    </TableCell>
                    <TableCell className="text-xs">
                      {sample.awb ? `${sample.courier ?? ''} ${sample.awb}`.trim() : '—'}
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
        basePath="/admin/samples"
      />
    </>
  );
}
