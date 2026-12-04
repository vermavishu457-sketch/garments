'use client';

/**
 * Batch entry for one item line of a voucher (item invoice grid / inventory voucher grid).
 * Rendered only for batch-wise items (F11 "Enable Batches" + item "Maintain in batches"):
 *
 *   Batch : B-2611 ▸ List of Active Batches (closing qty · expiry)   [Mfg Dt : …] [Expiry : …]
 *
 * Inward lines may type a new batch ("New Number"); outward lines pick an existing batch.
 * A new inward batch asks for its manufacturing / expiry dates when the item tracks them.
 * Keys go through the shared dispatcher (field priority while focused).
 */
import { useId, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Books } from '@/lib/tally/engine/books';
import {
  activeBatches,
  batchLabel,
  isBatchItem,
  itemBatches,
  type BatchLine,
} from '@/lib/tally/engine/stock-adv';
import { formatDate, formatQty } from '@/lib/tally/format';
import type { InventoryEntry, ISODate } from '@/lib/tally/types';
import { useTally } from '../../core/app';
import { PRIORITY, useKeys } from '../../core/keys';
import { DateInput, useForm } from '../../ui/Form';
import { filterOptions, ListPopup, type ListOption } from '../../ui/ListPopup';
import './adv-inventory.css';

export type BatchFields = Pick<InventoryEntry, 'batch' | 'mfgDate' | 'expiryDate'>;

export interface BatchCellProps {
  books: Books;
  itemId: string | null | undefined;
  /** Voucher date (stock of the batches as on it). */
  date: ISODate;
  /** Stock comes in on this line (a new batch number may be typed). */
  inward: boolean;
  /** Current batch fields of the line. */
  value: Partial<BatchFields> | undefined;
  /** The voucher being altered (its own effect is left out of the batch balances). */
  voucherId?: string;
  onChange: (fields: BatchFields) => void;
  testId?: string;
}

/** Batch line under the item name; nothing for items that are not batch-wise. */
export function BatchCell(props: BatchCellProps) {
  if (!props.itemId || !isBatchItem(props.books, props.itemId)) return null;
  return <BatchEditor {...props} itemId={props.itemId} />;
}

const NEW = '__new__';

function BatchEditor({
  books,
  itemId,
  date,
  inward,
  value,
  voucherId,
  onChange,
  testId,
}: BatchCellProps & { itemId: string }) {
  const app = useTally();
  const form = useForm();
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [typed, setTyped] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<string | null>(null);
  const [navigated, setNavigated] = useState(false);
  const item = books.stockItems.get(itemId)?.data;
  const unitId = item?.unitId ?? null;

  const batches = useMemo<BatchLine[]>(
    () =>
      inward
        ? itemBatches(books, itemId, null, date, { excludeVoucherId: voucherId })
        : activeBatches(books, itemId, date, voucherId),
    [books, itemId, date, inward, voucherId],
  );
  const byKey = useMemo(() => new Map(batches.map((b) => [b.name.toLowerCase(), b])), [batches]);
  const options = useMemo<ListOption[]>(() => {
    const list: ListOption[] = batches.map((b) => ({
      id: b.name || '__primary__',
      label: b.label,
      sub: [
        formatQty(b.closing.qty, books.unitSymbol(unitId), books.unitDecimals(unitId)),
        b.expiryDate ? `Exp ${formatDate(b.expiryDate)}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    }));
    return inward ? [{ id: NEW, label: 'New Number', special: true }, ...list] : list;
  }, [batches, books, unitId, inward]);

  const filtered = useMemo(() => (typed ? filterOptions(options, query) : options), [options, query, typed]);
  const selectable = useMemo(() => filtered.filter((o) => !o.header), [filtered]);
  const current = (value?.batch ?? '').trim();
  const existing = byKey.get(current.toLowerCase());
  const isNew = inward && Boolean(current) && !existing;
  const nameOf = (optId: string) => (optId === '__primary__' ? '' : optId);

  const choose = (name: string) => {
    const known = byKey.get(name.toLowerCase());
    const next: BatchFields = known
      ? { batch: known.name || undefined, mfgDate: known.mfgDate, expiryDate: known.expiryDate }
      : {
          batch: name || undefined,
          // Keep dates typed for this same new batch; a different new batch starts empty.
          mfgDate: name.toLowerCase() === current.toLowerCase() ? value?.mfgDate : undefined,
          expiryDate: name.toLowerCase() === current.toLowerCase() ? value?.expiryDate : undefined,
        };
    flushSync(() => {
      onChange(next);
      setTyped(false);
      setQuery('');
      setNavigated(false);
    });
    form?.next(inputRef.current);
  };

  const commit = () => {
    const q = query.trim();
    const hi = highlight && highlight !== NEW ? nameOf(highlight) : null;
    if (typed && q) {
      const exact =
        byKey.get(q.toLowerCase()) ?? (q.toLowerCase() === 'primary batch' ? byKey.get('') : undefined);
      if (exact) return choose(exact.name);
      if (navigated && hi !== null) return choose(hi);
      if (inward) return choose(q);
      if (hi !== null) return choose(hi);
      app.notify(`Batch "${q}" has no stock of ${item?.name ?? 'this item'}.`, 'error');
      return;
    }
    if (navigated && hi !== null) return choose(hi);
    if (current || existing) return choose(current);
    if (!inward && hi !== null) return choose(hi);
    choose(current);
  };

  const move = (delta: number) => {
    if (!selectable.length) return;
    const i = selectable.findIndex((o) => o.id === highlight);
    const n = Math.max(0, Math.min(selectable.length - 1, (i < 0 ? 0 : i) + delta));
    setHighlight(selectable[n]!.id);
    setNavigated(true);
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
          move(-15);
          return true;
        case 'PageDown':
          move(15);
          return true;
        case 'Enter':
        case 'Tab':
          commit();
          return true;
        case 'Esc':
          if (!typed || !query) return false;
          setTyped(false);
          setQuery('');
          setNavigated(false);
          return true;
      }
      return false;
    },
    { active: focused, priority: PRIORITY.field },
  );

  const initialHighlight = () => {
    if (current && existing) return existing.name || '__primary__';
    if (inward) return NEW;
    return options.find((o) => !o.header)?.id ?? null;
  };

  const shown = focused && typed ? query : current ? current : focused ? '' : existing ? existing.label : '';
  const needDates = isNew && (item?.trackMfgDate || item?.useExpiry);

  return (
    <div className="t-adv-batch" data-adv-batch="">
      <span className="t-adv-batch-lbl">Batch</span>
      <span className="t-adv-batch-colon">:</span>
      <span className="t-adv-batch-input t-select-wrap">
        <input
          ref={inputRef}
          data-tfield={id}
          data-testid={testId}
          data-backnav={typed && query ? 'false' : undefined}
          className="t-input t-select"
          value={shown}
          placeholder={focused ? '' : batchLabel('')}
          autoComplete="off"
          spellCheck={false}
          aria-haspopup="listbox"
          aria-label="Batch"
          onFocus={(e) => {
            setFocused(true);
            setTyped(false);
            setQuery('');
            setNavigated(false);
            setHighlight(initialHighlight());
            e.target.select();
          }}
          onBlur={() => {
            setFocused(false);
            setTyped(false);
            setQuery('');
          }}
          onChange={(e) => {
            setTyped(true);
            setNavigated(false);
            setQuery(e.target.value);
            const first = filterOptions(options, e.target.value).find((o) => !o.header && o.id !== NEW);
            setHighlight(first?.id ?? (inward ? NEW : null));
          }}
        />
        {focused ? (
          <ListPopup
            title={inward ? 'List of Batches' : 'List of Active Batches'}
            options={filtered}
            highlightId={highlight}
            onPick={(oid) => {
              if (oid === NEW) {
                inputRef.current?.focus();
                return;
              }
              choose(nameOf(oid));
            }}
            onHover={setHighlight}
            footer={
              inward
                ? 'Type a new batch number, or pick an existing batch'
                : `Stock as on ${formatDate(date)}`
            }
          />
        ) : null}
      </span>
      {needDates && item?.trackMfgDate ? (
        <span className="t-adv-batch-date">
          <span className="t-adv-batch-lbl">Mfg Dt</span>
          <span className="t-adv-batch-colon">:</span>
          <DateInput
            bare
            label="Mfg date"
            value={value?.mfgDate ?? null}
            reference={date}
            required={false}
            onChange={(d) => onChange({ batch: value?.batch, mfgDate: d, expiryDate: value?.expiryDate })}
            testId={testId ? `${testId}-mfg` : undefined}
          />
        </span>
      ) : null}
      {needDates && item?.useExpiry ? (
        <span className="t-adv-batch-date">
          <span className="t-adv-batch-lbl">Expiry</span>
          <span className="t-adv-batch-colon">:</span>
          <DateInput
            bare
            label="Expiry date"
            value={value?.expiryDate ?? null}
            reference={date}
            required={false}
            onChange={(d) => onChange({ batch: value?.batch, mfgDate: value?.mfgDate, expiryDate: d })}
            testId={testId ? `${testId}-expiry` : undefined}
          />
        </span>
      ) : null}
      {!needDates && existing?.expiryDate ? (
        <span className="t-adv-batch-info">Expiry: {formatDate(existing.expiryDate)}</span>
      ) : null}
    </div>
  );
}
