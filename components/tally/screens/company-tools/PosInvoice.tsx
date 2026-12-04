'use client';

/**
 * POS invoice (company-tools): the entry screen of a Sales voucher type with "Use for POS
 * invoicing" (vouchers/VoucherRouter sends it here; Go To → POS Invoice opens the first one).
 *
 *   [POS Sales]  No. 12                                        5-Dec-26 / Friday
 *   Customer : Walk-in
 *   Name of Item              Quantity    Rate    Disc %     Amount
 *   Men's Formal Shirt             3    799.00              2,397.00
 *   ♦ End of List                                Output CGST    59.93 …   Total 2,516.85
 *   Payment          Amount     Ledger          Reference
 *   Gift Voucher / Credit/Debit Card / UPI / Cheque/DD → amount, then its ledger and reference
 *   Cash             (the rest) Cash
 *   Cash tendered    3,000.00   Balance to return  483.15
 *
 * Enter moves on; "♦ End of List" goes to the payments; Enter on the last field (or Ctrl+A)
 * asks "Accept ?" and saves; the screen then clears for the next bill. Ctrl+D removes an item
 * line, Ctrl+P prints the 80 mm receipt of the bill being altered or the last one saved (P
 * prints, D downloads a PDF), Alt+D deletes in alteration, Esc quits ("Quit ?" when changed).
 */
import { useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Books } from '@/lib/tally/engine/books';
import { formatAmount, formatDate, round2, weekday } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { PosMode, PosPayment, TallyRecord } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useKeys } from '../../core/keys';
import type { ScreenProps } from '../../core/screens';
import { AmountInput, NumberInput, SelectInput, TextInput, TForm, withNone } from '../../ui/Form';
import type { ListOption } from '../../ui/ListPopup';
import {
  buildPosVoucher,
  defaultModeLedger,
  defaultSalesLedger,
  defaultTaxLedgers,
  lineAmount,
  POS_MODES,
  posCashPart,
  posPaymentProblem,
  posTotals,
  type PosLine,
} from './pos';
import { openPosReceipt } from './PosReceipt';
import './company-tools.css';

export interface PosParams {
  voucherTypeId?: string;
  voucherId?: string;
  duplicateOf?: string;
  date?: string;
}

interface ItemLine {
  key: string;
  stockItemId: string | null;
  qty: number | null;
  rate: number | null;
  discountPct: number | null;
}

interface PayLine {
  mode: PosMode;
  ledgerId: string | null;
  amount: number | null;
  reference: string;
}

const emptyLine = (): ItemLine => ({
  key: newId(),
  stockItemId: null,
  qty: null,
  rate: null,
  discountPct: null,
});

function withTrailing(lines: ItemLine[]): ItemLine[] {
  const out = lines.filter((l, i) => l.stockItemId || i === lines.length - 1);
  if (!out.length || out[out.length - 1]!.stockItemId) out.push(emptyLine());
  return out;
}

/** Godown an item is sold from: its opening godown, else the main location. */
function godownFor(books: Books, itemId: string): string | null {
  const item = books.stockItems.get(itemId)?.data;
  if (item?.openingGodownId && books.godowns.has(item.openingGodownId)) return item.openingGodownId;
  for (const g of books.godowns.values()) if (g.data.name === 'Main Location') return g.id;
  return null;
}

/** Screen for voucher.entry of a POS type (and the Go To "POS Invoice" shortcut). */
export function PosInvoice({ params, voucherTypeId }: { params: PosParams; voucherTypeId: string }) {
  const app = useTally();
  const [round, setRound] = useState(0);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const editing = params.voucherId ? app.store.get<'voucher'>(params.voucherId) : undefined;
  const source = editing ?? (params.duplicateOf ? app.store.get<'voucher'>(params.duplicateOf) : undefined);
  return (
    <PosEditor
      key={`${voucherTypeId}|${round}`}
      voucherTypeId={voucherTypeId}
      editing={editing ?? null}
      source={source ?? null}
      lastSaved={lastSaved}
      date={params.date}
      onSaved={(id) => {
        setLastSaved(id);
        setRound((r) => r + 1);
      }}
    />
  );
}

function PosEditor({
  voucherTypeId,
  editing,
  source,
  lastSaved,
  date: dateParam,
  onSaved,
}: {
  voucherTypeId: string;
  editing: TallyRecord<'voucher'> | null;
  source: TallyRecord<'voucher'> | null;
  lastSaved: string | null;
  date?: string;
  onSaved: (id: string) => void;
}) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const vt = books.voucherTypes.get(voucherTypeId)!;
  const sv = source?.data;
  const [customer, setCustomer] = useState(sv?.pos?.customer ?? '');
  const [lines, setLines] = useState<ItemLine[]>(() =>
    withTrailing(
      (sv?.inventoryEntries ?? []).map((e) => ({
        key: newId(),
        stockItemId: e.stockItemId,
        qty: e.qty,
        rate: e.rate,
        discountPct: e.discountPct ?? null,
      })),
    ),
  );
  const [pays, setPays] = useState<PayLine[]>(() =>
    POS_MODES.map(({ mode }) => {
      const p = sv?.pos?.payments.find((x) => x.mode === mode);
      return {
        mode,
        ledgerId: p?.ledgerId ?? defaultModeLedger(books, mode),
        amount: mode === 'cash' ? null : (p?.amount ?? null),
        reference: p?.reference ?? '',
      };
    }),
  );
  const [tendered, setTendered] = useState<number | null>(editing?.data.pos?.tendered ?? null);
  const [narration, setNarration] = useState(sv?.narration ?? '');
  const [dirty, setDirty] = useState(false);
  const date = editing?.data.date ?? dateParam ?? app.date;
  const number = editing?.data.number ?? books.nextVoucherNumber(voucherTypeId);
  const salesLedgerId = useMemo(
    () => editing?.data.inventoryEntries[0]?.ledgerId ?? defaultSalesLedger(books, voucherTypeId),
    [books, voucherTypeId, editing],
  );
  const taxLedgerIds = useMemo(() => {
    if (editing) return editing.data.ledgerEntries.filter((e) => e.isAutoTax).map((e) => e.ledgerId);
    return defaultTaxLedgers(books);
  }, [books, editing]);

  const itemOptions = useMemo<ListOption[]>(
    () =>
      [...books.stockItems.values()]
        .sort((a, b) => a.data.name.localeCompare(b.data.name))
        .map((i) => ({ id: i.id, label: i.data.name, sub: books.unitSymbol(i.data.unitId) })),
    [books],
  );
  const itemOptionsEnd = useMemo(() => withNone(itemOptions, '♦ End of List'), [itemOptions]);
  const ledgerOptions = useMemo(() => {
    const opt = (id: string): ListOption => ({
      id,
      label: books.ledgers.get(id)!.data.name,
      sub: books.groups.get(books.ledgers.get(id)!.data.groupId ?? '')?.data.name,
    });
    const cashBank = books
      .ledgerIdsByName()
      .filter(
        (id) =>
          books.ledgerUnder(id, 'Cash-in-Hand') ||
          books.ledgerUnder(id, 'Bank Accounts') ||
          books.ledgerUnder(id, 'Bank OD A/c'),
      )
      .map(opt);
    const all = books
      .ledgerIdsByName()
      .filter((id) => !books.isRevenueGroup(books.ledgers.get(id)!.data.groupId))
      .map(opt);
    return { cashBank, all };
  }, [books]);

  const posLines: PosLine[] = lines
    .filter((l) => l.stockItemId && l.qty)
    .map((l) => ({
      stockItemId: l.stockItemId!,
      godownId: godownFor(books, l.stockItemId!),
      qty: l.qty ?? 0,
      rate: l.rate ?? 0,
      discountPct: l.discountPct ?? 0,
    }));
  const totals = posTotals(books, posLines, salesLedgerId, taxLedgerIds);
  const payments: PosPayment[] = pays.map((p) => ({
    mode: p.mode,
    ledgerId: p.ledgerId ?? '',
    amount: p.amount ?? 0,
    reference: p.reference,
  }));
  const cash = posCashPart(totals.total, payments);
  const returned = tendered && tendered > cash ? round2(tendered - cash) : 0;

  const changeLines = (fn: (l: ItemLine[]) => ItemLine[]) => {
    setLines((s) => withTrailing(fn(s)));
    setDirty(true);
  };
  const patchLine = (key: string, p: Partial<ItemLine>) =>
    changeLines((s) => s.map((l) => (l.key === key ? { ...l, ...p } : l)));
  const patchPay = (mode: PosMode, p: Partial<PayLine>) => {
    setPays((s) => s.map((x) => (x.mode === mode ? { ...x, ...p } : x)));
    setDirty(true);
  };

  const printTarget = editing?.id ?? lastSaved;
  const print = () => {
    const rec = printTarget ? app.store.get<'voucher'>(printTarget) : undefined;
    if (!rec) {
      app.notify('Save a bill first: Ctrl+P prints the receipt of the last bill saved.');
      return;
    }
    openPosReceipt(app, books, rec);
  };

  const remove = async () => {
    if (!editing) return;
    if (!(await app.confirm('Delete?', { defaultYes: false }))) return;
    app.store.remove(editing.id);
    app.notify(`POS invoice No. ${editing.data.number} deleted.`, 'success');
    nav.pop();
  };

  const removeLine = () => {
    const row = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-ct-pos-row]');
    const key = row?.dataset.ctPosRow;
    if (!key || !lines.find((l) => l.key === key)?.stockItemId) {
      app.notify('Move to an item line to remove it (Ctrl+D).');
      return;
    }
    flushSync(() => changeLines((s) => s.filter((l) => l.key !== key)));
  };

  useKeys((k) => {
    switch (k.combo) {
      case 'Ctrl+D':
        removeLine();
        return true;
      case 'Ctrl+P':
        print();
        return true;
      case 'Alt+D':
        if (!editing) return false;
        void remove();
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
    { key: 'Ctrl+P', label: 'Print Receipt', action: print, disabled: !printTarget },
    ...(editing ? [{ key: 'Alt+D', label: 'Delete' }] : []),
  ]);

  const accept = () => {
    if (!posLines.length) {
      app.notify('Enter at least one item with a quantity.', 'error');
      return false;
    }
    if (!salesLedgerId) {
      app.notify(
        'Create a ledger under Sales Accounts first (the POS invoice posts the items to it).',
        'error',
      );
      return false;
    }
    if (totals.total <= 0) {
      app.notify('The bill amount must be more than zero.', 'error');
      return false;
    }
    const problem = posPaymentProblem(totals.total, payments, tendered);
    if (problem) {
      app.notify(problem, 'error');
      return false;
    }
    const data = buildPosVoucher(books, {
      voucherTypeId,
      number,
      date,
      lines: posLines,
      salesLedgerId,
      taxLedgerIds,
      payments,
      tendered,
      customer,
      narration,
    });
    const now = new Date().toISOString();
    const id = editing?.id ?? newId();
    app.store.put({
      id,
      companyId: books.companyId,
      kind: 'voucher',
      deleted: false,
      updatedAt: now,
      data: editing
        ? { ...editing.data, ...data, alteredAt: now }
        : { ...data, createdAt: now, createdBy: app.user.name || undefined },
    });
    app.notify(
      `POS invoice No. ${number} saved: ${formatAmount(totals.total)}${returned ? ` · return ${formatAmount(returned)}` : ''}.`,
      'success',
    );
    if (editing) {
      nav.pop();
      return;
    }
    onSaved(id);
    if (vt.data.printAfterSave) {
      const rec = app.store.get<'voucher'>(id);
      if (rec) openPosReceipt(app, books, rec);
    }
  };

  return (
    <div className="t-vch t-vch--sales t-ct-pos" data-testid="t-ct-pos">
      <TForm onAccept={accept} dirty={dirty}>
        <div className="t-vch-head">
          <span className="t-vch-type" title={vt.data.name}>
            {vt.data.name}
          </span>
          <span className="t-vch-no">
            <span>No.</span>
            <b data-testid="t-ct-pos-no">{number}</b>
          </span>
          {editing ? <span className="t-ct-pos-sub">Alteration</span> : null}
          <span className="t-vch-date" data-testid="t-ct-pos-date">
            <b>{formatDate(date)}</b>
            <span>{weekday(date)}</span>
          </span>
        </div>
        <div className="t-ct-pos-body">
          <TextInput
            label="Customer"
            value={customer}
            onChange={(v) => {
              setCustomer(v);
              setDirty(true);
            }}
            maxLength={80}
            placeholder="Cash"
            labelWidth="9em"
            testId="t-ct-pos-customer"
          />
          <div className="t-ct-pos-grid" data-testid="t-ct-pos-items">
            <div className="t-ct-pos-row is-caption">
              <span>Name of Item</span>
              <span className="is-num">Quantity</span>
              <span className="is-num">Rate</span>
              <span className="is-num">Disc %</span>
              <span className="is-num">Amount</span>
            </div>
            {lines.map((l, i) => {
              const isLast = i === lines.length - 1;
              const item = l.stockItemId ? books.stockItems.get(l.stockItemId)?.data : undefined;
              const unit = books.unitSymbol(item?.unitId);
              const amount =
                l.stockItemId && l.qty
                  ? lineAmount({ qty: l.qty, rate: l.rate ?? 0, discountPct: l.discountPct ?? 0 })
                  : 0;
              return (
                <div className="t-ct-pos-row" key={l.key} data-ct-pos-row={l.key}>
                  <SelectInput
                    bare
                    label="Name of Item"
                    title="List of Stock Items"
                    options={isLast ? itemOptionsEnd : itemOptions}
                    value={l.stockItemId}
                    emptyLabel={isLast ? '♦ End of List' : undefined}
                    onChange={(id) => {
                      if (!id) return;
                      const it = books.stockItems.get(id)?.data;
                      patchLine(l.key, {
                        stockItemId: id,
                        rate: l.rate ?? it?.standardPrice ?? it?.mrp ?? null,
                        qty: l.qty ?? 1,
                      });
                    }}
                    testId={`t-ct-pos-item-${i}`}
                  />
                  <span>
                    {l.stockItemId ? (
                      <NumberInput
                        bare
                        label="Quantity"
                        value={l.qty}
                        decimals={Math.max(books.unitDecimals(item?.unitId), 0)}
                        min={0}
                        suffix={unit}
                        onChange={(v) => patchLine(l.key, { qty: v })}
                        testId={`t-ct-pos-qty-${i}`}
                      />
                    ) : null}
                  </span>
                  <span>
                    {l.stockItemId ? (
                      <AmountInput
                        bare
                        label="Rate"
                        value={l.rate}
                        onChange={(v) => patchLine(l.key, { rate: v })}
                        testId={`t-ct-pos-rate-${i}`}
                      />
                    ) : null}
                  </span>
                  <span>
                    {l.stockItemId ? (
                      <NumberInput
                        bare
                        label="Disc %"
                        value={l.discountPct}
                        decimals={2}
                        min={0}
                        max={100}
                        onChange={(v) => patchLine(l.key, { discountPct: v })}
                        testId={`t-ct-pos-disc-${i}`}
                      />
                    ) : null}
                  </span>
                  <span className="is-num" data-testid={`t-ct-pos-amount-${i}`}>
                    {amount ? formatAmount(amount) : ''}
                  </span>
                </div>
              );
            })}
            {totals.taxes.map((t) => (
              <div className="t-ct-pos-row is-extra" key={t.ledgerId}>
                <span>{books.ledgers.get(t.ledgerId)?.data.name}</span>
                <span />
                <span className="is-num">{t.rate ? `${t.rate} %` : ''}</span>
                <span />
                <span className="is-num">{formatAmount(t.amount)}</span>
              </div>
            ))}
            <div className="t-ct-pos-row is-total">
              <span>Total</span>
              <span />
              <span />
              <span />
              <span className="is-num" data-testid="t-ct-pos-total">
                {formatAmount(totals.total)}
              </span>
            </div>
          </div>

          <div className="t-ct-pay" data-testid="t-ct-pos-payments">
            <div className="t-ct-pay-row is-caption">
              <span>Payment</span>
              <span className="is-num">Amount</span>
              <span>Ledger</span>
              <span>Reference</span>
            </div>
            {pays.map((p) => {
              const meta = POS_MODES.find((m) => m.mode === p.mode)!;
              const isCash = p.mode === 'cash';
              const shown = isCash ? cash : (p.amount ?? 0);
              return (
                <div className="t-ct-pay-row" key={p.mode} data-testid={`t-ct-pay-${p.mode}`}>
                  <span>{meta.label}</span>
                  {isCash ? (
                    <span className="is-num" data-testid="t-ct-pay-cash-amount">
                      {formatAmount(cash)}
                    </span>
                  ) : (
                    <AmountInput
                      bare
                      label={`${meta.label} amount`}
                      value={p.amount}
                      onChange={(v) => patchPay(p.mode, { amount: v })}
                      testId={`t-ct-pay-amount-${p.mode}`}
                    />
                  )}
                  <span>
                    {shown > 0 ? (
                      <SelectInput
                        bare
                        label={`${meta.label} ledger`}
                        title="List of Ledger Accounts"
                        options={p.mode === 'gift' ? ledgerOptions.all : ledgerOptions.cashBank}
                        value={p.ledgerId}
                        onChange={(id) => patchPay(p.mode, { ledgerId: id })}
                        required={`Select the ledger for ${meta.label}`}
                        testId={`t-ct-pay-ledger-${p.mode}`}
                      />
                    ) : null}
                  </span>
                  <span>
                    {!isCash && shown > 0 ? (
                      <TextInput
                        bare
                        label={meta.ref}
                        value={p.reference}
                        onChange={(v) => patchPay(p.mode, { reference: v })}
                        maxLength={40}
                        placeholder={meta.ref}
                        testId={`t-ct-pay-ref-${p.mode}`}
                      />
                    ) : null}
                  </span>
                </div>
              );
            })}
            <div className="t-ct-pay-row">
              <span>Cash Tendered</span>
              <AmountInput
                bare
                label="Cash Tendered"
                value={tendered}
                onChange={(v) => {
                  setTendered(v);
                  setDirty(true);
                }}
                skip={cash <= 0}
                testId="t-ct-pay-tendered"
              />
              <span />
              <span />
            </div>
            <div className="t-ct-pay-row is-balance">
              <span>Balance to return</span>
              <span className="is-num" data-testid="t-ct-pay-return">
                {formatAmount(returned)}
              </span>
              <span />
              <span />
            </div>
          </div>
          <TextInput
            label="Narration"
            value={narration}
            onChange={(v) => {
              setNarration(v);
              setDirty(true);
            }}
            maxLength={200}
            labelWidth="9em"
            testId="t-ct-pos-narration"
          />
        </div>
      </TForm>
    </div>
  );
}

/* -------------------------------------------------------- Go To shortcut */

/** Go To → POS Invoice: the first POS voucher type, or offers to create "POS Sales". */
export function PosShortcut({ params }: ScreenProps<PosParams>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const types = [...books.voucherTypes.values()].filter((t) => t.data.base === 'Sales' && t.data.usePos);
  const first = types.sort((a, b) => a.data.name.localeCompare(b.data.name))[0];
  useButtons([{ key: 'F3', label: 'Company' }]);
  const createType = () => {
    const sales = [...books.voucherTypes.values()].find(
      (t) => t.data.base === 'Sales' && t.data.name === 'Sales',
    );
    const names = new Set([...books.voucherTypes.values()].map((t) => t.data.name.toLowerCase()));
    let name = 'POS Sales';
    for (let i = 2; names.has(name.toLowerCase()); i++) name = `POS Sales ${i}`;
    const id = newId();
    app.store.put({
      id,
      companyId: books.companyId,
      kind: 'voucherType',
      deleted: false,
      updatedAt: new Date().toISOString(),
      data: {
        name,
        base: 'Sales',
        abbreviation: 'POS',
        isActive: true,
        numbering: 'automatic',
        startingNumber: 1,
        prefix: 'POS/',
        useEffectiveDates: false,
        allowZeroValued: false,
        isOptionalByDefault: false,
        commonNarration: true,
        printAfterSave: false,
        ...(sales?.data.defaultLedgerId ? { defaultLedgerId: sales.data.defaultLedgerId } : {}),
        usePos: true,
        posTitle: 'Retail Invoice',
        posMessage1: 'Thank you! Visit again.',
      },
    });
    app.notify(`Voucher type "${name}" created for POS invoicing.`, 'success');
  };
  useKeys((k) => {
    if (first || k.combo !== 'Enter') return false;
    createType();
    return true;
  });
  if (first) return <PosInvoice params={{ ...params, voucherTypeId: first.id }} voucherTypeId={first.id} />;
  return (
    <div className="t-ct-form" data-testid="t-ct-pos-setup">
      <div className="t-ct-heading">POS Invoice</div>
      <div className="t-ct-note">
        No Sales voucher type is set for POS invoicing yet. Press Enter to create &quot;POS Sales&quot;
        (Sales, Use for POS invoicing: Yes), or set &quot;Use for POS invoicing&quot; in a Sales voucher type
        (Alter → Voucher Type).
      </div>
      <button
        type="button"
        className="t-x-bar-btn"
        onMouseDown={(e) => e.preventDefault()}
        onClick={createType}
        data-testid="t-ct-pos-create-type"
      >
        Create &quot;POS Sales&quot; voucher type
      </button>
      <button
        type="button"
        className="t-x-bar-btn"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => nav.pop()}
      >
        Back
      </button>
    </div>
  );
}
