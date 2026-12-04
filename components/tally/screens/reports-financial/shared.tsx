'use client';

/**
 * Building blocks shared by the financial reports: report period (F2 / Alt+F2),
 * the keyboard cursor (yellow bar), the Tally header block, pickers (F4 / missing
 * ids), the F12 configuration box, Change View (Ctrl+H) and amount formatting.
 */
import './financial.css';
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import type { Books } from '@/lib/tally/engine/books';
import { formatAmount, formatDrCr } from '@/lib/tally/format';
import type { ISODate } from '@/lib/tally/types';
import { useNav, useTally, type TallyApp } from '../../core/app';
import { openExceptionReports } from '../reports-books/Exceptions';
import { PRIORITY, ScreenActiveContext, useKeys } from '../../core/keys';
import type { GotoEntry } from '../../core/screens';
import { CloseButton, DialogFrame } from '../../ui/Dialog';
import { changePeriod, GotoDialog } from '../../ui/Dialogs';
import { TForm, YesNoInput } from '../../ui/Form';
import { filterOptions, ListPopup, type ListOption } from '../../ui/ListPopup';
import { columnWidth, useRowPitch } from '../../ui/Report';

/** Default row pitch (px) until the live --t-row pitch is measured (see VirtualBody). */
export const ROW_H = 20;

/* ---------------------------------------------------------------- amounts -- */

/** "1,00,000.00", blank for zero. */
export function amt(n: number | null | undefined): string {
  if (!n) return '';
  return formatAmount(n, { blankZero: true });
}

/** Absolute amount, blank for zero. */
export function absAmt(n: number | null | undefined): string {
  if (!n) return '';
  return formatAmount(Math.abs(n), { blankZero: true });
}

/** "1,000.00 Dr" / "500.00 Cr", blank for zero. */
export function drcr(n: number | null | undefined): string {
  if (!n) return '';
  return formatDrCr(n);
}

/** Debit / Credit cells of a signed (+Dr) amount. */
export function split(n: number): { dr: string; cr: string } {
  return { dr: n > 0 ? amt(n) : '', cr: n < 0 ? amt(-n) : '' };
}

/* ----------------------------------------------------------------- period -- */

export interface ReportPeriod {
  from: ISODate;
  to: ISODate;
  set(from: ISODate, to: ISODate): void;
  /** Opens "Change Period" (F2 / Alt+F2). */
  change(): void;
}

/**
 * Period of a report screen: from the params (drill-downs pass theirs on) or the
 * company's current period. Changing it also becomes the current period, like Tally.
 */
export function useReportPeriod(params: { from?: unknown; to?: unknown }): ReportPeriod {
  const app = useTally();
  const [p, setP] = useState<{ from: ISODate; to: ISODate }>(() => ({
    from: typeof params.from === 'string' ? params.from : app.period.from,
    to: typeof params.to === 'string' ? params.to : app.period.to,
  }));
  return {
    from: p.from,
    to: p.to,
    set(from, to) {
      setP({ from, to });
    },
    change() {
      void changePeriod(app, p.from, p.to).then((r) => {
        if (!r) return;
        setP(r);
        app.setPeriod(r.from, r.to);
      });
    },
  };
}

/* ----------------------------------------------------------------- cursor -- */

export interface CursorSide {
  keys: string[];
  /** Visual row index of each key (for Left/Right between the halves of a T-form). */
  row: Map<string, number>;
}

export interface CursorOptions {
  /** Focusable row keys in visual order. */
  keys: string[];
  /** T-form statements: the keys of each half (Left / Right switch halves). */
  sides?: CursorSide[];
  onEnter?: (key: string) => void;
  /** Screen keys with access to the highlighted row; return true when handled. */
  onKey?: (combo: string, key: string | null) => boolean | void;
  /** Scroll container holding rows with [data-row] (not used for windowed lists). */
  bodyRef?: RefObject<HTMLElement | null>;
  page?: number;
}

export interface Cursor {
  cursor: string | null;
  setCursor(key: string | null): void;
  /** Index of the cursor in `keys` (-1 when none). */
  index: number;
}

/** The yellow selection bar of a report: Up/Down/PgUp/PgDn/Home/End/Left/Right, Enter drills down. */
export function useCursor(opts: CursorOptions): Cursor {
  const { keys, sides, bodyRef } = opts;
  const active = useContext(ScreenActiveContext);
  const [raw, setRaw] = useState<string | null>(null);
  const indexOf = useMemo(() => new Map(keys.map((k, i) => [k, i])), [keys]);
  const cursor = raw !== null && indexOf.has(raw) ? raw : (keys[0] ?? null);
  const index = cursor === null ? -1 : (indexOf.get(cursor) ?? -1);

  useEffect(() => {
    if (!active || !cursor || !bodyRef) return;
    const el = bodyRef.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(cursor)}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [cursor, active, bodyRef]);

  const app = useTally();
  const nav = useNav();
  const page = opts.page ?? 20;
  const moveTo = (i: number) => {
    if (!keys.length) return;
    setRaw(keys[Math.max(0, Math.min(keys.length - 1, i))]!);
  };
  const sideOf = (key: string | null) => (key && sides ? sides.findIndex((s) => s.row.has(key)) : -1);

  useKeys(
    (k) => {
      if (k.inInput) return false;
      if (opts.onKey && opts.onKey(k.combo, cursor) === true) return true;
      if (k.combo === 'Ctrl+J') {
        // Exception Reports (negative ledgers, overdue bills, optional / post-dated vouchers).
        void openExceptionReports(app, nav, 'accounts');
        return true;
      }
      const s = sideOf(cursor);
      switch (k.combo) {
        case 'Up':
          moveTo(index - 1);
          return true;
        case 'Down':
          moveTo(index + 1);
          return true;
        case 'PageUp':
          moveTo(index - page);
          return true;
        case 'PageDown':
          moveTo(index + page);
          return true;
        case 'Home':
        case 'Ctrl+Home':
          moveTo(0);
          return true;
        case 'End':
        case 'Ctrl+End':
          moveTo(keys.length - 1);
          return true;
        case 'Left':
        case 'Right': {
          if (!sides || s < 0) return false;
          const target = sides[k.combo === 'Left' ? s - 1 : s + 1];
          if (!target || target.keys.length === 0) return true;
          const r = sides[s]!.row.get(cursor!) ?? 0;
          let best = target.keys[0]!;
          let bestD = Infinity;
          for (const key of target.keys) {
            const d = Math.abs((target.row.get(key) ?? 0) - r);
            if (d < bestD) {
              best = key;
              bestD = d;
            }
          }
          setRaw(best);
          return true;
        }
        case 'Enter':
          if (cursor && opts.onEnter) {
            opts.onEnter(cursor);
            return true;
          }
          return false;
      }
      return false;
    },
    { priority: PRIORITY.screen + 1 },
  );

  return { cursor, setCursor: setRaw, index };
}

/** A Set kept in state with toggle / add / clear helpers (expanded lines, hidden lines). */
export function useKeySet(): {
  set: ReadonlySet<string>;
  toggle(key: string): void;
  add(key: string): void;
  clear(): void;
  popLast(): void;
} {
  const [list, setList] = useState<string[]>([]);
  const set = useMemo(() => new Set(list), [list]);
  return {
    set,
    toggle: (key) => setList((l) => (l.includes(key) ? l.filter((x) => x !== key) : [...l, key])),
    add: (key) => setList((l) => (l.includes(key) ? l : [...l, key])),
    clear: () => setList([]),
    popLast: () => setList((l) => l.slice(0, -1)),
  };
}

/* ----------------------------------------------------------- header block -- */

export interface FinCol {
  key: string;
  label: ReactNode;
  /** px or CSS length. */
  width: number | string;
  align?: 'left' | 'right' | 'center';
  /** Caption over a run of columns ("Closing Balance", "Transactions"). */
  group?: string;
}

export function gridTemplate(cols: FinCol[], first = 'minmax(0,1fr)'): string {
  // Numeric widths are for a 1366 window and scale with it (shared ui/Report rule).
  return [first, ...cols.map((c) => columnWidth(c.width))].join(' ');
}

/** Spaced bold caption: "P a r t i c u l a r s". */
export function Spaced({ children }: { children: string }) {
  return <span className="t-fin-spaced">{children}</span>;
}

/**
 * Tally report header: the left caption ("Particulars") spans the block; on the right the
 * company name and period over the amount columns, then column-group captions and labels.
 */
export function FinHead({
  caption = 'Particulars',
  company,
  period,
  cols,
  template,
}: {
  caption?: ReactNode;
  company: string;
  period: string;
  cols: FinCol[];
  template: string;
}) {
  const hasGroups = cols.some((c) => c.group);
  const groups: { label: string; start: number; end: number }[] = [];
  cols.forEach((c, i) => {
    if (!c.group) return;
    const last = groups[groups.length - 1];
    if (last && last.label === c.group && last.end === i + 2) last.end = i + 3;
    else groups.push({ label: c.group, start: i + 2, end: i + 3 });
  });
  return (
    <div className="t-fin-head" style={{ gridTemplateColumns: template }}>
      <div
        className="t-fin-caption"
        style={{ gridColumn: 1, gridRow: hasGroups ? '1 / span 3' : '1 / span 2' }}
      >
        {typeof caption === 'string' ? <Spaced>{caption}</Spaced> : caption}
      </div>
      <div className="t-fin-hblock" style={{ gridColumn: '2 / -1', gridRow: 1 }}>
        <div className="t-fin-hcompany">{company}</div>
        <div className="t-fin-hperiod">{period}</div>
      </div>
      {groups.map((g) => (
        <div
          key={`${g.label}${g.start}`}
          className="t-fin-hgroup"
          style={{ gridColumn: `${g.start} / ${g.end}`, gridRow: 2 }}
        >
          {g.label}
        </div>
      ))}
      {cols.map((c, i) => (
        <div
          key={c.key}
          className={`t-fin-hcol t-align-${c.align ?? 'right'}`}
          style={{ gridColumn: i + 2, gridRow: hasGroups ? (c.group ? 3 : '2 / span 2') : 2 }}
        >
          {c.label}
        </div>
      ))}
    </div>
  );
}

/** "Ledger: Ramesh Traders                1-Nov-22 to 17-Nov-22" line above a report. */
export function ContextLine({ label, name, right }: { label: string; name: string; right?: string }) {
  return (
    <div className="t-fin-context">
      <span>
        {label}: <b data-testid="t-fin-context-name">{name}</b>
      </span>
      {right ? <b>{right}</b> : null}
    </div>
  );
}

/* --------------------------------------------------------------- pickers -- */

/** Search list dialog (F4: pick a ledger / group …). */
export function PickDialog({
  title,
  options,
  initial,
  onDone,
}: {
  title: string;
  options: ListOption[];
  initial?: string | null;
  onDone: (id: string | undefined) => void;
}) {
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => filterOptions(options, query).filter((o) => !o.header), [options, query]);
  const [rawCursor, setCursor] = useState<string | null>(initial ?? null);
  const current = filtered.find((o) => o.id === rawCursor) ?? filtered[0];
  const shown = filtered.length > 400 ? filtered.slice(0, 400) : filtered;
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!current) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-opt="${CSS.escape(current.id)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  useKeys(
    (k) => {
      const i = current ? filtered.indexOf(current) : -1;
      const go = (n: number) => {
        const o = filtered[Math.max(0, Math.min(filtered.length - 1, n))];
        if (o) setCursor(o.id);
      };
      switch (k.combo) {
        case 'Esc':
          onDone(undefined);
          return true;
        case 'Up':
          go(i - 1);
          return true;
        case 'Down':
          go(i + 1);
          return true;
        case 'PageUp':
          go(i - 15);
          return true;
        case 'PageDown':
          go(i + 15);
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
      <div className="t-goto" role="dialog" aria-modal="true" aria-label={title} data-testid="t-fin-pick">
        <div className="t-goto-title">
          <span>{title}</span>
          <CloseButton onClick={() => onDone(undefined)} />
        </div>
        <input
          className="t-input t-goto-input"
          autoFocus
          value={query}
          placeholder="Type to search"
          onChange={(e) => {
            setQuery(e.target.value);
            setCursor(null);
          }}
          aria-label="Search"
        />
        <div className="t-goto-list" ref={listRef}>
          {shown.map((o) => (
            <div
              key={o.id}
              data-opt={o.id}
              className={`t-list-item ${o === current ? 'is-active' : ''}`}
              onMouseEnter={() => setCursor(o.id)}
              onClick={() => onDone(o.id)}
            >
              <span className="t-list-label">{o.label}</span>
              {o.sub ? <span className="t-list-sub">{o.sub}</span> : null}
            </div>
          ))}
          {filtered.length === 0 ? <div className="t-list-empty">No matching entries</div> : null}
          {filtered.length > shown.length ? (
            <div className="t-list-footer">{filtered.length - shown.length} more ▼ — type to narrow</div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function ledgerOptions(books: Books): ListOption[] {
  return [...books.ledgers.values()]
    .map((l) => ({
      id: l.id,
      label: l.data.name,
      sub: l.data.groupId ? (books.groups.get(l.data.groupId)?.data.name ?? '') : 'Primary',
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function groupOptions(books: Books): ListOption[] {
  return [...books.groups.values()]
    .map((g) => ({
      id: g.id,
      label: g.data.name,
      sub: g.data.parentId ? (books.groups.get(g.data.parentId)?.data.name ?? '') : 'Primary',
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function pick(
  app: TallyApp,
  title: string,
  options: ListOption[],
  initial?: string | null,
): Promise<string | undefined> {
  return app.openDialog<string>((close) => (
    <PickDialog title={title} options={options} initial={initial} onDone={(id) => close(id)} />
  ));
}

/**
 * Screen shown when a report needing a ledger / group is opened without one (Go To →
 * Ledger Vouchers): "Name of Ledger" with the List of Ledgers; Enter opens the report.
 */
export function PickScreen({
  label,
  title,
  options,
  onPick,
}: {
  label: string;
  title: string;
  options: ListOption[];
  onPick: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<string | null>(null);
  const filtered = useMemo(() => filterOptions(options, query), [options, query]);
  const current = filtered.find((o) => o.id === highlight) ?? filtered[0] ?? null;
  useKeys((k) => {
    const idx = current ? filtered.indexOf(current) : -1;
    const go = (n: number) =>
      setHighlight(filtered[Math.max(0, Math.min(filtered.length - 1, n))]?.id ?? null);
    switch (k.combo) {
      case 'Up':
        go(idx - 1);
        return true;
      case 'Down':
        go(idx + 1);
        return true;
      case 'PageDown':
        go(idx + 15);
        return true;
      case 'PageUp':
        go(idx - 15);
        return true;
      case 'Enter':
        if (current) onPick(current.id);
        return true;
      case 'Backspace':
        setQuery((q) => q.slice(0, -1));
        setHighlight(null);
        return true;
      case 'Space':
        if (k.inInput) return false;
        setQuery((q) => (q ? `${q} ` : q));
        setHighlight(null);
        return true;
    }
    if (k.char && !k.inInput) {
      setQuery((q) => q + k.char);
      setHighlight(null);
      return true;
    }
    return false;
  });
  return (
    <div className="t-pick" data-testid="t-fin-pickscreen">
      <div className="t-pick-prompt">
        <span className="t-label">{label}</span>
        <span className="t-colon">:</span>
        <span className="t-pick-query">{query}</span>
        <span className="t-caret" />
      </div>
      <ListPopup
        title={title}
        options={filtered.slice(0, 500)}
        highlightId={current?.id ?? null}
        onPick={onPick}
        onHover={setHighlight}
      />
    </div>
  );
}

/* -------------------------------------------------------- configuration -- */

export interface ConfigField {
  key: string;
  label: string;
}

function ConfigDialog({
  title,
  fields,
  values,
  onDone,
}: {
  title: string;
  fields: ConfigField[];
  values: Record<string, boolean>;
  onDone: (v: Record<string, boolean> | undefined) => void;
}) {
  const [v, setV] = useState(values);
  return (
    <DialogFrame title={title} width={460} onClose={() => onDone(undefined)} className="t-fin-config">
      <TForm
        onAccept={() => onDone(v)}
        onQuit={() => onDone(undefined)}
        confirmAccept={false}
        testId="t-fin-config"
      >
        {fields.map((f) => (
          <YesNoInput
            key={f.key}
            label={f.label}
            value={Boolean(v[f.key])}
            onChange={(x) => setV((o) => ({ ...o, [f.key]: x }))}
            labelWidth={320}
          />
        ))}
      </TForm>
    </DialogFrame>
  );
}

/** F12: Configure — Yes/No options of a report. Resolves with the new values (undefined on Esc). */
export function configure<T extends Record<string, boolean>>(
  app: TallyApp,
  title: string,
  fields: ConfigField[],
  values: T,
): Promise<T | undefined> {
  return app.openDialog<T>((close) => (
    <ConfigDialog title={title} fields={fields} values={values} onDone={(r) => close(r as T | undefined)} />
  ));
}

/* ------------------------------------------------------------ change view -- */

/** Ctrl+H: related reports; picking one replaces the current report (keeping the period). */
export function useChangeView(entries: GotoEntry[]): () => void {
  const app = useTally();
  const nav = useNav();
  return () => {
    void app
      .openDialog<GotoEntry>((close) => (
        <GotoDialog title="Change View" entries={entries} onDone={(e) => close(e)} />
      ))
      .then((e) => {
        if (e) nav.replace(e.screen, e.params);
      });
  };
}

export function financialViews(from: ISODate, to: ISODate): GotoEntry[] {
  const p = { from, to };
  return [
    { label: 'Balance Sheet', group: 'Financial Statements', screen: 'report.balance-sheet', params: p },
    { label: 'Profit & Loss A/c', group: 'Financial Statements', screen: 'report.profit-loss', params: p },
    { label: 'Trial Balance', group: 'Financial Statements', screen: 'report.trial-balance', params: p },
    { label: 'Ratio Analysis', group: 'Financial Statements', screen: 'report.ratio', params: p },
    { label: 'Cash Flow', group: 'Accounting Reports', screen: 'report.cash-flow', params: p },
    { label: 'Funds Flow', group: 'Accounting Reports', screen: 'report.funds-flow', params: p },
    { label: 'Dashboard', group: 'Accounting Reports', screen: 'report.dashboard', params: p },
  ];
}

/* --------------------------------------------------------- windowed body -- */

/**
 * Scroll body that renders only the visible rows (for lists with thousands of lines).
 * Rows are one report row (--t-row, measured live) tall. `cursorIndex` is kept in view.
 */
export function VirtualBody({
  count,
  cursorIndex,
  render,
  className = '',
  testId,
}: {
  count: number;
  cursorIndex: number;
  render: (index: number) => ReactNode;
  className?: string;
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const active = useContext(ScreenActiveContext);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(600);
  const saved = useRef(0);
  const rowH = useRowPitch(ref, ROW_H);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight || 600));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Coming back to this screen (it was display:none): restore the scroll position.
  useLayoutEffect(() => {
    const el = ref.current;
    if (active && el && el.scrollTop !== saved.current) el.scrollTop = saved.current;
  }, [active]);

  useEffect(() => {
    const el = ref.current;
    if (!el || cursorIndex < 0 || !active) return;
    const top = cursorIndex * rowH;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + rowH > el.scrollTop + el.clientHeight) el.scrollTop = top + rowH - el.clientHeight;
  }, [cursorIndex, active, rowH]);

  const overscan = 15;
  const first = Math.max(0, Math.floor(scrollTop / rowH) - overscan);
  const last = Math.min(count, Math.ceil((scrollTop + height) / rowH) + overscan);
  const items: ReactNode[] = [];
  for (let i = first; i < last; i++) items.push(render(i));
  return (
    <div
      ref={ref}
      className={`t-fin-body ${className}`}
      data-testid={testId}
      onScroll={(e) => {
        const st = e.currentTarget.scrollTop;
        saved.current = st;
        setScrollTop(st);
      }}
    >
      <div style={{ height: count * rowH, position: 'relative' }}>
        <div style={{ position: 'absolute', top: first * rowH, left: 0, right: 0 }}>{items}</div>
      </div>
    </div>
  );
}
