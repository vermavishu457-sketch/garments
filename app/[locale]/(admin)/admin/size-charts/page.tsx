import { Pencil, Plus, Trash } from 'lucide-react';
import Link from 'next/link';
import { SetupNotice } from '@/components/admin/catalog/SetupNotice';
import { PageHeader } from '@/components/admin/ui';
import { ActionButton } from '@/components/forms/ActionForm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { catalogDb, listSizeCharts } from '@/lib/admin/catalog/queries';
import { deleteSizeChart } from '@/lib/admin/catalog/taxonomy-actions';
import { requirePermission } from '@/lib/auth/session';
import { formatDate } from '@/lib/utils';

export const metadata = { title: 'Size charts' };

export default async function SizeChartsPage() {
  await requirePermission('products');
  const rows = await listSizeCharts();
  const add = (
    <Button asChild variant="brand" size="sm">
      <Link href="/admin/size-charts/new">
        <Plus aria-hidden="true" />
        Add size chart
      </Link>
    </Button>
  );
  return (
    <>
      <PageHeader
        title="Size charts"
        description="Measurement tables shown on product pages. One chart can be used by many products (choose it in the product’s Specs tab)."
        actions={add}
      />
      {catalogDb() ? null : <SetupNotice />}
      {rows.length === 0 ? (
        <EmptyState
          title="No size charts yet"
          description="Add your real measurements once and attach the chart to every product cut on that pattern."
          action={add}
        />
      ) : (
        <div className="rounded-xl border border-border bg-card shadow-soft">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Unit</TableHead>
                <TableHead>Columns</TableHead>
                <TableHead className="text-right">Sizes</TableHead>
                <TableHead className="text-right">Used by</TableHead>
                <TableHead>Updated</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <Link href={`/admin/size-charts/${row.id}`} className="font-medium hover:underline">
                      {row.name}
                    </Link>
                    {row.is_demo ? (
                      <Badge variant="outline" className="ml-2">
                        Demo
                      </Badge>
                    ) : null}
                  </TableCell>
                  <TableCell>{row.unit === 'cm' ? 'cm' : 'inches'}</TableCell>
                  <TableCell className="max-w-[22rem] truncate text-muted-foreground">
                    {row.columns.join(' · ')}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{row.row_count}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.product_count} product{row.product_count === 1 ? '' : 's'}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                    {formatDate(row.updated_at, 'en', 'medium')}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button asChild variant="ghost" size="icon-sm">
                        <Link href={`/admin/size-charts/${row.id}`} aria-label={`Edit ${row.name}`}>
                          <Pencil aria-hidden="true" />
                        </Link>
                      </Button>
                      <ActionButton
                        variant="ghost"
                        size="icon-sm"
                        action={deleteSizeChart.bind(null, row.id)}
                        confirm={
                          row.product_count > 0
                            ? `Delete “${row.name}”? ${row.product_count} product(s) use it and will show no size chart.`
                            : `Delete the size chart “${row.name}”?`
                        }
                        aria-label={`Delete ${row.name}`}
                      >
                        <Trash aria-hidden="true" />
                      </ActionButton>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
