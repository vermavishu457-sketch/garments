'use client';

/**
 * Tally menu box (Gateway of Tally, List of Masters, Display More Reports …).
 *
 *  · Up/Down (and Home/End/PageUp/PageDown) move the highlight.
 *  · The highlighted HOT KEY letter of an item opens it directly.
 *  · Enter opens the highlighted item; Esc is left to the screen (usually pop).
 *  · Mouse: click opens.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { PRIORITY, useKeys } from '../core/keys';

export type MenuItem =
  | { type: 'header'; label: string }
  | { type: 'gap' }
  | {
      type?: 'item';
      label: string;
      /** Hot key letter (must appear in label). Defaults to the first unused letter. */
      hotkey?: string;
      action: () => void;
      disabled?: boolean;
      /** Right-aligned hint text, e.g. a shortcut. */
      hint?: string;
    };

type Item = Extract<MenuItem, { action: () => void }>;

function isItem(m: MenuItem): m is Item {
  return m.type === undefined || m.type === 'item';
}

/** Assign hot keys: explicit first, then first free letter of each label. */
export function assignHotkeys(items: MenuItem[]): Map<Item, string> {
  const used = new Set<string>();
  const out = new Map<Item, string>();
  for (const m of items) {
    if (isItem(m) && m.hotkey) {
      out.set(m, m.hotkey.toLowerCase());
      used.add(m.hotkey.toLowerCase());
    }
  }
  for (const m of items) {
    if (!isItem(m) || out.has(m)) continue;
    const letter = [...m.label.toLowerCase()].find((c) => /[a-z0-9]/.test(c) && !used.has(c));
    if (letter) {
      out.set(m, letter);
      used.add(letter);
    }
  }
  return out;
}

export function HotLabel({ label, hotkey }: { label: string; hotkey?: string }) {
  if (!hotkey) return <>{label}</>;
  const idx = label.toLowerCase().indexOf(hotkey.toLowerCase());
  if (idx < 0) return <>{label}</>;
  return (
    <>
      {label.slice(0, idx)}
      <span className="t-hot">{label[idx]}</span>
      {label.slice(idx + 1)}
    </>
  );
}

export function MenuPanel({
  title,
  items,
  initialIndex,
  active = true,
  width,
  className = '',
  onIndexChange,
  testId,
  onClose,
  ownKeys = false,
}: {
  /** Shows a ✕ in the title (dropdown menus). */
  onClose?: () => void;
  /**
   * Handle keys even when a text field (of the screen underneath) still has focus.
   * Top-menu drop-downs set this: while open they own the keyboard, so a hot key
   * runs the item instead of typing into the field.
   */
  ownKeys?: boolean;
  title: string;
  items: MenuItem[];
  initialIndex?: number;
  active?: boolean;
  width?: number | string;
  className?: string;
  onIndexChange?: (index: number) => void;
  testId?: string;
}) {
  const hotkeys = useMemo(() => assignHotkeys(items), [items]);
  const selectable = useMemo(
    () => items.map((m, i) => (isItem(m) && !m.disabled ? i : -1)).filter((i) => i >= 0),
    [items],
  );
  const [rawIndex, setIndex] = useState(() =>
    initialIndex !== undefined && selectable.includes(initialIndex) ? initialIndex : (selectable[0] ?? 0),
  );
  const index = selectable.includes(rawIndex) ? rawIndex : (selectable[0] ?? 0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onIndexChange?.(index);
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [index, onIndexChange]);

  const move = (delta: number) => {
    const pos = selectable.indexOf(index);
    const next = selectable[Math.max(0, Math.min(selectable.length - 1, pos + delta))];
    if (next !== undefined) setIndex(next);
  };

  useKeys(
    (k) => {
      if (k.inInput && !ownKeys) return false;
      switch (k.combo) {
        case 'Up':
          move(-1);
          return true;
        case 'Down':
          move(1);
          return true;
        case 'Home':
        case 'PageUp':
          setIndex(selectable[0] ?? 0);
          return true;
        case 'End':
        case 'PageDown':
          setIndex(selectable[selectable.length - 1] ?? 0);
          return true;
        case 'Enter': {
          const m = items[index];
          if (m && isItem(m) && !m.disabled) m.action();
          return true;
        }
      }
      if (k.char) {
        const ch = k.char.toLowerCase();
        for (const [m, hk] of hotkeys) {
          if (hk === ch && !m.disabled) {
            setIndex(items.indexOf(m));
            m.action();
            return true;
          }
        }
      }
      return false;
    },
    { active, priority: PRIORITY.screen + 1 },
  );

  return (
    <div className={`t-menu ${className}`} style={width ? { width } : undefined} data-testid={testId}>
      <div className="t-menu-title">
        <span>{title}</span>
        {onClose ? (
          <button
            type="button"
            className="t-close-x"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClose}
            aria-label="Close (Esc)"
            title="Close (Esc)"
          >
            ✕
          </button>
        ) : null}
      </div>
      <div className="t-menu-list" ref={listRef} role="menu" aria-label={title}>
        {items.map((m, i) => {
          if (m.type === 'header') {
            return (
              <div key={`h${i}`} className="t-menu-header">
                {m.label}
              </div>
            );
          }
          if (m.type === 'gap') return <div key={`g${i}`} className="t-menu-gap" />;
          const it = m as Item;
          return (
            <div
              key={`${it.label}${i}`}
              data-index={i}
              role="menuitem"
              aria-disabled={it.disabled || undefined}
              className={`t-menu-item ${i === index ? 'is-active' : ''} ${it.disabled ? 'is-disabled' : ''}`}
              onMouseEnter={() => !it.disabled && setIndex(i)}
              onClick={() => !it.disabled && it.action()}
            >
              <span className="t-menu-label">
                <HotLabel label={it.label} hotkey={hotkeys.get(it)} />
              </span>
              {it.hint ? <span className="t-menu-hint">{it.hint}</span> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
