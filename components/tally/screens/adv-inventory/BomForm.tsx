'use client';

/**
 * Bill of Materials of a stock item (Go To → Bill of Materials → item):
 *
 *   stockItem.bom {id | stockItemId}
 *
 *   Stock Item : Men's Formal Shirt
 *   Name of BoM          : Shirt BoM
 *   Unit of manufacture  : 1 Pcs
 *   ── Components ─────────────────────────────────────────────
 *   Name of Item               Godown            Quantity
 *   Cotton Poplin Fabric       Factory            1.60 Mtr
 *   ♦ End of List
 *
 * A Stock Journal / Manufacturing Journal then fills the consumption of these components
 * when the produced quantity of the item is entered. Ctrl+A accepts, Ctrl+D removes a
 * component line, Alt+D deletes the BoM, Esc quits ("Quit?" when changed).
 */
import { useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { costRate } from '@/lib/tally/engine/stock-adv';
import { formatAmount, formatQty, round2 } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { BillOfMaterials, BomComponent } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useKeys } from '../../core/keys';
import type { ScreenProps } from '../../core/screens';
import { NumberInput, SelectInput, TextInput, TForm, useForm, withNone } from '../../ui/Form';
import type { ListOption } from '../../ui/ListPopup';
import { StockItemPicker } from '../reports-books/Pickers';
import './adv-inventory.css';

export interface BomParams {
  id?: string;
  stockItemId?: string;
}

export function BomScreen({ params }: ScreenProps<BomParams>) {
  const id = params.id ?? params.stockItemId;
  if (!id) return <StockItemPicker params={{ next: 'stockItem.bom' }} />;
  return <BomEditor key={id} itemId={id} />;
}

interface Line {
  key: string;
  itemId: string | null;
  godownId: string | null;
  qty: number | null;
}

function withTrailingLine(lines: Line[]): Line[] {
  const out = lines.filter((l, i) => l.itemId || i === lines.length - 1);
  if (!out.length || out[out.length - 1]!.itemId)
    out.push({ key: newId(), itemId: null, godownId: null, qty: null });
  return out;
}

/** Components of the BoM being edited (lines without an item or quantity are dropped). */
export function componentsOf(lines: Line[]): BomComponent[] {
  return lines
    .filter((l) => l.itemId && l.qty && l.qty > 0)
    .map((l) => ({ stockItemId: l.itemId!, godownId: l.godownId ?? null, qty: l.qty! }));
}

function BomEditor({ itemId }: { itemId: string }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const rec = books.stockItems.get(itemId);
  const item = rec?.data;
  const existing = item?.bom;
  const [name, setName] = useState(existing?.name ?? (item ? `${item.name}` : ''));
  const [unitQty, setUnitQty] = useState<number | null>(existing?.unitQty ?? 1);
  const [lines, setLines] = useState<Line[]>(() =>
    withTrailingLine(
      (existing?.components ?? []).map((c) => ({
        key: newId(),
        itemId: c.stockItemId,
        godownId: c.godownId ?? null,
        qty: c.qty,
      })),
    ),
  );
  const [dirty, setDirty] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const showGodown = books.data.features.multipleGodowns && books.godowns.size > 1;

  const itemOptions = useMemo<ListOption[]>(
    () =>
      [...books.stockItems.values()]
        .filter((i) => i.id !== itemId)
        .sort((a, b) => a.data.name.localeCompare(b.data.name))
        .map((i) => ({ id: i.id, label: i.data.name, sub: books.unitSymbol(i.data.unitId) })),
    [books, itemId],
  );
  const itemOptionsEnd = useMemo(() => withNone(itemOptions, '♦ End of List'), [itemOptions]);
  const godownOptions = useMemo<ListOption[]>(
    () =>
      withNone(
        [...books.godowns.values()]
          .sort((a, b) => a.data.name.localeCompare(b.data.name))
          .map((g) => ({ id: g.id, label: g.data.name })),
        '♦ Any (voucher godown)',
      ),
    [books],
  );

  const change = (fn: (l: Line[]) => Line[]) => {
    setLines((s) => withTrailingLine(fn(s)));
    setDirty(true);
  };

  const save = (bom: BillOfMaterials | undefined) => {
    if (!rec) return;
    const latest = app.store.get<'stockItem'>(itemId) ?? rec;
    const data = { ...latest.data };
    if (bom) data.bom = bom;
    else delete data.bom;
    app.store.put({ ...latest, data });
  };

  const accept = () => {
    const components = componentsOf(lines);
    if (!components.length) {
      if (existing) {
        save(undefined);
        app.notify(`Bill of Materials of ${item?.name ?? ''} removed.`, 'success');
      }
      nav.pop();
      return;
    }
    if (!unitQty || unitQty <= 0) {
      app.notify('Unit of manufacture must be more than zero.', 'error');
      return false;
    }
    save({ name: name.trim() || item?.name || 'BoM', unitQty, components });
    app.notify(`Bill of Materials of ${item?.name ?? ''} saved.`, 'success');
    nav.pop();
  };

  const removeLine = () => {
    const row = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-bom-row]');
    if (!row || !rootRef.current?.contains(row)) {
      app.notify('Move to a component line to remove it (Ctrl+D).');
      return;
    }
    const key = row.dataset.bomRow!;
    const index = lines.findIndex((l) => l.key === key);
    if (!lines[index]?.itemId) return;
    flushSync(() => change((s) => s.filter((l) => l.key !== key)));
    const rows = rootRef.current?.querySelectorAll<HTMLElement>('[data-bom-row] [data-tfield]');
    rows?.[Math.min(index * (showGodown ? 3 : 2), (rows?.length ?? 1) - 1)]?.focus();
  };

  const deleteBom = async () => {
    if (!existing) {
      app.notify('This item has no Bill of Materials yet.');
      return;
    }
    if (!(await app.confirm('Delete the Bill of Materials?', { defaultYes: false }))) return;
    save(undefined);
    app.notify(`Bill of Materials of ${item?.name ?? ''} deleted.`, 'success');
    nav.pop();
  };

  useKeys((k) => {
    switch (k.combo) {
      case 'Ctrl+D':
        removeLine();
        return true;
      case 'Alt+D':
        void deleteBom();
        return true;
    }
    return false;
  });

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Accept' },
    { key: 'Ctrl+D', label: 'Remove Line' },
    { key: 'Alt+D', label: 'Delete', disabled: !existing },
  ]);

  if (!item) {
    return (
      <div className="t-adv-screen">
        <div className="t-adv-note">Stock item not found.</div>
      </div>
    );
  }

  const unit = books.unitSymbol(item.unitId);
  const estimate = round2(
    componentsOf(lines).reduce((s, c) => s + c.qty * costRate(books, c.stockItemId, app.date), 0),
  );

  return (
    <div className="t-adv-form" data-testid="t-bom" ref={rootRef}>
      <TForm onAccept={accept} dirty={dirty}>
        <div className="t-adv-top">
          <div style={{ lineHeight: 'var(--t-row)' }}>
            Stock Item : <b data-testid="t-bom-item">{item.name}</b>
          </div>
          <TextInput
            label="Name of BoM"
            value={name}
            onChange={(v) => {
              setName(v);
              setDirty(true);
            }}
            labelWidth={200}
            testId="t-bom-name"
          />
          <NumberInput
            label="Unit of manufacture"
            value={unitQty}
            decimals={books.unitDecimals(item.unitId)}
            min={0}
            suffix={unit}
            onChange={(v) => {
              setUnitQty(v);
              setDirty(true);
            }}
            labelWidth={200}
            testId="t-bom-unit"
          />
        </div>
        <div className={`t-adv-grid t-adv-bom ${showGodown ? '' : 'no-godown'}`} data-testid="t-bom-grid">
          <div className="t-adv-row is-caption">
            <span>Components — Name of Item</span>
            {showGodown ? <span className="t-adv-c-godown">Godown</span> : null}
            <span className="is-num">Quantity</span>
            <span className="is-num">Est. Cost</span>
          </div>
          <BomLines
            lines={lines}
            itemOptions={itemOptions}
            itemOptionsEnd={itemOptionsEnd}
            godownOptions={godownOptions}
            showGodown={showGodown}
            onChange={change}
          />
        </div>
        <div className="t-adv-total" data-testid="t-bom-total">
          Estimated cost for {formatQty(unitQty ?? 0, unit, books.unitDecimals(item.unitId))}:{' '}
          {formatAmount(estimate)}
        </div>
      </TForm>
    </div>
  );
}

function BomLines({
  lines,
  itemOptions,
  itemOptionsEnd,
  godownOptions,
  showGodown,
  onChange,
}: {
  lines: Line[];
  itemOptions: ListOption[];
  itemOptionsEnd: ListOption[];
  godownOptions: ListOption[];
  showGodown: boolean;
  onChange: (fn: (l: Line[]) => Line[]) => void;
}) {
  const app = useTally();
  const books = useBooks();
  const form = useForm();
  const patch = (key: string, p: Partial<Line>) =>
    onChange((s) => s.map((l) => (l.key === key ? { ...l, ...p } : l)));
  return (
    <>
      {lines.map((l, i) => {
        const isLast = i === lines.length - 1;
        const comp = l.itemId ? books.stockItems.get(l.itemId)?.data : undefined;
        const unit = books.unitSymbol(comp?.unitId);
        const cost = l.itemId && l.qty ? round2(l.qty * costRate(books, l.itemId, app.date)) : 0;
        return (
          <div className="t-adv-row" key={l.key} data-bom-row={l.key}>
            <SelectInput
              bare
              label="Name of Item"
              title="List of Stock Items"
              options={isLast ? itemOptionsEnd : itemOptions}
              value={l.itemId}
              emptyLabel={isLast ? '♦ End of List' : undefined}
              onChange={(id) => {
                if (id) patch(l.key, { itemId: id });
              }}
              afterPick={(id) => {
                if (id) return true;
                queueMicrotask(() => form?.accept(true));
                return false;
              }}
              testId={`t-bom-item-${i}`}
            />
            {showGodown ? (
              <span className="t-adv-c-godown">
                {l.itemId ? (
                  <SelectInput
                    bare
                    label="Godown"
                    title="List of Godowns"
                    options={godownOptions}
                    value={l.godownId}
                    emptyLabel="♦ Any (voucher godown)"
                    onChange={(id) => patch(l.key, { godownId: id })}
                    testId={`t-bom-godown-${i}`}
                  />
                ) : null}
              </span>
            ) : null}
            <span>
              {l.itemId ? (
                <NumberInput
                  bare
                  label="Quantity"
                  value={l.qty}
                  decimals={Math.max(books.unitDecimals(comp?.unitId), 2)}
                  min={0}
                  suffix={unit}
                  onChange={(v) => patch(l.key, { qty: v })}
                  testId={`t-bom-qty-${i}`}
                />
              ) : null}
            </span>
            <span className="is-num">{cost ? formatAmount(cost) : ''}</span>
          </div>
        );
      })}
    </>
  );
}
