'use client';

/**
 * Shared pieces of the inventory and GST report screens:
 *
 *   VTable           windowed report table (only visible rows are rendered, so reports
 *                    with thousands of lines stay instant), Tally header block (company /
 *                    period caption, column-group captions like "Closing Balance" over
 *                    Quantity / Rate / Value), yellow cursor bar, Space marks, Ctrl+R hides
 *                    lines, Ctrl+U / Alt+U restore, Enter drills down, Grand Total footer.
 *   useReportPeriod  F2 / Alt+F2: report period (screen-local for drill-downs, else the app's)
 *   useReportKeys    screen keys → actions
 *   pickOne          "Select …" list dialog (F4 Stock Group, Ctrl+H Change View …)
 *   configure        F12 Configuration (Yes/No options)
 *   applyFilter      Ctrl+F Apply Filter
 *   useSavedView     Ctrl+L Save View (per browser)
 */
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { formatAmount, formatQty } from '@/lib/tally/format';
import type { ISODate } from '@/lib/tally/types';
import { useNav, useTally, type Nav, type TallyApp } from '../../core/app';
import type { ExportTable } from '../../core/export';
import { PRIORITY, useKeys } from '../../core/keys';
import type { ButtonDef } from '../../core/screens';
import { CloseButton, DialogFrame } from '../../ui/Dialog';
import { changePeriod } from '../../ui/Dialogs';
import { AmountInput, TextInput, TForm, YesNoInput } from '../../ui/Form';
import { filterOptions, type ListOption } from '../../ui/ListPopup';
import { columnWidth, useRowPitch } from '../../ui/Report';
import type { ViewChoice } from './views';

/* ------------------------------------------------------------ formatting -- */

/** Quantity with unit ("1,110.00 No.s"), blank for zero. */
export function fq(qty: number, unit: string, decimals: number): string {
  if (!qty) return '';
  return formatQty(qty, unit, decimals);
}

/** Amount, blank for zero. */
export function fa(n: number): string {
  return formatAmount(n, { blankZero: true });
}

/** Rate (blank for zero). */
export function fr(n: number): string {
  return n ? formatAmount(n) : '';
}

export const SPACED: CSSProperties = { letterSpacing: '0.35em', fontWeight: 700 };

/** Letter-spaced "P a r t i c u l a r s" caption (inset like TallyPrime via .t-inv-spaced). */
export function Spaced({ children }: { children: string }) {
  return (
    <span className="t-inv-spaced" style={SPACED}>
      {children}
    </span>
  );
}

/* ------------------------------------------------------------- the table -- */

export interface VColumn {
  key: string;
  label: ReactNode;
  /** px or CSS length; omit for the flexible column. */
  width?: number | string;
  align?: 'left' | 'right' | 'center';
  /** Caption over consecutive columns of the same group ("Closing Balance"). */
  group?: string;
  italic?: boolean;
  /** Vertical rule on the left of this column (header and body). */
  rule?: boolean;
  /** Export header (defaults to group + label). */
  exportLabel?: string;
}

export interface VRow {
  key: string;
  cells: Record<string, ReactNode>;
  /** Raw values for export (numbers stay numbers); falls back to string cells. */
  raw?: Record<string, string | number | null>;
  level?: number;
  bold?: boolean;
  italic?: boolean;
  ruleAbove?: boolean;
  onEnter?: () => void;
  /** Can take the cursor without onEnter. */
  selectable?: boolean;
  /** The first cell spans the whole left block (party / section headings). */
  spanLeft?: boolean;
}

export interface TableState {
  hidden: string[][];
  setHidden: (h: string[][]) => void;
  marked: Set<string>;
  setMarked: (m: Set<string>) => void;
}

/** Hidden (Ctrl+R) and marked (Space) lines of a table, owned by the screen. */
export function useTableState(): TableState {
  const [hidden, setHidden] = useState<string[][]>([]);
  const [marked, setMarked] = useState<Set<string>>(() => new Set());
  return { hidden, setHidden, marked, setMarked };
}

function templateOf(columns: VColumn[]): string {
  // Numeric widths are for a 1366 window and scale with it (shared ui/Report rule).
  return columns.map((c) => columnWidth(c.width)).join(' ');
}

const RULE = '1px solid var(--t-rule)';
/** Row pitch until the live --t-row pitch is measured. */
const ROW_H = 20;

export function VTable({
  columns,
  rows,
  totals,
  captionRight,
  captionLeft,
  leftCols = 1,
  state,
  active = true,
  onKey,
  emptyText = '',
  testId,
  footerRule = true,
}: {
  columns: VColumn[];
  rows: VRow[];
  totals?: Record<string, ReactNode> | null;
  /** Company / period block over the numeric columns. */
  captionRight?: ReactNode;
  /** Block over the leading text columns (else their labels span the whole header). */
  captionLeft?: ReactNode;
  /** Number of leading text columns (left block). */
  leftCols?: number;
  state?: TableState;
  active?: boolean;
  /** Screen keys with access to the highlighted row (checked first). */
  onKey?: (combo: string, row: VRow | null) => boolean | void;
  emptyText?: string;
  testId?: string;
  footerRule?: boolean;
}) {
  const own = useTableState();
  const st = state ?? own;
  const hiddenSet = useMemo(() => new Set(st.hidden.flat()), [st.hidden]);
  const visible = useMemo(
    () => (hiddenSet.size ? rows.filter((r) => !hiddenSet.has(r.key)) : rows),
    [rows, hiddenSet],
  );
  const focusable = useMemo(() => visible.filter((r) => r.onEnter || r.selectable), [visible]);
  const [rawCursor, setCursor] = useState<string | null>(null);
  const cursorIdx = useMemo(() => {
    if (!focusable.length) return -1;
    const i = rawCursor ? focusable.findIndex((r) => r.key === rawCursor) : -1;
    return i < 0 ? 0 : i;
  }, [focusable, rawCursor]);
  const current = cursorIdx >= 0 ? focusable[cursorIdx]! : null;
  const rowIndex = useMemo(() => {
    const m = new Map<string, number>();
    visible.forEach((r, i) => m.set(r.key, i));
    return m;
  }, [visible]);

  const bodyRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewH, setViewH] = useState(600);
  const rowH = useRowPitch(bodyRef, ROW_H);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height;
      if (h) setViewH(h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Keep the cursor bar in view (DOM scroll only; the scroll event updates the window).
  const curRow = current ? (rowIndex.get(current.key) ?? -1) : -1;
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || curRow < 0) return;
    const top = curRow * rowH;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + rowH > el.scrollTop + el.clientHeight) el.scrollTop = top + rowH - el.clientHeight;
  }, [curRow, viewH, rowH]);

  const page = Math.max(1, Math.floor(viewH / rowH) - 1);
  const move = (delta: number) => {
    if (!focusable.length) return;
    const n = Math.max(0, Math.min(focusable.length - 1, (cursorIdx < 0 ? 0 : cursorIdx) + delta));
    setCursor(focusable[n]!.key);
  };

  useKeys(
    (k) => {
      if (k.inInput) return false;
      if (onKey && onKey(k.combo, current) === true) return true;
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
          move(-focusable.length);
          return true;
        case 'End':
        case 'Ctrl+End':
          move(focusable.length);
          return true;
        case 'Enter':
          if (current?.onEnter) {
            current.onEnter();
            return true;
          }
          return false;
        case 'Space':
        case 'Shift+Space':
          if (current) {
            const next = new Set(st.marked);
            if (next.has(current.key)) next.delete(current.key);
            else next.add(current.key);
            st.setMarked(next);
            move(1);
          }
          return true;
        case 'Ctrl+Space':
          st.setMarked(
            st.marked.size === focusable.length ? new Set() : new Set(focusable.map((r) => r.key)),
          );
          return true;
        case 'Ctrl+R': {
          const keys = st.marked.size ? [...st.marked] : current ? [current.key] : [];
          if (!keys.length) return true;
          st.setHidden([...st.hidden, keys]);
          st.setMarked(new Set());
          return true;
        }
        case 'Ctrl+U':
          if (st.hidden.length) st.setHidden(st.hidden.slice(0, -1));
          return true;
        case 'Alt+U':
          if (st.hidden.length) st.setHidden([]);
          return true;
      }
      return false;
    },
    { active, priority: PRIORITY.screen + 1 },
  );

  const template = templateOf(columns);
  const n = visible.length;
  const start = Math.max(0, Math.floor(scrollTop / rowH) - 6);
  const end = Math.min(n, Math.ceil((scrollTop + viewH) / rowH) + 6);
  const slice = visible.slice(start, end);

  // ---- header block
  const hasGroups = columns.some((c) => c.group);
  const hasCaption = captionRight !== undefined;
  const groupRow = hasCaption ? 2 : 1;
  const labelRow = groupRow + (hasGroups ? 1 : 0);
  const headCells: ReactNode[] = [];
  const left = columns.slice(0, leftCols);
  const right = columns.slice(leftCols);
  if (captionLeft !== undefined && labelRow > 1) {
    headCells.push(
      <div
        key="cl"
        className="t-inv-capl"
        style={{
          gridColumn: `1 / ${leftCols + 1}`,
          gridRow: `1 / ${labelRow}`,
          padding: '2px var(--t-cell-pad)',
          fontWeight: 400,
        }}
      >
        {captionLeft}
      </div>,
    );
  }
  left.forEach((c, i) => {
    headCells.push(
      <div
        key={`l${c.key}`}
        className={`t-report-th t-align-${c.align ?? 'left'}`}
        style={{
          gridColumn: `${i + 1} / ${i + 2}`,
          gridRow: captionLeft !== undefined ? `${labelRow} / ${labelRow + 1}` : `1 / ${labelRow + 1}`,
          alignSelf: captionLeft !== undefined ? 'end' : 'center',
          borderLeft: i > 0 && c.rule ? RULE : 'none',
        }}
      >
        {c.label}
      </div>,
    );
  });
  if (right.length && hasCaption) {
    headCells.push(
      <div
        key="cr"
        style={{
          gridColumn: `${leftCols + 1} / ${columns.length + 1}`,
          gridRow: '1 / 2',
          borderLeft: RULE,
          textAlign: 'center',
          padding: 'calc(var(--t-u) * 3) var(--t-cell-pad) calc(var(--t-u) * 2)',
          fontWeight: 400,
        }}
      >
        {captionRight}
      </div>,
    );
  }
  if (right.length) {
    if (hasGroups) {
      let i = 0;
      while (i < right.length) {
        const g = right[i]!.group;
        let j = i + 1;
        while (g && j < right.length && right[j]!.group === g) j++;
        headCells.push(
          <div
            key={`g${i}`}
            style={{
              gridColumn: `${leftCols + i + 1} / ${leftCols + j + 1}`,
              gridRow: `${groupRow} / ${groupRow + 1}`,
              borderTop: hasCaption ? RULE : 'none',
              borderLeft: i === 0 || right[i]!.rule ? RULE : 'none',
              textAlign: 'center',
              fontWeight: 700,
              padding: 'calc(var(--t-u) * 2) var(--t-cell-pad)',
              lineHeight: 'calc(var(--t-row) * 0.92)',
              overflow: 'hidden',
              whiteSpace: 'nowrap',
              textOverflow: 'ellipsis',
            }}
          >
            {g ?? ''}
          </div>,
        );
        i = j;
      }
    }
    right.forEach((c, i) => {
      headCells.push(
        <div
          key={`r${c.key}`}
          className={`t-align-${c.align ?? 'right'}`}
          style={{
            gridColumn: `${leftCols + i + 1} / ${leftCols + i + 2}`,
            gridRow: `${labelRow} / ${labelRow + 1}`,
            borderLeft: i === 0 || c.rule ? RULE : 'none',
            borderTop: hasGroups || !hasCaption ? 'none' : RULE,
            fontWeight: c.group ? 400 : 700,
            fontStyle: c.italic ? 'italic' : undefined,
            padding: 'calc(var(--t-u) * 2) var(--t-cell-pad)',
            overflow: 'hidden',
            alignSelf: 'end',
            lineHeight: 'calc(var(--t-row) * 0.92)',
            overflowWrap: 'anywhere',
          }}
        >
          {c.label}
        </div>,
      );
    });
  }

  return (
    <div
      className={`t-report t-inv-report ${new Set(columns.map((c) => c.group).filter(Boolean)).size === 1 ? 't-inv-single' : ''}`}
      data-testid={testId}
      style={{ height: '100%', minHeight: 0 }}
    >
      <div
        className="t-report-head"
        style={{
          gridTemplateColumns: template,
          gridAutoRows: 'auto',
          position: 'relative',
          borderTop: '2px solid var(--t-rule)',
        }}
      >
        {headCells}
      </div>
      <div
        className="t-report-body"
        ref={bodyRef}
        role="grid"
        aria-rowcount={n}
        style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden' }}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        {n === 0 && emptyText ? <div className="t-report-empty">{emptyText}</div> : null}
        {start > 0 ? <div style={{ height: start * rowH }} /> : null}
        {slice.map((r) => (
          <RowView
            key={r.key}
            row={r}
            columns={columns}
            leftCols={leftCols}
            template={template}
            isCursor={r.key === current?.key}
            isMarked={st.marked.has(r.key)}
            rowH={rowH}
            onSelect={setCursor}
          />
        ))}
        {end < n ? <div style={{ height: (n - end) * rowH }} /> : null}
        {totals && n > 0 ? (
          // (tools) The column rules run on down to the footer when the lines end early, like TallyPrime.
          <div
            className="t-inv-fill"
            aria-hidden="true"
            style={{
              display: 'grid',
              gridTemplateColumns: template,
              height: `max(0px, calc(100% - ${n * rowH}px))`,
            }}
          >
            {columns.map((c, ci) => (
              <div key={c.key} style={cellStyle(c, ci, leftCols)} />
            ))}
          </div>
        ) : null}
      </div>
      {totals ? (
        <div
          className="t-report-foot"
          style={{
            gridTemplateColumns: template,
            borderTop: footerRule ? undefined : 'none',
            alignItems: 'stretch',
          }}
        >
          {renderCells(columns, leftCols, totals, undefined, true)}
        </div>
      ) : null}
    </div>
  );
}

function cellStyle(
  c: VColumn,
  ci: number,
  leftCols: number,
  level?: number,
  span = false,
): CSSProperties | undefined {
  const s: CSSProperties = {};
  if (ci === 0 && level) s.paddingLeft = `calc(var(--t-cell-pad, 6px) + ${level} * var(--t-indent, 18px))`;
  if (ci > 0 && (c.rule || ci === leftCols)) s.borderLeft = RULE;
  if (c.italic) s.fontStyle = 'italic';
  if (span && ci === 0 && leftCols > 1) s.gridColumn = `1 / ${leftCols + 1}`;
  return Object.keys(s).length ? s : undefined;
}

/** Cells of a line; a spanning line's first cell covers the whole left block. */
function renderCells(
  columns: VColumn[],
  leftCols: number,
  cells: Record<string, ReactNode>,
  level: number | undefined,
  span: boolean,
  role?: string,
) {
  return columns.map((c, ci) =>
    span && leftCols > 1 && ci > 0 && ci < leftCols ? null : (
      <div
        key={c.key}
        role={role}
        className={`t-report-td t-align-${c.align ?? (ci < leftCols ? 'left' : 'right')}`}
        style={cellStyle(c, ci, leftCols, level, span)}
      >
        {cells[c.key]}
      </div>
    ),
  );
}

/** One report line; memoised so moving the cursor re-renders only the two lines involved. */
const RowView = memo(function RowView({
  row: r,
  columns,
  leftCols,
  template,
  isCursor,
  isMarked,
  rowH,
  onSelect,
}: {
  row: VRow;
  columns: VColumn[];
  leftCols: number;
  template: string;
  isCursor: boolean;
  isMarked: boolean;
  rowH: number;
  onSelect: (key: string) => void;
}) {
  return (
    <div
      data-row={r.key}
      role="row"
      aria-selected={isCursor || undefined}
      className={`t-report-row ${isCursor ? 'is-active' : ''} ${isMarked ? 'is-marked' : ''} ${r.bold ? 'is-bold' : ''} ${r.italic ? 'is-italic' : ''} ${r.ruleAbove ? 'has-rule' : ''} ${r.onEnter ? 'is-link' : ''}`}
      style={{
        gridTemplateColumns: template,
        height: rowH,
        minHeight: 0,
        lineHeight: `${rowH - (r.ruleAbove ? 1 : 0)}px`,
        overflow: 'hidden',
        alignItems: 'stretch',
      }}
      onClick={() => (r.onEnter || r.selectable) && onSelect(r.key)}
      onDoubleClick={() => r.onEnter?.()}
    >
      {renderCells(columns, leftCols, r.cells, r.level, Boolean(r.spanLeft), 'gridcell')}
    </div>
  );
});

/** Export table from the columns and rows a VTable shows. */
export function tableExport(
  title: string,
  subtitle: string,
  columns: VColumn[],
  rows: VRow[],
  totals?: Record<string, ReactNode> | null,
  totalsRaw?: Record<string, string | number | null>,
): ExportTable {
  const value = (
    r: { cells: Record<string, ReactNode>; raw?: Record<string, string | number | null> },
    key: string,
  ) => {
    if (r.raw && key in r.raw) return r.raw[key] ?? null;
    const c = r.cells[key];
    return typeof c === 'string' || typeof c === 'number' ? c : '';
  };
  const out: ExportTable = {
    title,
    subtitle,
    columns: columns.map(
      (c) =>
        c.exportLabel ?? [c.group, typeof c.label === 'string' ? c.label : c.key].filter(Boolean).join(' '),
    ),
    rows: rows.map((r) =>
      columns.map((c, i) =>
        i === 0 && r.level ? `${'  '.repeat(r.level)}${value(r, c.key)}` : value(r, c.key),
      ),
    ),
  };
  if (totals) out.rows.push(columns.map((c) => value({ cells: totals, raw: totalsRaw }, c.key)));
  return out;
}

/* ------------------------------------------------------------- captions --- */

export function CompanyCaption({
  sub,
  period,
  extra,
}: {
  sub?: ReactNode;
  period: string;
  extra?: ReactNode;
}) {
  const app = useTally();
  return (
    <div style={{ lineHeight: 'calc(var(--t-row) * 0.92)' }}>
      {sub ? <div style={{ fontStyle: 'italic' }}>{sub}</div> : null}
      <div style={{ fontWeight: 700 }}>{app.company?.data.name ?? ''}</div>
      <div>{period}</div>
      {extra}
    </div>
  );
}

/* --------------------------------------------------------------- period --- */

/**
 * Report period: drill-down screens opened with { from, to } keep their own period;
 * top-level reports follow (and change) the app's current period.
 */
export function useReportPeriod(params: { from?: string; to?: string }): {
  from: ISODate;
  to: ISODate;
  change: () => void;
  local: boolean;
} {
  const app = useTally();
  const [local, setLocal] = useState<{ from: ISODate; to: ISODate } | null>(() =>
    params.from && params.to ? { from: params.from, to: params.to } : null,
  );
  const p = local ?? app.period;
  const change = () => {
    void changePeriod(app, p.from, p.to).then((r) => {
      if (!r) return;
      if (local) setLocal(r);
      else app.setPeriod(r.from, r.to);
    });
  };
  return { from: p.from, to: p.to, change, local: Boolean(local) };
}

/** Screen keys → actions (keys typed into inputs are ignored). */
export function useReportKeys(map: Record<string, (() => void) | undefined | false>): void {
  const nav = useNav();
  useKeys((k) => {
    if (k.inInput) return false;
    // Q: Quit (bottom bar) closes this report, like Esc.
    if (k.combo === 'Ctrl+Q' && !map[k.combo]) {
      nav.pop();
      return true;
    }
    const fn = map[k.combo];
    if (!fn) return false;
    fn();
    return true;
  });
}

/* ---------------------------------------------------------- right bar ----- */

/**
 * The report right bar in TallyPrime's order. Buttons have no `action`: a click
 * presses the key, which the screen's key handler (useReportKeys) runs.
 */
export function reportButtons(opts: {
  f4?: string;
  fkeys?: ButtonDef[];
  filterActive?: boolean;
  noColumns?: boolean;
  hiddenCount?: number;
  basis?: boolean;
  changeView?: boolean;
  exceptions?: boolean;
  configure?: boolean;
  extra?: ButtonDef[];
}): ButtonDef[] {
  const out: ButtonDef[] = [
    { key: 'F2', label: 'Period' },
    { key: 'Alt+F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
  ];
  if (opts.f4) out.push({ key: 'F4', label: opts.f4 });
  out.push(...(opts.fkeys ?? []));
  out.push(
    { key: 'Ctrl+B', label: 'Basis of Values', disabled: !opts.basis },
    { key: 'Ctrl+H', label: 'Change View', disabled: opts.changeView === false },
    { key: 'Ctrl+J', label: 'Exception Reports', disabled: opts.exceptions === false },
    { key: 'Ctrl+L', label: 'Save View' },
    { key: '-', label: '' },
    { key: 'Ctrl+F', label: 'Apply Filter' },
    { key: 'Alt+F', label: 'Filter Details', disabled: !opts.filterActive },
  );
  if (opts.extra?.length) out.push({ key: '-', label: '' }, ...opts.extra);
  if (opts.configure !== false) out.push({ key: 'F12', label: 'Configure' });
  out.push(
    { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' },
    { key: 'Space', label: 'Select', bar: 'bottom' },
    { key: 'Ctrl+R', label: 'Remove Line', bar: 'bottom' },
    { key: 'Ctrl+U', label: 'Restore Line', bar: 'bottom', disabled: !opts.hiddenCount },
    { key: 'Alt+U', label: 'Restore All', bar: 'bottom', disabled: !opts.hiddenCount },
  );
  return out;
}

/* ------------------------------------------------------------- dialogs ---- */

/** "Select …" list: type to filter, Up/Down, Enter picks, Esc / ✕ closes. */
export function SelectDialog({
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
  const filtered = useMemo(() => filterOptions(options, query), [options, query]);
  const selectable = useMemo(() => filtered.filter((o) => !o.header), [filtered]);
  const [cursorId, setCursorId] = useState<string | null>(initialId ?? null);
  const idx = Math.max(
    0,
    selectable.findIndex((o) => o.id === cursorId),
  );
  const current = selectable[idx] ?? null;
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!current) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-opt="${CSS.escape(current.id)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  useKeys(
    (k) => {
      const go = (d: number) => {
        const n = Math.max(0, Math.min(selectable.length - 1, idx + d));
        setCursorId(selectable[n]?.id ?? null);
      };
      switch (k.combo) {
        case 'Esc':
          onDone(undefined);
          return true;
        case 'Up':
          go(-1);
          return true;
        case 'Down':
          go(1);
          return true;
        case 'PageUp':
          go(-15);
          return true;
        case 'PageDown':
          go(15);
          return true;
        case 'Enter':
          if (current) onDone(current.id);
          return true;
      }
      return false;
    },
    { modal: true, priority: PRIORITY.dialog },
  );

  return (
    <div className="t-dialog-backdrop t-goto-backdrop">
      <div
        className="t-goto"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="t-select-dialog"
      >
        <div className="t-goto-title" style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>{title}</span>
          <CloseButton onClick={() => onDone(undefined)} />
        </div>
        <input
          className="t-input t-goto-input"
          autoFocus
          value={query}
          aria-label="Search"
          onChange={(e) => {
            setQuery(e.target.value);
            setCursorId(null);
          }}
        />
        <div className="t-goto-list" ref={listRef} role="listbox">
          {filtered.map((o, i) =>
            o.header ? (
              <div key={`h${i}`} className="t-list-header">
                {o.label}
              </div>
            ) : (
              <div
                key={o.id}
                data-opt={o.id}
                role="option"
                aria-selected={o === current}
                className={`t-list-item ${o === current ? 'is-active' : ''} ${o.special ? 'is-special' : ''}`}
                onMouseEnter={() => setCursorId(o.id)}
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

export function pickOne(
  app: TallyApp,
  title: string,
  options: ListOption[],
  initialId?: string | null,
): Promise<string | undefined> {
  return app.openDialog<string>((close) => (
    <SelectDialog title={title} options={options} initialId={initialId} onDone={(id) => close(id)} />
  ));
}

/** Ctrl+H Change View (replaces this report) / Ctrl+J Exception Reports (opens on top). */
export function chooseView(
  app: TallyApp,
  nav: Nav,
  title: string,
  views: ViewChoice[],
  mode: 'replace' | 'push',
): void {
  void pickOne(
    app,
    title,
    views.map((v) => ({ id: v.id, label: v.label })),
  ).then((id) => {
    const v = views.find((x) => x.id === id);
    if (!v) return;
    if (mode === 'replace') nav.replace(v.screen, v.params ?? {});
    else nav.push(v.screen, v.params ?? {});
  });
}

export interface ConfigOption {
  key: string;
  label: string;
}

function ConfigDialog({
  title,
  fields,
  initial,
  onDone,
}: {
  title: string;
  fields: ConfigOption[];
  initial: Record<string, boolean>;
  onDone: (v: Record<string, boolean> | undefined) => void;
}) {
  const [values, setValues] = useState(initial);
  return (
    <DialogFrame title={title} width={460} onClose={() => onDone(undefined)}>
      <TForm onAccept={() => onDone(values)} onQuit={() => onDone(undefined)} testId="t-config-form">
        {fields.map((f) => (
          <YesNoInput
            key={f.key}
            label={f.label}
            labelWidth={330}
            value={Boolean(values[f.key])}
            onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))}
            testId={`t-config-${f.key}`}
          />
        ))}
      </TForm>
    </DialogFrame>
  );
}

/** F12 Configuration: Yes/No options; resolves with the new values or undefined (Esc). */
export function configure(
  app: TallyApp,
  title: string,
  fields: ConfigOption[],
  initial: Record<string, boolean>,
): Promise<Record<string, boolean> | undefined> {
  return app.openDialog<Record<string, boolean>>((close) => (
    <ConfigDialog title={title} fields={fields} initial={initial} onDone={(v) => close(v)} />
  ));
}

export interface ReportFilter {
  text: string;
  min: number | null;
  max: number | null;
}

export const NO_FILTER: ReportFilter = { text: '', min: null, max: null };

export function isFilterActive(f: ReportFilter): boolean {
  return Boolean(f.text.trim()) || f.min !== null || f.max !== null;
}

function FilterDialog({
  initial,
  valueLabel,
  onDone,
}: {
  initial: ReportFilter;
  valueLabel: string;
  onDone: (f: ReportFilter | undefined) => void;
}) {
  const [f, setF] = useState(initial);
  return (
    <DialogFrame title="Apply Filter" width={440} onClose={() => onDone(undefined)}>
      <TForm
        onAccept={() => onDone(f)}
        onQuit={() => onDone(undefined)}
        confirmAccept={false}
        testId="t-filter-form"
      >
        <TextInput
          label="Name contains"
          labelWidth={200}
          value={f.text}
          onChange={(text) => setF((s) => ({ ...s, text }))}
          testId="t-filter-text"
        />
        <AmountInput
          label={`${valueLabel} greater than`}
          labelWidth={200}
          value={f.min}
          onChange={(min) => setF((s) => ({ ...s, min }))}
          allowNegative
        />
        <AmountInput
          label={`${valueLabel} less than`}
          labelWidth={200}
          value={f.max}
          onChange={(max) => setF((s) => ({ ...s, max }))}
          allowNegative
        />
      </TForm>
    </DialogFrame>
  );
}

/** Ctrl+F Apply Filter (also Alt+F: Filter Details, prefilled). */
export function applyFilter(
  app: TallyApp,
  initial: ReportFilter,
  valueLabel = 'Value',
): Promise<ReportFilter | undefined> {
  return app.openDialog<ReportFilter>((close) => (
    <FilterDialog initial={initial} valueLabel={valueLabel} onDone={(f) => close(f)} />
  ));
}

/** Does a line pass the filter? */
export function passes(f: ReportFilter, name: string, value: number): boolean {
  if (f.text.trim() && !name.toLowerCase().includes(f.text.trim().toLowerCase())) return false;
  if (f.min !== null && !(value > f.min)) return false;
  if (f.max !== null && !(value < f.max)) return false;
  return true;
}

export function filterText(f: ReportFilter, valueLabel = 'Value'): string {
  const parts: string[] = [];
  if (f.text.trim()) parts.push(`Name contains "${f.text.trim()}"`);
  if (f.min !== null) parts.push(`${valueLabel} > ${formatAmount(f.min)}`);
  if (f.max !== null) parts.push(`${valueLabel} < ${formatAmount(f.max)}`);
  return parts.join(' and ');
}

/* ----------------------------------------------------------- saved views -- */

const VIEW_KEY = 'tally-report-views';

function readViews(): Record<string, unknown> {
  try {
    return JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}') as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Report options remembered by Ctrl+L (Save View) in this browser. */
export function useSavedView<T extends object>(id: string, defaults: T): [T, (v: T) => void, () => boolean] {
  const [view, setView] = useState<T>(() => {
    const saved = readViews()[id];
    return saved && typeof saved === 'object' ? { ...defaults, ...(saved as Partial<T>) } : defaults;
  });
  const save = () => {
    try {
      const all = readViews();
      all[id] = view;
      localStorage.setItem(VIEW_KEY, JSON.stringify(all));
      return true;
    } catch {
      return false;
    }
  };
  return [view, setView, save];
}
