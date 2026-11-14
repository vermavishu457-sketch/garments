'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useId } from 'react';
import { MediaUrlPicker } from '@/components/admin/media/MediaPicker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export type RowColumn = {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'image';
  lang?: 'hi';
  placeholder?: string;
  /** Tailwind grid column span on desktop (the row is a 12-column grid) */
  span?: string;
};

type Row = Record<string, unknown>;

/** Editable list of small records (certifications, statistics, delivery regions). */
export function RowsEditor({
  rows,
  onChange,
  columns,
  newRow,
  addLabel,
  emptyText,
  error,
  canRemove = true,
}: {
  rows: Row[];
  onChange: (rows: Row[]) => void;
  columns: RowColumn[];
  newRow: () => Row;
  addLabel: string;
  emptyText: string;
  error?: string;
  canRemove?: boolean;
}) {
  const uid = useId();
  const update = (index: number, key: string, value: unknown) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)));

  return (
    <div className="space-y-3">
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">
          {emptyText}
        </p>
      ) : (
        <ul className="space-y-3">
          {rows.map((row, index) => (
            <li
              key={index}
              className="grid grid-cols-1 gap-3 rounded-lg border border-border p-3 lg:grid-cols-12 lg:items-end"
            >
              {columns.map((column) => {
                const id = `${uid}-${index}-${column.key}`;
                const value = row[column.key];
                return (
                  <div key={column.key} className={cn('min-w-0 space-y-1', column.span ?? 'lg:col-span-3')}>
                    {column.type === 'image' ? (
                      <MediaUrlPicker
                        label={column.label}
                        value={typeof value === 'string' && value ? value : null}
                        onChange={(url) => update(index, column.key, url)}
                        contain
                      />
                    ) : (
                      <>
                        <label htmlFor={id} className="block text-xs font-medium text-muted-foreground">
                          {column.label}
                        </label>
                        <Input
                          id={id}
                          type={column.type === 'number' ? 'number' : 'text'}
                          inputMode={column.type === 'number' ? 'decimal' : undefined}
                          min={column.type === 'number' ? 0 : undefined}
                          step={column.type === 'number' ? 'any' : undefined}
                          value={value === null || value === undefined ? '' : String(value)}
                          onChange={(event) =>
                            update(
                              index,
                              column.key,
                              column.type === 'number'
                                ? event.target.value === ''
                                  ? null
                                  : Number(event.target.value)
                                : event.target.value,
                            )
                          }
                          lang={column.lang}
                          placeholder={column.placeholder}
                          className="h-10"
                        />
                      </>
                    )}
                  </div>
                );
              })}
              {canRemove ? (
                <div className="lg:col-span-1 lg:justify-self-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="text-destructive hover:bg-red-50"
                    aria-label={`Remove row ${index + 1}`}
                    onClick={() => onChange(rows.filter((_, i) => i !== index))}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {error ? (
        <p role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, newRow()])}>
        <Plus aria-hidden="true" />
        {addLabel}
      </Button>
    </div>
  );
}
