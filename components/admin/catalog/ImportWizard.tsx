'use client';

import { CircleCheck, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Panel, StatCard } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/misc';
import { toast } from '@/components/ui/toaster';
import { CSV_COLUMN_HELP } from '@/lib/admin/catalog/csv-format';

type Issue = { row: number; column?: string; message: string };
type Report = {
  mode: 'dry' | 'apply';
  rows: number;
  products: { create: number; update: number; skipped: number };
  variants: { create: number; update: number };
  errors: Issue[];
  applied: boolean;
};

const MAX_BYTES = 4 * 1024 * 1024;

async function send(csv: string, mode: 'dry' | 'apply'): Promise<Report> {
  const response = await fetch(`/api/admin/products/import?mode=${mode}`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/csv; charset=utf-8' },
    body: csv,
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || !body || typeof body !== 'object' || !('products' in body)) {
    const message =
      body && typeof body === 'object' && 'error' in body ? String(body.error) : 'The import failed.';
    throw new Error(message);
  }
  return body as Report;
}

/**
 * Three steps: choose a CSV → dry run (nothing is written, row-level errors listed)
 * → apply. Apply re-validates on the server, so the file cannot change in between.
 */
export function ImportWizard() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState<'dry' | 'apply' | null>(null);

  const choose = async (picked: File | undefined) => {
    setReport(null);
    if (!picked) return setFile(null);
    if (picked.size > MAX_BYTES) {
      toast.error('The file is larger than 4 MB. Split it into smaller files.');
      return;
    }
    const csv = await picked.text();
    setFile({ name: picked.name, csv });
    await runImport(csv, 'dry');
  };

  const runImport = async (csv: string, mode: 'dry' | 'apply') => {
    setBusy(mode);
    try {
      const result = await send(csv, mode);
      setReport(result);
      if (mode === 'apply') {
        toast.success(`Imported ${result.products.create + result.products.update} products.`);
        router.refresh();
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The import failed.');
    } finally {
      setBusy(null);
    }
  };

  const ready = report ? report.products.create + report.products.update : 0;
  const applied = report?.mode === 'apply' && report.applied;

  return (
    <div className="space-y-6">
      <Panel
        title="1. Prepare your file"
        description="One row per variant (colour + size). Product columns can be filled on the first row of each product only."
      >
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <a href="/api/admin/products/template" download>
              <Download aria-hidden="true" />
              Download template
            </a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href="/api/admin/products/export" download>
              <FileSpreadsheet aria-hidden="true" />
              Export current catalog (edit and re-import)
            </a>
          </Button>
        </div>
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer font-medium">Column guide</summary>
          <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-[14rem_1fr]">
            {CSV_COLUMN_HELP.map(([column, help]) => (
              <div key={column} className="contents">
                <dt className="font-mono text-xs text-muted-foreground">{column}</dt>
                <dd>{help}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-muted-foreground">
            A blank cell means “leave unchanged” for existing products. Save from Excel as “CSV UTF-8” so
            Hindi text survives.
          </p>
        </details>
      </Panel>

      <Panel
        title="2. Check the file"
        description="A dry run validates every row. Nothing is saved at this step."
      >
        <input
          ref={input}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          aria-label="Choose a CSV file"
          onChange={(event) => {
            const picked = event.target.files?.[0];
            event.target.value = ''; // so choosing the same (corrected) file again triggers a new check
            void choose(picked);
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="default"
            size="sm"
            loading={busy === 'dry'}
            onClick={() => input.current?.click()}
          >
            <Upload aria-hidden="true" />
            {file ? 'Choose another file' : 'Choose CSV file'}
          </Button>
          {file ? <p className="text-sm text-muted-foreground">{file.name}</p> : null}
        </div>

        {report ? (
          <div className="mt-5 space-y-4" aria-live="polite">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <StatCard label="Rows read" value={report.rows} />
              <StatCard
                label={applied ? 'Products created' : 'Products to create'}
                value={report.products.create}
                tone="success"
              />
              <StatCard
                label={applied ? 'Products updated' : 'Products to update'}
                value={report.products.update}
                tone="info"
              />
              <StatCard
                label="Variants"
                value={report.variants.create + report.variants.update}
                hint={`${report.variants.create} new · ${report.variants.update} updated`}
              />
              <StatCard
                label="Products skipped"
                value={report.products.skipped}
                tone={report.products.skipped ? 'danger' : 'neutral'}
                hint={
                  report.errors.length
                    ? `${report.errors.length} error${report.errors.length === 1 ? '' : 's'}`
                    : 'No errors'
                }
              />
            </div>

            {report.errors.length > 0 ? (
              <div>
                <p className="mb-2 text-sm font-semibold">
                  Errors {report.errors.length >= 500 ? '(first 500)' : ''} – a product with any error is
                  skipped completely
                </p>
                <div className="max-h-96 overflow-auto rounded-lg border border-border">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-card text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      <tr className="border-b border-border">
                        <th scope="col" className="px-3 py-2">
                          Row
                        </th>
                        <th scope="col" className="px-3 py-2">
                          Column
                        </th>
                        <th scope="col" className="px-3 py-2">
                          Problem
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.errors.map((issue, index) => (
                        <tr key={index} className="border-b border-border last:border-0">
                          <td className="px-3 py-2 tabular-nums">{issue.row}</td>
                          <td className="px-3 py-2 font-mono text-xs">{issue.column ?? '—'}</td>
                          <td className="px-3 py-2">{issue.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : !applied ? (
              <Alert tone="success" title="The file is valid">
                Every row passed validation.
              </Alert>
            ) : null}
          </div>
        ) : null}
      </Panel>

      <Panel title="3. Import">
        {applied ? (
          <Alert tone="success" role="status" title="Import finished">
            <span className="inline-flex items-center gap-1.5">
              <CircleCheck className="size-4" aria-hidden="true" />
              {report.products.create} created, {report.products.update} updated
              {report.products.skipped ? `, ${report.products.skipped} skipped (see errors above)` : ''}. New
              products keep the status from the file (draft unless you set it).
            </span>
          </Alert>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="brand"
              disabled={!file || !report || ready === 0 || busy !== null}
              loading={busy === 'apply'}
              onClick={() => {
                if (!file) return;
                const skip = report?.products.skipped
                  ? ` ${report.products.skipped} product(s) with errors will be skipped.`
                  : '';
                if (window.confirm(`Import ${ready} product(s) now?${skip}`))
                  void runImport(file.csv, 'apply');
              }}
            >
              {ready > 0 ? `Import ${ready} product${ready === 1 ? '' : 's'}` : 'Import'}
            </Button>
            <p className="text-sm text-muted-foreground">
              {!report
                ? 'Choose a file first.'
                : ready === 0
                  ? 'Nothing can be imported until the errors are fixed.'
                  : report.products.skipped
                    ? 'Products with errors are skipped; fix them in the file and import it again later.'
                    : 'Existing products are updated by slug, variants by SKU.'}
            </p>
          </div>
        )}
      </Panel>
    </div>
  );
}
