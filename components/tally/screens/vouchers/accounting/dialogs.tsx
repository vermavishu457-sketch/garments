'use client';

/**
 * Small modal lists used by voucher entry: "List of Voucher Types" (when several
 * types share a base), "Change Mode" (Ctrl+H) and the GST tax analysis (Alt+A).
 */
import { useMemo, useState } from 'react';
import type { Books } from '@/lib/tally/engine/books';
import { taxSummary } from '@/lib/tally/engine/gst';
import { formatAmount } from '@/lib/tally/format';
import type { InventoryEntry, LedgerEntry } from '@/lib/tally/types';
import type { TallyApp } from '../../../core/app';
import { PRIORITY, useKeys } from '../../../core/keys';
import { CloseButton, DialogFrame } from '../../../ui/Dialog';
import { filterOptions, type ListOption } from '../../../ui/ListPopup';

export function PickListDialog({
  title,
  options,
  initialId,
  onDone,
}: {
  title: string;
  options: ListOption[];
  initialId?: string | null;
  onDone: (id: string | undefined) => void;
}) {
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<string | null>(initialId ?? null);
  const filtered = useMemo(() => filterOptions(options, query), [options, query]);
  const selectable = useMemo(() => filtered.filter((o) => !o.header), [filtered]);
  const current = selectable.find((o) => o.id === highlight) ?? selectable[0] ?? null;

  const move = (delta: number) => {
    if (!selectable.length) return;
    const i = current ? selectable.indexOf(current) : 0;
    setHighlight(selectable[Math.max(0, Math.min(selectable.length - 1, i + delta))]!.id);
  };

  useKeys(
    (k) => {
      switch (k.combo) {
        case 'Esc':
          onDone(undefined);
          return true;
        case 'Up':
          move(-1);
          return true;
        case 'Down':
          move(1);
          return true;
        case 'PageUp':
        case 'Home':
          setHighlight(selectable[0]?.id ?? null);
          return true;
        case 'PageDown':
        case 'End':
          setHighlight(selectable[selectable.length - 1]?.id ?? null);
          return true;
        case 'Enter':
          if (current) onDone(current.id);
          return true;
        case 'Backspace':
          setQuery((q) => q.slice(0, -1));
          setHighlight(null);
          return true;
      }
      // Space is not a "char" in the key dispatcher: type it into the name ("cotton pop").
      if (k.combo === 'Space' && query) {
        setQuery((q) => `${q} `);
        setHighlight(null);
        return true;
      }
      if (k.char) {
        setQuery((q) => q + k.char);
        setHighlight(null);
        return true;
      }
      return true;
    },
    { modal: true, priority: PRIORITY.dialog },
  );

  return (
    <div className="t-dialog-backdrop">
      <div className="t-vch-pick" role="dialog" aria-modal="true" aria-label={title} data-testid="t-vch-pick">
        <div className="t-list-title t-vch-pick-title">
          <span>{title}</span>
          <CloseButton onClick={() => onDone(undefined)} />
        </div>
        {query ? <div className="t-vch-pick-query">{query}</div> : null}
        <div className="t-list-items" role="listbox" aria-label={title}>
          {filtered.map((o, i) =>
            o.header ? (
              <div key={`h${i}`} className="t-list-header">
                {o.label}
              </div>
            ) : (
              <div
                key={o.id}
                role="option"
                aria-selected={o === current}
                className={`t-list-item ${o === current ? 'is-active' : ''}`}
                onMouseEnter={() => setHighlight(o.id)}
                onClick={() => onDone(o.id)}
              >
                <span className="t-list-label">{o.label}</span>
                {o.sub ? <span className="t-list-sub">{o.sub}</span> : null}
              </div>
            ),
          )}
          {selectable.length === 0 ? <div className="t-list-empty">No matching entries</div> : null}
        </div>
      </div>
    </div>
  );
}

export function pickFromList(app: TallyApp, title: string, options: ListOption[], initialId?: string | null) {
  return app.openDialog<string>((close) => (
    <PickListDialog title={title} options={options} initialId={initialId} onDone={(id) => close(id)} />
  ));
}

/* --------------------------------------------------------- tax analysis */

function TaxAnalysis({
  books,
  inventory,
  ledgerEntries,
  placeOfSupply,
  onClose,
}: {
  books: Books;
  inventory: InventoryEntry[];
  ledgerEntries: LedgerEntry[];
  placeOfSupply: string;
  onClose: () => void;
}) {
  const rows = useMemo(
    () => taxSummary(books, inventory, ledgerEntries, placeOfSupply),
    [books, inventory, ledgerEntries, placeOfSupply],
  );
  useKeys(
    (k) => {
      if (k.combo === 'Esc' || k.combo === 'Enter' || k.combo === 'Ctrl+A') onClose();
      return true;
    },
    { modal: true, priority: PRIORITY.dialog },
  );
  const total = rows.reduce(
    (t, r) => ({
      taxable: t.taxable + r.taxable,
      cgst: t.cgst + r.cgst,
      sgst: t.sgst + r.sgst,
      igst: t.igst + r.igst,
    }),
    { taxable: 0, cgst: 0, sgst: 0, igst: 0 },
  );
  return (
    <DialogFrame title="Tax Analysis" width={640} onClose={onClose} className="t-vch-taxan">
      <div className="t-vch-taxan-pos">
        Place of supply: <b>{placeOfSupply || 'Not specified'}</b>
      </div>
      <table className="t-vch-taxan-table">
        <thead>
          <tr>
            <th>HSN/SAC</th>
            <th>Rate</th>
            <th>Taxable Value</th>
            <th>CGST</th>
            <th>SGST/UTGST</th>
            <th>IGST</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.hsn}|${r.rate}`}>
              <td>{r.hsn || '—'}</td>
              <td>{r.rate} %</td>
              <td>{formatAmount(r.taxable)}</td>
              <td>{formatAmount(r.cgst, { blankZero: true })}</td>
              <td>{formatAmount(r.sgst, { blankZero: true })}</td>
              <td>{formatAmount(r.igst, { blankZero: true })}</td>
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={6} className="t-muted">
                No taxable lines in this voucher.
              </td>
            </tr>
          ) : null}
        </tbody>
        <tfoot>
          <tr>
            <td>Total</td>
            <td />
            <td>{formatAmount(total.taxable)}</td>
            <td>{formatAmount(total.cgst, { blankZero: true })}</td>
            <td>{formatAmount(total.sgst, { blankZero: true })}</td>
            <td>{formatAmount(total.igst, { blankZero: true })}</td>
          </tr>
        </tfoot>
      </table>
    </DialogFrame>
  );
}

export function showTaxAnalysis(
  app: TallyApp,
  input: { books: Books; inventory: InventoryEntry[]; ledgerEntries: LedgerEntry[]; placeOfSupply: string },
) {
  return app.openDialog<void>((close) => <TaxAnalysis {...input} onClose={() => close()} />);
}
