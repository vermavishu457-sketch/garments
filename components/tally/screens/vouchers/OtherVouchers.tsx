'use client';

/**
 * F10 Other Vouchers — "List of Voucher Types" (SPEC §3.23), grouped by base:
 * Accounting / Inventory / Order / Payroll / Other Vouchers.
 *
 * Typing filters; Up/Down/PgUp/PgDn/Home/End move the bar; Enter opens
 * voucher.entry for the type (nav.replace). "Show Inactive" lists inactive types
 * too (picking one asks to activate it). Alt+C creates a voucher type. The
 * voucher shortcut keys (F4–F9, Alt+F5 …) open their default type directly.
 *
 * Params: { current?: voucherTypeId (highlighted), date?: ISODate (passed on) }
 */
import { useMemo, useState } from 'react';
import type { VoucherBase } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally, useTitle } from '../../core/app';
import { useKeys } from '../../core/keys';
import { filterOptions } from '../../ui/ListPopup';
import './extras/extras.css';

export const VOUCHER_SECTIONS: { title: string; bases: VoucherBase[] }[] = [
  {
    title: 'Accounting Vouchers',
    bases: ['Contra', 'Credit Note', 'Debit Note', 'Journal', 'Payment', 'Purchase', 'Receipt', 'Sales'],
  },
  {
    title: 'Inventory Vouchers',
    bases: [
      'Delivery Note',
      'Manufacturing Journal',
      'Material In',
      'Material Out',
      'Physical Stock',
      'Receipt Note',
      'Rejections In',
      'Rejections Out',
      'Stock Journal',
    ],
  },
  {
    title: 'Order Vouchers',
    bases: ['Job Work In Order', 'Job Work Out Order', 'Purchase Order', 'Sales Order'],
  },
  { title: 'Payroll Vouchers', bases: ['Attendance', 'Payroll'] },
  { title: 'Other Vouchers', bases: ['Memorandum', 'Reversing Journal'] },
];

/** TallyPrime voucher keys (SPEC §4.4). */
export const VOUCHER_SHORTCUTS: Partial<Record<VoucherBase, string>> = {
  Contra: 'F4',
  Payment: 'F5',
  Receipt: 'F6',
  Journal: 'F7',
  Sales: 'F8',
  Purchase: 'F9',
  'Credit Note': 'Alt+F6',
  'Debit Note': 'Alt+F5',
  'Stock Journal': 'Alt+F7',
  'Delivery Note': 'Alt+F8',
  'Receipt Note': 'Alt+F9',
  'Sales Order': 'Ctrl+F8',
  'Purchase Order': 'Ctrl+F9',
  Payroll: 'Ctrl+F4',
  'Rejections Out': 'Ctrl+F5',
  'Rejections In': 'Ctrl+F6',
  'Physical Stock': 'Ctrl+F7',
  Memorandum: 'Ctrl+F10',
};

type Row =
  | { kind: 'section'; id: string; label: string }
  | { kind: 'action'; id: '__inactive' | '__create'; label: string }
  | { kind: 'item'; id: string; label: string; hint?: string; inactive: boolean };

export function OtherVouchers({ params }: { params: { current?: string; date?: string } }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const [query, setQuery] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [cursor, setCursor] = useState<string | null>(params.current ?? null);
  // F10 from a voucher (it replaces itself with this screen and passes its date), or pushed over one.
  const fromVoucher =
    params.date !== undefined || nav.stack[nav.stack.length - 2]?.screen === 'voucher.entry';
  useTitle(fromVoucher ? 'Change Voucher Type' : 'Select Voucher Type');

  const types = useMemo(() => [...books.voucherTypes.values()], [books]);

  /** Default (predefined) type of each base — the one a shortcut key opens. */
  const defaults = useMemo(() => {
    const out = new Map<VoucherBase, string>();
    for (const t of types) {
      const cur = out.get(t.data.base);
      const better =
        !cur || (t.data.name === t.data.base && books.voucherTypes.get(cur)?.data.name !== t.data.base);
      if (better && (t.data.isActive || !cur)) out.set(t.data.base, t.id);
    }
    return out;
  }, [types, books]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const known = new Set(VOUCHER_SECTIONS.flatMap((s) => s.bases));
    const sections = [...VOUCHER_SECTIONS];
    const unknown = types.filter((t) => !known.has(t.data.base)).map((t) => t.data.base);
    if (unknown.length) sections.push({ title: 'Other Vouchers', bases: [...new Set(unknown)] });
    for (const s of sections) {
      const items = types
        .filter((t) => s.bases.includes(t.data.base) && (showInactive || t.data.isActive))
        .sort((a, b) => a.data.name.localeCompare(b.data.name))
        .map((t) => ({
          kind: 'item' as const,
          id: t.id,
          label: t.data.name,
          hint: defaults.get(t.data.base) === t.id ? VOUCHER_SHORTCUTS[t.data.base] : undefined,
          inactive: !t.data.isActive,
        }));
      const matching = query.trim() ? (filterOptions(items, query) as typeof items) : items;
      if (!matching.length) continue;
      const existing = out.find((r) => r.kind === 'section' && r.label === s.title);
      if (!existing) out.push({ kind: 'section', id: `s-${s.title}`, label: s.title });
      out.push(...matching);
    }
    return out;
  }, [types, showInactive, query, defaults]);

  const actions: Row[] = [
    { kind: 'action', id: '__create', label: 'Create' },
    { kind: 'action', id: '__inactive', label: showInactive ? 'Show Active Only' : 'Show Inactive' },
  ];
  const selectable = [...actions, ...rows.filter((r) => r.kind === 'item')];
  const firstItem = rows.find((r) => r.kind === 'item');
  const current =
    selectable.find((r) => r.id === cursor) ?? (query.trim() ? firstItem : (firstItem ?? selectable[0]));

  const open = async (id: string) => {
    const t = books.voucherTypes.get(id);
    if (!t) return;
    if (!t.data.isActive) {
      const yes = await app.confirm(`Activate voucher type "${t.data.name}"?`);
      if (!yes) return;
      app.store.put({ ...t, data: { ...t.data, isActive: true } });
    }
    nav.replace(
      'voucher.entry',
      params.date ? { voucherTypeId: id, date: params.date } : { voucherTypeId: id },
    );
  };

  const choose = (r: Row | undefined) => {
    if (!r) return;
    if (r.kind === 'item') void open(r.id);
    else if (r.id === '__inactive') {
      setShowInactive((v) => !v);
      setCursor('__inactive');
    } else if (r.id === '__create') nav.push('voucherType.create');
  };

  const move = (delta: number) => {
    if (!selectable.length) return;
    const i = current ? selectable.indexOf(current) : -1;
    const next = Math.max(0, Math.min(selectable.length - 1, (i < 0 ? 0 : i) + delta));
    setCursor(selectable[next]!.id);
  };

  useKeys((k) => {
    switch (k.combo) {
      case 'Up':
        move(-1);
        return true;
      case 'Down':
        move(1);
        return true;
      case 'PageUp':
        move(-12);
        return true;
      case 'PageDown':
        move(12);
        return true;
      case 'Home':
      case 'Ctrl+Home':
        setCursor(selectable[0]?.id ?? null);
        return true;
      case 'End':
      case 'Ctrl+End':
        setCursor(selectable[selectable.length - 1]?.id ?? null);
        return true;
      case 'Enter':
        choose(current);
        return true;
      case 'Alt+C':
        nav.push('voucherType.create');
        return true;
      case 'Ctrl+I':
        setShowInactive((v) => !v);
        return true;
      case 'Backspace':
        setQuery((q) => q.slice(0, -1));
        setCursor(null);
        return true;
      case 'Esc':
        if (query) {
          setQuery('');
          setCursor(null);
          return true;
        }
        return false; // Shell pops the screen
      case 'F10':
        return true;
      case 'Space':
        // Names have spaces ("Material Out"): Space is part of the typed filter.
        if (k.inInput) return false;
        setQuery((q) => q + ' ');
        setCursor(null);
        return true;
    }
    const base = (Object.keys(VOUCHER_SHORTCUTS) as VoucherBase[]).find(
      (b) => VOUCHER_SHORTCUTS[b] === k.combo,
    );
    if (base) {
      const id = defaults.get(base);
      if (id) void open(id);
      else app.notify(`No ${base} voucher type`, 'error');
      return true;
    }
    if (k.char && !k.inInput) {
      setQuery((q) => q + k.char);
      setCursor(null);
      return true;
    }
    return false;
  });

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: 'Alt+C', label: 'Create', action: () => nav.push('voucherType.create') },
    {
      key: 'Ctrl+I',
      label: showInactive ? 'Show Active' : 'Show Inactive',
      action: () => setShowInactive((v) => !v),
    },
  ]);

  return (
    <div className="t-vo" data-testid="t-other-vouchers">
      <div className="t-vo-box">
        <div className="t-vo-heading">{fromVoucher ? 'Change Voucher Type' : 'Voucher Type'}</div>
        <div className="t-vo-input" data-testid="t-vo-query">
          {query}
          <span className="t-caret" />
        </div>
      </div>
      <div className="t-vo-list" role="listbox" aria-label="List of Voucher Types">
        <div className="t-vo-title">List of Voucher Types</div>
        <div className="t-vo-actions">
          {actions.map((a) => (
            <div
              key={a.id}
              role="option"
              aria-selected={a === current}
              className={`t-vo-action ${a === current ? 'is-active' : ''}`}
              onMouseEnter={() => setCursor(a.id)}
              onClick={() => choose(a)}
            >
              {a.label}
            </div>
          ))}
        </div>
        <div className="t-vo-items">
          {rows.map((r) =>
            r.kind === 'section' ? (
              <div key={r.id} className="t-vo-section">
                {r.label}
              </div>
            ) : r.kind === 'item' ? (
              <div
                key={r.id}
                role="option"
                aria-selected={r === current}
                data-vtype={r.label}
                ref={r === current ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                className={`t-vo-item ${r === current ? 'is-active' : ''} ${r.inactive ? 'is-inactive' : ''} ${r.id === params.current ? 'is-current' : ''}`}
                onMouseEnter={() => setCursor(r.id)}
                onClick={() => void open(r.id)}
              >
                <span>{r.label}</span>
                {r.hint ? (
                  <span className="t-vo-key">{r.hint}</span>
                ) : r.inactive ? (
                  <span>(inactive)</span>
                ) : null}
              </div>
            ) : null,
          )}
          {!rows.some((r) => r.kind === 'item') ? (
            <div className="t-vo-empty">No matching voucher types</div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
