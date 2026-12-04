'use client';

/**
 * Item grid of an inventory voucher: one row per stock item
 *   Name of Item | [Godown] | [Due on] | Quantity | Rate | per | Amount
 * plus a totals line. The last row is always empty: picking an item there adds
 * a line, picking "♦ End of List" (or Enter on the empty row) ends the grid.
 *
 * Rows are memoised; a keystroke re-renders only the row being edited.
 */
import { memo, useMemo } from 'react';
import type { Books } from '@/lib/tally/engine/books';
import { formatAmount } from '@/lib/tally/format';
import type { ISODate, TallyRecord } from '@/lib/tally/types';
import { AmountInput, DateInput, NumberInput, SelectInput } from '../../../ui/Form';
import type { ListOption } from '../../../ui/ListPopup';
import { BatchCell } from '../../adv-inventory/BatchCell';
import { gridTotals, lineAmount, qtyText, rateFromAmount, type DraftLine, type Section } from './model';

export interface GridColumns {
  godown: boolean;
  dueOn: boolean;
}

export interface GridHandlers {
  /** Choose the item of a line (fills godown / rate / unit defaults on a new line). */
  setItem(section: Section, index: number, itemId: string): void;
  /** Functional update of one line. */
  update(section: Section, index: number, fn: (line: DraftLine) => DraftLine): void;
  /** "End of List": leave this grid. */
  end(section: Section): void;
  createItem?(typed: string): Promise<string | null>;
  createGodown?(typed: string): Promise<string | null>;
}

export function ItemGrid({
  section,
  title,
  lines,
  columns,
  books,
  date,
  itemOptions,
  godownList,
  handlers,
  warnings,
  batch,
}: {
  section: Section;
  /** Pane caption (stock journals): "Source (Consumption)" / "Destination (Production)". */
  title?: string;
  lines: DraftLine[];
  columns: GridColumns;
  books: Books;
  date: ISODate;
  itemOptions: ListOption[];
  godownList: TallyRecord<'godown'>[];
  handlers: GridHandlers;
  /** Row index → negative stock message. */
  warnings: ReadonlyMap<number, string>;
  /** Batch line for batch-wise items (adv-inventory): direction of this grid + the voucher being altered. */
  batch?: { inward: boolean; voucherId?: string };
}) {
  const totals = useMemo(() => gridTotals(books, lines), [books, lines]);
  const cls = `t-ivch-grid${columns.godown ? ' has-godown' : ''}${columns.dueOn ? ' has-due' : ''}`;
  return (
    <section className={cls} data-section={section} data-testid={`t-ivch-grid-${section}`}>
      {title ? <div className="t-ivch-pane-title">{title}</div> : null}
      <div className="t-ivch-row t-ivch-caption" aria-hidden="true">
        <span className="t-ivch-c-item">Name of Item</span>
        {columns.godown ? <span className="t-ivch-c-godown">Godown</span> : null}
        {columns.dueOn ? <span className="t-ivch-c-due">Due on</span> : null}
        <span className="t-ivch-c-qty">Quantity</span>
        <span className="t-ivch-c-rate">Rate</span>
        <span className="t-ivch-c-per">per</span>
        <span className="t-ivch-c-amount">Amount</span>
      </div>
      <div className="t-ivch-lines">
        {lines.map((line, index) => (
          <ItemRow
            key={line.key}
            section={section}
            index={index}
            line={line}
            columns={columns}
            books={books}
            date={date}
            itemOptions={itemOptions}
            godownList={godownList}
            handlers={handlers}
            warning={warnings.get(index) ?? null}
            batch={batch}
          />
        ))}
      </div>
      {totals.count > 0 ? (
        <div className="t-ivch-row t-ivch-total" data-testid={`t-ivch-total-${section}`}>
          <span className="t-ivch-c-item" />
          {columns.godown ? <span className="t-ivch-c-godown" /> : null}
          {columns.dueOn ? <span className="t-ivch-c-due" /> : null}
          <span className="t-ivch-c-qty">{totals.qty !== null ? qtyTotal(totals.qty, totals.unit) : ''}</span>
          <span className="t-ivch-c-rate" />
          <span className="t-ivch-c-per" />
          <span className="t-ivch-c-amount">{formatAmount(totals.amount)}</span>
        </div>
      ) : null}
    </section>
  );
}

function qtyTotal(qty: number, unit: string): string {
  const text = Number.isInteger(qty)
    ? formatAmount(qty, { decimals: 0 })
    : formatAmount(qty, { decimals: 2 });
  return unit ? `${text} ${unit}` : text;
}

const ItemRow = memo(function ItemRow({
  section,
  index,
  line,
  columns,
  books,
  date,
  itemOptions,
  godownList,
  handlers,
  warning,
  batch,
}: {
  section: Section;
  index: number;
  line: DraftLine;
  columns: GridColumns;
  books: Books;
  date: ISODate;
  itemOptions: ListOption[];
  godownList: TallyRecord<'godown'>[];
  handlers: GridHandlers;
  warning: string | null;
  batch?: { inward: boolean; voucherId?: string };
}) {
  const itemRec = line.itemId ? books.stockItems.get(line.itemId) : undefined;
  const item = itemRec?.data;
  const unitId = item?.unitId ?? null;
  const unit = books.unitSymbol(unitId);
  const decimals = books.unitDecimals(unitId);
  const per = line.perUnitId ?? unitId;

  // Godowns with this item's stock in each (List of Godowns).
  const godownOptions = useMemo<ListOption[]>(
    () =>
      godownList.map((g) => ({
        id: g.id,
        label: g.data.name,
        sub: line.itemId
          ? qtyText(books, line.itemId, books.stockBalance(line.itemId, date, g.id).qty)
          : undefined,
      })),
    [godownList, books, line.itemId, date],
  );

  const perOptions = useMemo<ListOption[] | null>(() => {
    if (!item?.altUnitId || !item.unitId) return null;
    return [
      { id: item.unitId, label: books.unitSymbol(item.unitId) },
      { id: item.altUnitId, label: books.unitSymbol(item.altUnitId) },
    ];
  }, [books, item]);

  const set = (fn: (l: DraftLine) => DraftLine) => handlers.update(section, index, fn);

  return (
    <div
      className={`t-ivch-row t-ivch-line ${line.itemId ? '' : 'is-empty'} ${warning ? 'has-warning' : ''}`}
      data-ivch-row=""
      data-section={section}
      data-index={index}
    >
      <span className="t-ivch-c-item" data-ivch-master={line.itemId ? `stockItem:${line.itemId}` : undefined}>
        <SelectInput
          bare
          label="Name of Item"
          title="List of Stock Items"
          options={itemOptions}
          value={line.itemId}
          displayValue={line.itemId && !itemRec ? '(deleted item)' : undefined}
          onChange={(id) => {
            if (id) handlers.setItem(section, index, id);
          }}
          afterPick={(id) => {
            if (id) return true;
            handlers.end(section);
            return false;
          }}
          onCreate={handlers.createItem}
          createLabel="Create Stock Item"
          footer="Stock in hand on the voucher date"
          testId={`t-ivch-${section}-item-${index}`}
        />
        {batch && line.itemId ? (
          <BatchCell
            books={books}
            itemId={line.itemId}
            date={date}
            inward={batch.inward}
            voucherId={batch.voucherId}
            value={line.keep}
            onChange={(b) => set((l) => ({ ...l, keep: { ...l.keep, ...b } }))}
            testId={`t-ivch-${section}-batch-${index}`}
          />
        ) : null}
      </span>
      {line.itemId ? (
        <>
          {columns.godown ? (
            <span
              className="t-ivch-c-godown"
              data-ivch-master={line.godownId ? `godown:${line.godownId}` : undefined}
            >
              <SelectInput
                bare
                label="Godown"
                title="List of Godowns"
                options={godownOptions}
                value={line.godownId}
                onChange={(id) => set((l) => ({ ...l, godownId: id }))}
                required
                onCreate={handlers.createGodown}
                createLabel="Create Godown"
                testId={`t-ivch-${section}-godown-${index}`}
              />
            </span>
          ) : null}
          {columns.dueOn ? (
            <span className="t-ivch-c-due">
              <DateInput
                bare
                label="Due on"
                value={line.dueOn}
                reference={date}
                required={false}
                onChange={(d) => set((l) => ({ ...l, dueOn: d }))}
                testId={`t-ivch-${section}-due-${index}`}
              />
            </span>
          ) : null}
          <span className="t-ivch-c-qty">
            <NumberInput
              bare
              label="Quantity"
              value={line.qty}
              decimals={decimals}
              suffix={unit}
              onChange={(q) =>
                set((l) => ({ ...l, qty: q, amount: lineAmount(item, q, l.rate, l.perUnitId ?? unitId) }))
              }
              testId={`t-ivch-${section}-qty-${index}`}
            />
          </span>
          <span className="t-ivch-c-rate">
            <AmountInput
              bare
              label="Rate"
              value={line.rate}
              onChange={(r) =>
                set((l) => ({ ...l, rate: r, amount: lineAmount(item, l.qty, r, l.perUnitId ?? unitId) }))
              }
              testId={`t-ivch-${section}-rate-${index}`}
            />
          </span>
          <span className="t-ivch-c-per">
            {perOptions ? (
              <SelectInput
                bare
                label="per"
                title="List of Units"
                options={perOptions}
                value={per}
                onChange={(u) => {
                  if (u) set((l) => ({ ...l, perUnitId: u, amount: lineAmount(item, l.qty, l.rate, u) }));
                }}
                testId={`t-ivch-${section}-per-${index}`}
              />
            ) : (
              <span className="t-ivch-per-text">{unit}</span>
            )}
          </span>
          <span className="t-ivch-c-amount">
            <AmountInput
              bare
              label="Amount"
              value={line.amount}
              onChange={(a) =>
                set((l) => ({
                  ...l,
                  amount: a,
                  rate: rateFromAmount(item, l.qty, a, l.perUnitId ?? unitId) ?? l.rate,
                }))
              }
              testId={`t-ivch-${section}-amount-${index}`}
            />
          </span>
        </>
      ) : null}
      {warning ? (
        <span className="t-ivch-warn" role="note">
          {warning}
        </span>
      ) : null}
    </div>
  );
});
