'use client';

/**
 * "Bill-wise Details for : <forex ledger>" — the bill-wise sub-screen of a ledger kept in a
 * foreign currency (TallyPrime shows the bills in the ledger's currency).
 *
 *   Type of Ref | Bill Name | Due Date, or Credit Days | Amount ($) | Dr/Cr
 *
 * Same keys and flow as the base-currency sub-screen (vouchers/extras/BillAllocation.tsx):
 * Type of Ref opens "Method of Adj.", Agst Ref opens "Pending Bills" (balance in the
 * currency, book value in ₹ and the book rate), each new line starts with what is left,
 * Ctrl+A accepts when fully allocated, Ctrl+D removes a line, Esc cancels. The result is
 * in the currency; settleForex() values it (Agst Ref at the bill's book rate).
 */
import { useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { billKey, dueDateOf } from '@/lib/tally/engine/bills';
import type { Books } from '@/lib/tally/engine/books';
import {
  formatForexAmount,
  formatForexRate,
  pendingForexBills,
  type ForexAllocInput,
  type ForexBill,
} from '@/lib/tally/engine/forex';
import { formatAmount, formatDate, roundTo } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { BillAllocation, BillRefType, ISODate } from '@/lib/tally/types';
import { useTally, type TallyApp } from '../../core/app';
import { keyDispatcher, PRIORITY, useKeys } from '../../core/keys';
import { AmountInput, TextInput, TForm } from '../../ui/Form';
import { parseDue } from '../vouchers/extras/BillAllocation';
import {
  DrCrInput,
  PopupSelect,
  SubBar,
  SubScreen,
  type PopColumn,
  type PopOption,
} from '../vouchers/extras/cells';

export interface ForexBillInput {
  books: Books;
  ledgerId: string;
  currencyId: string;
  /** Signed forex amount of the line (+Dr / −Cr) in the ledger's currency. */
  forex: number;
  /** Rate of exchange of the line. */
  rate: number;
  existing?: BillAllocation[];
  voucherDate: ISODate;
  voucherNumber: string;
  voucherId?: string;
}

interface Row {
  key: string;
  type: BillRefType | null;
  name: string;
  dueText: string;
  amount: number | null;
  side: 'Dr' | 'Cr';
  touched: boolean;
}

const TYPE_OPTIONS: PopOption[] = [
  { id: 'advance', label: 'Advance' },
  { id: 'agst', label: 'Agst Ref' },
  { id: 'new', label: 'New Ref' },
  { id: 'on-account', label: 'On Account' },
];

const PENDING_COLUMNS: PopColumn[] = [
  { label: 'Bill Name', width: 'minmax(0, 1.2fr)' },
  { label: 'Bill Date', width: '80px', align: 'right' },
  { label: 'Balance', width: 'minmax(0, 1fr)', align: 'right' },
  { label: 'Book Value', width: 'minmax(0, 1fr)', align: 'right' },
  { label: 'Rate', width: '84px', align: 'right' },
];

/** Opens the sub-screen; resolves with the allocations in the ledger's currency (undefined on Esc). */
export function openForexBillAllocation(
  app: TallyApp,
  input: ForexBillInput,
): Promise<ForexAllocInput[] | undefined> {
  return app.openDialog<ForexAllocInput[]>((close) => (
    <ForexBillDialog input={input} onDone={(r) => close(r)} />
  ));
}

export function ForexBillDialog({
  input,
  onDone,
}: {
  input: ForexBillInput;
  onDone: (result: ForexAllocInput[] | undefined) => void;
}) {
  const app = useTally();
  const { books, ledgerId, voucherDate, voucherNumber } = input;
  const currency = books.currencies.get(input.currencyId)?.data;
  const dec = currency?.decimals ?? 2;
  const round = (n: number) => roundTo(n, dec);
  const target = round(input.forex);
  const ledger = books.ledgers.get(ledgerId);
  const creditDays = ledger?.data.creditPeriodDays;
  const base = books.data.currencySymbol || '₹';
  const fx = (n: number) => (n ? `${formatForexAmount(Math.abs(n), currency)} ${n > 0 ? 'Dr' : 'Cr'}` : '');

  const pending = useMemo(
    () => pendingForexBills(books, ledgerId, voucherDate, { excludeVoucherId: input.voucherId ?? null }),
    [books, ledgerId, voucherDate, input.voucherId],
  );
  const pendingByKey = useMemo(() => new Map(pending.map((b) => [billKey(b.name), b])), [pending]);

  const signed = (r: Row) => round((r.amount ?? 0) * (r.side === 'Dr' ? 1 : -1));
  const makeRow = (remaining: number, type: BillRefType | null, name = ''): Row => ({
    key: newId(),
    type,
    name,
    dueText: (type === 'new' || type === 'advance') && creditDays ? `${creditDays} Days` : '',
    amount: Math.abs(remaining) || null,
    side: remaining < 0 ? 'Cr' : 'Dr',
    touched: false,
  });

  const [initial] = useState<Row[]>(() => {
    const ex = input.existing ?? [];
    const exForex = (a: BillAllocation) =>
      a.forex && a.forex.currencyId === input.currencyId ? a.forex.amount : 0;
    const total = round(ex.reduce((s, a) => s + exForex(a), 0));
    if (ex.length && total === target) {
      return ex.map((a) => ({
        key: newId(),
        type: a.type,
        name: a.name ?? '',
        dueText: a.creditDays !== undefined && a.creditDays !== null ? `${a.creditDays} Days` : '',
        amount: Math.abs(exForex(a)) || null,
        side: exForex(a) < 0 ? 'Cr' : 'Dr',
        touched: true,
      }));
    }
    if (ex.length === 1 && ex[0]!.type) return [makeRow(target, ex[0]!.type, ex[0]!.name ?? '')];
    const opposite = pending.some((b) => b.forex * target < 0);
    const type: BillRefType = opposite ? 'agst' : 'new';
    return [makeRow(target, type, type === 'new' ? voucherNumber : '')];
  });
  const [rows, setRows] = useState<Row[]>(initial);

  const allocated = round(rows.reduce((s, r) => s + signed(r), 0));
  const remaining = round(target - allocated);
  const dirty = JSON.stringify(rows) !== JSON.stringify(initial);

  const update = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const leftFor = (i: number) => round(target - rows.reduce((s, r, j) => (j === i ? s : s + signed(r)), 0));
  const finalBalance = (bill: ForexBill, i: number) =>
    round(
      bill.forex +
        rows.reduce(
          (s, r, j) =>
            j !== i && r.type === 'agst' && billKey(r.name) === billKey(bill.name) ? s + signed(r) : s,
          0,
        ),
    );
  const focusRow = (i: number) => {
    document.querySelector<HTMLElement>(`[data-fxbillrow="${i}"] [data-tfield]`)?.focus();
  };

  const toResult = (rs: Row[]): ForexAllocInput[] =>
    rs
      .filter((r) => r.type && signed(r) !== 0)
      .map((r) => {
        const a: ForexAllocInput = {
          type: r.type!,
          name: r.type === 'on-account' ? '' : r.name.trim(),
          forex: signed(r),
        };
        if (r.type === 'new' || r.type === 'advance') {
          const d = parseDue(r.dueText, voucherDate);
          if (typeof d === 'number') a.creditDays = d;
        }
        return a;
      });

  const accept = () => {
    for (const r of rows) {
      const problem = !r.type
        ? 'Select the Type of Ref'
        : r.type !== 'on-account' && !r.name.trim()
          ? 'Bill name cannot be empty'
          : null;
      if (problem) {
        app.notify(problem, 'error');
        return false;
      }
    }
    if (remaining === 0) {
      onDone(toResult(rows));
      return;
    }
    const last = rows[rows.length - 1];
    if (last && (!last.amount || !last.type)) {
      app.notify(`Allocate ${fx(remaining)} more to match ${fx(target)}`, 'error');
      return false;
    }
    const type: BillRefType = !last?.type || last.type === 'on-account' ? 'new' : last.type;
    const idx = rows.length;
    flushSync(() => setRows([...rows, makeRow(remaining, type, '')]));
    focusRow(idx);
    return false;
  };

  const quit = async () => {
    if (dirty && !(await app.confirm('Quit?'))) return;
    onDone(undefined);
  };

  const removeLine = () => {
    const rowEl = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-fxbillrow]');
    if (!rowEl) return;
    const i = Number(rowEl.dataset.fxbillrow);
    if (rows.length === 1) {
      flushSync(() =>
        setRows([makeRow(target, rows[0]!.type ?? 'new', rows[0]!.type === 'new' ? voucherNumber : '')]),
      );
      focusRow(0);
      return;
    }
    flushSync(() => setRows(rows.filter((_, j) => j !== i)));
    focusRow(Math.min(i, rows.length - 2));
  };

  useKeys(
    (k) => {
      if (k.combo === 'Ctrl+A' && remaining !== 0) {
        app.notify(`Amount not fully allocated: ${fx(remaining)} remaining of ${fx(target)}`, 'error');
        return true;
      }
      if (k.combo === 'Ctrl+D') {
        removeLine();
        return true;
      }
      return false;
    },
    { priority: PRIORITY.form + 1 },
  );

  const pendingOptions = (i: number): PopOption[] =>
    pending.map((b) => ({
      id: b.name,
      label: b.name,
      cols: [
        formatDate(b.date),
        fx(finalBalance(b, i)),
        b.rupees ? `${formatAmount(Math.abs(b.rupees))} ${b.rupees > 0 ? 'Dr' : 'Cr'}` : '',
        b.rate ? formatAmount(b.rate) : '',
      ],
    }));

  return (
    <SubScreen
      title="Bill-wise Details"
      width={880}
      onClose={() => void quit()}
      testId="t-fx-billwise"
      heading={
        <>
          <div>
            Bill-wise Details for : <b>{ledger?.data.name ?? ''}</b>
          </div>
          <div>
            Up to : <b data-testid="t-fx-bill-upto">{fx(target) || formatForexAmount(0, currency)}</b>
            {'  '}@ <b>{formatForexRate(input.rate, currency, base)}</b>
          </div>
        </>
      }
    >
      <TForm
        onAccept={accept}
        onQuit={() => onDone(undefined)}
        dirty={dirty}
        confirmAccept={false}
        className="t-x-form"
      >
        <div className="t-x-grid t-x-bills" role="table" aria-label="Bill-wise details in foreign currency">
          <div className="t-x-grid-head" role="row">
            <span>Type of Ref</span>
            <span>Bill Name</span>
            <span>Due Date, or Credit Days</span>
            <span className="t-num">Amount</span>
            <span>Dr/Cr</span>
          </div>
          {rows.map((r, i) => {
            const bill = r.type === 'agst' ? pendingByKey.get(billKey(r.name)) : undefined;
            const due =
              r.type === 'new' || r.type === 'advance'
                ? (() => {
                    const d = parseDue(r.dueText, voucherDate);
                    return typeof d === 'number' ? dueDateOf(voucherDate, d) : null;
                  })()
                : null;
            return (
              <div key={r.key} className="t-x-grid-row" role="row" data-fxbillrow={i}>
                <span>
                  <PopupSelect
                    label="Type of Ref"
                    title="Method of Adj."
                    value={r.type}
                    options={TYPE_OPTIONS}
                    required
                    popupWidth={170}
                    testId={`t-fx-bill-type-${i}`}
                    onChange={(v) => {
                      const type = (v as BillRefType | null) ?? null;
                      if (type === r.type) return;
                      const patch: Partial<Row> = { type };
                      if (type === 'on-account') Object.assign(patch, { name: '', dueText: '' });
                      else if (type === 'agst')
                        Object.assign(patch, {
                          name: pendingByKey.has(billKey(r.name)) ? r.name : '',
                          dueText: '',
                        });
                      else
                        Object.assign(patch, {
                          name: r.type === 'agst' || !r.name ? voucherNumber : r.name,
                          dueText: r.dueText || (creditDays ? `${creditDays} Days` : ''),
                        });
                      update(i, patch);
                    }}
                  />
                </span>
                <span>
                  {r.type === 'agst' ? (
                    <PopupSelect
                      label="Bill Name"
                      title="Pending Bills"
                      columns={PENDING_COLUMNS}
                      value={r.name || null}
                      displayValue={r.name}
                      options={pendingOptions(i)}
                      required="Select a pending bill"
                      popupWidth={640}
                      emptyText="No pending bills"
                      testId={`t-fx-bill-name-${i}`}
                      onChange={(v) => {
                        const name = v ?? '';
                        const b = pendingByKey.get(billKey(name));
                        const patch: Partial<Row> = { name };
                        if (b && !r.touched) {
                          const left = leftFor(i);
                          const fin = finalBalance(b, i);
                          const amt =
                            left * fin < 0 ? Math.min(Math.abs(left), Math.abs(fin)) : Math.abs(left);
                          patch.amount = round(amt) || null;
                          patch.side = left < 0 ? 'Cr' : 'Dr';
                        }
                        update(i, patch);
                      }}
                    />
                  ) : r.type === 'new' || r.type === 'advance' ? (
                    <TextInput
                      bare
                      label="Bill Name"
                      value={r.name}
                      required="Bill name cannot be empty"
                      testId={`t-fx-bill-name-${i}`}
                      onChange={(v) => update(i, { name: v })}
                    />
                  ) : null}
                </span>
                <span>
                  {r.type === 'new' || r.type === 'advance' ? (
                    <span className="t-x-due">
                      <TextInput
                        bare
                        label="Due Date, or Credit Days"
                        value={r.dueText}
                        testId={`t-fx-bill-due-${i}`}
                        validate={(v) =>
                          parseDue(v, voucherDate) === null
                            ? 'Enter credit days (e.g. 30) or a due date on/after the bill date'
                            : null
                        }
                        onChange={(v) => update(i, { dueText: v })}
                      />
                      {due && !/^\s*\d{1,2}[-./]/.test(r.dueText) ? (
                        <i className="t-muted">{formatDate(due)}</i>
                      ) : null}
                    </span>
                  ) : r.type === 'agst' && bill ? (
                    <span className="t-x-static">{formatDate(bill.dueDate ?? bill.date)}</span>
                  ) : null}
                </span>
                <span>
                  <AmountInput
                    bare
                    label="Amount"
                    value={r.amount}
                    decimals={dec}
                    required
                    testId={`t-fx-bill-amount-${i}`}
                    onChange={(v) => update(i, { amount: v === null ? null : Math.abs(v), touched: true })}
                  />
                </span>
                <span>
                  <DrCrInput
                    value={r.side}
                    onChange={(side) => update(i, { side })}
                    testId={`t-fx-bill-drcr-${i}`}
                  />
                </span>
              </div>
            );
          })}
          <div className="t-x-grid-total" role="row">
            <span />
            <span />
            <span className="t-muted">{remaining !== 0 ? `Pending: ${fx(remaining)}` : ''}</span>
            <span className="t-num" data-testid="t-fx-bill-total">
              <b>{formatForexAmount(Math.abs(allocated), currency)}</b>
            </span>
            <span>
              <b>{allocated === 0 ? '' : allocated > 0 ? 'Dr' : 'Cr'}</b>
            </span>
          </div>
        </div>
        <SubBar
          items={[
            { keyLabel: 'Q', label: 'Quit', onClick: () => void quit() },
            { keyLabel: 'A', label: 'Accept', onClick: () => keyDispatcher.press('Ctrl+A') },
            { keyLabel: 'D', label: 'Remove Line', onClick: removeLine },
          ]}
        />
      </TForm>
    </SubScreen>
  );
}
