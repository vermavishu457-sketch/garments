'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { saveInventory } from '@/lib/admin/catalog/product-actions';
import type { InventoryRow } from '@/lib/admin/catalog/types';
import { cn } from '@/lib/utils';
import { useSave } from './fields';

type Edit = { stock_qty: string; retail_price: string; mrp: string };

const original = (row: InventoryRow): Edit => ({
  stock_qty: String(row.stock_qty),
  retail_price: String(row.retail_price),
  mrp: row.mrp === null ? '' : String(row.mrp),
});

function invalid(edit: Edit): string | null {
  if (!/^\d+$/.test(edit.stock_qty)) return 'Stock must be a whole number';
  if (edit.retail_price === '' || !(Number(edit.retail_price) >= 0)) return 'Enter a price';
  if (edit.mrp !== '' && Number(edit.mrp) < Number(edit.retail_price)) return 'MRP is below the price';
  return null;
}

/**
 * Inline stock / price editing. Edits stay local until "Save changes" sends them
 * as one batch; the server re-validates, audits the old → new values and refreshes
 * the public catalog cache.
 */
export function InventoryTable({
  rows,
  lowStockThreshold,
}: {
  rows: InventoryRow[];
  lowStockThreshold: number;
}) {
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const { pending, run } = useSave();

  const changed = rows.filter((row) => {
    const edit = edits[row.id];
    const base = original(row);
    return (
      edit &&
      (edit.stock_qty !== base.stock_qty || edit.retail_price !== base.retail_price || edit.mrp !== base.mrp)
    );
  });
  const problems = changed.filter((row) => invalid(edits[row.id]!));

  useEffect(() => {
    if (changed.length === 0) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed.length]);

  const edit = (row: InventoryRow, patch: Partial<Edit>) =>
    setEdits((current) => ({ ...current, [row.id]: { ...(current[row.id] ?? original(row)), ...patch } }));

  const save = () =>
    run(
      () =>
        saveInventory({
          changes: changed.map((row) => ({ id: row.id, ...edits[row.id]! })),
        }),
      { onSuccess: () => setEdits({}) },
    );

  return (
    <div>
      <div className="rounded-xl border border-border bg-card shadow-soft">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead>Variant</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead className="w-28">Stock</TableHead>
              <TableHead className="w-32">Price ₹</TableHead>
              <TableHead className="w-32">MRP ₹</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const value = edits[row.id] ?? original(row);
              const dirty = changed.includes(row);
              const problem = dirty ? invalid(value) : null;
              const tracked = row.is_active && !row.product.made_to_order;
              const stock = Number(value.stock_qty);
              const out = tracked && stock === 0;
              const low = tracked && !out && stock <= lowStockThreshold;
              const label = `${row.product.name_en} ${row.color} ${row.size}`;
              return (
                <TableRow
                  key={row.id}
                  className={cn(
                    out && 'bg-red-50/70 hover:bg-red-50',
                    low && 'bg-amber-50/70 hover:bg-amber-50',
                    dirty && 'outline outline-1 -outline-offset-1 outline-sky-300',
                  )}
                >
                  <TableCell className="min-w-[12rem]">
                    <Link href={`/admin/products/${row.product.id}`} className="font-medium hover:underline">
                      {row.product.name_en}
                    </Link>
                    {row.product.status !== 'published' ? (
                      <span className="ml-2 text-xs capitalize text-muted-foreground">
                        ({row.product.status})
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="size-3.5 rounded-full border border-foreground/20"
                        style={{ backgroundColor: row.color_hex ?? 'transparent' }}
                      />
                      {row.color} / {row.size}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{row.sku}</TableCell>
                  <TableCell>
                    {row.product.made_to_order ? (
                      <span className="text-xs text-muted-foreground">Made to order</span>
                    ) : (
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={1}
                        value={value.stock_qty}
                        onChange={(event) => edit(row, { stock_qty: event.target.value })}
                        aria-label={`Stock for ${label}`}
                        className="h-9 w-24 px-2 text-sm"
                      />
                    )}
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.01"
                      value={value.retail_price}
                      onChange={(event) => edit(row, { retail_price: event.target.value })}
                      aria-label={`Price for ${label}`}
                      className="h-9 w-28 px-2 text-sm"
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.01"
                      value={value.mrp}
                      onChange={(event) => edit(row, { mrp: event.target.value })}
                      aria-label={`MRP for ${label}`}
                      className="h-9 w-28 px-2 text-sm"
                    />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {problem ? (
                      <span role="alert" className="text-xs font-medium text-destructive">
                        {problem}
                      </span>
                    ) : !row.is_active ? (
                      <Badge variant="neutral">Inactive</Badge>
                    ) : out ? (
                      <Badge variant="danger">Out of stock</Badge>
                    ) : low ? (
                      <Badge variant="warning">Low stock</Badge>
                    ) : dirty ? (
                      <Badge variant="info">Edited</Badge>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {changed.length > 0 ? (
        <div
          role="region"
          aria-label="Unsaved inventory changes"
          className="sticky bottom-4 z-10 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 shadow-lift"
        >
          <p className="text-sm font-medium">
            {changed.length} unsaved change{changed.length === 1 ? '' : 's'}
            {problems.length ? (
              <span className="ml-2 text-destructive">· fix {problems.length} highlighted</span>
            ) : null}
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => setEdits({})}>
              Discard
            </Button>
            <Button
              type="button"
              variant="brand"
              size="sm"
              loading={pending}
              disabled={problems.length > 0}
              onClick={save}
            >
              Save changes
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
