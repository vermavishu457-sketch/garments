'use client';

import { ArrowRight, Pencil, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import { Panel } from '@/components/admin/ui';
import { ActionForm, FieldError, FormError, SubmitButton } from '@/components/forms/ActionForm';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/controls';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Alert, EmptyState } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  deleteRedirect,
  importRedirects,
  saveRedirect,
  setRedirectActive,
  type RedirectImportResult,
} from '@/lib/admin/content/redirect-actions';
import { formatDate, formatNumber } from '@/lib/utils';
import type { Tables } from '@/types/database';
import { useRun, useSyncedState } from './hooks';

type Redirect = Tables<'redirects'>;

function RedirectFields({ redirect }: { redirect: Redirect | null }) {
  const prefix = redirect ? `r-${redirect.id}` : 'r-new';
  return (
    <>
      <input type="hidden" name="id" value={redirect?.id ?? ''} />
      <Field
        id={`${prefix}-from`}
        label="From (old path)"
        required
        hint="e.g. /old-catalogue. No /hi prefix, no domain."
      >
        <Input
          id={`${prefix}-from`}
          name="from_path"
          defaultValue={redirect?.from_path ?? ''}
          placeholder="/old-page"
          className="font-mono"
          autoComplete="off"
          spellCheck={false}
        />
        <FieldError name="from_path" />
      </Field>
      <Field
        id={`${prefix}-to`}
        label="To (new path or URL)"
        required
        hint="e.g. /catalog or https://example.com/page"
      >
        <Input
          id={`${prefix}-to`}
          name="to_path"
          defaultValue={redirect?.to_path ?? ''}
          placeholder="/new-page"
          className="font-mono"
          autoComplete="off"
          spellCheck={false}
        />
        <FieldError name="to_path" />
      </Field>
      <Field id={`${prefix}-status`} label="Type">
        <NativeSelect
          id={`${prefix}-status`}
          name="status_code"
          defaultValue={String(redirect?.status_code ?? 301)}
        >
          <option value="301">301 · permanent (moved for good; search engines update)</option>
          <option value="302">302 · temporary (campaigns, short-term)</option>
        </NativeSelect>
        <FieldError name="status_code" />
      </Field>
    </>
  );
}

export function RedirectsManager({ redirects }: { redirects: Redirect[] }) {
  const [rows, setRows] = useSyncedState(redirects);
  const [editing, setEditing] = useState<Redirect | null>(null);
  const [importResult, setImportResult] = useState<RedirectImportResult | null>(null);
  const { run } = useRun();

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
      <div className="min-w-0">
        {rows.length === 0 ? (
          <EmptyState
            title="No redirects found"
            description="Add a redirect when you rename or remove a page, so old links and search results keep working."
          />
        ) : (
          <Panel padded={false}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>From → To</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Hits</TableHead>
                  <TableHead>Updated</TableHead>
                  <TableHead>Active</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id} className={row.is_active ? undefined : 'opacity-60'}>
                    <TableCell className="max-w-md font-mono text-xs">
                      <span className="break-all">{row.from_path}</span>
                      <ArrowRight
                        className="mx-1.5 inline size-3.5 text-muted-foreground"
                        aria-label="redirects to"
                      />
                      <span className="break-all">{row.to_path}</span>
                    </TableCell>
                    <TableCell>{row.status_code}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(row.hits)}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {formatDate(row.updated_at)}
                    </TableCell>
                    <TableCell>
                      <Switch
                        checked={row.is_active}
                        onCheckedChange={(checked) => {
                          setRows(
                            rows.map((item) => (item.id === row.id ? { ...item, is_active: checked } : item)),
                          );
                          run(() => setRedirectActive(row.id, checked));
                        }}
                        aria-label={`Redirect from ${row.from_path} is active`}
                      />
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Edit redirect from ${row.from_path}`}
                          onClick={() => setEditing(row)}
                        >
                          <Pencil aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="text-destructive hover:bg-red-50"
                          aria-label={`Delete redirect from ${row.from_path}`}
                          onClick={() => {
                            if (window.confirm(`Delete the redirect from ${row.from_path}?`)) {
                              run(() => deleteRedirect(row.id));
                            }
                          }}
                        >
                          <Trash2 aria-hidden="true" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>
        )}
      </div>

      <div className="space-y-6">
        <Panel title="Add a redirect">
          <ActionForm action={saveRedirect} resetOnSuccess className="space-y-4">
            <FormError />
            <RedirectFields redirect={null} />
            <input type="hidden" name="is_active" value="on" />
            <SubmitButton variant="brand" size="sm">
              Add redirect
            </SubmitButton>
          </ActionForm>
        </Panel>

        <Panel title="Import from CSV" description="Columns: from, to, status (301 or 302; empty = 301).">
          <ActionForm
            action={importRedirects}
            resetOnSuccess
            onSuccess={(result: RedirectImportResult) => setImportResult(result)}
            className="space-y-4"
          >
            <Field id="redirect-file" label="CSV file">
              <Input
                id="redirect-file"
                name="file"
                type="file"
                accept=".csv,text/csv"
                className="h-auto py-2"
              />
            </Field>
            <Field id="redirect-csv" label="…or paste rows">
              <Textarea
                id="redirect-csv"
                name="csv"
                rows={4}
                placeholder={'from,to,status\n/old-tshirts,/products/t-shirts,301'}
                className="font-mono text-xs md:text-xs"
                spellCheck={false}
              />
            </Field>
            <SubmitButton variant="secondary" size="sm">
              <Upload aria-hidden="true" />
              Import
            </SubmitButton>
          </ActionForm>
          {importResult ? (
            <Alert
              tone={importResult.skipped.length > 0 ? 'warning' : 'success'}
              title={`${importResult.imported} imported, ${importResult.skipped.length} skipped`}
              className="mt-4"
              role="status"
            >
              {importResult.skipped.length > 0 ? (
                <ul className="max-h-48 list-disc space-y-0.5 overflow-y-auto pl-4 text-xs">
                  {importResult.skipped.map((skip) => (
                    <li key={skip.line}>
                      Row {skip.line}: {skip.reason}
                    </li>
                  ))}
                </ul>
              ) : null}
            </Alert>
          ) : null}
        </Panel>
      </div>

      <Dialog open={editing !== null} onOpenChange={(open) => (open ? null : setEditing(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit redirect</DialogTitle>
            <DialogDescription>Changes take effect within a minute.</DialogDescription>
          </DialogHeader>
          {editing ? (
            <ActionForm
              key={editing.id}
              action={saveRedirect}
              onSuccess={() => setEditing(null)}
              className="space-y-4"
            >
              <FormError />
              <RedirectFields redirect={editing} />
              <label className="flex items-center gap-2.5 text-sm font-medium">
                <input
                  type="checkbox"
                  name="is_active"
                  defaultChecked={editing.is_active}
                  className="size-5 accent-[rgb(var(--ink-900))]"
                />
                Active
              </label>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <SubmitButton variant="brand">Save redirect</SubmitButton>
              </div>
            </ActionForm>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
