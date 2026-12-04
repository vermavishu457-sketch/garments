'use client';

/**
 * Windowed report table for long lists (bank lines, registers, pending changes):
 * only the visible rows are rendered, so 20k+ lines scroll and move instantly.
 *
 * Keys (through the dispatcher): Up/Down, PageUp/PageDown, Home/End (Ctrl+Home/End)
 * move the yellow bar; Enter calls onEnter. `keysInInput` lets the arrows work
 * while an input inside the active row has focus (BRS bank date).
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { PRIORITY, useKeys } from '../../core/keys';

export interface VColumn {
  key: string;
  label: ReactNode;
  /** px / CSS length; omit for the flexible column. */
  width?: number | string;
  align?: 'left' | 'right' | 'center';
  className?: string;
}

export const ROW_H = 21;

export function VirtualTable<T>({
  columns,
  rows,
  rowKey,
  cell,
  cursor,
  onCursor,
  onEnter,
  onKey,
  rowClass,
  footer,
  header,
  emptyText = 'No entries.',
  keysInInput = false,
  active = true,
  testId,
}: {
  columns: VColumn[];
  rows: readonly T[];
  rowKey: (row: T, index: number) => string;
  cell: (row: T, column: string, index: number, isActive: boolean) => ReactNode;
  cursor: number;
  onCursor: (index: number) => void;
  onEnter?: (row: T, index: number) => void;
  /** Screen keys with the current row (return true when handled). */
  onKey?: (combo: string, row: T | undefined, index: number) => boolean | void;
  rowClass?: (row: T, index: number) => string;
  footer?: ReactNode;
  header?: ReactNode;
  emptyText?: string;
  keysInInput?: boolean;
  active?: boolean;
  testId?: string;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 600 });
  const template = gridTemplate(columns);
  const cur = rows.length ? Math.max(0, Math.min(rows.length - 1, cursor)) : -1;

  // Track the viewport size.
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setView({ top: el.scrollTop, height: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Keep the cursor row visible.
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el || cur < 0) return;
    const top = cur * ROW_H;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight;
  }, [cur]);

  const page = Math.max(1, Math.floor(view.height / ROW_H) - 1);
  const move = (to: number) => {
    if (!rows.length) return;
    onCursor(Math.max(0, Math.min(rows.length - 1, to)));
  };

  useKeys(
    (k) => {
      if (k.inInput && !keysInInput) return false;
      if (onKey && onKey(k.combo, rows[cur], cur) === true) return true;
      switch (k.combo) {
        case 'Up':
          move(cur - 1);
          return true;
        case 'Down':
          move(cur + 1);
          return true;
        case 'PageUp':
          move(cur - page);
          return true;
        case 'PageDown':
          move(cur + page);
          return true;
        case 'Ctrl+Home':
        case 'Home':
          if (k.inInput && k.combo === 'Home') return false;
          move(0);
          return true;
        case 'Ctrl+End':
        case 'End':
          if (k.inInput && k.combo === 'End') return false;
          move(rows.length - 1);
          return true;
        case 'Enter':
          if (onEnter && cur >= 0) {
            onEnter(rows[cur]!, cur);
            return true;
          }
          return false;
      }
      return false;
    },
    { active, priority: PRIORITY.screen + 1 },
  );

  const first = Math.max(0, Math.floor(view.top / ROW_H) - 8);
  const last = Math.min(rows.length, Math.ceil((view.top + view.height) / ROW_H) + 8);
  const visible: ReactNode[] = [];
  for (let i = first; i < last; i++) {
    const row = rows[i]!;
    const isActive = i === cur;
    visible.push(
      <div
        key={rowKey(row, i)}
        role="row"
        aria-selected={isActive || undefined}
        data-row-index={i}
        className={`t-vt-row ${isActive ? 'is-active' : ''} ${rowClass?.(row, i) ?? ''}`}
        style={{ top: i * ROW_H, gridTemplateColumns: template }}
        onMouseDown={() => onCursor(i)}
        onDoubleClick={() => onEnter?.(row, i)}
      >
        {columns.map((c) => (
          <div key={c.key} role="gridcell" className={`${alignClass(c.align)} ${c.className ?? ''}`}>
            {cell(row, c.key, i, isActive)}
          </div>
        ))}
      </div>,
    );
  }

  return (
    <div className="t-vt" data-testid={testId}>
      {header}
      <div className="t-vt-head" style={{ gridTemplateColumns: template }} role="row">
        {columns.map((c) => (
          <div key={c.key} className={alignClass(c.align)} role="columnheader">
            {c.label}
          </div>
        ))}
      </div>
      <div
        className="t-vt-body"
        ref={bodyRef}
        role="grid"
        onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
      >
        {rows.length === 0 ? <div className="t-vt-empty">{emptyText}</div> : null}
        <div className="t-vt-spacer" style={{ height: rows.length * ROW_H }}>
          {visible}
        </div>
      </div>
      {footer ? <div className="t-vt-foot">{footer}</div> : null}
    </div>
  );
}

export function gridTemplate(columns: VColumn[]): string {
  return columns
    .map((c) =>
      c.width === undefined ? 'minmax(0,1fr)' : typeof c.width === 'number' ? `${c.width}px` : c.width,
    )
    .join(' ');
}

function alignClass(a: VColumn['align']): string {
  return a === 'right' ? 't-r' : a === 'center' ? 't-c' : '';
}

/** A footer line aligned to the table's columns. */
export function FootRow({
  columns,
  cells,
  className = '',
}: {
  columns: VColumn[];
  cells: Record<string, ReactNode>;
  className?: string;
}) {
  return (
    <div className={`t-vt-foot-row ${className}`} style={{ gridTemplateColumns: gridTemplate(columns) }}>
      {columns.map((c) => (
        <div key={c.key} className={alignClass(c.align)}>
          {cells[c.key]}
        </div>
      ))}
    </div>
  );
}
