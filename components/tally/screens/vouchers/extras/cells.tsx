'use client';

/**
 * Field cells for the voucher sub-screens (bill-wise, cost, bank, party details).
 * They plug into <TForm> exactly like the shared inputs (data-tfield + validators),
 * but their selection lists open as small popups anchored to the field, so they
 * work inside modal sub-screens (the shared side "List of …" panel sits under
 * the dialog backdrop).
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { formatDate, parseDateInput } from '@/lib/tally/format';
import type { ISODate } from '@/lib/tally/types';
import { PRIORITY, useKeys } from '../../../core/keys';
import { useForm } from '../../../ui/Form';
import { filterOptions, type ListOption } from '../../../ui/ListPopup';

type Validator = () => string | null;

/** Register a TForm validator that always sees the latest closure. */
function useCellValidator(id: string, fn: Validator) {
  const form = useForm();
  const ref = useRef(fn);
  useLayoutEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    if (!form) return;
    return form.registerValidator(id, () => ref.current());
  }, [form, id]);
}

/* ------------------------------------------------------------ popup select */

export interface PopOption extends ListOption {
  /** Extra columns shown after the label (multi-column popups like "Pending Bills"). */
  cols?: string[];
}

export interface PopColumn {
  label: string;
  align?: 'left' | 'right';
  /** CSS grid track, e.g. '1fr' or '90px'. */
  width?: string;
}

export function PopupSelect({
  value,
  onChange,
  options,
  title,
  columns,
  required,
  label,
  displayValue,
  allowFreeText,
  popupWidth,
  emptyText = 'No matching entries',
  onCreate,
  createLabel = 'Create',
  afterPick,
  className = '',
  testId,
  width,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  options: PopOption[];
  /** Popup title, e.g. "Pending Bills", "Method of Adj.". */
  title: string;
  /** Column captions for a multi-column popup (first = the label column). */
  columns?: PopColumn[];
  required?: boolean | string;
  /** Accessible name (and validation message prefix). */
  label: string;
  /** Text for a value that is not in `options`. */
  displayValue?: string;
  /** Enter on text that matches nothing keeps the typed text as the value. */
  allowFreeText?: boolean;
  popupWidth?: number;
  emptyText?: string;
  /** Alt+C: create from the typed text; resolve with the new option id. */
  onCreate?: (typed: string) => Promise<string | null | undefined> | string | null | undefined;
  createLabel?: string;
  afterPick?: (id: string | null) => void;
  className?: string;
  testId?: string;
  width?: number | string;
}) {
  const id = useId();
  const form = useForm();
  const [focused, setFocused] = useState(false);
  const [typed, setTyped] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<string | null>(null);
  /** The bar was moved from the keyboard since focus (Enter then picks it instead of the value). */
  const [moved, setMoved] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const current = options.find((o) => o.id === value && !o.header);
  const shown = current?.label ?? displayValue ?? value ?? '';
  const filtered = useMemo(
    () => (typed ? (filterOptions(options, query) as PopOption[]) : options),
    [options, query, typed],
  );
  const selectable = useMemo(() => filtered.filter((o) => !o.header), [filtered]);
  // Not typed: the bar rests on the current value (Enter keeps it unless Up/Down moved the bar).
  const active =
    selectable.find((o) => o.id === highlight) ??
    (typed ? selectable[0] : selectable.find((o) => o.id === value));

  useCellValidator(id, () => {
    if (required && !value) return typeof required === 'string' ? required : `${label} cannot be empty`;
    return null;
  });

  // Anchor the popup to the field (below it, or above when there is no room).
  useLayoutEffect(() => {
    const input = inputRef.current;
    const popup = popupRef.current;
    if (!focused || !input || !popup) return;
    const r = input.getBoundingClientRect();
    const w = Math.min(popupWidth ?? Math.max(r.width, 200), window.innerWidth - 16);
    popup.style.width = `${w}px`;
    popup.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`;
    const below = window.innerHeight - r.bottom - 8;
    const above = r.top - 8;
    if (below >= 140 || below >= above) {
      popup.style.top = `${r.bottom + 1}px`;
      popup.style.bottom = '';
      popup.style.maxHeight = `${Math.max(80, below)}px`;
    } else {
      popup.style.top = '';
      popup.style.bottom = `${window.innerHeight - r.top + 1}px`;
      popup.style.maxHeight = `${Math.max(80, above)}px`;
    }
  });

  const activeId = active?.id ?? null;
  useEffect(() => {
    if (!focused || !activeId) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-opt="${CSS.escape(activeId)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [focused, activeId]);

  const pick = (optId: string | null) => {
    const opt = optId ? options.find((o) => o.id === optId) : null;
    const v = opt?.special && opt.id === '__none__' ? null : optId;
    flushSync(() => {
      // Re-picking the current value is not an edit (no "Quit?" for an untouched voucher).
      if (v !== value) onChange(v);
      setTyped(false);
      setQuery('');
      setMoved(false);
      afterPick?.(v);
    });
    form?.next(inputRef.current);
  };

  const create = async () => {
    if (!onCreate) return;
    const newId = await onCreate(typed ? query.trim() : '');
    if (newId) {
      flushSync(() => {
        onChange(newId);
        setTyped(false);
        setQuery('');
      });
      inputRef.current?.focus();
      form?.next(inputRef.current);
    } else inputRef.current?.focus();
  };

  const move = (delta: number) => {
    if (!selectable.length) return;
    const i = active ? selectable.indexOf(active) : -1;
    const next = Math.max(0, Math.min(selectable.length - 1, (i < 0 ? 0 : i) + delta));
    setHighlight(selectable[next]!.id);
    setMoved(true);
  };

  useKeys(
    (k) => {
      switch (k.combo) {
        case 'Up':
          move(-1);
          return true;
        case 'Down':
          move(1);
          return true;
        case 'PageUp':
          move(-10);
          return true;
        case 'PageDown':
          move(10);
          return true;
        case 'Ctrl+Home':
          setHighlight(selectable[0]?.id ?? null);
          setMoved(true);
          return true;
        case 'Ctrl+End':
          setHighlight(selectable[selectable.length - 1]?.id ?? null);
          setMoved(true);
          return true;
        case 'Alt+C':
          if (!onCreate) return false;
          void create();
          return true;
        case 'Enter':
        case 'Tab': {
          if (allowFreeText && typed && query.trim() && selectable.length === 0) {
            pick(query.trim());
            return true;
          }
          if (!typed && value && !moved) {
            pick(value);
            return true;
          }
          // The bar moved with Up/Down (or onto the first match of the typed text) wins.
          if (active) {
            pick(active.id);
            return true;
          }
          if (!required && !query.trim()) {
            pick(null);
            return true;
          }
          return true; // nothing to pick: stay on the field
        }
      }
      return false;
    },
    { active: focused, priority: PRIORITY.field },
  );

  const grid = columns ? columns.map((c) => c.width ?? '1fr').join(' ') : undefined;

  return (
    <span className={`t-x-select ${className}`}>
      <input
        ref={inputRef}
        data-tfield={id}
        data-testid={testId}
        data-backnav={typed && query ? 'false' : undefined}
        className="t-input t-x-input"
        style={width ? { width } : undefined}
        value={focused && typed ? query : shown}
        autoComplete="off"
        spellCheck={false}
        aria-label={label}
        aria-haspopup="listbox"
        onFocus={(e) => {
          setFocused(true);
          setTyped(false);
          setQuery('');
          setMoved(false);
          setHighlight(value ?? options.find((o) => !o.header)?.id ?? null);
          const el = e.target;
          requestAnimationFrame(() => el.select());
        }}
        onBlur={() => {
          setFocused(false);
          setTyped(false);
          setQuery('');
        }}
        onChange={(e) => {
          setTyped(true);
          setQuery(e.target.value);
          setHighlight((filterOptions(options, e.target.value).find((o) => !o.header) ?? null)?.id ?? null);
        }}
      />
      {focused ? (
        <div
          ref={popupRef}
          className="t-x-pop"
          role="listbox"
          aria-label={title}
          data-testid={testId ? `${testId}-list` : undefined}
        >
          <div className="t-x-pop-title">{title}</div>
          {onCreate ? (
            <div className="t-x-pop-actions">
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => void create()}>
                {createLabel}
              </button>
              <span className="t-muted">Alt+C</span>
            </div>
          ) : null}
          {columns ? (
            <div className="t-x-pop-head" style={{ gridTemplateColumns: grid }}>
              {columns.map((c) => (
                <span key={c.label} className={c.align === 'right' ? 't-num' : undefined}>
                  {c.label}
                </span>
              ))}
            </div>
          ) : null}
          <div className="t-x-pop-items" ref={listRef}>
            {filtered.map((o, i) =>
              o.header ? (
                <div key={`h${i}`} className="t-x-pop-header">
                  {o.label}
                </div>
              ) : (
                <div
                  key={o.id}
                  data-opt={o.id}
                  role="option"
                  aria-selected={o === active}
                  className={`t-x-pop-item ${o === active ? 'is-active' : ''} ${o.special ? 'is-special' : ''}`}
                  style={grid ? { gridTemplateColumns: grid } : undefined}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHighlight(o.id)}
                  onClick={() => pick(o.id)}
                >
                  <span className="t-x-pop-label">{o.special ? `♦ ${o.label}` : o.label}</span>
                  {o.cols?.map((c, ci) => (
                    <span key={ci} className={columns?.[ci + 1]?.align === 'right' ? 't-num' : undefined}>
                      {c}
                    </span>
                  ))}
                  {!o.cols && o.sub ? <span className="t-x-pop-sub">{o.sub}</span> : null}
                </div>
              ),
            )}
            {selectable.length === 0 ? <div className="t-x-pop-empty">{emptyText}</div> : null}
          </div>
        </div>
      ) : null}
    </span>
  );
}

/* --------------------------------------------------------------- Dr / Cr */

/** "Dr"/"Cr" cell: D or C sets the side, Space toggles. */
export function DrCrInput({
  value,
  onChange,
  label = 'Dr/Cr',
  testId,
}: {
  value: 'Dr' | 'Cr';
  onChange: (v: 'Dr' | 'Cr') => void;
  label?: string;
  testId?: string;
}) {
  const id = useId();
  const [focused, setFocused] = useState(false);
  useKeys(
    (k) => {
      const c = k.char?.toLowerCase();
      if (c === 'd') return (onChange('Dr'), true);
      if (c === 'c') return (onChange('Cr'), true);
      if (k.combo === 'Space') return (onChange(value === 'Dr' ? 'Cr' : 'Dr'), true);
      if (k.char) return true; // other characters are ignored
      return false;
    },
    { active: focused, priority: PRIORITY.field },
  );
  return (
    <input
      data-tfield={id}
      data-testid={testId}
      className="t-input t-x-drcr"
      value={value}
      readOnly
      aria-label={label}
      onFocus={(e) => {
        setFocused(true);
        const el = e.target;
        requestAnimationFrame(() => el.select());
      }}
      onBlur={() => setFocused(false)}
      onDoubleClick={() => onChange(value === 'Dr' ? 'Cr' : 'Dr')}
    />
  );
}

/* ------------------------------------------------------- optional date */

/** Date field that may be left blank (Bank Date, Inst Date …). */
export function OptionalDateInput({
  value,
  onChange,
  reference,
  label,
  required,
  testId,
}: {
  value: ISODate | null;
  onChange: (v: ISODate | null) => void;
  reference: ISODate;
  label: string;
  required?: boolean;
  testId?: string;
}) {
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? formatDate(value);
  useCellValidator(id, () => {
    if (text !== null && text.trim() && !parseDateInput(text, reference)) return `${label}: invalid date`;
    const v = text !== null ? (text.trim() ? parseDateInput(text, reference) : null) : value;
    if (required && !v) return `${label} is required`;
    return null;
  });
  return (
    <input
      data-tfield={id}
      data-testid={testId}
      className="t-input t-x-date"
      value={shown}
      autoComplete="off"
      aria-label={label}
      onFocus={(e) => {
        setText(shown);
        const el = e.target;
        requestAnimationFrame(() => el.select());
      }}
      onChange={(e) => {
        setText(e.target.value);
        if (!e.target.value.trim()) onChange(null);
        else {
          const v = parseDateInput(e.target.value, reference);
          if (v) onChange(v);
        }
      }}
      onBlur={() => setText(null)}
    />
  );
}

/* ------------------------------------------------------------ frame bits */

/** Bottom bar of a sub-screen: clickable "Key: Label" buttons. */
export function SubBar({
  items,
}: {
  items: { keyLabel: string; label: string; onClick: () => void; disabled?: boolean }[];
}) {
  return (
    <div className="t-x-bar">
      {items.map((b) => (
        <button
          key={b.keyLabel + b.label}
          type="button"
          className="t-x-bar-btn"
          disabled={b.disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={b.onClick}
        >
          <span className="t-x-bar-key">{b.keyLabel}:</span> {b.label}
        </button>
      ))}
    </div>
  );
}

/** Modal sub-screen frame (dims everything behind it; ✕ = Esc). */
export function SubScreen({
  title,
  heading,
  width = 760,
  children,
  onClose,
  testId,
  className = '',
}: {
  title: string;
  heading?: ReactNode;
  width?: number;
  children: ReactNode;
  onClose: () => void;
  testId?: string;
  className?: string;
}) {
  return (
    <div className="t-dialog-backdrop is-dim t-x-backdrop">
      <div
        className={`t-x-frame ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ width }}
        data-testid={testId}
      >
        <div className="t-x-title">
          <span>{title}</span>
          <button
            type="button"
            className="t-close-x"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClose}
            aria-label="Close (Esc)"
            title="Close (Esc)"
            data-testid="t-close-x"
          >
            ✕
          </button>
        </div>
        {heading ? <div className="t-x-heading">{heading}</div> : null}
        {children}
      </div>
    </div>
  );
}
