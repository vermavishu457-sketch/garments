'use client';

/**
 * Report pickers: "Name of Ledger" + List of Ledger Accounts (and Groups, Stock
 * Items, Stock Groups, Godowns). Typing filters, Enter opens the target report
 * `next` with `{ ...nextParams, <kind>Id }` in place of the picker, Alt+C creates
 * a master, Esc goes back.
 *
 *   report.pick-ledger { next: 'report.ledger-vouchers' }
 *   report.pick-group  { next: 'report.group-summary' }
 */
import { useMemo, useState } from 'react';
import { formatDrCr } from '@/lib/tally/format';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useKeys } from '../../core/keys';
import { filterOptions, ListPopup, type ListOption } from '../../ui/ListPopup';
import { SCREENS } from '../registry';
import './books.css';

export type PickKind = 'ledger' | 'group' | 'stock-item' | 'stock-group' | 'godown';

interface KindInfo {
  label: string;
  list: string;
  idParam: string;
  createScreen: string;
}

export const PICK_KINDS: Record<PickKind, KindInfo> = {
  ledger: {
    label: 'Ledger',
    list: 'List of Ledger Accounts',
    idParam: 'ledgerId',
    createScreen: 'ledger.create',
  },
  group: { label: 'Group', list: 'List of Groups', idParam: 'groupId', createScreen: 'group.create' },
  'stock-item': {
    label: 'Stock Item',
    list: 'List of Stock Items',
    idParam: 'stockItemId',
    createScreen: 'stockItem.create',
  },
  'stock-group': {
    label: 'Stock Group',
    list: 'List of Stock Groups',
    idParam: 'stockGroupId',
    createScreen: 'stockGroup.create',
  },
  godown: { label: 'Godown', list: 'List of Godowns', idParam: 'godownId', createScreen: 'godown.create' },
};

export interface PickParams {
  next: string;
  nextParams?: Record<string, unknown>;
}

export function pickerTitle(kind: PickKind): string {
  return `Select ${PICK_KINDS[kind].label}`;
}

export function ReportPicker({ kind, params }: { kind: PickKind; params: PickParams }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const info = PICK_KINDS[kind];
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<string | null>(null);

  const options = useMemo<ListOption[]>(() => {
    const out: ListOption[] = [];
    if (kind === 'ledger') {
      for (const l of books.ledgers.values()) {
        out.push({ id: l.id, label: l.data.name, sub: formatDrCr(books.ledgerBalance(l.id, app.date)) });
      }
    } else if (kind === 'group') {
      for (const g of books.groups.values()) out.push({ id: g.id, label: g.data.name });
    } else if (kind === 'stock-item') {
      for (const i of books.stockItems.values()) out.push({ id: i.id, label: i.data.name });
    } else if (kind === 'stock-group') {
      out.push({ id: '__primary__', label: '♦ Primary', special: true });
      for (const g of books.stockGroups.values()) out.push({ id: g.id, label: g.data.name });
    } else {
      for (const g of books.godowns.values()) out.push({ id: g.id, label: g.data.name });
    }
    return out.sort((a, b) => (a.special ? -1 : b.special ? 1 : a.label.localeCompare(b.label)));
  }, [books, kind, app.date]);

  const filtered = useMemo(() => filterOptions(options, query), [options, query]);
  const current = filtered.find((o) => o.id === highlight) ?? filtered[0] ?? null;

  const open = (id: string) => {
    if (!params.next) return;
    const value = id === '__primary__' ? null : id;
    nav.replace(params.next, { ...(params.nextParams ?? {}), [info.idParam]: value });
  };
  const create = () => {
    if (SCREENS[info.createScreen]) nav.push(info.createScreen);
    else app.notify(`${info.label} creation is not available here.`, 'error');
  };

  useKeys((k) => {
    const idx = current ? filtered.indexOf(current) : -1;
    switch (k.combo) {
      case 'Up':
        if (idx > 0) setHighlight(filtered[idx - 1]!.id);
        return true;
      case 'Down':
        if (idx < filtered.length - 1) setHighlight(filtered[idx + 1]!.id);
        return true;
      case 'PageDown':
      case 'End':
        setHighlight(
          filtered[Math.min(filtered.length - 1, k.combo === 'End' ? filtered.length - 1 : idx + 15)]?.id ??
            null,
        );
        return true;
      case 'PageUp':
      case 'Home':
        setHighlight(filtered[Math.max(0, k.combo === 'Home' ? 0 : idx - 15)]?.id ?? null);
        return true;
      case 'Enter':
      case 'Ctrl+A':
        if (current) open(current.id);
        return true;
      case 'Alt+C':
        create();
        return true;
      case 'Backspace':
        setQuery((q) => q.slice(0, -1));
        setHighlight(null);
        return true;
      case 'Esc':
        if (query) {
          setQuery('');
          setHighlight(null);
          return true;
        }
        return false;
    }
    // Space is not a "char" in the key dispatcher: type it into the name ("cotton pop").
    if (k.combo === 'Space' && !k.inInput && query) {
      setQuery((q) => `${q} `);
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

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Alt+C', label: 'Create Master' },
  ]);

  return (
    <div className="t-pick t-rb-picker" data-testid={`t-pick-${kind}`}>
      <div className="t-pick-prompt">
        <span className="t-label">Name of {info.label}</span>
        <span className="t-colon">:</span>
        <span className="t-pick-query" data-testid="t-pick-query">
          {query}
        </span>
        <span className="t-caret" />
      </div>
      <ListPopup
        title={info.list}
        options={filtered}
        highlightId={current?.id ?? null}
        onPick={open}
        onHover={setHighlight}
        createLabel="Create"
        onCreate={create}
      />
    </div>
  );
}

export function LedgerPicker({ params }: { params: PickParams }) {
  return <ReportPicker kind="ledger" params={params} />;
}
export function GroupPicker({ params }: { params: PickParams }) {
  return <ReportPicker kind="group" params={params} />;
}
export function StockItemPicker({ params }: { params: PickParams }) {
  return <ReportPicker kind="stock-item" params={params} />;
}
export function StockGroupPicker({ params }: { params: PickParams }) {
  return <ReportPicker kind="stock-group" params={params} />;
}
export function GodownPicker({ params }: { params: PickParams }) {
  return <ReportPicker kind="godown" params={params} />;
}
