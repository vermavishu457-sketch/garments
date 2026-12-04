'use client';

/**
 * GST Rate Setup:  report.gst-rate-setup
 *
 * Stock groups → stock items (tree) and the sales / purchase ledgers, with HSN/SAC,
 * taxability, GST rate and where the rate comes from (item / stock group / ledger /
 * company). Enter (or a click on the cell) edits HSN/SAC → Rate in place (amber cell);
 * Enter on the rate keeps the change (amber until saved), Esc drops the line's edit.
 * Alt+S sets an HSN / rate for every item under the selected stock group. Ctrl+A saves
 * all changes (store.putMany, everything else on the master kept); Esc asks "Quit?" when
 * there are unsaved changes.
 */
import { useMemo, useState } from 'react';
import {
  applyRateEdit,
  groupRateInfo,
  itemRateInfo,
  itemsUnderGroup,
  ledgerRateInfo,
  type RateEdit,
  type RateInfo,
} from '@/lib/tally/engine/gst-returns';
import { round2 } from '@/lib/tally/format';
import type { Ledger, StockGroup, StockItem, TallyRecord, Taxability } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { PRIORITY, useKeys } from '../../core/keys';
import { DialogFrame } from '../../ui/Dialog';
import { NumberInput, TextInput, TForm } from '../../ui/Form';
import {
  chooseView,
  CompanyCaption,
  GST_REPORT_VIEWS,
  Spaced,
  tableExport,
  useReportKeys,
  useTableState,
  VTable,
  type VColumn,
  type VRow,
} from './shared';

type Kind = 'group' | 'item' | 'ledger';

interface Line {
  key: string;
  kind: Kind | 'header';
  id: string;
  name: string;
  level: number;
}

interface Editing {
  id: string;
  field: 'hsn' | 'rate';
  hsn: string;
  rate: string;
  /** Values the inputs started with (unchanged text → no edit for that field). */
  hsn0: string;
  rate0: string;
}

const TAXABILITY: Record<Taxability, string> = {
  taxable: 'Taxable',
  exempt: 'Exempt',
  'nil-rated': 'Nil Rated',
  'non-gst': 'Non-GST',
};

const COLUMNS: VColumn[] = [
  { key: 'name', label: <Spaced>Particulars</Spaced>, exportLabel: 'Particulars' },
  { key: 'hsn', label: 'HSN/SAC', width: 110, align: 'left', rule: true },
  { key: 'tax', label: 'Taxability', width: 100, align: 'left', rule: true },
  { key: 'rate', label: 'GST Rate', width: 90, rule: true },
  { key: 'source', label: 'Rate from', width: 210, align: 'left', rule: true },
];

function rateText(r: number | null): string {
  return r === null ? '' : `${round2(r)} %`;
}

function parseRate(s: string): number | null | 'bad' {
  const t = s.replace('%', '').trim();
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n > 100) return 'bad';
  return round2(n);
}

/** The edit an editing line produces (null → nothing changed), or the problem with it. */
function editOf(
  ed: Editing,
  prev: RateEdit | undefined,
): { edit: RateEdit | null } | { error: string; field: 'hsn' | 'rate' } {
  const hsn = ed.hsn.trim();
  if (hsn && !/^\d{2,8}$/.test(hsn)) return { error: 'HSN/SAC must be 2 to 8 digits.', field: 'hsn' };
  const rate = parseRate(ed.rate);
  if (rate === 'bad') return { error: 'GST rate must be a number between 0 and 100.', field: 'rate' };
  const edit: RateEdit = { ...(prev ?? {}) };
  if (hsn !== ed.hsn0.trim()) edit.hsn = hsn;
  if (ed.rate.trim() !== ed.rate0.trim()) edit.rate = rate;
  return { edit: edit.hsn === undefined && edit.rate === undefined ? null : edit };
}

export function GstRateSetupScreen() {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const table = useTableState();
  const [edits, setEdits] = useState<Map<string, RateEdit>>(() => new Map());
  const [editing, setEditing] = useState<Editing | null>(null);

  const lines = useMemo<Line[]>(() => {
    const out: Line[] = [];
    const children = books.stockGroupChildren();
    const walk = (gid: string, level: number) => {
      for (const c of children.get(gid) ?? []) {
        out.push({ key: `g:${c}`, kind: 'group', id: c, name: books.stockGroups.get(c)!.data.name, level });
        walk(c, level + 1);
        for (const i of books.itemsInStockGroup(c))
          out.push({
            key: `i:${i}`,
            kind: 'item',
            id: i,
            name: books.stockItems.get(i)!.data.name,
            level: level + 1,
          });
      }
    };
    if (books.stockItems.size || books.stockGroups.size) {
      out.push({ key: 'h:stock', kind: 'header', id: '', name: 'Stock Groups and Stock Items', level: 0 });
      walk('', 1);
      for (const i of books.itemsInStockGroup(''))
        out.push({ key: `i:${i}`, kind: 'item', id: i, name: books.stockItems.get(i)!.data.name, level: 1 });
    }
    for (const [label, groupName] of [
      ['Sales Ledgers', 'Sales Accounts'],
      ['Purchase Ledgers', 'Purchase Accounts'],
    ] as const) {
      const g = books.groupByName(groupName);
      const list = g
        ? books
            .ledgersUnder(g.id)
            .map((id) => books.ledgers.get(id))
            .filter((l): l is TallyRecord<'ledger'> => Boolean(l))
            .sort((a, b) => a.data.name.localeCompare(b.data.name))
        : [];
      if (!list.length) continue;
      out.push({ key: `h:${groupName}`, kind: 'header', id: '', name: label, level: 0 });
      for (const l of list)
        out.push({ key: `l:${l.id}`, kind: 'ledger', id: l.id, name: l.data.name, level: 1 });
    }
    return out;
  }, [books]);

  const lineByKey = useMemo(() => new Map(lines.map((l) => [l.key, l])), [lines]);

  /** Effective details of every line with the unsaved edits applied (not recomputed while typing). */
  const infos = useMemo(() => {
    const m = new Map<string, RateInfo>();
    for (const l of lines) {
      if (l.kind === 'group') m.set(l.key, groupRateInfo(books, l.id, edits));
      else if (l.kind === 'item') m.set(l.key, itemRateInfo(books, l.id, edits));
      else if (l.kind === 'ledger') m.set(l.key, ledgerRateInfo(books, l.id, edits));
    }
    return m;
  }, [lines, books, edits]);

  const startEdit = (l: Line | undefined, field: 'hsn' | 'rate' = 'hsn') => {
    if (!l || l.kind === 'header') return;
    if (editing && editing.id !== l.id) {
      // Clicking another line keeps the change made on this one.
      const next = withEditing();
      if (!next) return;
      setEdits(next);
    }
    const info = infos.get(l.key);
    const hsn = info?.hsn ?? '';
    const rate = info?.rate === null || info?.rate === undefined ? '' : String(info.rate);
    setEditing({ id: l.id, field, hsn, rate, hsn0: hsn, rate0: rate });
  };

  /** Edits including the line being edited; null (and a message) when that line is invalid. */
  const withEditing = (): Map<string, RateEdit> | null => {
    const next = new Map(edits);
    if (!editing) return next;
    const r = editOf(editing, next.get(editing.id));
    if ('error' in r) {
      app.notify(r.error, 'error');
      setEditing({ ...editing, field: r.field });
      return null;
    }
    if (r.edit) next.set(editing.id, r.edit);
    else next.delete(editing.id);
    return next;
  };

  const commit = () => {
    const next = withEditing();
    if (!next) return;
    setEdits(next);
    setEditing(null);
  };

  const save = () => {
    const all = withEditing();
    if (!all) return;
    if (!all.size) {
      setEditing(null);
      app.notify('There are no changes to save.', 'info');
      return;
    }
    const records: TallyRecord[] = [];
    for (const [id, edit] of all) {
      const rec = app.store.get(id) as
        TallyRecord<'stockItem'> | TallyRecord<'stockGroup'> | TallyRecord<'ledger'> | undefined;
      if (!rec) continue;
      records.push({
        ...rec,
        data: applyRateEdit(rec.data as StockItem | StockGroup | Ledger, edit),
      } as TallyRecord);
    }
    app.store.putMany(records);
    setEdits(new Map());
    setEditing(null);
    app.notify(`Saved the GST details of ${records.length} master(s).`, 'success');
  };

  const setForGroup = (row: VRow | null) => {
    const l = row ? lineByKey.get(row.key) : undefined;
    const groupId =
      l?.kind === 'group' ? l.id : l?.kind === 'item' ? books.stockItems.get(l.id)?.data.groupId : null;
    const group = groupId ? lineByKey.get(`g:${groupId}`) : undefined;
    if (!group) {
      app.notify('Select a stock group first.', 'info');
      return;
    }
    const info = groupRateInfo(books, group.id, edits);
    const items = itemsUnderGroup(books, group.id);
    void app
      .openDialog<{ hsn: string; rate: number | null }>((close) => (
        <SetGroupDialog
          group={group.name}
          count={items.length}
          hsn={info.hsn}
          rate={info.rate}
          onDone={(v) => close(v)}
        />
      ))
      .then((v) => {
        if (!v) return;
        const next = new Map(edits);
        for (const id of [group.id, ...items])
          next.set(id, { ...(next.get(id) ?? {}), hsn: v.hsn, rate: v.rate });
        setEdits(next);
        app.notify(
          `HSN/SAC and rate set for ${group.name} and ${items.length} item(s) under it. Press Ctrl+A to save.`,
          'info',
        );
      });
  };

  const quit = () => {
    if (!edits.size && !editing) {
      nav.pop();
      return;
    }
    void app.confirm('Quit?', { defaultYes: false }).then((yes) => yes && nav.pop());
  };

  // In-place editing keys (the input has focus; the table is inactive meanwhile).
  useKeys(
    (k) => {
      if (!editing) return false;
      switch (k.combo) {
        case 'Enter':
        case 'Tab':
          if (editing.field === 'hsn') setEditing({ ...editing, field: 'rate' });
          else commit();
          return true;
        case 'Shift+Tab':
        case 'Backspace':
          if (k.combo === 'Backspace' && (editing.field !== 'rate' || editing.rate !== '')) return false;
          if (editing.field === 'rate') setEditing({ ...editing, field: 'hsn' });
          return true;
        case 'Esc':
          setEditing(null);
          return true;
        case 'Ctrl+A':
          save();
          return true;
        case 'Up':
        case 'Down':
          return true;
      }
      return false;
    },
    { priority: PRIORITY.field, active: Boolean(editing) },
  );

  useReportKeys({
    'Ctrl+A': save,
    Esc: quit,
    'Ctrl+H': () =>
      chooseView(
        app,
        nav,
        'Change View',
        GST_REPORT_VIEWS.filter((v) => v.screen !== 'report.gst-rate-setup'),
        'replace',
      ),
  });

  const rows: VRow[] = lines.map((l) => {
    if (l.kind === 'header') return { key: l.key, cells: { name: l.name }, bold: true };
    const info = infos.get(l.key)!;
    const e = edits.get(l.id);
    const cell = (field: 'hsn' | 'rate', text: string) => {
      if (editing && editing.id === l.id && editing.field === field) {
        return (
          <input
            key={field}
            className="t-agst-cell-input"
            autoFocus
            value={field === 'hsn' ? editing.hsn : editing.rate}
            inputMode={field === 'rate' ? 'decimal' : 'numeric'}
            aria-label={field === 'hsn' ? 'HSN/SAC' : 'GST Rate'}
            data-testid={`t-rate-edit-${field}`}
            onChange={(ev) => setEditing({ ...editing, [field]: ev.target.value })}
            onFocus={(ev) => ev.target.select()}
          />
        );
      }
      const changed = e && (field === 'hsn' ? e.hsn !== undefined : e.rate !== undefined);
      return (
        <span
          className={changed ? 't-agst-changed' : undefined}
          style={{ display: 'block', cursor: 'text', minHeight: '1em' }}
          onClick={() => startEdit(l, field)}
        >
          {text || ' '}
        </span>
      );
    };
    const item = l.kind === 'item' ? books.stockItems.get(l.id)?.data : undefined;
    const taxability = info.taxability
      ? TAXABILITY[info.taxability]
      : item && !item.gstApplicable
        ? 'Not Applicable'
        : '';
    return {
      key: l.key,
      level: l.level,
      bold: l.kind === 'group',
      cells: {
        name: l.name,
        hsn: cell('hsn', info.hsn),
        tax: taxability,
        rate: cell('rate', rateText(info.rate)),
        source: <span className="t-agst-source">{info.sourceLabel}</span>,
      },
      raw: { name: l.name, hsn: info.hsn, tax: taxability, rate: info.rate, source: info.sourceLabel },
      onEnter: () => startEdit(l),
    };
  });

  useButtons([
    { key: 'F3', label: 'Company' },
    { key: 'Alt+S', label: 'Set for Items of Group' },
    { key: 'Ctrl+H', label: 'Change View' },
    { key: 'Ctrl+A', label: 'Accept', disabled: !edits.size && !editing },
    { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' },
    { key: 'Enter', label: 'Alter', bar: 'bottom' },
    { key: 'Space', label: 'Select', bar: 'bottom' },
    { key: 'Ctrl+R', label: 'Remove Line', bar: 'bottom' },
    { key: 'Ctrl+U', label: 'Restore Line', bar: 'bottom', disabled: !table.hidden.length },
  ]);
  useReportExport(() => tableExport('GST Rate Setup', books.data.name, COLUMNS, rows));

  return (
    <div className="t-agst-screen" data-testid="t-rate-setup">
      <div className="t-agst-strip">
        <span>
          Unsaved changes : <b data-testid="t-rate-pending">{edits.size}</b>
        </span>
        <span className="t-agst-note">
          Enter: Alter HSN/SAC and Rate · Alt+S: Set for all items under the group · Ctrl+A: Save
        </span>
      </div>
      <div className="t-agst-body">
        <VTable
          columns={COLUMNS}
          rows={rows}
          state={table}
          active={!editing}
          captionRight={
            <CompanyCaption
              sub="GST Rate Setup"
              period={`GSTIN/UIN: ${books.data.gstin || 'Not specified'}`}
            />
          }
          onKey={(combo, row) => {
            if (combo === 'Alt+S') {
              setForGroup(row);
              return true;
            }
            return false;
          }}
          testId="t-rate-table"
        />
      </div>
    </div>
  );
}

function SetGroupDialog({
  group,
  count,
  hsn,
  rate,
  onDone,
}: {
  group: string;
  count: number;
  hsn: string;
  rate: number | null;
  onDone: (v: { hsn: string; rate: number | null } | undefined) => void;
}) {
  const [h, setH] = useState(hsn);
  const [r, setR] = useState<number | null>(rate);
  return (
    <DialogFrame title="Set GST Details for Items" width={480} onClose={() => onDone(undefined)}>
      <div style={{ marginBottom: 'calc(var(--t-u) * 6)' }}>
        Stock Group: <b>{group}</b> ({count} item{count === 1 ? '' : 's'} under it)
      </div>
      <TForm
        onAccept={() => onDone({ hsn: h.trim(), rate: r })}
        onQuit={() => onDone(undefined)}
        dirty={h !== hsn || r !== rate}
        testId="t-rate-group-form"
      >
        <TextInput
          label="HSN/SAC"
          labelWidth={200}
          value={h}
          onChange={setH}
          validate={(v) =>
            v.trim() && !/^\d{2,8}$/.test(v.trim()) ? 'HSN/SAC must be 2 to 8 digits.' : null
          }
          testId="t-rate-group-hsn"
        />
        <NumberInput
          label="GST Rate (%)"
          labelWidth={200}
          value={r}
          onChange={setR}
          min={0}
          max={100}
          testId="t-rate-group-rate"
        />
      </TForm>
    </DialogFrame>
  );
}
