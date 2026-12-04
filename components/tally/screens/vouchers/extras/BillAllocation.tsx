'use client';

/**
 * "Bill-wise Details for : <ledger>" sub-screen (TallyPrime payment-billwise).
 *
 *   Type of Ref | Name | Due Date, or Credit Days | Amount | Dr/Cr
 *
 * Type of Ref opens "Method of Adj." (Advance / Agst Ref / New Ref / On Account).
 * Agst Ref opens "Pending Bills" (Bill Name | Bill Date | Due Date | Balance |
 * Final Balance). Each new line starts with the amount still to allocate; when
 * the lines total the ledger amount the sub-screen accepts by itself. Ctrl+A
 * accepts (only when fully allocated), Ctrl+D removes a line, Esc cancels.
 */
import { useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { billKey, dueDateOf, pendingBills, type PendingBill } from '@/lib/tally/engine/bills';
import type { Books } from '@/lib/tally/engine/books';
import { daysBetween, formatAmount, formatDate, parseDateInput, round2 } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { BillAllocation, BillRefType, ISODate } from '@/lib/tally/types';
import { useTally } from '../../../core/app';
import { keyDispatcher, PRIORITY, useKeys } from '../../../core/keys';
import { AmountInput, TextInput, TForm } from '../../../ui/Form';
import { DrCrInput, PopupSelect, SubBar, SubScreen, type PopColumn, type PopOption } from './cells';

export interface BillAllocationInput {
  books: Books;
  ledgerId: string;
  /** Signed ledger amount to allocate (+Dr / −Cr). */
  amount: number;
  existing?: BillAllocation[];
  voucherDate: ISODate;
  voucherNumber: string;
  voucherId?: string;
  /** Sales/Purchase/Credit/Debit Note: start with one New Ref named after the voucher number. */
  invoice?: boolean;
}

interface Row {
  key: string;
  type: BillRefType | null;
  name: string;
  dueText: string;
  /** Absolute amount; the side is in `side`. */
  amount: number | null;
  side: 'Dr' | 'Cr';
  /** The user typed an amount (stop auto-defaulting it). */
  touched: boolean;
}

const TYPE_OPTIONS: PopOption[] = [
  { id: 'advance', label: 'Advance' },
  { id: 'agst', label: 'Agst Ref' },
  { id: 'new', label: 'New Ref' },
  { id: 'on-account', label: 'On Account' },
];
export const BILL_TYPE_LABEL: Record<BillRefType, string> = {
  advance: 'Advance',
  agst: 'Agst Ref',
  new: 'New Ref',
  'on-account': 'On Account',
};

const PENDING_COLUMNS: PopColumn[] = [
  { label: 'Bill Name', width: 'minmax(0, 1.3fr)' },
  { label: 'Bill Date', width: '80px', align: 'right' },
  { label: 'Due Date', width: '80px', align: 'right' },
  { label: 'Balance', width: 'minmax(0, 1fr)', align: 'right' },
  { label: 'Final Balance', width: 'minmax(0, 1fr)', align: 'right' },
];

const signed = (r: Row) => round2((r.amount ?? 0) * (r.side === 'Dr' ? 1 : -1));
const drcr = (n: number) => (n === 0 ? '' : `${formatAmount(Math.abs(n))} ${n > 0 ? 'Dr' : 'Cr'}`);

/** "30", "30 days" → days; a date → days from the bill date. undefined = blank; null = invalid. */
export function parseDue(text: string, billDate: ISODate): number | undefined | null {
  const s = text.trim();
  if (!s) return undefined;
  const days = /^(\d{1,4})\s*(d|day|days)?\.?$/i.exec(s);
  if (days) return Number(days[1]);
  const date = parseDateInput(s, billDate);
  if (!date) return null;
  const n = daysBetween(billDate, date);
  return n < 0 ? null : n;
}

export function BillAllocationDialog({
  input,
  onDone,
}: {
  input: BillAllocationInput;
  onDone: (result: BillAllocation[] | undefined) => void;
}) {
  const app = useTally();
  const { books, ledgerId, voucherDate, voucherNumber } = input;
  const target = round2(input.amount);
  const ledger = books.ledgers.get(ledgerId);
  const creditDays = ledger?.data.creditPeriodDays;
  const symbol = books.data.currencySymbol || '₹';

  const pending = useMemo(
    () => pendingBills(books, ledgerId, voucherDate, { excludeVoucherId: input.voucherId ?? null }),
    [books, ledgerId, voucherDate, input.voucherId],
  );
  const pendingByKey = useMemo(() => new Map(pending.map((b) => [billKey(b.name), b])), [pending]);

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
    const only = input.existing?.length === 1 ? input.existing[0] : undefined;
    if (only?.type && round2(only.amount) !== target) {
      // One line, and the ledger amount changed since: the line follows the new amount.
      const row = makeRow(target, only.type, only.name ?? '');
      return [
        {
          ...row,
          dueText:
            only.creditDays !== undefined && only.creditDays !== null
              ? `${only.creditDays} Days`
              : row.dueText,
        },
      ];
    }
    if (input.existing?.length) {
      return input.existing.map((a) => ({
        key: newId(),
        type: a.type,
        name: a.name ?? '',
        dueText: a.creditDays !== undefined && a.creditDays !== null ? `${a.creditDays} Days` : '',
        amount: Math.abs(a.amount) || null,
        side: a.amount < 0 ? 'Cr' : 'Dr',
        touched: true,
      }));
    }
    // Settling bills of the other side → Agst Ref; otherwise a New Ref named after the voucher.
    const opposite = pending.some((b) => b.amount * target < 0);
    const type: BillRefType = !input.invoice && opposite ? 'agst' : 'new';
    return [makeRow(target, type, type === 'new' ? voucherNumber : '')];
  });
  const [rows, setRows] = useState<Row[]>(initial);

  const allocated = round2(rows.reduce((s, r) => s + signed(r), 0));
  const remaining = round2(target - allocated);
  const dirty = JSON.stringify(rows) !== JSON.stringify(initial);

  const update = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  /** Amount left for row i (target minus every other row). */
  const leftFor = (i: number, rs = rows) =>
    round2(target - rs.reduce((s, r, j) => (j === i ? s : s + signed(r)), 0));

  /** Final balance of a pending bill after the Agst Ref lines other than row i. */
  const finalBalance = (bill: PendingBill, i: number) =>
    round2(
      bill.amount +
        rows.reduce(
          (s, r, j) =>
            j !== i && r.type === 'agst' && billKey(r.name) === billKey(bill.name) ? s + signed(r) : s,
          0,
        ),
    );

  const focusRow = (i: number) => {
    const el = document.querySelector<HTMLElement>(`[data-billrow="${i}"] [data-tfield]`);
    el?.focus();
  };

  const toAllocations = (rs: Row[]): BillAllocation[] =>
    rs
      .filter((r) => r.type && signed(r) !== 0)
      .map((r) => {
        const a: BillAllocation = {
          type: r.type!,
          name: r.type === 'on-account' ? '' : r.name.trim(),
          amount: signed(r),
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
      onDone(toAllocations(rows));
      return;
    }
    // Not fully allocated: open a new line with what is left (TallyPrime keeps prompting).
    const last = rows[rows.length - 1];
    if (last && (!last.amount || !last.type)) {
      app.notify(`Allocate ${drcr(remaining)} more to match ${drcr(target)}`, 'error');
      return false;
    }
    const type: BillRefType = !last?.type || last.type === 'on-account' ? 'new' : last.type;
    const next = makeRow(remaining, type, '');
    const idx = rows.length;
    flushSync(() => setRows([...rows, next]));
    focusRow(idx);
    return false;
  };

  const quit = async () => {
    if (dirty && !(await app.confirm('Quit?'))) return;
    onDone(undefined);
  };

  const removeLine = () => {
    const active = document.activeElement as HTMLElement | null;
    const rowEl = active?.closest<HTMLElement>('[data-billrow]');
    if (!rowEl) return;
    const i = Number(rowEl.dataset.billrow);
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

  // Sub-screen keys above the form: Ctrl+A only when the lines total, Ctrl+D removes a line.
  useKeys(
    (k) => {
      if (k.combo === 'Ctrl+A' && remaining !== 0) {
        app.notify(`Amount not fully allocated: ${drcr(remaining)} remaining of ${drcr(target)}`, 'error');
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
      cols: [formatDate(b.date), formatDate(b.dueDate), drcr(b.amount), drcr(finalBalance(b, i))],
    }));

  return (
    <SubScreen
      title="Bill-wise Details"
      width={860}
      onClose={() => void quit()}
      testId="t-billwise"
      heading={
        <>
          <div>
            Bill-wise Details for : <b>{ledger?.data.name ?? ''}</b>
          </div>
          <div>
            Up to : <b>{`${symbol} ${drcr(target) || '0.00'}`}</b>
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
        <div className="t-x-grid t-x-bills" role="table" aria-label="Bill-wise details">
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
              <div key={r.key} className="t-x-grid-row" role="row" data-billrow={i}>
                <span>
                  <PopupSelect
                    label="Type of Ref"
                    title="Method of Adj."
                    value={r.type}
                    options={TYPE_OPTIONS}
                    required
                    popupWidth={170}
                    testId={`t-bill-type-${i}`}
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
                      else {
                        const used = rows.some(
                          (x, j) => j !== i && billKey(x.name) === billKey(voucherNumber),
                        );
                        const name = r.type === 'agst' || !r.name ? (used ? '' : voucherNumber) : r.name;
                        Object.assign(patch, {
                          name,
                          dueText: r.dueText || (creditDays ? `${creditDays} Days` : ''),
                        });
                      }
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
                      popupWidth={620}
                      emptyText="No pending bills"
                      testId={`t-bill-name-${i}`}
                      onChange={(v) => {
                        const name = v ?? '';
                        const b = pendingByKey.get(billKey(name));
                        const patch: Partial<Row> = { name };
                        if (b && !r.touched) {
                          const left = leftFor(i);
                          const fin = finalBalance(b, i);
                          // Settle the bill (up to what is left); same-side bills just take what is left.
                          const amt =
                            left * fin < 0 ? Math.min(Math.abs(left), Math.abs(fin)) : Math.abs(left);
                          patch.amount = amt || null;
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
                      testId={`t-bill-name-${i}`}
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
                        testId={`t-bill-due-${i}`}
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
                    required
                    testId={`t-bill-amount-${i}`}
                    onChange={(v) => update(i, { amount: v === null ? null : Math.abs(v), touched: true })}
                  />
                </span>
                <span>
                  <DrCrInput
                    value={r.side}
                    onChange={(side) => update(i, { side })}
                    testId={`t-bill-drcr-${i}`}
                  />
                </span>
              </div>
            );
          })}
          <div className="t-x-grid-total" role="row">
            <span />
            <span />
            <span className="t-muted">{remaining !== 0 ? `Pending: ${drcr(remaining)}` : ''}</span>
            <span className="t-num" data-testid="t-bill-total">
              <b>{formatAmount(Math.abs(allocated))}</b>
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
