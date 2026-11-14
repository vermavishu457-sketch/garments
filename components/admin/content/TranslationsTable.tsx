'use client';

import { RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { saveTranslation } from '@/lib/admin/content/translation-actions';
import { cn } from '@/lib/utils';
import { useRun } from './hooks';

export type TranslationRow = {
  key: string;
  namespace: string;
  en: string;
  /** Hindi shipped in the message files; null = not translated there */
  hi: string | null;
  overrideEn: string;
  overrideHi: string;
};

/**
 * One row per UI string: the built-in English / Hindi text and an optional override
 * for each. An empty override means "use the built-in text".
 */
export function TranslationsTable({ rows }: { rows: TranslationRow[] }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-soft">
      <div className="hidden grid-cols-[minmax(0,15rem)_minmax(0,1fr)_minmax(0,1fr)_7rem] gap-4 border-b border-border px-5 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground lg:grid">
        <span>Key</span>
        <span>English</span>
        <span>Hindi</span>
        <span className="sr-only">Actions</span>
      </div>
      <ul className="divide-y divide-border">
        {rows.map((row) => (
          // key includes the saved values so a row resets after the server confirms a change
          <Row key={`${row.key}|${row.overrideEn}|${row.overrideHi}`} row={row} />
        ))}
      </ul>
    </div>
  );
}

function Row({ row }: { row: TranslationRow }) {
  const [en, setEn] = useState(row.overrideEn);
  const [hi, setHi] = useState(row.overrideHi);
  const { run, pending } = useRun();
  const dirty = en.trim() !== row.overrideEn || hi.trim() !== row.overrideHi;
  const overridden = row.overrideEn !== '' || row.overrideHi !== '';
  const id = `tr-${row.key.replace(/[^a-zA-Z0-9]+/g, '-')}`;
  const path = row.key.slice(row.namespace.length + 1);

  return (
    <li className="grid gap-x-4 gap-y-3 px-5 py-4 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_minmax(0,1fr)_7rem]">
      <div className="min-w-0">
        <p className="break-all font-mono text-xs">
          <span className="text-muted-foreground">{row.namespace}.</span>
          {path}
        </p>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {overridden ? <Badge variant="soft">Customised</Badge> : null}
          {row.hi === null && row.overrideHi === '' ? <Badge variant="warning">Hindi missing</Badge> : null}
        </div>
      </div>

      <div className="min-w-0 space-y-1.5">
        <p className="whitespace-pre-line text-sm text-muted-foreground">
          <span className="font-medium text-foreground lg:sr-only">English: </span>
          {row.en}
        </p>
        <Textarea
          id={`${id}-en`}
          value={en}
          onChange={(event) => setEn(event.target.value)}
          aria-label={`English override for ${row.key}`}
          placeholder="Use the built-in text"
          rows={Math.min(5, Math.max(1, Math.ceil(Math.max(en.length, 1) / 48)))}
          maxLength={2000}
          className="min-h-0 py-2"
        />
      </div>

      <div className="min-w-0 space-y-1.5">
        <p
          className={cn(
            'whitespace-pre-line text-sm',
            row.hi === null ? 'italic text-amber-800' : 'text-muted-foreground',
          )}
          lang={row.hi === null ? undefined : 'hi'}
        >
          <span className="font-medium not-italic text-foreground lg:sr-only">Hindi: </span>
          {row.hi ?? 'Not translated yet: Hindi pages show the English text.'}
        </p>
        <Textarea
          id={`${id}-hi`}
          value={hi}
          onChange={(event) => setHi(event.target.value)}
          lang="hi"
          aria-label={`Hindi override for ${row.key}`}
          placeholder={row.hi === null ? 'Add the Hindi text' : 'Use the built-in text'}
          rows={Math.min(5, Math.max(1, Math.ceil(Math.max(hi.length, 1) / 40)))}
          maxLength={2000}
          className="min-h-0 py-2"
        />
      </div>

      <div className="flex items-start gap-1 lg:flex-col lg:items-stretch">
        <Button
          type="button"
          size="sm"
          variant={dirty ? 'brand' : 'secondary'}
          disabled={!dirty}
          loading={pending}
          onClick={() => run(() => saveTranslation({ key: row.key, en, hi }))}
        >
          Save
        </Button>
        {overridden ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              if (
                window.confirm('Remove your custom text and go back to the built-in text for both languages?')
              ) {
                run(() => saveTranslation({ key: row.key, en: '', hi: '' }));
              }
            }}
          >
            <RotateCcw aria-hidden="true" />
            Default
          </Button>
        ) : null}
      </div>
    </li>
  );
}

/** Overrides whose key no longer exists in the message files (safe to remove). */
export function OrphanOverrides({ keys }: { keys: string[] }) {
  const { run, pending } = useRun();
  if (keys.length === 0) return null;
  return (
    <div className="mt-6 rounded-xl border border-border bg-card p-5 text-sm shadow-soft">
      <p className="font-semibold">Unused custom texts</p>
      <p className="mt-1 text-xs text-muted-foreground">
        These keys are no longer used by the site (the text was renamed or removed in an update).
      </p>
      <ul className="mt-3 space-y-1.5">
        {keys.map((key) => (
          <li key={key} className="flex items-center justify-between gap-3">
            <span className="break-all font-mono text-xs">{key}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => run(() => saveTranslation({ key, en: '', hi: '' }))}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
