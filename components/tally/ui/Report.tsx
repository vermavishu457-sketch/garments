'use client';

/**
 * Report building blocks (Day Book, Trial Balance, Ledger Vouchers, Stock Summary …).
 *
 *   <ReportTable
 *     columns={[{ key: 'name', label: 'Particulars' }, { key: 'dr', label: 'Debit', width: 140, align: 'right' }]}
 *     rows={[{ key, cells: { name: 'Cash', dr: '1,000.00' }, onEnter: () => nav.push(...) }]}
 *     totals={{ name: 'Grand Total', dr: '1,000.00' }}
 *   />
 *
 * Keys: Up/Down/PageUp/PageDown/Home/End move the yellow cursor bar between rows
 * that can be opened (have onEnter) or `selectable` rows; Enter drills down;
 * Space marks/unmarks a row (for multi-select actions).
 */
import { isValidElement, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { PRIORITY, useKeys } from '../core/keys';

export interface Column {
  key: string;
  label: ReactNode;
  /** px or CSS length; omit for the flexible "Particulars" column. */
  width?: number | string;
  align?: 'left' | 'right' | 'center';
  /** Optional second header line (e.g. "Debit" over "Amount"). */
  sub?: ReactNode;
}

export interface Row {
  key: string;
  cells: Record<string, ReactNode>;
  /** Indentation level of the first column. */
  level?: number;
  bold?: boolean;
  italic?: boolean;
  /** Thin rule above the row (sub-totals). */
  ruleAbove?: boolean;
  onEnter?: () => void;
  /** Can be highlighted even without onEnter. */
  selectable?: boolean;
  className?: string;
}

export function ReportTable({
  columns,
  rows,
  totals,
  headerTop,
  active = true,
  initialKey,
  onCursorChange,
  onKey,
  emptyText = '',
  testId,
  className = '',
  marked,
  onToggleMark,
}: {
  columns: Column[];
  rows: Row[];
  totals?: Record<string, ReactNode> | null;
  /** Extra header row above the column labels (company name / period block). */
  headerTop?: ReactNode;
  active?: boolean;
  initialKey?: string;
  onCursorChange?: (row: Row | null) => void;
  /** Screen-specific keys with access to the highlighted row. */
  onKey?: (combo: string, row: Row | null) => boolean | void;
  emptyText?: string;
  testId?: string;
  className?: string;
  marked?: Set<string>;
  onToggleMark?: (key: string) => void;
}) {
  const focusable = useMemo(() => rows.filter((r) => r.onEnter || r.selectable), [rows]);
  const [rawCursor, setCursor] = useState<string | null>(initialKey ?? null);
  const cursor =
    focusable.length === 0
      ? null
      : rawCursor && focusable.some((r) => r.key === rawCursor)
        ? rawCursor
        : focusable[0]!.key;
  const bodyRef = useRef<HTMLDivElement>(null);

  const current = focusable.find((r) => r.key === cursor) ?? null;

  useEffect(() => {
    onCursorChange?.(current);
    if (!cursor) return;
    const el = bodyRef.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(cursor)}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [cursor, current, onCursorChange]);

  const move = (delta: number) => {
    if (!focusable.length) return;
    const i = focusable.findIndex((r) => r.key === cursor);
    const n = Math.max(0, Math.min(focusable.length - 1, (i < 0 ? 0 : i) + delta));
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
          move(-20);
          return true;
        case 'PageDown':
          move(20);
          return true;
        case 'Home':
        case 'Ctrl+Home':
          if (focusable[0]) setCursor(focusable[0].key);
          return true;
        case 'End':
        case 'Ctrl+End':
          if (focusable.length) setCursor(focusable[focusable.length - 1]!.key);
          return true;
        case 'Enter':
          if (current?.onEnter) {
            current.onEnter();
            return true;
          }
          return false;
        case 'Space':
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

  const template = columns.map((c) => columnWidth(c.width)).join(' ');
  const caption = isValidElement(headerTop) && headerTop.type === ReportCaption ? headerTop : null;
  // The caption (company / period) sits over the trailing amount columns, like TallyPrime.
  let span = columns.length;
  while (span > 1 && columns[span - 1]!.align === 'right') span--;
  if (span === columns.length) span = columns.length - 1;
  const captionStart = caption && columns.length > 1 ? Math.max(1, span) : -1;

  return (
    <div className={`t-report ${className}`} data-testid={testId}>
      {caption && captionStart > 0 ? null : headerTop}
      <div
        className={`t-report-head ${captionStart > 0 ? 'has-caption' : ''}`}
        style={{ gridTemplateColumns: template }}
      >
        {captionStart > 0 ? (
          <div
            className="t-report-head-caption"
            style={{ gridColumn: `${captionStart + 1} / -1`, gridRow: 1 }}
          >
            {caption}
          </div>
        ) : null}
        {columns.map((c, ci) => (
          <div
            key={c.key}
            className={`t-report-th t-align-${c.align ?? 'left'} ${ci === 0 ? 'is-first' : ''} ${captionStart > 0 && ci >= captionStart ? 'is-under-caption' : ''}`}
            style={
              captionStart > 0
                ? ci === 0
                  ? { gridColumn: 1, gridRow: '1 / span 2' }
                  : { gridColumn: ci + 1, gridRow: 2 }
                : undefined
            }
          >
            {ci === 0 && captionStart > 0 && typeof c.label === 'string' ? (
              <span className="t-spaced">{c.label}</span>
            ) : (
              c.label
            )}
            {c.sub ? <div className="t-report-th-sub">{c.sub}</div> : null}
          </div>
        ))}
      </div>
      <div className="t-report-body" ref={bodyRef} role="grid">
        {rows.length === 0 && emptyText ? <div className="t-report-empty">{emptyText}</div> : null}
        {rows.map((r) => {
          const isCursor = r.key === cursor;
          const isMarked = marked?.has(r.key);
          return (
            <div
              key={r.key}
              data-row={r.key}
              role="row"
              aria-selected={isCursor || undefined}
              className={`t-report-row ${isCursor ? 'is-active' : ''} ${isMarked ? 'is-marked' : ''} ${r.bold ? 'is-bold' : ''} ${r.italic ? 'is-italic' : ''} ${r.ruleAbove ? 'has-rule' : ''} ${r.onEnter ? 'is-link' : ''} ${r.className ?? ''}`}
              style={{ gridTemplateColumns: template }}
              onClick={() => (r.onEnter || r.selectable) && setCursor(r.key)}
              onDoubleClick={() => r.onEnter?.()}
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
        })}
      </div>
      {totals ? (
        <div className="t-report-foot" style={{ gridTemplateColumns: template }}>
          {columns.map((c, ci) => (
            <div
              key={c.key}
              className={`t-report-td t-align-${c.align ?? 'left'} ${ci === 0 ? 'is-first' : ''}`}
            >
              {totals[c.key]}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Column widths given in px are sized for a 1366-wide window and scale with the
 * window like the text does (so amounts never clip at 1920).
 */
export function columnWidth(width: Column['width']): string {
  if (width === undefined) return 'minmax(0,1fr)';
  if (typeof width === 'number')
    return `max(${Math.round(width * 0.8)}px, calc(var(--t-u, 0.711px) * ${Math.round(width * 1.406)}))`;
  return width;
}

/**
 * Live row pitch (px) of report lines — the CSS `--t-row` token, which scales with the
 * window — for windowed lists that position rows by index. Measures a hidden probe
 * inside `ref` and follows window resizes. Returns `fallback` until measured.
 */
export function useRowPitch(ref: RefObject<HTMLElement | null>, fallback = 17): number {
  const [pitch, setPitch] = useState(fallback);
  useEffect(() => {
    const host = ref.current;
    if (!host || typeof ResizeObserver === 'undefined') return;
    const probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText =
      'position:absolute;top:0;left:0;width:1px;height:var(--t-row,17px);visibility:hidden;pointer-events:none';
    host.appendChild(probe);
    const ro = new ResizeObserver(() => {
      const h = probe.getBoundingClientRect().height;
      if (h > 4) setPitch(Math.round(h * 100) / 100);
    });
    ro.observe(probe);
    return () => {
      ro.disconnect();
      probe.remove();
    };
  }, [ref]);
  return pitch;
}

/**
 * Company name + period block shown at the top-right of report column headers.
 * Passed as ReportTable's `headerTop`, it is drawn over the amount columns (TallyPrime style).
 */
export function ReportCaption({ company, period, sub }: { company: string; period?: string; sub?: string }) {
  return (
    <div className="t-report-caption">
      <div className="t-report-caption-company">{company}</div>
      {sub ? <div className="t-report-caption-sub">{sub}</div> : null}
      {period ? <div className="t-report-caption-period">{period}</div> : null}
    </div>
  );
}
