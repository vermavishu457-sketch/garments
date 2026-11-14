'use client';

import { Star } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { bulkSetProductStatus } from '@/lib/admin/catalog/product-actions';
import type { ProductListRow } from '@/lib/admin/catalog/types';
import { formatDate, formatINR } from '@/lib/utils';
import { useSave } from './fields';
import { Thumb } from './Thumb';

const STATUS_BADGE = { draft: 'warning', published: 'success', archived: 'neutral' } as const;

/** Products list with row selection and bulk publish / archive (server-validated). */
export function ProductsTable({
  rows,
  categoryNames,
  lowStockThreshold,
}: {
  rows: ProductListRow[];
  categoryNames: Record<string, string>;
  lowStockThreshold: number;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const { pending, run } = useSave();
  // ids that are still on this page (the list changes after filters / refresh)
  const selected = picked.filter((id) => rows.some((row) => row.id === id));
  const allSelected = rows.length > 0 && selected.length === rows.length;

  const toggle = (id: string) =>
    setPicked((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));
  const apply = (status: 'published' | 'archived' | 'draft') => {
    const verb = status === 'published' ? 'Publish' : status === 'archived' ? 'Archive' : 'Move to draft:';
    const note = status === 'archived' ? ' They will disappear from the site.' : '';
    if (!window.confirm(`${verb} ${selected.length} product${selected.length === 1 ? '' : 's'}?${note}`))
      return;
    setSkipped([]);
    run(() => bulkSetProductStatus({ ids: selected, status }), {
      onSuccess: (result) => {
        setSkipped(result.skipped);
        setPicked([]);
      },
    });
  };

  return (
    <div>
      {selected.length > 0 ? (
        <div
          role="region"
          aria-label="Bulk actions"
          className="sticky top-14 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-4 py-2.5 shadow-soft"
        >
          <p className="mr-2 text-sm font-semibold">{selected.length} selected</p>
          <Button
            type="button"
            size="sm"
            variant="default"
            loading={pending}
            onClick={() => apply('published')}
          >
            Publish
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => apply('archived')}
          >
            Archive
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => apply('draft')}>
            Move to draft
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setPicked([])}>
            Clear
          </Button>
        </div>
      ) : null}
      {skipped.length > 0 ? (
        <Alert
          tone="warning"
          title={`${skipped.length} product${skipped.length === 1 ? ' was' : 's were'} not published`}
          className="mb-3"
        >
          <ul className="list-disc pl-5">
            {skipped.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <div className="rounded-xl border border-border bg-card shadow-soft">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <input
                  type="checkbox"
                  className="size-4 accent-ink"
                  checked={allSelected}
                  onChange={() => setPicked(allSelected ? [] : rows.map((row) => row.id))}
                  aria-label="Select all products on this page"
                />
              </TableHead>
              <TableHead className="w-14">
                <span className="sr-only">Image</span>
              </TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Price from</TableHead>
              <TableHead className="text-right">MOQ</TableHead>
              <TableHead className="text-right">Stock</TableHead>
              <TableHead>Updated</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const low = !row.made_to_order && row.retail_enabled && row.total_stock <= lowStockThreshold;
              return (
                <TableRow key={row.id} data-state={selected.includes(row.id) ? 'selected' : undefined}>
                  <TableCell>
                    <input
                      type="checkbox"
                      className="size-4 accent-ink"
                      checked={selected.includes(row.id)}
                      onChange={() => toggle(row.id)}
                      aria-label={`Select ${row.name_en}`}
                    />
                  </TableCell>
                  <TableCell>
                    <Thumb src={row.image} />
                  </TableCell>
                  <TableCell className="min-w-[14rem]">
                    <Link href={`/admin/products/${row.id}`} className="font-medium hover:underline">
                      {row.name_en}
                    </Link>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="font-mono">/{row.slug}</span>
                      {row.is_featured ? (
                        <span className="inline-flex items-center gap-0.5 text-amber-700">
                          <Star className="size-3" aria-hidden="true" />
                          Featured
                        </span>
                      ) : null}
                      {row.is_demo ? <Badge variant="outline">Demo</Badge> : null}
                      {!row.retail_enabled ? <span>· B2B only</span> : null}
                      {!row.b2b_enabled ? <span>· Retail only</span> : null}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {row.category_id ? (categoryNames[row.category_id] ?? '—') : '—'}
                  </TableCell>
                  <TableCell>
                    <Badge variant={STATUS_BADGE[row.status]} className="capitalize">
                      {row.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.min_price === null ? '—' : formatINR(Number(row.min_price))}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{row.moq}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.made_to_order ? (
                      <span className="text-xs text-muted-foreground">Made to order</span>
                    ) : (
                      <Link
                        href={`/admin/inventory?product=${row.id}`}
                        className={low ? 'font-semibold text-amber-700 hover:underline' : 'hover:underline'}
                        title={low ? 'Low stock' : 'Open in inventory'}
                      >
                        {row.total_stock}
                      </Link>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                    {formatDate(row.updated_at, 'en', 'medium')}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
