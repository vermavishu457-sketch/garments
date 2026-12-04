'use client';

/**
 * The Tally selection list ("List of Ledger Accounts", "List of Groups" …, §3.10)
 * shown on the right side of the work area while a select field has focus.
 * Rendering only — the owning SelectInput handles keys and filtering.
 *
 *   ┌ List of Groups ─────────────┐  #2A67B1 title
 *   │                      Create │  right-aligned action rows (Alt+C)
 *   │─────────────────────────────│
 *   │ ♦ Primary                   │  special entries get the ♦ marker
 *   │█Current Liabilities█████████│  #FEC530 selection bar
 *   │                        8 ▼  │  rows still below the visible part
 *   └─────────────────────────────┘
 *
 * Very long lists (thousands of ledgers) are windowed: only the visible rows are
 * in the DOM.
 */
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ScreenActiveContext } from '../core/keys';
import { CloseButton } from './Dialog';

export interface ListOption {
  id: string;
  label: string;
  /** Right-aligned secondary text (balance, group …). */
  sub?: string;
  /** Section header row (not selectable). */
  header?: boolean;
  /** Special entry like "End of List", "Not Applicable", "Primary" (drawn with the ♦ marker). */
  special?: boolean;
}

export const SIDE_SLOT_ID = 't-side-slot';

/** Lists longer than this render only the rows in view. */
const WINDOW_AT = 500;
const OVERSCAN = 12;

/** Case-insensitive filter: prefix matches first, then word-start, then contains. Headers kept only if a child matches. */
export function filterOptions(options: ListOption[], query: string): ListOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  const scored: { o: ListOption; s: number; i: number }[] = [];
  options.forEach((o, i) => {
    if (o.header) return;
    const l = o.label.toLowerCase();
    let s = -1;
    if (l.startsWith(q)) s = 0;
    else if (l.split(/[\s\-_/&(.]+/).some((w) => w.startsWith(q))) s = 1;
    else if (l.includes(q)) s = 2;
    // Special rows (♦ Primary, ♦ End of List …) only when they match too: with no match the
    // list is empty and Enter does nothing (SPEC §6.2), instead of silently picking them.
    if (s >= 0) scored.push({ o, s, i });
  });
  scored.sort((a, b) => a.s - b.s || a.i - b.i);
  return scored.map((x) => x.o);
}

interface View {
  top: number;
  height: number;
  rowH: number;
}

/** Tracks scroll position / size of the list body (for windowing and the "8 ▼" counter). */
export function useListView(count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ top: 0, height: 0, rowH: 0 });

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const row = el.querySelector<HTMLElement>('.t-list-item, .t-list-header');
      const rowH = row?.offsetHeight || 0;
      setView((v) =>
        v.top === el.scrollTop && v.height === el.clientHeight && v.rowH === rowH
          ? v
          : { top: el.scrollTop, height: el.clientHeight, rowH },
      );
    };
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (innerRef.current) ro.observe(innerRef.current);
    el.addEventListener('scroll', update, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener('scroll', update);
    };
  }, [count]);

  return { ref, innerRef, view };
}

export function ListPopup({
  title,
  options,
  highlightId,
  onPick,
  onHover,
  createLabel,
  onCreate,
  footer,
  inline = false,
  onClose,
}: {
  title: string;
  options: ListOption[];
  highlightId: string | null;
  onPick: (id: string) => void;
  onHover?: (id: string) => void;
  createLabel?: string;
  onCreate?: () => void;
  footer?: string;
  /** Render in place (centred selection box) instead of the right-side slot. */
  inline?: boolean;
  /** Shows a ✕ in the title (mouse equivalent of Esc). */
  onClose?: () => void;
}) {
  // The side slot is shared by every screen: a screen under the top one keeps its list to itself.
  const screenActive = useContext(ScreenActiveContext);
  const slot = !inline && typeof document !== 'undefined' ? document.getElementById(SIDE_SLOT_ID) : null;
  const { ref, innerRef, view } = useListView(options.length);
  const windowed = options.length > WINDOW_AT;
  const rowH = view.rowH || 18;
  const hasGroups = options.some((o) => o.header);

  // Keep the highlighted row in view (without scrolling anything but the list).
  useEffect(() => {
    const el = ref.current;
    if (!el || !highlightId) return;
    let top: number;
    let bottom: number;
    const row = el.querySelector<HTMLElement>(`[data-opt="${CSS.escape(highlightId)}"]`);
    if (row) {
      top = row.offsetTop;
      bottom = top + row.offsetHeight;
    } else {
      const index = options.findIndex((o) => o.id === highlightId);
      if (index < 0) return;
      const h = el.querySelector<HTMLElement>('.t-list-item, .t-list-header')?.offsetHeight || 18;
      top = index * h;
      bottom = top + h;
    }
    if (top < el.scrollTop) el.scrollTop = top;
    else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight;
  }, [highlightId, options, ref]);

  if (!inline && !screenActive) return null;

  let start = 0;
  let end = options.length;
  if (windowed) {
    const visible = view.height ? Math.ceil(view.height / rowH) : 40;
    start = Math.max(0, Math.floor(view.top / rowH) - OVERSCAN);
    end = Math.min(options.length, start + visible + OVERSCAN * 2);
  }
  const below =
    view.rowH && view.height
      ? Math.max(0, options.length - Math.floor((view.top + view.height) / view.rowH))
      : 0;

  const rows: ReactNode[] = [];
  for (let i = start; i < end; i++) {
    const o = options[i]!;
    rows.push(
      o.header ? (
        <div key={`h-${o.id}-${i}`} className="t-list-header">
          {o.label}
        </div>
      ) : (
        <div
          key={o.id}
          data-opt={o.id}
          role="option"
          aria-selected={o.id === highlightId}
          className={`t-list-item ${o.id === highlightId ? 'is-active' : ''} ${o.special ? 'is-special' : ''}`}
          onMouseDown={(e) => e.preventDefault()}
          onMouseEnter={() => onHover?.(o.id)}
          onClick={() => onPick(o.id)}
        >
          <span className="t-list-label">
            {o.special && !o.label.startsWith('♦') ? <span className="t-list-diamond">♦ </span> : null}
            {o.label}
          </span>
          {o.sub ? <span className="t-list-sub">{o.sub}</span> : null}
        </div>
      ),
    );
  }

  const body = (
    <div
      className={`t-list ${inline ? 'is-inline' : ''}`}
      data-testid="t-list"
      role="listbox"
      aria-label={title}
    >
      <div className="t-list-title">
        <span>{title}</span>
        {onClose ? <CloseButton onClick={onClose} /> : null}
      </div>
      {onCreate ? (
        <div className="t-list-actions">
          <div
            className="t-list-create"
            title="Alt+C"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onCreate}
          >
            <button type="button" tabIndex={-1}>
              {createLabel ?? 'Create'}
            </button>
          </div>
        </div>
      ) : null}
      <div className={`t-list-items ${hasGroups ? 'has-groups' : ''}`} ref={ref}>
        <div ref={innerRef}>
          {windowed && start > 0 ? <div className="t-list-spacer" style={{ height: start * rowH }} /> : null}
          {rows}
          {windowed && end < options.length ? (
            <div className="t-list-spacer" style={{ height: (options.length - end) * rowH }} />
          ) : null}
          {options.length === 0 ? <div className="t-list-empty">No matching entries</div> : null}
        </div>
      </div>
      {below > 0 ? (
        <div className="t-list-more" aria-hidden="true">
          {below}
        </div>
      ) : null}
      {footer ? <div className="t-list-footer">{footer}</div> : null}
    </div>
  );
  return slot ? createPortal(body, slot) : body;
}

/**
 * The white box with a bold underlined caption and the amber input above a
 * centred list ("Go To", "Name of Ledger", "Select Company"). Put the list
 * (<ListPopup inline …/>) right after it inside a `.t-select-center` wrapper.
 */
export function PickBox({
  heading,
  children,
  onClose,
}: {
  heading: string;
  /** The amber input: an <input className="t-pickbox-input"> or <PickValue/>. */
  children: ReactNode;
  onClose?: () => void;
}) {
  return (
    <div className="t-pickbox">
      <div className="t-pickbox-head">{heading}</div>
      {children}
      {onClose ? <CloseButton onClick={onClose} /> : null}
    </div>
  );
}

/** Read-only amber input showing typed text with a caret (keys are handled by the screen). */
export function PickValue({ value, testId }: { value: string; testId?: string }) {
  return (
    <div className="t-pickbox-input" data-testid={testId}>
      <span>{value}</span>
      <span className="t-caret" />
    </div>
  );
}
