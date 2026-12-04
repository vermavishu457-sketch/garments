'use client';

/**
 * Chart of Accounts lists (`<kind>.list`): Groups as an indented tree under
 * "♦ Primary", Ledgers grouped under their group, Voucher Types under their
 * base type, and simple lists for the other accounting masters.
 *
 * Keys: Up/Down/PageUp/PageDown/Home/End move the bar · Enter opens the
 * alteration · Alt+C creates · typing filters (Backspace / Esc clear) · Esc back.
 * Rows are windowed, so thousands of ledgers stay instant.
 */
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { formatAmount, formatDate, formatDrCr } from '@/lib/tally/format';
import { useBooks, useButtons, useList, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import { PRIMARY_LABEL } from './common';
import { groupTreeRows, KIND_LABEL, type AccountingMasterKind } from './logic';
import './masters.css';

const OVERSCAN = 10;

export interface ChartRow {
  key: string;
  level: number;
  /** Search text (the name). */
  name: string;
  /** Enter / double-click opens this master's alteration. */
  open?: { kind: AccountingMasterKind; id: string };
  bold?: boolean;
  italic?: boolean;
  muted?: boolean;
}

export interface ChartColumn {
  label: string;
  /** Width in em (scales with the window font); omit for the flexible column. */
  width?: number;
  align?: 'left' | 'right';
}

export function ChartList({
  caption,
  columns,
  rows,
  cells,
  createKind,
  testId,
}: {
  caption: string;
  columns: ChartColumn[];
  rows: ChartRow[];
  /** Cell contents for a row (called for visible rows only). */
  cells: (row: ChartRow) => ReactNode[];
  createKind: AccountingMasterKind;
  testId?: string;
}) {
  const app = useTally();
  const nav = useNav();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [cursorKey, setCursorKey] = useState<string | null>(null);
  // Row pitch follows the shell's scaled --t-row (measured with a probe element).
  const [view, setView] = useState({ top: 0, height: 600, rowH: 20 });
  const probeRef = useRef<HTMLDivElement>(null);
  const ROW_H = view.rowH;

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.open && r.name.toLowerCase().includes(q)).map((r) => ({ ...r, level: 0 }));
  }, [rows, query]);
  const selectable = useMemo(() => shown.filter((r) => r.open), [shown]);
  const cursor = selectable.find((r) => r.key === cursorKey) ?? selectable[0] ?? null;

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // The observer fires once right after observe(), which takes the first measurement.
    const ro = new ResizeObserver(() =>
      setView({
        top: el.scrollTop,
        height: el.clientHeight,
        rowH: probeRef.current?.getBoundingClientRect().height || 20,
      }),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const reveal = (key: string) => {
    const el = scrollRef.current;
    if (!el) return;
    const idx = shown.findIndex((r) => r.key === key);
    if (idx < 0) return;
    const top = idx * ROW_H;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight;
  };

  const moveTo = (row: ChartRow | undefined) => {
    if (!row) return;
    setCursorKey(row.key);
    reveal(row.key);
  };
  const move = (delta: number) => {
    if (!selectable.length) return;
    const i = cursor ? selectable.indexOf(cursor) : 0;
    moveTo(selectable[Math.max(0, Math.min(selectable.length - 1, i + delta))]);
  };
  const open = (row: ChartRow | null) => {
    if (row?.open) nav.push(`${row.open.kind}.alter`, { id: row.open.id });
  };
  const page = Math.max(1, Math.floor(view.height / ROW_H) - 1);

  useKeys((k) => {
    switch (k.combo) {
      case 'Up':
        move(-1);
        return true;
      case 'Down':
        move(1);
        return true;
      case 'PageUp':
        move(-page);
        return true;
      case 'PageDown':
        move(page);
        return true;
      case 'Home':
      case 'Ctrl+Home':
        moveTo(selectable[0]);
        return true;
      case 'End':
      case 'Ctrl+End':
        moveTo(selectable[selectable.length - 1]);
        return true;
      case 'Enter':
        open(cursor);
        return true;
      case 'Alt+C':
        nav.push(`${createKind}.create`);
        return true;
      case 'Backspace':
        if (!query) return false;
        setQuery((q) => q.slice(0, -1));
        return true;
      case 'Esc':
        if (!query) return false;
        setQuery('');
        return true;
      case 'Space':
        if (!query) return false;
        setQuery((q) => `${q} `);
        return true;
    }
    if (k.char && !k.inInput) {
      setQuery((q) => q + k.char);
      setCursorKey(null);
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
      return true;
    }
    return false;
  });

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Alt+C', label: `Create ${KIND_LABEL[createKind].one}` },
    { key: 'Enter', label: 'Alter' },
  ]);

  useReportExport(() => ({
    title: `Chart of Accounts — ${caption}`,
    subtitle: app.company?.data.name,
    columns: columns.map((c) => c.label),
    rows: shown.map((r) =>
      cells(r).map((c, i) => {
        const text = typeof c === 'string' || typeof c === 'number' ? String(c) : '';
        return i === 0 ? `${'  '.repeat(r.level)}${text}` : text;
      }),
    ),
  }));

  const template = columns.map((c) => (c.width ? `${c.width}em` : 'minmax(0,1fr)')).join(' ');
  const first = Math.max(0, Math.floor(view.top / ROW_H) - OVERSCAN);
  const last = Math.min(shown.length, Math.ceil((view.top + view.height) / ROW_H) + OVERSCAN);
  const visible = shown.slice(first, last);

  return (
    <div className="t-mchart" data-testid={testId}>
      <div className="t-mchart-caption">
        <span className="t-mchart-caption-title">{caption}</span>
        <span className="t-mchart-caption-right">
          {query ? (
            <span className="t-mchart-find" data-testid="t-chart-find">
              Find : {query}
            </span>
          ) : (
            <b>{app.company?.data.name}</b>
          )}
        </span>
      </div>
      <div className="t-mchart-head" style={{ gridTemplateColumns: template }}>
        {columns.map((c) => (
          <div key={c.label} style={{ textAlign: c.align ?? 'left' }}>
            {c.label}
          </div>
        ))}
      </div>
      <div
        className="t-mchart-scroll"
        ref={scrollRef}
        role="grid"
        aria-label={caption}
        onScroll={(e) => {
          const el = e.currentTarget;
          setView((v) => ({ ...v, top: el.scrollTop, height: el.clientHeight }));
        }}
      >
        <div className="t-mchart-probe" ref={probeRef} aria-hidden="true" />
        <div style={{ height: shown.length * ROW_H, position: 'relative' }}>
          {visible.map((r, i) => {
            const isActive = cursor?.key === r.key;
            const c = cells(r);
            return (
              <div
                key={r.key}
                role="row"
                aria-selected={isActive || undefined}
                data-row={r.key}
                className={`t-mchart-row ${isActive ? 'is-active' : ''} ${r.bold ? 'is-bold' : ''} ${r.italic ? 'is-italic' : ''} ${r.muted ? 'is-muted' : ''} ${r.open ? '' : 'is-header'}`}
                style={{ top: (first + i) * ROW_H, gridTemplateColumns: template }}
                onClick={() => {
                  if (!r.open) return;
                  if (isActive) open(r);
                  else setCursorKey(r.key);
                }}
                onDoubleClick={() => open(r)}
              >
                {columns.map((col, ci) => (
                  <div
                    key={col.label}
                    role="gridcell"
                    style={{
                      textAlign: col.align ?? 'left',
                      paddingLeft: ci === 0 ? `calc(6px + ${r.level} * var(--t-indent, 18px))` : undefined,
                    }}
                  >
                    {c[ci]}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        {shown.length === 0 ? (
          <div className="t-mchart-empty">
            {query ? 'No matching masters' : 'No masters yet. Press Alt+C to create one.'}
          </div>
        ) : null}
      </div>
      <div className="t-mchart-foot">
        <span>
          {selectable.length} {selectable.length === 1 ? 'master' : 'masters'}
        </span>
        <span>Enter: Alter · Alt+C: Create · type to find</span>
      </div>
    </div>
  );
}

const yesNo = (b: boolean | undefined) => (b ? 'Yes' : 'No');
const NATURE_LABEL: Record<string, string> = {
  assets: 'Assets',
  liabilities: 'Liabilities',
  income: 'Income',
  expenses: 'Expenses',
};

/* ------------------------------------------------------------------ lists */

export function GroupList() {
  const books = useBooks();
  const rows = useMemo<ChartRow[]>(
    () => [
      { key: 'primary', level: 0, name: 'Primary', bold: true },
      ...groupTreeRows(books).map((r) => {
        const g = books.groups.get(r.id)!;
        return {
          key: r.id,
          level: r.level + 1,
          name: g.data.name,
          bold: r.level === 0,
          open: { kind: 'group' as const, id: r.id },
        };
      }),
    ],
    [books],
  );
  const cells = (r: ChartRow): ReactNode[] => {
    if (!r.open) return [PRIMARY_LABEL, '', ''];
    const g = books.groups.get(r.open.id)!.data;
    const parent = g.parentId ? books.groups.get(g.parentId)?.data.name : 'Primary';
    return [
      g.alias ? `${g.name} (${g.alias})` : g.name,
      parent ?? '',
      NATURE_LABEL[books.natureOf(r.open.id) ?? ''] ?? '',
    ];
  };
  return (
    <ChartList
      caption="List of Groups"
      columns={[{ label: 'Particulars' }, { label: 'Under', width: 16 }, { label: 'Nature', width: 8 }]}
      rows={rows}
      cells={cells}
      createKind="group"
      testId="t-chart-group"
    />
  );
}

export function LedgerList() {
  const app = useTally();
  const books = useBooks();
  const rows = useMemo<ChartRow[]>(() => {
    const out: ChartRow[] = [];
    const sortIds = (ids: string[]) =>
      [...ids].sort((a, b) => books.ledgers.get(a)!.data.name.localeCompare(books.ledgers.get(b)!.data.name));
    const primary = books.groupLedgers.get('') ?? [];
    if (primary.length) {
      out.push({ key: 'g:primary', level: 0, name: 'Primary', bold: true });
      for (const id of sortIds(primary))
        out.push({ key: id, level: 1, name: books.ledgers.get(id)!.data.name, open: { kind: 'ledger', id } });
    }
    for (const g of groupTreeRows(books)) {
      const ids = books.groupLedgers.get(g.id);
      if (!ids?.length) continue;
      out.push({
        key: `g:${g.id}`,
        level: 0,
        name: books.groups.get(g.id)!.data.name,
        bold: true,
        open: { kind: 'group', id: g.id },
      });
      for (const id of sortIds(ids))
        out.push({ key: id, level: 1, name: books.ledgers.get(id)!.data.name, open: { kind: 'ledger', id } });
    }
    // Ledgers whose group is missing.
    for (const l of books.ledgers.values()) {
      if (l.data.groupId && !books.groups.has(l.data.groupId))
        out.push({ key: l.id, level: 0, name: l.data.name, open: { kind: 'ledger', id: l.id } });
    }
    return out;
  }, [books]);
  const cells = (r: ChartRow): ReactNode[] => {
    if (!r.open) return [PRIMARY_LABEL, '', ''];
    if (r.open.kind === 'group') {
      const n = books.groupLedgers.get(r.open.id)?.length ?? 0;
      return [books.groups.get(r.open.id)!.data.name, `${n} ledger${n === 1 ? '' : 's'}`, ''];
    }
    const l = books.ledgers.get(r.open.id)!.data;
    return [
      l.alias ? `${l.name} (${l.alias})` : l.name,
      formatDrCr(books.ledgerMasterOpening(r.open.id)),
      formatDrCr(books.ledgerBalance(r.open.id, app.date)),
    ];
  };
  return (
    <ChartList
      caption="List of Ledgers"
      columns={[
        { label: 'Particulars' },
        { label: `Opening Balance (${formatDate(books.booksFrom)})`, width: 16, align: 'right' },
        { label: `Closing Balance (${formatDate(app.date)})`, width: 16, align: 'right' },
      ]}
      rows={rows}
      cells={cells}
      createKind="ledger"
      testId="t-chart-ledger"
    />
  );
}

export function VoucherTypeList() {
  const types = useList('voucherType');
  const rows = useMemo<ChartRow[]>(() => {
    const out: ChartRow[] = [];
    const sorted = [...types].sort((a, b) => a.data.name.localeCompare(b.data.name));
    const parents = new Map<string, string>(); // base → predefined id
    for (const t of sorted)
      if (t.data.reserved && t.data.name === t.data.base) parents.set(t.data.base, t.id);
    const placed = new Set<string>();
    for (const t of sorted) {
      if (!parents.has(t.data.base) || parents.get(t.data.base) !== t.id) continue;
      out.push({
        key: t.id,
        level: 0,
        name: t.data.name,
        bold: true,
        muted: !t.data.isActive,
        open: { kind: 'voucherType', id: t.id },
      });
      placed.add(t.id);
      for (const c of sorted) {
        if (c.id === t.id || c.data.base !== t.data.base || parents.get(c.data.name) === c.id) continue;
        out.push({
          key: c.id,
          level: 1,
          name: c.data.name,
          muted: !c.data.isActive,
          open: { kind: 'voucherType', id: c.id },
        });
        placed.add(c.id);
      }
    }
    for (const t of sorted) {
      if (!placed.has(t.id))
        out.push({
          key: t.id,
          level: 0,
          name: t.data.name,
          muted: !t.data.isActive,
          open: { kind: 'voucherType', id: t.id },
        });
    }
    return out;
  }, [types]);
  const byId = useMemo(() => new Map(types.map((t) => [t.id, t])), [types]);
  const cells = (r: ChartRow): ReactNode[] => {
    const t = byId.get(r.open!.id)!.data;
    const numbering =
      t.numbering === 'automatic' ? 'Automatic' : t.numbering === 'manual' ? 'Manual' : 'None';
    return [t.name, t.base, t.abbreviation, numbering, yesNo(t.isActive)];
  };
  return (
    <ChartList
      caption="List of Voucher Types"
      columns={[
        { label: 'Particulars' },
        { label: 'Type of Voucher', width: 11 },
        { label: 'Abbr.', width: 6 },
        { label: 'Numbering', width: 7 },
        { label: 'Active', width: 5 },
      ]}
      rows={rows}
      cells={cells}
      createKind="voucherType"
      testId="t-chart-voucherType"
    />
  );
}

export function CurrencyList() {
  const app = useTally();
  const currencies = useList('currency');
  const company = app.company?.data;
  const rows = useMemo<ChartRow[]>(
    () => [
      { key: 'base', level: 0, name: company?.currencySymbol ?? '', muted: true },
      ...[...currencies]
        .sort((a, b) => a.data.formalName.localeCompare(b.data.formalName))
        .map((c) => ({
          key: c.id,
          level: 0,
          name: `${c.data.symbol} ${c.data.formalName}`,
          open: { kind: 'currency' as const, id: c.id },
        })),
    ],
    [currencies, company?.currencySymbol],
  );
  const byId = useMemo(() => new Map(currencies.map((c) => [c.id, c])), [currencies]);
  const cells = (r: ChartRow): ReactNode[] => {
    if (!r.open)
      return [
        company?.currencySymbol ?? '',
        `${company?.currencyFormal || company?.currencyName || ''} (base currency)`,
        '2',
        '',
      ];
    const c = byId.get(r.open.id)!.data;
    return [c.symbol, c.formalName, String(c.decimals), c.rate ? formatAmount(c.rate, { decimals: 4 }) : ''];
  };
  return (
    <ChartList
      caption="List of Currencies"
      columns={[
        { label: 'Symbol', width: 7 },
        { label: 'Formal Name' },
        { label: 'Decimals', width: 6, align: 'right' },
        { label: 'Std. Rate', width: 9, align: 'right' },
      ]}
      rows={rows}
      cells={cells}
      createKind="currency"
      testId="t-chart-currency"
    />
  );
}

export function CostCategoryList() {
  const cats = useList('costCategory');
  const rows = useMemo<ChartRow[]>(
    () =>
      [...cats]
        .sort((a, b) => a.data.name.localeCompare(b.data.name))
        .map((c) => ({
          key: c.id,
          level: 0,
          name: c.data.name,
          open: { kind: 'costCategory' as const, id: c.id },
        })),
    [cats],
  );
  const byId = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats]);
  const cells = (r: ChartRow): ReactNode[] => {
    const c = byId.get(r.open!.id)!.data;
    return [
      c.alias ? `${c.name} (${c.alias})` : c.name,
      yesNo(c.allocateRevenue),
      yesNo(c.allocateNonRevenue),
    ];
  };
  return (
    <ChartList
      caption="List of Cost Categories"
      columns={[
        { label: 'Particulars' },
        { label: 'Revenue Items', width: 9 },
        { label: 'Non-Revenue Items', width: 10 },
      ]}
      rows={rows}
      cells={cells}
      createKind="costCategory"
      testId="t-chart-costCategory"
    />
  );
}

export function CostCentreList() {
  const cats = useList('costCategory');
  const centres = useList('costCentre');
  const rows = useMemo<ChartRow[]>(() => {
    const out: ChartRow[] = [];
    const children = new Map<string, typeof centres>();
    for (const c of centres) {
      const k = `${c.data.categoryId}|${c.data.parentId ?? ''}`;
      children.set(k, [...(children.get(k) ?? []), c]);
    }
    for (const list of children.values()) list.sort((a, b) => a.data.name.localeCompare(b.data.name));
    const placed = new Set<string>();
    const walk = (catId: string, parent: string, level: number) => {
      for (const c of children.get(`${catId}|${parent}`) ?? []) {
        if (placed.has(c.id)) continue;
        placed.add(c.id);
        out.push({ key: c.id, level, name: c.data.name, open: { kind: 'costCentre', id: c.id } });
        walk(catId, c.id, level + 1);
      }
    };
    for (const cat of [...cats].sort((a, b) => a.data.name.localeCompare(b.data.name))) {
      out.push({
        key: `cat:${cat.id}`,
        level: 0,
        name: cat.data.name,
        bold: true,
        open: { kind: 'costCategory', id: cat.id },
      });
      walk(cat.id, '', 1);
    }
    for (const c of centres)
      if (!placed.has(c.id))
        out.push({ key: c.id, level: 0, name: c.data.name, open: { kind: 'costCentre', id: c.id } });
    return out;
  }, [cats, centres]);
  const centreById = useMemo(() => new Map(centres.map((c) => [c.id, c])), [centres]);
  const catById = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats]);
  const cells = (r: ChartRow): ReactNode[] => {
    if (r.open!.kind === 'costCategory') return [catById.get(r.open!.id)?.data.name ?? '', 'Cost Category'];
    const c = centreById.get(r.open!.id)!.data;
    return [
      c.alias ? `${c.name} (${c.alias})` : c.name,
      c.parentId ? (centreById.get(c.parentId)?.data.name ?? '') : 'Primary',
    ];
  };
  return (
    <ChartList
      caption="List of Cost Centres"
      columns={[{ label: 'Particulars' }, { label: 'Under', width: 16 }]}
      rows={rows}
      cells={cells}
      createKind="costCentre"
      testId="t-chart-costCentre"
    />
  );
}

export function BudgetList() {
  const budgets = useList('budget');
  const rows = useMemo<ChartRow[]>(() => {
    const out: ChartRow[] = [];
    const placed = new Set<string>();
    const sorted = [...budgets].sort((a, b) => a.data.name.localeCompare(b.data.name));
    const walk = (parent: string | null, level: number) => {
      for (const b of sorted) {
        if ((b.data.parentId ?? null) !== parent || placed.has(b.id)) continue;
        placed.add(b.id);
        out.push({ key: b.id, level, name: b.data.name, open: { kind: 'budget', id: b.id } });
        walk(b.id, level + 1);
      }
    };
    walk(null, 0);
    for (const b of sorted)
      if (!placed.has(b.id))
        out.push({ key: b.id, level: 0, name: b.data.name, open: { kind: 'budget', id: b.id } });
    return out;
  }, [budgets]);
  const byId = useMemo(() => new Map(budgets.map((b) => [b.id, b])), [budgets]);
  const cells = (r: ChartRow): ReactNode[] => {
    const b = byId.get(r.open!.id)!.data;
    return [b.name, formatDate(b.from), formatDate(b.to), String(b.lines.length)];
  };
  return (
    <ChartList
      caption="List of Budgets"
      columns={[
        { label: 'Particulars' },
        { label: 'From', width: 7 },
        { label: 'To', width: 7 },
        { label: 'Lines', width: 5, align: 'right' },
      ]}
      rows={rows}
      cells={cells}
      createKind="budget"
      testId="t-chart-budget"
    />
  );
}

export function ScenarioList() {
  const scenarios = useList('scenario');
  const rows = useMemo<ChartRow[]>(
    () =>
      [...scenarios]
        .sort((a, b) => a.data.name.localeCompare(b.data.name))
        .map((s) => ({
          key: s.id,
          level: 0,
          name: s.data.name,
          open: { kind: 'scenario' as const, id: s.id },
        })),
    [scenarios],
  );
  const byId = useMemo(() => new Map(scenarios.map((s) => [s.id, s])), [scenarios]);
  const cells = (r: ChartRow): ReactNode[] => {
    const s = byId.get(r.open!.id)!.data;
    return [s.name, yesNo(s.includeActuals), String(s.include.length), String(s.exclude.length)];
  };
  return (
    <ChartList
      caption="List of Scenarios"
      columns={[
        { label: 'Particulars' },
        { label: 'Include Actuals', width: 9 },
        { label: 'Included', width: 6, align: 'right' },
        { label: 'Excluded', width: 6, align: 'right' },
      ]}
      rows={rows}
      cells={cells}
      createKind="scenario"
      testId="t-chart-scenario"
    />
  );
}
