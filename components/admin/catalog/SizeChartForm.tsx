'use client';

import { Plus, Save, Trash, X } from 'lucide-react';
import { useState } from 'react';
import { Panel } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { saveSizeChart } from '@/lib/admin/catalog/taxonomy-actions';
import type { SizeChartEditorData } from '@/lib/admin/catalog/types';
import { ErrorList, SelectField, TextAreaField, TextField, useSave } from './fields';

const COLUMN_PRESETS: Array<{ label: string; columns: string[] }> = [
  { label: 'Topwear', columns: ['Size', 'Chest', 'Length', 'Shoulder', 'Sleeve'] },
  { label: 'Bottomwear', columns: ['Size', 'Waist', 'Hip', 'Length', 'Inseam'] },
  { label: 'Kids', columns: ['Age', 'Height', 'Chest', 'Length'] },
];

/**
 * Size chart grid: editable column headings and rows. Only headings are ever
 * suggested – the measurements are the factory's own numbers.
 */
export function SizeChartForm({ initial }: { initial: SizeChartEditorData }) {
  const [data, setData] = useState(initial);
  const { pending, errors, run } = useSave();
  const set = <K extends keyof SizeChartEditorData>(key: K, value: SizeChartEditorData[K]) =>
    setData((current) => ({ ...current, [key]: value }));

  const setCell = (rowIndex: number, columnIndex: number, value: string) =>
    set(
      'rows',
      data.rows.map((cells, r) =>
        r === rowIndex ? cells.map((cell, c) => (c === columnIndex ? value : cell)) : cells,
      ),
    );
  const addColumn = () =>
    setData((current) => ({
      ...current,
      columns: [...current.columns, ''],
      rows: current.rows.map((cells) => [...cells, '']),
    }));
  const removeColumn = (index: number) =>
    setData((current) => ({
      ...current,
      columns: current.columns.filter((_, c) => c !== index),
      rows: current.rows.map((cells) => cells.filter((_, c) => c !== index)),
    }));
  const applyPreset = (columns: string[]) => {
    const hasValues = data.rows.some((cells) => cells.some((cell) => cell.trim() !== ''));
    if (hasValues && !window.confirm('Replace the column headings? Values stay in their current positions.'))
      return;
    setData((current) => ({
      ...current,
      columns,
      rows: (current.rows.length ? current.rows : [[]]).map((cells) => columns.map((_, c) => cells[c] ?? '')),
    }));
  };

  const save = () =>
    run(() => saveSizeChart(data), {
      redirectTo: (saved) => (initial.id ? null : `/admin/size-charts/${saved.id}`),
    });

  return (
    <div className="space-y-6">
      <Panel title="Details">
        <div className="grid gap-4 md:grid-cols-[2fr_1fr]">
          <TextField
            id="name"
            label="Chart name"
            required
            value={data.name}
            onChange={(value) => set('name', value)}
            error={errors.name?.[0]}
            placeholder="e.g. Round-neck T-shirt – regular fit"
            maxLength={120}
          />
          <SelectField
            id="unit"
            label="Unit"
            value={data.unit}
            onChange={(value) => set('unit', value === 'cm' ? 'cm' : 'in')}
            error={errors.unit?.[0]}
          >
            <option value="in">Inches</option>
            <option value="cm">Centimetres</option>
          </SelectField>
        </div>
      </Panel>

      <Panel
        title="Measurements"
        description={`All values in ${data.unit === 'cm' ? 'centimetres' : 'inches'}. The first column is the size name.`}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground">Headings:</span>
            {COLUMN_PRESETS.map((preset) => (
              <Button
                key={preset.label}
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => applyPreset(preset.columns)}
              >
                {preset.label}
              </Button>
            ))}
          </div>
        }
      >
        <ErrorList errors={[...(errors.columns ?? []), ...(errors.rows ?? [])]} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] border-separate border-spacing-1.5 text-sm">
            <thead>
              <tr>
                {data.columns.map((column, c) => (
                  <th key={c} scope="col" className="min-w-[7rem] font-normal">
                    <div className="flex items-center gap-1">
                      <Input
                        value={column}
                        onChange={(event) =>
                          set(
                            'columns',
                            data.columns.map((name, i) => (i === c ? event.target.value : name)),
                          )
                        }
                        aria-label={`Column ${c + 1} heading`}
                        placeholder="Heading"
                        maxLength={40}
                        className="h-9 px-2 text-sm font-semibold"
                      />
                      <button
                        type="button"
                        onClick={() => removeColumn(c)}
                        disabled={data.columns.length <= 2}
                        aria-label={`Remove column ${column || c + 1}`}
                        className="grid size-7 shrink-0 place-items-center rounded text-muted-foreground hover:bg-foreground/10 hover:text-foreground disabled:opacity-30"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </th>
                ))}
                <th scope="col" className="w-10">
                  <span className="sr-only">Remove row</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((cells, r) => (
                <tr key={r}>
                  {data.columns.map((column, c) => (
                    <td key={c}>
                      <Input
                        value={cells[c] ?? ''}
                        onChange={(event) => setCell(r, c, event.target.value)}
                        aria-label={`${column || `Column ${c + 1}`}, row ${r + 1}`}
                        maxLength={40}
                        className="h-9 px-2 text-sm"
                      />
                    </td>
                  ))}
                  <td>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() =>
                        set(
                          'rows',
                          data.rows.filter((_, i) => i !== r),
                        )
                      }
                      aria-label={`Remove row ${r + 1}`}
                    >
                      <Trash aria-hidden="true" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => set('rows', [...data.rows, data.columns.map(() => '')])}
            disabled={data.rows.length >= 60}
          >
            <Plus aria-hidden="true" />
            Add size row
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addColumn}
            disabled={data.columns.length >= 12}
          >
            <Plus aria-hidden="true" />
            Add column
          </Button>
        </div>
        <TextAreaField
          id="notes"
          label="Notes shown under the chart"
          value={data.notes}
          onChange={(value) => set('notes', value)}
          error={errors.notes?.[0]}
          hint="e.g. how to measure, tolerance."
          rows={2}
          maxLength={1500}
          className="mt-5"
        />
      </Panel>

      <div className="flex justify-end">
        <Button type="button" variant="brand" loading={pending} onClick={save}>
          <Save aria-hidden="true" />
          Save size chart
        </Button>
      </div>
    </div>
  );
}
