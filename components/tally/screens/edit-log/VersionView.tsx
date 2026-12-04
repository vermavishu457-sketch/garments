'use client';

/**
 * report.edit-log-version { recordId, version, compare? } — one version of a voucher or master,
 * READ-ONLY, in the normal voucher layout (vouchers.css .t-vch*) or master layout (.t-mform),
 * under a banner naming the version. Alt+C "Compare with Current" highlights what changed
 * since (fields, and lines matched by id: changed / removed later / added later).
 * PgUp / PgDn step to the previous / next version; Esc goes back to the record's Edit Log.
 */
import { useMemo, useState, type ReactNode } from 'react';
import type { Books } from '@/lib/tally/engine/books';
import { formatAmount, formatDate, formatDrCr, formatQty, weekday } from '@/lib/tally/format';
import {
  changedFields,
  changedLines,
  logByRecord,
  versionsOf,
  type VersionRow,
} from '@/lib/tally/store/edit-log';
import type { TallyStore } from '@/lib/tally/store/store';
import type { BillAllocation, InventoryEntry, Kind, LedgerEntry, Voucher } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally, useTitle } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import { FieldRow } from '../../ui/Form';
import {
  actionLabel,
  changedText,
  fieldLabel,
  fieldText,
  KIND_ONE,
  masterFields,
  masterName,
  stamp,
} from './logic';
import './edit-log.css';

export interface VersionParams {
  recordId: string;
  version: number;
  compare?: boolean;
}

const NONE: ReadonlySet<string> = new Set();

function nameLookup(store: TallyStore) {
  return (id: string) => {
    const r = store.getRow(id);
    return r && !r.deleted ? masterName(r.data) : undefined;
  };
}

/** Title strip of a version view: "Accounting Voucher Display (Version 2)". */
function displayTitle(books: Books, kind: Kind | undefined, data: unknown, version: number): string {
  let what = kind ? `${KIND_ONE[kind]} Display` : 'Edit Log';
  if (kind === 'voucher') {
    const v = data as Voucher | null;
    const base = v ? books.voucherTypes.get(v.voucherTypeId)?.data.base : undefined;
    what =
      base === 'Payroll' || base === 'Attendance'
        ? 'Payroll Voucher Display'
        : v && !v.ledgerEntries?.length && v.inventoryEntries?.length
          ? 'Inventory Voucher Display'
          : 'Accounting Voucher Display';
  }
  return `${what} (Version ${version})`;
}

export function EditLogVersion({ params }: { params: VersionParams }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const entries = logByRecord(app.store, books.companyId).get(params.recordId);
  const live = app.store.get(params.recordId);
  const chain = useMemo(
    () => versionsOf(entries ?? [], live?.data).filter((r) => r.version > 0),
    [entries, live],
  );
  const idx = chain.findIndex((r) => r.version === params.version);
  const row: VersionRow | undefined = chain[idx];
  const kind: Kind | undefined =
    entries?.find((e) => e.data.version > 0)?.data.recordKind ?? live?.kind ?? undefined;
  const [compareOn, setCompare] = useState(Boolean(params.compare));
  const canCompare = Boolean(live && row && !row.isCurrent && row.data);
  const compare = compareOn && canCompare;
  const current = live?.data;

  useTitle(row ? displayTitle(books, kind, row.data, row.version) : 'Edit Log');

  const step = (dir: 1 | -1) => {
    const next = chain[idx + dir];
    if (!next) {
      app.notify(dir < 0 ? 'This is the first version.' : 'This is the last version.');
      return;
    }
    nav.replace('report.edit-log-version', {
      recordId: params.recordId,
      version: next.version,
      compare: compareOn,
    });
  };

  useKeys((k) => {
    switch (k.combo) {
      case 'Alt+C':
        if (canCompare) setCompare((c) => !c);
        else
          app.notify(
            row?.isCurrent ? 'This is the current version.' : 'There is no current version to compare with.',
          );
        return true;
      case 'PageUp':
        step(-1);
        return true;
      case 'PageDown':
        step(1);
        return true;
      case 'Ctrl+Q':
        nav.pop();
        return true;
    }
    return false;
  });

  useButtons([
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'PageUp', label: 'Previous', disabled: idx <= 0 },
    { key: 'PageDown', label: 'Next', disabled: idx < 0 || idx >= chain.length - 1 },
    { key: 'Alt+C', label: compare ? 'Hide Changes' : 'Compare with Current', disabled: !canCompare },
    { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' },
  ]);

  const exportRows = useMemo(() => {
    if (!row?.data) return [];
    const d = row.data as Record<string, unknown>;
    const cur = (current ?? {}) as Record<string, unknown>;
    const nameOf = nameLookup(app.store);
    return masterFields(compare ? { ...cur, ...d } : d).map((k) => [
      fieldLabel(k),
      fieldText(k, d[k], nameOf),
      ...(compare ? [fieldText(k, cur[k], nameOf)] : []),
    ]);
  }, [row, current, compare, app.store]);
  useReportExport(() => ({
    title: row ? displayTitle(books, kind, row.data, row.version) : 'Edit Log',
    subtitle: row ? bannerText(row, chain.length) : '',
    columns: ['Field', `Version ${row?.version ?? ''}`, ...(compare ? ['Current'] : [])],
    rows: exportRows,
  }));

  if (!row || !row.data) {
    return (
      <div className="t-rb-screen" data-testid="t-edit-log-version">
        <div className="t-el-banner" role="note">
          This version is not available.
        </div>
      </div>
    );
  }

  return (
    <div className="t-rb-screen t-el-page" data-testid="t-edit-log-version" data-version={row.version}>
      <div className="t-el-banner" role="note" data-testid="t-edit-log-banner">
        <b>{bannerText(row, chain.length)}</b>
        <span className="t-el-banner-sub">
          {compare
            ? 'Compared with the current version: what has changed since is highlighted.'
            : row.isCurrent
              ? 'Read only. This is the record as it is now.'
              : 'Read only. Alt+C: Compare with Current.'}
        </span>
      </div>
      <div className="t-el-body">
        {kind === 'voucher' ? (
          <ReadOnlyVoucher
            books={books}
            data={row.data as Voucher}
            current={compare ? (current as Voucher) : null}
          />
        ) : (
          <ReadOnlyMaster
            store={app.store}
            data={row.data as Record<string, unknown>}
            current={compare ? (current as unknown as Record<string, unknown>) : null}
          />
        )}
      </div>
    </div>
  );
}

export function bannerText(row: VersionRow, total: number): string {
  const s = stamp(row.at);
  const what =
    row.action === 'original'
      ? 'Original (before the Edit Log was enabled)'
      : `${actionLabel(row.action)} by ${row.user || 'Guest'} on ${s.date} at ${s.time}`;
  const deleted = row.action === 'delete' ? ' — as it was when deleted' : '';
  return `Version ${row.version} of ${total} · ${what}${deleted}${row.isCurrent ? ' · Current' : ''}`;
}

/* ================================================================ voucher */

function sumAbs(lines: { amount: number }[]): number {
  return Math.round(lines.reduce((s, l) => s + Math.abs(l.amount), 0) * 100) / 100;
}

const BILL_TYPE: Record<BillAllocation['type'], string> = {
  new: 'New Ref',
  agst: 'Agst Ref',
  advance: 'Advance',
  'on-account': 'On Account',
};

type Mark = 'changed' | 'removed' | 'added' | null;

function markClass(m: Mark): string {
  return m === 'changed'
    ? 't-el-changed'
    : m === 'removed'
      ? 't-el-removed'
      : m === 'added'
        ? 't-el-added'
        : '';
}

function markNote(m: Mark): ReactNode {
  return m === 'removed' ? (
    <span className="t-el-note">(removed later)</span>
  ) : m === 'added' ? (
    <span className="t-el-note">(added later)</span>
  ) : null;
}

export function ReadOnlyVoucher({
  books,
  data,
  current,
}: {
  books: Books;
  data: Voucher;
  /** When set, differences from this (current) version are highlighted. */
  current: Voucher | null;
}) {
  const vt = books.voucherTypes.get(data.voucherTypeId);
  const base = vt?.data.base ?? 'Journal';
  const useDrCr = books.data.config.useDrCr;
  const ledgerName = (id: string | null | undefined) =>
    id ? (books.ledgers.get(id)?.data.name ?? '(deleted ledger)') : '';
  const fields = current ? changedFields(data, current) : NONE;
  const lines = current ? changedLines(data.ledgerEntries, current.ledgerEntries) : null;
  const items = current ? changedLines(data.inventoryEntries, current.inventoryEntries) : null;
  const lineMark = (id: string): Mark =>
    lines ? (lines.removed.has(id) ? 'removed' : lines.changed.has(id) ? 'changed' : null) : null;
  const itemMark = (id: string): Mark =>
    items ? (items.removed.has(id) ? 'removed' : items.changed.has(id) ? 'changed' : null) : null;
  const ch = (key: string) => (fields.has(key) ? 't-el-changed' : '');
  const now = (key: string, text: string) =>
    fields.has(key) ? <span className="t-el-now">now: {text || '(blank)'}</span> : null;

  const partyId = data.partyLedgerId ?? null;
  const itemLedgers = new Set(data.inventoryEntries.map((e) => e.ledgerId).filter(Boolean) as string[]);
  const hasItems = data.inventoryEntries.length > 0;
  const layout: 'single' | 'item' | 'inv' | 'double' =
    data.mode === 'single-entry' && partyId
      ? 'single'
      : hasItems
        ? 'item'
        : data.mode === 'accounting-invoice' && partyId
          ? 'inv'
          : 'double';
  const colsClass =
    layout === 'single'
      ? 't-vg-single'
      : layout === 'double'
        ? 't-vg-double'
        : layout === 'item'
          ? 't-vg-item'
          : 't-vg-inv';
  const partyEntry = partyId ? data.ledgerEntries.find((e) => e.ledgerId === partyId) : undefined;
  const otherLines = data.ledgerEntries.filter(
    (e) =>
      (layout === 'double' || e.ledgerId !== partyId) && !(layout === 'item' && itemLedgers.has(e.ledgerId)),
  );
  const addedLines =
    lines?.added.filter(
      (e) =>
        (layout === 'double' || e.ledgerId !== partyId) &&
        !(layout === 'item' && itemLedgers.has(e.ledgerId)),
    ) ?? [];

  const details = (l: LedgerEntry) => (
    <>
      {l.billAllocations?.map((b, i) => (
        <div key={`b${i}`} className="t-vch-alloc t-vch-span">
          <span className="t-vch-alloc-type">{BILL_TYPE[b.type]}</span>
          <b className="t-vch-alloc-name">{b.type === 'on-account' ? '' : b.name}</b>
          <span className="t-vch-alloc-amt">{formatDrCr(b.amount)}</span>
        </div>
      ))}
      {l.costAllocations?.map((c, i) => (
        <div key={`c${i}`} className="t-vch-alloc t-vch-span">
          <b className="t-vch-alloc-name">{books.costCentres.get(c.costCentreId)?.data.name ?? ''}</b>
          <span className="t-vch-alloc-amt">{formatDrCr(c.amount)}</span>
        </div>
      ))}
      {l.instrumentNo || l.transactionType ? (
        <div className="t-vch-alloc t-vch-span">
          <span className="t-vch-alloc-type">{l.transactionType ?? ''}</span>
          <b className="t-vch-alloc-name">{l.instrumentNo ?? ''}</b>
          <span className="t-vch-alloc-amt">{l.instrumentDate ? formatDate(l.instrumentDate) : ''}</span>
        </div>
      ) : null}
      {l.narration ? (
        <div className="t-vch-linenarr t-vch-span">
          <span className="t-vch-sub-lbl">Narration</span>
          <span className="t-vch-colon">:</span>
          <span>{l.narration}</span>
        </div>
      ) : null}
    </>
  );

  const partySign = partyEntry ? Math.sign(partyEntry.amount) : 0;
  const lineRow = (l: LedgerEntry, mark: Mark) => {
    const cls = `t-vch-row ${markClass(mark)}`;
    const name = (
      <span className="t-vch-cell t-vch-name t-el-val">
        {ledgerName(l.ledgerId)} {markNote(mark)}
      </span>
    );
    if (layout === 'double') {
      const dr = l.amount >= 0;
      return (
        <div key={l.id} className={cls} data-el-line={l.id}>
          <span className="t-vch-cell t-vch-side-cell">
            {useDrCr ? (dr ? 'Dr' : 'Cr') : dr ? 'By' : 'To'}
          </span>
          {name}
          <span className="t-vch-cell is-num t-el-val">{dr ? formatAmount(l.amount) : ''}</span>
          <span className="t-vch-cell is-num t-el-val">{dr ? '' : formatAmount(-l.amount)}</span>
          {details(l)}
        </div>
      );
    }
    if (layout === 'single') {
      return (
        <div key={l.id} className={cls} data-el-line={l.id}>
          {name}
          <span className="t-vch-cell is-num t-el-val">{formatAmount(Math.abs(l.amount))}</span>
          {details(l)}
        </div>
      );
    }
    const deduct = partySign !== 0 && Math.sign(l.amount) === partySign;
    return (
      <div key={l.id} className={`${cls} t-vch-invrow`} data-el-line={l.id}>
        {name}
        <span className="t-vch-cell is-num t-vch-rate">{l.rate ? `${l.rate} %` : ''}</span>
        <span className="t-vch-cell t-vch-per" />
        <span className="t-vch-cell is-num t-el-val">
          {deduct ? '(-)' : ''}
          {formatAmount(Math.abs(l.amount))}
        </span>
        {layout === 'inv' ? details(l) : null}
      </div>
    );
  };

  const itemRow = (e: InventoryEntry, mark: Mark) => {
    const item = books.stockItems.get(e.stockItemId)?.data;
    const unitId = e.perUnitId ?? item?.unitId;
    const unit = books.unitSymbol(unitId);
    return (
      <div key={e.id} className={`t-vch-row ${markClass(mark)}`} data-el-item={e.id}>
        <span className="t-vch-cell t-vch-name t-el-val">
          {item?.name ?? '(deleted item)'}
          {e.batch ? <span className="t-el-note">Batch: {e.batch}</span> : null} {markNote(mark)}
        </span>
        <span className="t-vch-cell is-num t-el-val">
          {formatQty(e.qty, unit, books.unitDecimals(unitId))}
        </span>
        <span className="t-vch-cell is-num t-el-val">{e.rate ? formatAmount(e.rate) : ''}</span>
        <span className="t-vch-cell t-vch-per">{unit}</span>
        <span className="t-vch-cell is-num t-el-val">{formatAmount(e.amount)}</span>
      </div>
    );
  };

  const captions =
    layout === 'single' ? (
      <>
        <span className="t-vch-cap">Particulars</span>
        <span className="t-vch-cap is-num">Amount</span>
      </>
    ) : layout === 'double' ? (
      <>
        <span />
        <span className="t-vch-cap">Particulars</span>
        <span className="t-vch-cap is-num">Debit</span>
        <span className="t-vch-cap is-num">Credit</span>
      </>
    ) : layout === 'item' ? (
      <>
        <span className="t-vch-cap">Name of Item</span>
        <span className="t-vch-cap is-num">Quantity</span>
        <span className="t-vch-cap is-num">Rate</span>
        <span className="t-vch-cap is-per">per</span>
        <span className="t-vch-cap is-num">Amount</span>
      </>
    ) : (
      <>
        <span className="t-vch-cap">Particulars</span>
        <span className="t-vch-cap is-num">Rate</span>
        <span className="t-vch-cap is-per">per</span>
        <span className="t-vch-cap is-num">Amount</span>
      </>
    );

  const sources = data.inventoryEntries.filter((e) => !e.inward);
  const dests = data.inventoryEntries.filter((e) => e.inward);
  const splitItems = data.mode === 'inventory' && sources.length > 0 && dests.length > 0;
  const itemsTotal = Math.round(data.inventoryEntries.reduce((s, e) => s + e.amount, 0) * 100) / 100;
  const units = new Set(
    data.inventoryEntries.map((e) => e.perUnitId ?? books.stockItems.get(e.stockItemId)?.data.unitId ?? ''),
  );
  const qtyUnit = units.size === 1 ? [...units][0]! : null;
  const qtyTotal =
    qtyUnit !== null && data.mode !== 'inventory'
      ? formatQty(
          data.inventoryEntries.reduce((s, e) => s + e.qty, 0),
          books.unitSymbol(qtyUnit),
          books.unitDecimals(qtyUnit),
        )
      : '';

  let totals: ReactNode;
  if (layout === 'double') {
    const dr = data.ledgerEntries.reduce((s, l) => s + (l.amount > 0 ? l.amount : 0), 0);
    const cr = data.ledgerEntries.reduce((s, l) => s + (l.amount < 0 ? -l.amount : 0), 0);
    totals = (
      <>
        <span className="t-vch-total is-num">{formatAmount(dr, { blankZero: true })}</span>
        <span className="t-vch-total is-num">{formatAmount(cr, { blankZero: true })}</span>
      </>
    );
  } else {
    const total = partyEntry
      ? Math.abs(partyEntry.amount)
      : layout === 'single'
        ? sumAbs(otherLines)
        : itemsTotal;
    totals =
      layout === 'item' ? (
        <>
          <span className="t-vch-total is-num t-vch-total-qty">{qtyTotal}</span>
          <span className="t-vch-total-gap" />
          <span className="t-vch-total is-num" data-testid="t-el-total">
            {formatAmount(total, { blankZero: true })}
          </span>
        </>
      ) : (
        <span className="t-vch-total is-num" data-testid="t-el-total">
          {formatAmount(total, { blankZero: true })}
        </span>
      );
  }

  const field = (label: string, key: string, text: string) => (
    <div className={`t-vch-field ${ch(key)}`}>
      <span className="t-vch-lbl">{label}</span>
      <span className="t-vch-colon">:</span>
      <span className="t-vch-val">
        {text}
        {now(key, key === 'partyLedgerId' ? ledgerName(current?.partyLedgerId) : '')}
      </span>
    </div>
  );

  return (
    <div
      className={`t-vch t-vch--${base.toLowerCase().replace(/\s+/g, '-')} t-el-vch`}
      data-testid="t-el-voucher"
    >
      <div className={`t-vch-body ${colsClass}`}>
        <div className="t-vch-head">
          <span className="t-vch-type">{vt?.data.name ?? base}</span>
          {data.number ? (
            <span className={`t-vch-no ${ch('number')}`}>
              <span className="t-vch-no-label">No.</span>
              <b className="t-vch-no-value" data-testid="t-el-number">
                {data.number}
              </b>
              {now('number', current?.number ?? '')}
            </span>
          ) : null}
          <span className="t-vch-flags">
            {data.isOptional ? <span className="t-vch-flag">Optional</span> : null}
            {data.isPostDated ? <span className="t-vch-flag">Post-Dated</span> : null}
            {data.isCancelled ? <span className="t-vch-flag is-cancelled">Cancelled</span> : null}
            {current && fields.has('isCancelled') ? (
              <span className="t-el-now">now: {current.isCancelled ? 'Cancelled' : 'Not cancelled'}</span>
            ) : null}
          </span>
          {data.reference || fields.has('reference') ? (
            <span className={`t-vch-ref ${ch('reference')}`}>
              <span className="t-vch-ref-lbl">Ref.</span>
              <span className="t-vch-colon">:</span>
              <b>{data.reference}</b>
              {now('reference', current?.reference ?? '')}
            </span>
          ) : null}
          <span className={`t-vch-date ${ch('date')}`} data-testid="t-el-date">
            <b>{formatDate(data.date)}</b>
            <span>{weekday(data.date)}</span>
            {now('date', current ? formatDate(current.date) : '')}
          </span>
        </div>
        {data.isCancelled ? (
          <div className="t-vch-cancelled">This voucher is cancelled. It does not affect the books.</div>
        ) : null}
        {layout === 'single' || ((layout === 'inv' || layout === 'item') && partyId) ? (
          <div className="t-vch-top">
            {field(layout === 'single' ? 'Account' : 'Party A/c name', 'partyLedgerId', ledgerName(partyId))}
            {layout === 'item' && itemLedgers.size ? (
              <div className="t-vch-field">
                <span className="t-vch-lbl">{base === 'Purchase' ? 'Purchase ledger' : 'Sales ledger'}</span>
                <span className="t-vch-colon">:</span>
                <span className="t-vch-val">{ledgerName([...itemLedgers][0])}</span>
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="t-vch-grid">
          <div className="t-vch-row t-vch-caps">{captions}</div>
          <div className="t-vch-rows">
            {layout === 'item' ? (
              <>
                {splitItems ? <div className="t-el-subcap">Source (Consumption)</div> : null}
                {(splitItems ? sources : data.inventoryEntries).map((e) => itemRow(e, itemMark(e.id)))}
                {splitItems ? <div className="t-el-subcap">Destination (Production)</div> : null}
                {splitItems ? dests.map((e) => itemRow(e, itemMark(e.id))) : null}
                {items?.added.map((e) => itemRow(e, 'added'))}
                {otherLines.length || addedLines.length ? (
                  <>
                    <div className="t-vch-row t-vch-subtotal">
                      <span className="t-vch-subtotal-amt is-num">{formatAmount(itemsTotal)}</span>
                    </div>
                    <div className="t-vch-inv">
                      {otherLines.map((l) => lineRow(l, lineMark(l.id)))}
                      {addedLines.map((l) => lineRow(l, 'added'))}
                    </div>
                  </>
                ) : null}
              </>
            ) : (
              <>
                {otherLines.map((l) => lineRow(l, lineMark(l.id)))}
                {addedLines.map((l) => lineRow(l, 'added'))}
              </>
            )}
          </div>
        </div>
        <div className="t-vch-row t-vch-foot">
          <span className={`t-vch-narr ${ch('narration')}`}>
            <span className="t-vch-narr-lbl">Narration:</span>
            <span className="t-el-narr" data-testid="t-el-narration">
              {data.narration ?? ''}
            </span>
            {now('narration', current?.narration ?? '')}
          </span>
          {totals}
        </div>
      </div>
    </div>
  );
}

/* ================================================================= master */

export function ReadOnlyMaster({
  store,
  data,
  current,
}: {
  store: TallyStore;
  data: Record<string, unknown>;
  current: Record<string, unknown> | null;
}) {
  const nameOf = nameLookup(store);
  const keys = masterFields(current ? { ...current, ...data } : data);
  const changed = current ? changedFields(data, current) : NONE;
  return (
    <div className="t-mform is-display t-el-master" data-testid="t-el-master">
      <div className="t-mform-body">
        <div className="t-mform-col">
          {keys.map((k) => (
            <FieldRow
              key={k}
              label={fieldLabel(k)}
              className={`t-el-field ${changed.has(k) ? 't-el-changed' : ''}`}
            >
              <span data-el-field={k}>{fieldText(k, data[k], nameOf)}</span>
              {changed.has(k) && current ? (
                <span className="t-el-now is-block">
                  now: {changedText(k, data[k], current[k], nameOf) || '(blank)'}
                </span>
              ) : null}
            </FieldRow>
          ))}
        </div>
      </div>
    </div>
  );
}
