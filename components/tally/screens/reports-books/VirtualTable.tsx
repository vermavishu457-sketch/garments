'use client';

/**
 * Windowed report table for long reports (Day Book with 20k+ vouchers, registers,
 * outstandings). Same look and keys as ui/Report's ReportTable, but only the rows
 * in view are rendered, so moving the cursor stays instant at any size.
 *
 * Keys: Up/Down/PageUp/PageDown/Home/End move the cursor bar between focusable
 * rows; Enter opens; Space marks. `onKey(combo, currentRow)` runs first for
 * screen actions on the highlighted row (Alt+D, Alt+X, Ctrl+R …).
 * Mouse: click highlights, double-click opens.
 */
import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { PRIORITY, ScreenActiveContext, useKeys } from '../../core/keys';
import { columnWidth, type Column } from '../../ui/Report';

export interface VRow {
  key: string;
  cells: Record<string, ReactNode>;
  /** Can hold the cursor (rows with onEnter always can). */
  focusable?: boolean;
  onEnter?: () => void;
  /** Indentation level of the first column. */
  level?: number;
  bold?: boolean;
  italic?: boolean;
  ruleAbove?: boolean;
  className?: string;
  /** Plain values for export/print (defaults to the string/number cells). */
  text?: Record<string, string | number | null>;
}

const OVERSCAN = 6;

export function VirtualTable({
  columns,
  rows,
  totals,
  headerTop,
  active = true,
  onKey,
  emptyText = '',
  testId,
  className = '',
  marked,
  onToggleMark,
  stripe = false,
  footer,
  onOpen,
}: {
  columns: Column[];
  rows: VRow[];
  totals?: Record<string, ReactNode> | null;
  headerTop?: ReactNode;
  active?: boolean;
  onKey?: (combo: string, row: VRow | null) => boolean | void;
  emptyText?: string;
  testId?: string;
  className?: string;
  marked?: ReadonlySet<string>;
  onToggleMark?: (key: string) => void;
  /** Alternate row shading (F12 > Enable Stripe View). */
  stripe?: boolean;
  /** Rendered under the totals (e.g. the bottom bar). */
  footer?: ReactNode;
  /** Enter / double-click on a focusable row without its own onEnter. */
  onOpen?: (row: VRow) => void;
}) {
  const screenActive = useContext(ScreenActiveContext);
  const focusIdx = useMemo(() => {
    const out: number[] = [];
    rows.forEach((r, i) => {
      if (r.focusable || r.onEnter) out.push(i);
    });
    return out;
  }, [rows]);
  const keyPos = useMemo(() => {
    const m = new Map<string, number>();
    focusIdx.forEach((ri, fi) => m.set(rows[ri]!.key, fi));
    return m;
  }, [rows, focusIdx]);

  // Cursor = key of the highlighted row + its position (fallback when the key disappears).
  const [cur, setCur] = useState<{ key: string | null; pos: number }>({ key: null, pos: 0 });
  let pos = cur.key !== null ? keyPos.get(cur.key) : undefined;
  if (pos === undefined) pos = focusIdx.length ? Math.min(cur.pos, focusIdx.length - 1) : -1;
  const cursorRow = pos >= 0 ? focusIdx[pos]! : -1;
  const current = cursorRow >= 0 ? rows[cursorRow]! : null;

  const scrollerRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLDivElement>(null);
  const [rowH, setRowH] = useState(20);
  const [viewH, setViewH] = useState(600);
  const [scrollTop, setScrollTop] = useState(0);
  const lastScroll = useRef(0);

  useEffect(() => {
    const el = scrollerRef.current;
    const probe = probeRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (el.clientHeight > 0) setViewH(el.clientHeight);
      const h = probe?.getBoundingClientRect().height ?? 0;
      if (h > 4) setRowH(Math.round(h * 100) / 100);
    });
    ro.observe(el);
    if (probe) ro.observe(probe);
    return () => ro.disconnect();
  }, []);

  // Coming back to this screen (Esc from a drill-down): put the scroll position back.
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (screenActive && el && el.scrollTop !== lastScroll.current) el.scrollTop = lastScroll.current;
  }, [screenActive]);

  // Keep the cursor row in view.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || cursorRow < 0 || !screenActive) return;
    const top = cursorRow * rowH;
    const bottom = top + rowH;
    const view = el.clientHeight || viewH;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (bottom > el.scrollTop + view) el.scrollTop = Math.max(0, bottom - view);
  }, [cursorRow, rowH, viewH, screenActive]);

  const page = Math.max(1, Math.floor(viewH / rowH) - 1);
  const moveTo = (p: number) => {
    if (!focusIdx.length) return;
    const n = Math.max(0, Math.min(focusIdx.length - 1, p));
    setCur({ key: rows[focusIdx[n]!]!.key, pos: n });
  };
  const move = (delta: number) => moveTo((pos < 0 ? 0 : pos) + delta);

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
          moveTo(0);
          return true;
        case 'End':
        case 'Ctrl+End':
          moveTo(focusIdx.length - 1);
          return true;
        case 'Enter':
          if (current?.onEnter) {
            current.onEnter();
            return true;
          }
          if (current && onOpen) {
            onOpen(current);
            return true;
          }
          return false;
        case 'Space':
        case 'Shift+Space':
          if (current && onToggleMark) {
            onToggleMark(current.key);
            move(1);
            return true;
          }
          return false;
      }
      return false;
    },
    { active, priority: PRIORITY.screen + 1 },
  );

  // Stable row callbacks, so memoised rows only re-render when their own state changes.
  const openRef = useRef(onOpen);
  useLayoutEffect(() => {
    openRef.current = onOpen;
  });
  const hasOpen = Boolean(onOpen);
  const select = useCallback(
    (key: string) => {
      const p = keyPos.get(key);
      if (p !== undefined) setCur({ key, pos: p });
    },
    [keyPos],
  );
  const activate = useCallback((r: VRow) => {
    if (r.onEnter) r.onEnter();
    else if (r.focusable) openRef.current?.(r);
  }, []);

  // Widths are given for a 1366 window and scale with it (like ReportTable), so dates and amounts never clip.
  const template = columns.map((c) => columnWidth(c.width)).join(' ');
  // Phone widths (books.css): the table scrolls sideways instead of squeezing Particulars to nothing.
  const minWidth = columns.reduce(
    (sum, c) => sum + (typeof c.width === 'number' ? Math.round(c.width * 0.8) : 160),
    0,
  );

  const start = Math.max(0, Math.floor(scrollTop / rowH) - OVERSCAN);
  const end = Math.min(rows.length, Math.ceil((scrollTop + viewH) / rowH) + OVERSCAN);
  const below = Math.max(0, rows.length - Math.floor((scrollTop + viewH) / rowH));

  return (
    <div
      className={`t-report t-rb-vt ${stripe ? 't-rb-stripe' : ''} ${className}`}
      data-testid={testId}
      style={{ '--t-vt-minw': `${minWidth}px` } as CSSProperties}
    >
      {headerTop}
      <div className="t-report-head" style={{ gridTemplateColumns: template }}>
        {columns.map((c) => (
          <div key={c.key} className={`t-report-th t-align-${c.align ?? 'left'}`}>
            {c.label}
            {c.sub ? <div className="t-report-th-sub">{c.sub}</div> : null}
          </div>
        ))}
      </div>
      <div
        className="t-report-body t-rb-scroll"
        ref={scrollerRef}
        role="grid"
        aria-rowcount={rows.length}
        onScroll={(e) => {
          if (!screenActive) return;
          lastScroll.current = e.currentTarget.scrollTop;
          setScrollTop(e.currentTarget.scrollTop);
        }}
      >
        <div ref={probeRef} className="t-report-row t-rb-probe" aria-hidden="true">
          <div className="t-report-td">Xy</div>
        </div>
        {rows.length === 0 && emptyText ? <div className="t-report-empty">{emptyText}</div> : null}
        {start > 0 ? <div style={{ height: start * rowH }} /> : null}
        {rows.slice(start, end).map((r, i) => {
          const index = start + i;
          return (
            <RowView
              key={r.key}
              row={r}
              columns={columns}
              template={template}
              rowH={rowH}
              isCursor={index === cursorRow}
              isMarked={Boolean(marked?.has(r.key))}
              alt={stripe && index % 2 === 1}
              link={Boolean(r.onEnter || ((r.focusable || r.onEnter) && hasOpen))}
              onSelect={select}
              onActivate={activate}
            />
          );
        })}
        {end < rows.length ? <div style={{ height: (rows.length - end) * rowH }} /> : null}
      </div>
      {below > 0 ? (
        <div className="t-rb-more" aria-hidden="true">
          {below} ▼
        </div>
      ) : null}
      {totals ? (
        <div className="t-report-foot" style={{ gridTemplateColumns: template }}>
          {columns.map((c) => (
            <div key={c.key} className={`t-report-td t-align-${c.align ?? 'left'}`}>
              {totals[c.key]}
            </div>
          ))}
        </div>
      ) : null}
      {footer}
    </div>
  );
}

const RowView = memo(function RowView({
  row: r,
  columns,
  template,
  rowH,
  isCursor,
  isMarked,
  alt,
  link,
  onSelect,
  onActivate,
}: {
  row: VRow;
  columns: Column[];
  template: string;
  rowH: number;
  isCursor: boolean;
  isMarked: boolean;
  alt: boolean;
  link: boolean;
  onSelect: (key: string) => void;
  onActivate: (row: VRow) => void;
}) {
  const focus = Boolean(r.onEnter || r.focusable);
  return (
    <div
      data-row={r.key}
      role="row"
      aria-selected={isCursor || undefined}
      className={`t-report-row ${isCursor ? 'is-active' : ''} ${isMarked ? 'is-marked' : ''} ${r.bold ? 'is-bold' : ''} ${
        r.italic ? 'is-italic' : ''
      } ${r.ruleAbove ? 'has-rule' : ''} ${link ? 'is-link' : ''} ${alt ? 't-rb-alt' : ''} ${r.className ?? ''}`}
      style={{ gridTemplateColumns: template, height: rowH }}
      onClick={() => focus && onSelect(r.key)}
      onDoubleClick={() => focus && onActivate(r)}
    >
      {columns.map((c, ci) => (
        <div
          key={c.key}
          role="gridcell"
          className={`t-report-td t-align-${c.align ?? 'left'}`}
          style={
            ci === 0 && r.level
              ? { paddingLeft: `calc(var(--t-cell-pad, 6px) + ${r.level} * var(--t-indent, 18px))` }
              : undefined
          }
        >
          {r.cells[c.key]}
        </div>
      ))}
    </div>
  );
});

/** Plain table for export/print from VRows (numbers stay numbers). */
export function exportRows(columns: Column[], rows: VRow[]): (string | number | null)[][] {
  return rows.map((r) =>
    columns.map((c) => {
      if (r.text && c.key in r.text) return r.text[c.key] ?? null;
      const v = r.cells[c.key];
      return typeof v === 'string' || typeof v === 'number' ? v : null;
    }),
  );
}
