'use client';

/**
 * Accounting Voucher Creation / Alteration (SPEC §3.11–3.13, §4.4–4.5, §6.1, §6.4).
 *
 * One TForm holds every field in screen order, so Enter / Up / Backspace / Ctrl+A /
 * Esc behave like any Tally form. The grids keep exactly one empty row at the end;
 * its list offers "♦ End of List", which ends the grid and moves on (tax rows →
 * Narration). Enter on an amount opens the bill-wise / cost centre / bank
 * sub-screens when the ledger needs them. Enter on Narration → "Accept ?".
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { defaultInward, type Books } from '@/lib/tally/engine/books';
import {
  formatAmount,
  formatDate,
  formatDrCr,
  formatQty,
  round2,
  roundTo,
  weekday,
} from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { BillAllocation, ISODate, TallyRecord, Voucher, VoucherBase } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally, useTitle } from '../../../core/app';
import { useVoucherExport } from '../../../core/export';
import { keyDispatcher, PRIORITY, useKeys } from '../../../core/keys';
import type { ButtonDef } from '../../../core/screens';
import { changeDate } from '../../../ui/Dialogs';
import {
  AmountInput,
  DateInput,
  NumberInput,
  SelectInput,
  TextInput,
  TForm,
  useForm,
  withNone,
} from '../../../ui/Form';
import type { ListOption } from '../../../ui/ListPopup';
import { partyPriceRate } from '@/lib/tally/engine/stock-adv';
import { BatchCell } from '../../adv-inventory/BatchCell';
import {
  openBankAllocation,
  openBillAllocation,
  openCostAllocation,
  openPartyDetails,
  printVoucher,
} from '../extras';
import { createGodown, createLedger, createStockItem } from './create';
import { applyStat, openStat } from '../../gst-filing/Stat';
import { isExportParty } from '@/lib/tally/engine/forex';
import {
  ForexRateField,
  forexDetailLine,
  itemForexParse,
  lineForexProps,
  partyForexRate,
  settleForexLine,
} from '../../forex/entry';
import { rememberVoucherType } from '../lastType';
import { useEditLogButton } from '../../edit-log/EditLogButton';
import { canRemove, canWrite } from '../../security/ui';
import { pickFromList, showTaxAnalysis } from './dialogs';
import { isStatLedger } from '@/lib/tally/engine/tds';
import { openStatDetails, statLineDefault } from '../../tds/voucher';
import {
  autoKindOf,
  autoTaxLines,
  balancingAmount,
  buildEntries,
  buildVoucher,
  computeInvoice,
  convertDraft,
  defaultItemLedger,
  defaultRate,
  doubleTotals,
  draftWarnings,
  missingGstRates,
  entryAmountFor,
  isBankLedger,
  isCashOrBank,
  isDoubleMode,
  isInvoiceMode,
  itemAmount,
  discountedAmount,
  rateForAmount,
  itemLedgerRole,
  lastNarration,
  lastPartyNarration,
  ledgersForRole,
  lineRole,
  MODE_LABELS,
  modesFor,
  mergeVoucher,
  placeOfSupply,
  renumberForInsert,
  resolveSides,
  validateDraft,
  withTrailingItem,
  withTrailingLine,
  type EntryMode,
  type ItemDraft,
  type LedgerRole,
  type LineDraft,
  type Side,
  type VoucherDraft,
} from './logic';

export interface EditorInit {
  draft: VoucherDraft;
  /** Alteration: the voucher being altered. */
  existing: TallyRecord<'voucher'> | null;
  /** New voucher with automatic numbering: the number is assigned when saving. */
  autoNumber: boolean;
  /** Alt+I: the voucher the new one is inserted before. */
  insertBefore: TallyRecord<'voucher'> | null;
  /** Go back after saving (duplicate / insert) instead of opening the next fresh voucher. */
  popAfterSave: boolean;
}

/** Voucher type keys (SPEC §4.4). */
const SWITCH_KEYS: Record<string, VoucherBase | 'other'> = {
  F4: 'Contra',
  F5: 'Payment',
  F6: 'Receipt',
  F7: 'Journal',
  F8: 'Sales',
  F9: 'Purchase',
  F10: 'other',
  'Alt+F5': 'Debit Note',
  'Alt+F6': 'Credit Note',
  'Alt+F7': 'Stock Journal',
  'Alt+F8': 'Delivery Note',
  'Alt+F9': 'Receipt Note',
  'Ctrl+F4': 'Payroll',
  'Ctrl+F5': 'Rejections Out',
  'Ctrl+F6': 'Rejections In',
  'Ctrl+F7': 'Physical Stock',
  'Ctrl+F8': 'Sales Order',
  'Ctrl+F9': 'Purchase Order',
};

const ACCOUNTING_SCREEN_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Contra',
  'Payment',
  'Receipt',
  'Journal',
  'Sales',
  'Purchase',
  'Credit Note',
  'Debit Note',
  'Memorandum',
  'Reversing Journal',
]);

const MODE_PREF = 'tally-vch-mode';

export function rememberedMode(voucherTypeId: string): EntryMode | null {
  try {
    const map = JSON.parse(localStorage.getItem(MODE_PREF) ?? '{}') as Record<string, EntryMode>;
    return map[voucherTypeId] ?? null;
  } catch {
    return null;
  }
}

function rememberMode(voucherTypeId: string, mode: EntryMode) {
  try {
    const map = JSON.parse(localStorage.getItem(MODE_PREF) ?? '{}') as Record<string, EntryMode>;
    map[voucherTypeId] = mode;
    localStorage.setItem(MODE_PREF, JSON.stringify(map));
  } catch {
    // storage unavailable: the default mode is used next time
  }
}

/**
 * Narrations accepted in this session (Ctrl+R / Alt+R look here first, so "the
 * previous voucher" is the one just entered, whatever its date).
 */
const sessionNarrations = { byType: new Map<string, string>(), byLedger: new Map<string, string>() };

function rememberNarration(data: Voucher) {
  if (!data.narration) return;
  sessionNarrations.byType.set(data.voucherTypeId, data.narration);
  const ids = new Set([
    ...(data.partyLedgerId ? [data.partyLedgerId] : []),
    ...data.ledgerEntries.map((e) => e.ledgerId),
  ]);
  for (const id of ids) sessionNarrations.byLedger.set(id, data.narration);
}

/** CSS class per voucher base (background tint, SPEC §1.2). */
function baseClass(base: VoucherBase): string {
  return `t-vch--${base.toLowerCase().replace(/\s+/g, '-')}`;
}

const REF_LABELS: Partial<Record<VoucherBase, string>> = {
  Purchase: 'Supplier Invoice No.',
  'Credit Note': 'Original Invoice No.',
  'Debit Note': 'Original Invoice No.',
};

const BILL_TYPE: Record<BillAllocation['type'], string> = {
  new: 'New Ref',
  agst: 'Agst Ref',
  advance: 'Advance',
  'on-account': 'On Account',
};

const TXN_TYPE: Record<string, string> = {
  cheque: 'Cheque/DD',
  'e-fund-transfer': 'e-Fund Transfer',
  cash: 'Cash',
  others: 'Others',
};

/* ===================================================================== editor */

export function VoucherEditor({ init }: { init: EditorInit }) {
  const app = useTally();
  const books = useBooks();
  const nav = useNav();
  const [draft, setDraft] = useState<VoucherDraft>(init.draft);
  const [dirty, setDirty] = useState(false);
  const draftRef = useRef(draft);
  useLayoutEffect(() => {
    draftRef.current = draft;
  });

  const update = useCallback((fn: (d: VoucherDraft) => VoucherDraft) => {
    setDraft(fn);
    setDirty(true);
  }, []);

  const alter = Boolean(init.existing);
  useTitle(alter ? 'Accounting Voucher Alteration' : 'Accounting Voucher Creation');

  const accept = async (): Promise<boolean | void> => {
    const d0 = draftRef.current;
    const vt = books.voucherTypes.get(d0.voucherTypeId);
    if (!vt) {
      app.notify('Voucher type not found', 'error');
      return false;
    }
    const automatic = vt.data.numbering === 'automatic';
    let number = d0.number.trim();
    if (init.insertBefore && automatic) number = init.insertBefore.data.number;
    else if (init.autoNumber) number = books.nextVoucherNumber(d0.voucherTypeId);
    const d: VoucherDraft = { ...d0, number };
    // Insert (automatic) renumbers the rest; an altered voucher keeping its number is not a new duplicate.
    const numberUnchanged = Boolean(init.existing && init.existing.data.number === number);
    const checkDuplicates =
      !numberUnchanged &&
      !(init.insertBefore && automatic) &&
      (vt.data.numbering === 'manual' ? vt.data.preventDuplicates === true : automatic);
    const error = validateDraft(books, d, {
      allowZeroValued: vt.data.allowZeroValued,
      manualNumber: vt.data.numbering === 'manual',
      preventDuplicates: checkDuplicates,
      voucherId: init.existing?.id,
    });
    if (error) {
      app.notify(error, 'error');
      return false;
    }
    const data = mergeVoucher(init.existing?.data, buildVoucher(books, d));
    const warnings = draftWarnings(books, data, init.existing ?? undefined);
    if (warnings.length) {
      const yes = await app.confirm(`${warnings.join('\n')}\n\nAccept anyway?`, {
        title: 'Warning',
        defaultYes: false,
      });
      if (!yes) return false;
    }
    const record: TallyRecord<'voucher'> = {
      id: init.existing?.id ?? newId(),
      companyId: books.companyId,
      kind: 'voucher',
      data,
      deleted: false,
      updatedAt: new Date().toISOString(),
    };
    const batch =
      init.insertBefore && automatic
        ? [...renumberForInsert(books, d.voucherTypeId, number), record]
        : [record];
    if (!canWrite(app, batch)) return false; // security: Access Denied (role / back-dated days)
    if (init.insertBefore && automatic)
      app.store.putMany([...renumberForInsert(books, d.voucherTypeId, number), record]);
    else app.store.put(record);
    if (!alter) rememberMode(d.voucherTypeId, d.mode);
    if (!alter) rememberVoucherType(books.companyId, d.voucherTypeId);
    rememberNarration(data);
    const label = `${vt.data.name}${number ? ` No. ${number}` : ''}`;
    if (vt.data.printAfterSave) printVoucher(app, books, record);
    if (alter) {
      app.notify(`${label} altered.`, 'success');
      nav.pop();
    } else if (init.popAfterSave) {
      app.notify(`${label} saved.`, 'success');
      nav.pop();
    } else {
      app.notify(`${label} saved.`, 'success');
      // Tally clears the screen for the next voucher of the same type, keeping the date.
      nav.replace('voucher.entry', { voucherTypeId: d.voucherTypeId, date: d.date });
    }
    return true;
  };

  return (
    <div className={`t-vch ${baseClass(draft.base)}`} data-testid="t-vch" data-mode={draft.mode}>
      <TForm onAccept={accept} dirty={dirty} className="t-vch-form" testId="t-vch-form">
        <VoucherBody draft={draft} draftRef={draftRef} update={update} init={init} dirty={dirty} />
      </TForm>
    </div>
  );
}

/* ======================================================================= body */

function useLedgerOptions(books: Books, role: LedgerRole | null, date: ISODate): ListOption[] {
  return useMemo(() => {
    if (!role) return [];
    return ledgersForRole(books, role).map((id) => ({
      id,
      label: books.ledgers.get(id)!.data.name,
      sub: formatDrCr(books.ledgerBalance(id, date)),
    }));
  }, [books, role, date]);
}

const END_OF_LIST = '♦ End of List';

function VoucherBody({
  draft,
  draftRef,
  update,
  init,
  dirty,
}: {
  draft: VoucherDraft;
  draftRef: { current: VoucherDraft };
  update: (fn: (d: VoucherDraft) => VoucherDraft) => void;
  init: EditorInit;
  dirty: boolean;
}) {
  const app = useTally();
  const books = useBooks();
  const nav = useNav();
  const form = useForm();
  const rootRef = useRef<HTMLDivElement>(null);
  const vt = books.voucherTypes.get(draft.voucherTypeId);
  const base = draft.base;
  const mode = draft.mode;
  const alter = Boolean(init.existing);
  const features = books.data.features;
  const config = books.data.config;
  const useDrCr = config.useDrCr;
  const sideLabel = (s: Side) => (useDrCr ? s : s === 'Dr' ? 'By' : 'To');
  // Voucher Type "Allow narration in voucher" (missing = Yes): No hides Narration.
  const allowNarration = vt?.data.allowNarration !== false;
  const perLineNarration =
    allowNarration && Boolean(config.narrationPerLine || vt?.data.commonNarration === false);

  /* ---------------------------------------------------------- derived data */
  const autoNumber = useMemo(
    () => books.nextVoucherNumber(draft.voucherTypeId),
    [books, draft.voucherTypeId],
  );
  const numberShown = init.autoNumber
    ? autoNumber
    : init.insertBefore && vt?.data.numbering === 'automatic'
      ? init.insertBefore.data.number
      : draft.number;
  const modes = useMemo(() => modesFor(base, features.inventory), [base, features.inventory]);

  const partyRole: LedgerRole | null =
    mode === 'single-entry' ? 'cash-bank' : isInvoiceMode(mode) ? 'party' : null;
  const partyOptions = useLedgerOptions(books, partyRole, draft.date);
  const itemLedgerOptions = useLedgerOptions(
    books,
    mode === 'item-invoice' ? itemLedgerRole(base) : null,
    draft.date,
  );
  const lineOptionsAll = useLedgerOptions(books, lineRole(base, mode), draft.date);
  const lineOptions = useMemo(() => {
    const skip = new Set(
      [draft.partyId, mode === 'item-invoice' ? draft.itemLedgerId : null].filter(Boolean),
    );
    return skip.size ? lineOptionsAll.filter((o) => !skip.has(o.id)) : lineOptionsAll;
  }, [lineOptionsAll, draft.partyId, draft.itemLedgerId, mode]);
  const lineOptionsEnd = useMemo(() => withNone(lineOptions, END_OF_LIST), [lineOptions]);

  const stockOptions = useMemo<ListOption[]>(() => {
    if (mode !== 'item-invoice') return [];
    return [...books.stockItems.values()]
      .sort((a, b) => a.data.name.localeCompare(b.data.name))
      .map((it) => {
        const bal = books.stockBalance(it.id, draft.date);
        return {
          id: it.id,
          label: it.data.name,
          sub: formatQty(bal.qty, books.unitSymbol(it.data.unitId), books.unitDecimals(it.data.unitId)),
        };
      });
  }, [books, mode, draft.date]);
  const stockOptionsEnd = useMemo(() => withNone(stockOptions, END_OF_LIST), [stockOptions]);
  const showGodown = mode === 'item-invoice' && features.multipleGodowns && books.godowns.size > 1;
  const godownOptions = useMemo<ListOption[]>(
    () =>
      [...books.godowns.values()]
        .sort((a, b) => a.data.name.localeCompare(b.data.name))
        .map((g) => ({ id: g.id, label: g.data.name })),
    [books],
  );
  // Godown list per item, with the stock in each godown as at the voucher date.
  const itemKey = draft.items.map((i) => i.stockItemId ?? '').join('|');
  const godownOptionsByItem = useMemo(() => {
    const out = new Map<string, ListOption[]>();
    if (!showGodown) return out;
    for (const id of new Set(itemKey.split('|').filter(Boolean))) {
      const unitId = books.stockItems.get(id)?.data.unitId;
      out.set(
        id,
        godownOptions.map((o) => ({
          ...o,
          sub: formatQty(
            books.stockBalance(id, draft.date, o.id).qty,
            books.unitSymbol(unitId),
            books.unitDecimals(unitId),
          ),
        })),
      );
    }
    return out;
  }, [books, draft.date, itemKey, showGodown, godownOptions]);
  const mainGodown = useMemo(() => {
    for (const g of books.godowns.values()) if (g.data.name === 'Main Location') return g.id;
    return books.godowns.keys().next().value ?? null;
  }, [books]);

  const sides = useMemo(() => (isDoubleMode(mode) ? resolveSides(draft) : []), [draft, mode]);
  const dTotals = useMemo(
    () => (isDoubleMode(mode) ? doubleTotals(draft) : { debit: 0, credit: 0 }),
    [draft, mode],
  );
  const calc = useMemo(
    () => (isInvoiceMode(mode) ? computeInvoice(books, draft) : null),
    [books, draft, mode],
  );
  const singleTotal = useMemo(
    () =>
      mode === 'single-entry'
        ? round2(draft.lines.reduce((s, l) => s + (l.ledgerId ? (l.amount ?? 0) : 0), 0))
        : 0,
    [draft.lines, mode],
  );

  /* ------------------------------------------------------------- focusing */
  const focusEl = (el: HTMLElement | null | undefined) => {
    if (!el) return false;
    el.focus();
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.select();
    return true;
  };
  const focusFirstIn = (selector: string) => {
    const host = rootRef.current?.querySelector<HTMLElement>(selector);
    if (!host) return false;
    return focusEl(host.matches('[data-tfield]') ? host : host.querySelector<HTMLElement>('[data-tfield]'));
  };
  /** Narration is the last field; without one (voucher type "Allow narration" = No) the voucher asks "Accept ?". */
  const focusNarration = () => {
    if (focusFirstIn('[data-vnarr]')) return true;
    form?.accept(true);
    return false;
  };
  /** Run a dialog and put the cursor back where it was. */
  const keepFocus = async <T,>(fn: () => Promise<T>): Promise<T> => {
    const prev = document.activeElement as HTMLElement | null;
    // Close the field's list while the box is open; the cursor comes back afterwards.
    prev?.blur();
    try {
      return await fn();
    } finally {
      if (prev?.isConnected && rootRef.current?.contains(prev)) focusEl(prev);
    }
  };

  /* -------------------------------------------------------------- updates */
  const setParty = (id: string | null) =>
    update((d) => {
      if (id === d.partyId) return d;
      const next: VoucherDraft = {
        ...d,
        partyId: id,
        partyBills: undefined,
        partyCost: undefined,
        partyBank: undefined,
      };
      if (d.mode === 'item-invoice' && !d.itemLedgerId)
        next.itemLedgerId = defaultItemLedger(books, d.base, vt?.data.defaultLedgerId);
      // Forex party: the invoice's rate of exchange defaults from Rates of Exchange (forex area).
      next.forexRate = isInvoiceMode(d.mode) ? partyForexRate(books, id, d.date, d.base) : undefined;
      return next;
    });

  const setLineLedger = (key: string, id: string | null) =>
    update((d) => {
      if (!id) return d;
      const resolved = isDoubleMode(d.mode) ? resolveSides(d) : [];
      const lines = d.lines.map((l, i) => {
        if (l.key !== key) return l;
        if (l.ledgerId === id) return l;
        const next: LineDraft = {
          ...l,
          ledgerId: id,
          billAllocations: undefined,
          costAllocations: undefined,
          bank: undefined,
          forex: undefined,
        };
        if (isDoubleMode(d.mode)) {
          const side = l.side ?? resolved[i]!;
          next.side = side;
          // (tds-tcs) a TDS ledger starts with the TDS worked out on the expense / advance lines.
          if (l.amount === null)
            next.amount =
              statLineDefault(books, d, resolved, key, id) ?? (balancingAmount(d, side, key) || null);
        } else if (isInvoiceMode(d.mode)) {
          const kind = autoKindOf(books, id);
          next.auto = kind !== null;
          if (kind) next.amount = null;
        }
        return next;
      });
      return { ...d, lines: withTrailingLine(lines) };
    });

  const setLineAmount = (key: string, v: number | null) =>
    update((d) => ({
      ...d,
      lines: d.lines.map((l) => {
        if (l.key !== key) return l;
        let amount = v;
        if (
          amount !== null &&
          isInvoiceMode(d.mode) &&
          l.ledgerId &&
          books.ledgers.get(l.ledgerId)?.data.ledgerKind === 'discount'
        ) {
          amount = -Math.abs(amount);
        }
        return { ...l, amount, auto: false };
      }),
    }));

  const setLineSide = (key: string, side: Side) =>
    update((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, side } : l)) }));

  const setLineNarration = (key: string, narration: string) =>
    update((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, narration } : l)) }));

  /** Forex typed in a line's amount ("$1,000 @ 83.25"); the AmountInput sends the rupees (forex area). */
  const fxProps = (l: LineDraft) =>
    lineForexProps(books, draft, l, (fx) =>
      update((d) => ({ ...d, lines: d.lines.map((x) => (x.key === l.key ? { ...x, forex: fx } : x)) })),
    );

  const patchItem = (key: string, fn: (it: ItemDraft) => ItemDraft) =>
    update((d) => ({
      ...d,
      items: withTrailingItem(
        d.items.map((it) => (it.key === key ? fn(it) : it)),
        mainGodown,
      ),
    }));

  /** Godown for a newly picked item: where its stock is (outward), else its usual godown. */
  const defaultGodownFor = (itemId: string): string | null => {
    const preferred = books.stockItems.get(itemId)?.data.openingGodownId ?? mainGodown;
    if (!showGodown || defaultInward(base)) return preferred;
    let best = preferred;
    let bestQty = preferred ? books.stockBalance(itemId, draft.date, preferred).qty : -Infinity;
    for (const g of books.godowns.keys()) {
      const q = books.stockBalance(itemId, draft.date, g).qty;
      if (q > bestQty) {
        best = g;
        bestQty = q;
      }
    }
    return best;
  };

  /** Sales: rate from the party's price level and quantity slab (adv-inventory price lists), else null. */
  const priceRate = (id: string, qty: number | null) =>
    base === 'Sales' ? partyPriceRate(books, draftRef.current.partyId, id, draftRef.current.date, qty) : null;

  const setItemStock = (key: string, id: string | null) => {
    if (!id) return;
    patchItem(key, (it) => {
      if (it.stockItemId === id) return it;
      const rate = priceRate(id, it.qty) ?? defaultRate(books, base, id) ?? it.rate;
      return {
        ...it,
        stockItemId: id,
        godownId: defaultGodownFor(id),
        rate,
        amount:
          it.qty !== null && rate !== null
            ? discountedAmount(it.qty, rate, it.extra?.discountPct)
            : it.amount,
      };
    });
  };
  // Amount = qty × rate less the line's discount % (imported Tally invoices carry one).
  const setItemQty = (key: string, qty: number | null) =>
    patchItem(key, (it) => {
      const rate = (it.stockItemId ? priceRate(it.stockItemId, qty) : null) ?? it.rate;
      return {
        ...it,
        qty,
        rate,
        amount:
          qty !== null && rate !== null ? discountedAmount(qty, rate, it.extra?.discountPct) : it.amount,
      };
    });
  const setItemRate = (key: string, rate: number | null) =>
    patchItem(key, (it) => ({
      ...it,
      rate,
      amount:
        it.qty !== null && rate !== null ? discountedAmount(it.qty, rate, it.extra?.discountPct) : it.amount,
    }));
  const setItemAmount = (key: string, amount: number | null) =>
    patchItem(key, (it) => ({
      ...it,
      amount,
      rate:
        it.qty && amount !== null
          ? (rateForAmount(amount, it.qty, it.extra?.discountPct) ?? it.rate)
          : it.rate,
    }));

  /* ---------------------------------------------------- grid transitions */
  const endOfList = async (section: 'lines' | 'items' | 'inv') => {
    const d = draftRef.current;
    if (section === 'items') {
      // Export to an overseas party in its currency (LUT, zero-rated): no GST rows (forex area).
      const auto = isExportParty(books, d.partyId) ? [] : autoTaxLines(books, d);
      if (auto.length)
        flushSync(() =>
          update((x) => ({ ...x, lines: withTrailingLine([...auto, ...x.lines.filter((l) => l.ledgerId)]) })),
        );
      focusFirstIn('[data-section="inv"]');
      return;
    }
    if (d.mode === 'single-entry' && d.partyId && isBankLedger(books, d.partyId)) {
      const amount = entryAmountFor(books, d, 'party');
      const r = await openBankAllocation(app, {
        books,
        ledgerId: d.partyId,
        amount,
        existing: d.partyBank,
        voucherDate: d.date,
      });
      if (r) update((x) => ({ ...x, partyBank: r }));
    }
    if (isInvoiceMode(d.mode) && d.partyId) {
      const party = books.ledgers.get(d.partyId)?.data;
      if (party?.billWise && features.billWise) {
        const amount = entryAmountFor(books, d, 'party');
        const r = await openBillAllocation(app, {
          books,
          ledgerId: d.partyId,
          amount,
          existing: d.partyBills,
          voucherDate: d.date,
          voucherNumber: numberShown,
          voucherId: init.existing?.id,
          // Credit / Debit Notes settle the party's pending bills: TallyPrime starts them at
          // Agst Ref when the party has bills of the other side, else New Ref.
          invoice: d.base !== 'Credit Note' && d.base !== 'Debit Note',
        });
        if (r) update((x) => ({ ...x, partyBills: r }));
      }
    }
    focusNarration();
  };

  /** After an amount: bill-wise, cost centre and bank sub-screens, then the next field. */
  const afterAmount = async (key: string, el: HTMLElement) => {
    const d = draftRef.current;
    const line = d.lines.find((l) => l.key === key);
    if (line?.ledgerId) {
      const ledger = books.ledgers.get(line.ledgerId)?.data;
      const amount = entryAmountFor(books, d, key);
      // Bill-wise forex ledger: bills in its currency + realised Forex Gain/Loss line (forex area).
      const fxApply =
        ledger && amount
          ? await settleForexLine(app, books, d, key, amount, {
              voucherNumber: numberShown,
              voucherId: init.existing?.id,
            })
          : undefined;
      if (fxApply) flushSync(() => update((x) => ({ ...x, lines: withTrailingLine(fxApply(x.lines)) })));
      if (ledger && amount) {
        if (fxApply === undefined && ledger.billWise && features.billWise) {
          const r = await openBillAllocation(app, {
            books,
            ledgerId: line.ledgerId,
            amount,
            existing: line.billAllocations,
            voucherDate: d.date,
            voucherNumber: numberShown,
            voucherId: init.existing?.id,
          });
          if (r)
            update((x) => ({
              ...x,
              lines: x.lines.map((l) => (l.key === key ? { ...l, billAllocations: r } : l)),
            }));
        }
        if (ledger.costCentresApplicable && features.costCentres) {
          const r = await openCostAllocation(app, {
            books,
            ledgerId: line.ledgerId,
            amount,
            existing: line.costAllocations,
          });
          if (r)
            update((x) => ({
              ...x,
              lines: x.lines.map((l) => (l.key === key ? { ...l, costAllocations: r } : l)),
            }));
        }
        if (!isInvoiceMode(d.mode) && isBankLedger(books, line.ledgerId)) {
          const r = await openBankAllocation(app, {
            books,
            ledgerId: line.ledgerId,
            amount,
            existing: line.bank,
            voucherDate: d.date,
          });
          if (r)
            update((x) => ({ ...x, lines: x.lines.map((l) => (l.key === key ? { ...l, bank: r } : l)) }));
        }
      }
      // (tds-tcs) TDS / TCS line: the TDS Details / TCS Details sub-screen.
      if (isStatLedger(books, line.ledgerId)) await openStatDetails(app, books, draftRef.current, key);
    }
    if (isDoubleMode(d.mode) && !perLineNarration) {
      const t = doubleTotals(draftRef.current);
      if (t.debit === t.credit && t.debit > 0) {
        focusNarration();
        return;
      }
    }
    if (el.isConnected) form?.next(el);
  };

  const removeLine = () => {
    const root = rootRef.current;
    const el = document.activeElement as HTMLElement | null;
    const row = el?.closest<HTMLElement>('[data-vrow]');
    if (!root || !row || !root.contains(row)) {
      app.notify('Move the cursor to a line to remove it (Ctrl+D).');
      return;
    }
    const key = row.dataset.vrow!;
    const section = row.dataset.section!;
    const sel = `[data-vrow][data-section="${section}"]`;
    const idx = [...root.querySelectorAll<HTMLElement>(sel)].indexOf(row);
    flushSync(() =>
      update((d) =>
        section === 'items'
          ? {
              ...d,
              items: withTrailingItem(
                d.items.filter((i) => i.key !== key),
                mainGodown,
              ),
            }
          : { ...d, lines: withTrailingLine(d.lines.filter((l) => l.key !== key)) },
      ),
    );
    const after = [...root.querySelectorAll<HTMLElement>(sel)];
    focusEl(after[Math.min(idx, after.length - 1)]?.querySelector<HTMLElement>('[data-tfield]'));
  };

  /* ------------------------------------------------------------ commands */
  const confirmLeave = async (question: string) =>
    !dirty || (await app.confirm(question, { defaultYes: false }));

  const switchType = async (target: VoucherBase | 'other') => {
    if (alter) {
      app.notify('The voucher type cannot be changed while altering a voucher.');
      return;
    }
    if (target === 'other') {
      if (await confirmLeave('Quit this voucher?'))
        nav.replace('voucher.other', {
          date: draftRef.current.date,
          current: draftRef.current.voucherTypeId,
        });
      return;
    }
    const types = [...books.voucherTypes.values()]
      .filter((t) => t.data.base === target && t.data.isActive)
      .sort((a, b) =>
        a.data.name === target ? -1 : b.data.name === target ? 1 : a.data.name.localeCompare(b.data.name),
      );
    if (types.length === 0) {
      app.notify(`No active ${target} voucher type. Activate it in Voucher Type alteration.`, 'error');
      return;
    }
    let id: string | undefined = types[0]!.id;
    if (types.length > 1) {
      id = await keepFocus(() =>
        pickFromList(
          app,
          'List of Voucher Types',
          types.map((t) => ({ id: t.id, label: t.data.name })),
          types.find((t) => t.id === draftRef.current.voucherTypeId)?.id ?? types[0]!.id,
        ),
      );
      if (!id) return;
    }
    if (id === draftRef.current.voucherTypeId) return;
    if (!(await confirmLeave('Quit this voucher?'))) return;
    // Inventory types route to their own screen through voucher.entry as well.
    nav.replace('voucher.entry', { voucherTypeId: id, date: draftRef.current.date });
  };

  const changeMode = async () => {
    if (modes.length < 2) {
      app.notify(`${vt?.data.name ?? 'This voucher'} has only one mode of entry.`);
      return;
    }
    const picked = await keepFocus(() =>
      pickFromList(
        app,
        'Change Mode',
        modes.map((m) => ({ id: m, label: MODE_LABELS[m] })),
        draftRef.current.mode,
      ),
    );
    if (!picked || picked === draftRef.current.mode) return;
    const d = draftRef.current;
    const hasItems = d.items.some((i) => i.stockItemId) || Boolean(d.keptInventory?.length);
    if (hasItems && picked !== 'item-invoice') {
      const yes = await app.confirm(
        picked === 'accounting-invoice'
          ? 'Item details will be replaced by the item total. Change mode?'
          : 'Item details will be removed. Change mode?',
        { defaultYes: false },
      );
      if (!yes) return;
    }
    flushSync(() =>
      update((x) => {
        const next = convertDraft(books, x, picked as EntryMode);
        return {
          ...next,
          items: withTrailingItem(next.items, mainGodown),
          lines: withTrailingLine(next.lines),
        };
      }),
    );
    rememberMode(d.voucherTypeId, picked as EntryMode);
    form?.focusFirst();
  };

  const changeVoucherDate = async () => {
    const date = await keepFocus(() => changeDate(app, draftRef.current.date, 'Change Voucher Date'));
    if (!date) return;
    if (date < books.booksFrom) {
      app.notify(`Date cannot be before the books beginning date (${formatDate(books.booksFrom)}).`, 'error');
      return;
    }
    update((d) => ({ ...d, date }));
  };

  const moreDetails = async () => {
    const d = draftRef.current;
    if (!isInvoiceMode(d.mode)) {
      app.notify('More Details are available for invoices.');
      return;
    }
    const r = await keepFocus(() => openPartyDetails(app, { books, voucher: buildVoucher(books, d) }));
    if (r) update((x) => ({ ...x, details: { ...x.details, party: r.party, dispatch: r.dispatch } }));
  };

  const taxAnalysis = async () => {
    const d = draftRef.current;
    if (!features.gst || !isInvoiceMode(d.mode)) {
      app.notify('Tax analysis is available for GST invoices.');
      return;
    }
    const { ledgerEntries, inventoryEntries } = buildEntries(books, d);
    await keepFocus(() =>
      showTaxAnalysis(app, {
        books,
        inventory: inventoryEntries,
        ledgerEntries,
        placeOfSupply: placeOfSupply(books, d),
      }),
    );
  };

  const retrieveNarration = (byParty: boolean) => {
    const d = draftRef.current;
    if (!allowNarration) {
      app.notify(`Narration is not allowed in ${vt?.data.name ?? 'this voucher type'}.`);
      return;
    }
    let text = '';
    if (byParty) {
      const partyId = isInvoiceMode(d.mode) ? d.partyId : d.lines.find((l) => l.ledgerId)?.ledgerId;
      if (!partyId) {
        app.notify('Select the party first (Alt+R retrieves its last narration).');
        return;
      }
      text = sessionNarrations.byLedger.get(partyId) ?? lastPartyNarration(books, partyId, init.existing?.id);
    } else
      text =
        sessionNarrations.byType.get(d.voucherTypeId) ??
        lastNarration(books, d.voucherTypeId, init.existing?.id);
    if (!text) {
      app.notify('No previous narration found.');
      return;
    }
    flushSync(() => update((x) => ({ ...x, narration: text })));
    focusNarration();
  };

  const print = () => {
    const d = draftRef.current;
    const data = mergeVoucher(init.existing?.data, buildVoucher(books, { ...d, number: numberShown }));
    const record: TallyRecord<'voucher'> = init.existing
      ? { ...init.existing, data }
      : {
          id: 'unsaved',
          companyId: books.companyId,
          kind: 'voucher',
          data,
          deleted: false,
          updatedAt: new Date().toISOString(),
        };
    printVoucher(app, books, record);
  };

  // export-tools: Ctrl+E / Ctrl+M / Ctrl+Alt+W on this voucher export / share its PDF.
  useVoucherExport(() => {
    const data = mergeVoucher(
      init.existing?.data,
      buildVoucher(books, { ...draftRef.current, number: numberShown }),
    );
    const voucher: TallyRecord<'voucher'> = init.existing
      ? { ...init.existing, data }
      : {
          id: 'unsaved',
          companyId: books.companyId,
          kind: 'voucher',
          data,
          deleted: false,
          updatedAt: new Date().toISOString(),
        };
    return { books, voucher };
  });

  const alterMaster = () => {
    const el = document.activeElement as HTMLElement | null;
    const host = el?.closest<HTMLElement>('[data-vmaster]');
    const [kind, id] = (host?.dataset.vmaster ?? '').split(':');
    if (!kind || !id) return false;
    nav.push(`${kind}.alter`, { id });
    return true;
  };

  const deleteVoucher = async () => {
    if (!init.existing) return;
    if (!canRemove(app, init.existing)) return; // security: Access Denied
    if (!(await app.confirm('Delete?', { defaultYes: false }))) return;
    app.store.remove(init.existing.id);
    app.notify(`${vt?.data.name ?? 'Voucher'} No. ${init.existing.data.number} deleted.`, 'success');
    nav.pop();
  };

  const cancelVoucher = async () => {
    if (!init.existing) return;
    if (init.existing.data.isCancelled) {
      app.notify('This voucher is already cancelled.');
      return;
    }
    if (!canRemove(app, init.existing, true)) return; // security: Access Denied
    if (!(await app.confirm('Cancel this voucher?', { defaultYes: false }))) return;
    app.store.put({
      ...init.existing,
      data: { ...init.existing.data, isCancelled: true, alteredAt: new Date().toISOString() },
    });
    app.notify(`${vt?.data.name ?? 'Voucher'} No. ${init.existing.data.number} cancelled.`, 'success');
    nav.pop();
  };

  const neighbour = async (delta: 1 | -1) => {
    if (!init.existing) return;
    const list = books.vouchers.filter((v) => ACCOUNTING_SCREEN_BASES.has(books.baseOf(v)));
    const idx = list.findIndex((v) => v.id === init.existing!.id);
    const next = list[idx + delta];
    if (!next) {
      app.notify(delta > 0 ? 'This is the last voucher.' : 'This is the first voucher.');
      return;
    }
    if (await confirmLeave('Quit this voucher?')) nav.replace('voucher.entry', { voucherId: next.id });
  };

  /* --------------------------------------------------------------- keys */
  // Enter on an amount: sub-screens, then move on (field priority beats the form's Enter).
  useKeys(
    (k) => {
      if (k.combo !== 'Enter') return false;
      const el = document.activeElement as HTMLElement | null;
      const cell = el?.closest<HTMLElement>('[data-vamt]');
      if (!el || !cell || !rootRef.current?.contains(cell)) return false;
      void afterAmount(cell.dataset.vamt!, el);
      return true;
    },
    { priority: PRIORITY.field },
  );

  useKeys((k) => {
    const target = SWITCH_KEYS[k.combo];
    if (target) {
      void switchType(target);
      return true;
    }
    switch (k.combo) {
      case 'F2':
        void changeVoucherDate();
        return true;
      case 'Ctrl+H':
        void changeMode();
        return true;
      case 'Ctrl+I':
        void moreDetails();
        return true;
      // Ctrl+F Autofill → Stat Payment (Payment) / Alt+J Stat Adjustment (Journal). (gst-filing)
      case 'Ctrl+F':
      case 'Alt+J':
        void keepFocus(() =>
          openStat(
            app,
            books,
            k.combo === 'Ctrl+F' ? 'payment' : 'adjustment',
            draftRef.current,
            init.existing?.id,
          ),
        ).then((r) => r && flushSync(() => update((x) => applyStat(books, x, r))));
        return true;
      case 'Ctrl+L':
        update((d) => ({ ...d, isOptional: !d.isOptional }));
        return true;
      case 'Ctrl+T':
        update((d) => ({ ...d, isPostDated: !d.isPostDated }));
        return true;
      case 'Ctrl+D':
        removeLine();
        return true;
      case 'Ctrl+R':
        retrieveNarration(false);
        return true;
      case 'Alt+R':
        retrieveNarration(true);
        return true;
      case 'Ctrl+P':
        print();
        return true;
      case 'Ctrl+Enter':
        return alterMaster();
      case 'Alt+S': {
        // Stock Query (adv-inventory) for the item of the current line, else its item picker.
        const row = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(
          '[data-vrow][data-section="items"]',
        );
        const itemId = row
          ? draftRef.current.items.find((x) => x.key === row.dataset.vrow)?.stockItemId
          : null;
        nav.push(
          'report.stock-query',
          itemId ? { itemId, date: draftRef.current.date } : { date: draftRef.current.date },
        );
        return true;
      }
      case 'Ctrl+Q':
        keyDispatcher.press('Esc');
        return true;
      case 'Alt+A':
        if (alter) {
          void confirmLeave('Quit this voucher?').then(
            (ok) =>
              ok &&
              nav.replace('voucher.entry', {
                voucherTypeId: draftRef.current.voucherTypeId,
                date: init.existing!.data.date,
              }),
          );
        } else void taxAnalysis();
        return true;
      case 'Alt+D':
        if (alter) void deleteVoucher();
        return alter;
      case 'Alt+X':
        if (alter) void cancelVoucher();
        return alter;
      case 'Alt+2':
        if (alter)
          void confirmLeave('Quit this voucher?').then(
            (ok) => ok && nav.replace('voucher.entry', { duplicateOf: init.existing!.id }),
          );
        return alter;
      case 'Alt+I':
        if (alter)
          void confirmLeave('Quit this voucher?').then(
            (ok) =>
              ok &&
              nav.replace('voucher.entry', {
                insertBefore: init.existing!.id,
                voucherTypeId: init.existing!.data.voucherTypeId,
              }),
          );
        return alter;
      case 'PageUp':
      case 'PageDown':
        if (!alter) return false;
        void neighbour(k.combo === 'PageDown' ? 1 : -1);
        return true;
    }
    return false;
  });

  // Alteration: PgUp / PgDn step to the previous / next voucher even while a field's list is open
  // (the list would otherwise take them to page through its entries).
  useKeys(
    (k) => {
      if (k.combo !== 'PageUp' && k.combo !== 'PageDown') return false;
      void neighbour(k.combo === 'PageDown' ? 1 : -1);
      return true;
    },
    { active: alter, priority: PRIORITY.popup + 1 },
  );

  /* ------------------------------------------------------------ buttons */
  // Alt+Q: Edit Log of the voucher being altered (edit-log area).
  const editLogButtons = useEditLogButton(init.existing?.id, { bar: 'bottom' });
  const sw = (key: string, label: string, b: VoucherBase): ButtonDef => ({
    key,
    label,
    disabled: alter || base === b,
  });
  const buttons: ButtonDef[] = [
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    sw('F4', 'Contra', 'Contra'),
    sw('F5', 'Payment', 'Payment'),
    sw('F6', 'Receipt', 'Receipt'),
    sw('F7', 'Journal', 'Journal'),
    sw('F8', 'Sales', 'Sales'),
    sw('F9', 'Purchase', 'Purchase'),
    { key: 'F10', label: 'Other Vouchers', disabled: alter },
    { key: '-', label: '' },
    { key: 'Ctrl+F', label: 'Autofill', disabled: base !== 'Payment' },
    { key: 'Ctrl+H', label: 'Change Mode', disabled: modes.length < 2 },
    { key: 'Ctrl+I', label: 'More Details', disabled: !isInvoiceMode(mode) },
    { key: '-', label: '' },
    { key: 'Ctrl+L', label: draft.isOptional ? 'Regular' : 'Optional' },
    { key: 'Ctrl+T', label: draft.isPostDated ? 'Regular' : 'Post-Dated' },
    { key: '-', label: '' },
    { key: 'Alt+J', label: 'Stat Adjustment', disabled: base !== 'Journal' },
    ...(alter
      ? [
          { key: 'Alt+D', label: 'Delete' },
          { key: 'Alt+X', label: 'Cancel Vch' },
          { key: 'Alt+2', label: 'Duplicate Vch' },
          { key: 'Alt+A', label: 'Add Vch' },
          { key: 'Alt+I', label: 'Insert Vch' },
        ]
      : [{ key: 'Alt+A', label: 'Tax Analysis', disabled: !features.gst || !isInvoiceMode(mode) }]),
    ...editLogButtons,
    { key: 'Ctrl+D', label: 'Remove Line' },
    { key: 'Ctrl+R', label: 'Last Narration' },
    { key: 'Ctrl+P', label: 'Print' },
    { key: 'Alt+S', label: 'Stock Query', disabled: mode !== 'item-invoice' },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Accept' },
    { key: 'Esc', label: 'Quit' },
    { key: 'F12', label: 'Configure' },
  ];
  useButtons(buttons);

  /* -------------------------------------------------------------- render */
  const ledgerName = (id: string | null | undefined) => (id ? (books.ledgers.get(id)?.data.name ?? '') : '');
  const curBal = (id: string | null) => (id ? books.ledgerBalance(id, draft.date) : 0);
  const balClass = (id: string | null) => {
    const bal = curBal(id);
    return bal < 0 && isCashOrBank(books, id) ? ' is-negative' : '';
  };
  const createFor = (role: LedgerRole) => (typed: string) => createLedger(app, books, typed, role, base);

  const colsClass =
    mode === 'single-entry'
      ? 't-vg-single'
      : isDoubleMode(mode)
        ? 't-vg-double'
        : mode === 'item-invoice'
          ? showGodown
            ? 't-vg-item t-vg-godown'
            : 't-vg-item'
          : 't-vg-inv';

  const realLines = draft.lines.filter((l) => l.ledgerId).length;
  const realItems = draft.items.filter((i) => i.stockItemId).length;
  const itemUnits = new Set(
    draft.items
      .filter((i) => i.stockItemId)
      .map((i) => books.stockItems.get(i.stockItemId!)?.data.unitId ?? ''),
  );
  const qtyUnit = itemUnits.size === 1 ? [...itemUnits][0]! : null;

  const header = (
    <div className="t-vch-head">
      <span className="t-vch-type" data-testid="t-vch-type">
        {vt?.data.name ?? base}
      </span>
      {vt?.data.numbering !== 'none' ? (
        <span className="t-vch-no">
          <span className="t-vch-no-label">No.</span>
          {vt?.data.numbering === 'manual' && !init.insertBefore ? (
            <span className="t-vch-no-input">
              <TextInput
                bare
                label="Voucher No."
                value={draft.number}
                onChange={(v) => update((d) => ({ ...d, number: v }))}
                testId="t-vch-number-input"
              />
            </span>
          ) : (
            <b className="t-vch-no-value" data-testid="t-vch-number">
              {numberShown}
            </b>
          )}
        </span>
      ) : null}
      <span className="t-vch-flags">
        {draft.isOptional ? <span className="t-vch-flag">Optional</span> : null}
        {draft.isPostDated ? <span className="t-vch-flag">Post-Dated</span> : null}
        {draft.isCancelled ? <span className="t-vch-flag is-cancelled">Cancelled</span> : null}
      </span>
      {REF_LABELS[base] && isInvoiceMode(mode) ? (
        <span className="t-vch-ref">
          <span className="t-vch-ref-lbl">{REF_LABELS[base]}</span>
          <span className="t-vch-colon">:</span>
          <span className="t-vch-ref-no">
            <TextInput
              bare
              label={REF_LABELS[base]}
              value={draft.reference}
              onChange={(v) => update((d) => ({ ...d, reference: v }))}
              testId="t-vch-reference"
            />
          </span>
          <span className="t-vch-ref-lbl">Date</span>
          <span className="t-vch-colon">:</span>
          <span className="t-vch-ref-date">
            <DateInput
              bare
              label="Reference date"
              value={draft.referenceDate}
              reference={draft.date}
              required={false}
              onChange={(v) => update((d) => ({ ...d, referenceDate: v }))}
              testId="t-vch-reference-date"
            />
          </span>
        </span>
      ) : null}
      <button
        type="button"
        className="t-vch-date"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => void changeVoucherDate()}
        title="Change date (F2)"
        data-testid="t-vch-date"
      >
        <b>{formatDate(draft.date)}</b>
        <span>{weekday(draft.date)}</span>
      </button>
    </div>
  );

  const balanceLine = (id: string | null, label = 'Current balance') => (
    <div className="t-vch-field t-vch-curbal">
      <span className="t-vch-lbl">{label}</span>
      <span className="t-vch-colon">:</span>
      <span className={`t-vch-val${balClass(id)}`}>{id ? formatDrCr(curBal(id)) : ''}</span>
    </div>
  );

  const top =
    mode === 'single-entry' ? (
      <div className="t-vch-top">
        <div className="t-vch-field">
          <span className="t-vch-lbl">Account</span>
          <span className="t-vch-colon">:</span>
          <span className="t-vch-val" data-vmaster={draft.partyId ? `ledger:${draft.partyId}` : undefined}>
            <SelectInput
              bare
              label="Account"
              title="List of Ledger Accounts"
              options={partyOptions}
              value={draft.partyId}
              onChange={setParty}
              required="Account cannot be empty"
              onCreate={createFor('cash-bank')}
              testId="t-vch-account"
            />
          </span>
        </div>
        {balanceLine(draft.partyId)}
      </div>
    ) : isInvoiceMode(mode) ? (
      <div className="t-vch-top">
        <div className="t-vch-field">
          <span className="t-vch-lbl">Party A/c name</span>
          <span className="t-vch-colon">:</span>
          <span className="t-vch-val" data-vmaster={draft.partyId ? `ledger:${draft.partyId}` : undefined}>
            <SelectInput
              bare
              label="Party A/c name"
              title="List of Ledger Accounts"
              options={partyOptions}
              value={draft.partyId}
              onChange={setParty}
              required="Party A/c name cannot be empty"
              onCreate={createFor('party')}
              testId="t-vch-party"
            />
          </span>
        </div>
        {balanceLine(draft.partyId)}
        <ForexRateField
          books={books}
          draft={draft}
          total={calc?.total ?? 0}
          onChange={(r) => update((d) => ({ ...d, forexRate: r }))}
        />
        {mode === 'item-invoice' ? (
          <>
            <div className="t-vch-field">
              <span className="t-vch-lbl">
                {itemLedgerRole(base) === 'purchase-ledger' ? 'Purchase ledger' : 'Sales ledger'}
              </span>
              <span className="t-vch-colon">:</span>
              <span
                className="t-vch-val"
                data-vmaster={draft.itemLedgerId ? `ledger:${draft.itemLedgerId}` : undefined}
              >
                <SelectInput
                  bare
                  label={itemLedgerRole(base) === 'purchase-ledger' ? 'Purchase ledger' : 'Sales ledger'}
                  title="List of Ledger Accounts"
                  options={itemLedgerOptions}
                  value={draft.itemLedgerId}
                  onChange={(id) => id && update((d) => ({ ...d, itemLedgerId: id }))}
                  required={realItems > 0 || realLines === 0}
                  onCreate={createFor(itemLedgerRole(base))}
                  testId="t-vch-item-ledger"
                />
              </span>
            </div>
            {balanceLine(draft.itemLedgerId)}
          </>
        ) : null}
      </div>
    ) : null;

  const captions =
    mode === 'single-entry' ? (
      <>
        <span className="t-vch-cap">Particulars</span>
        <span className="t-vch-cap is-num">Amount</span>
      </>
    ) : isDoubleMode(mode) ? (
      <>
        <span />
        <span className="t-vch-cap">Particulars</span>
        <span className="t-vch-cap is-num">Debit</span>
        <span className="t-vch-cap is-num">Credit</span>
      </>
    ) : mode === 'item-invoice' ? (
      <>
        <span className="t-vch-cap">Name of Item</span>
        {showGodown ? <span className="t-vch-cap">Godown</span> : null}
        <span className="t-vch-cap is-num">Quantity</span>
        <span className="t-vch-cap is-num">Rate</span>
        <span className="t-vch-cap is-per">per</span>
        <span className="t-vch-cap is-num">Amount</span>
      </>
    ) : (
      <>
        <span className="t-vch-cap">Particulars</span>
        <span className="t-vch-cap is-num">Rate</span>
        <span className="t-vch-cap is-per">per</span>
        <span className="t-vch-cap is-num">Amount</span>
      </>
    );

  /** Read-only detail lines under a ledger line (Cur Bal, bills, cost centres, bank). */
  const details = (
    l: Pick<LineDraft, 'ledgerId' | 'billAllocations' | 'costAllocations' | 'bank'> &
      Pick<Partial<LineDraft>, 'forex'>,
  ) => {
    if (!l.ledgerId) return null;
    return (
      <>
        <div className="t-vch-sub t-vch-span">
          <span className="t-vch-sub-lbl">Cur Bal:</span>
          <span className={`t-vch-sub-val${balClass(l.ledgerId)}`}>
            {formatDrCr(curBal(l.ledgerId)) || '0.00'}
          </span>
        </div>
        {forexDetailLine(books, l, 't-vch-forex-line')}
        {l.billAllocations?.map((b, i) => (
          <div key={`b${i}`} className="t-vch-alloc t-vch-span">
            <span className="t-vch-alloc-type">{BILL_TYPE[b.type]}</span>
            <b className="t-vch-alloc-name">{b.type === 'on-account' ? '' : b.name}</b>
            <span className="t-vch-alloc-amt">{formatDrCr(b.amount)}</span>
          </div>
        ))}
        {l.costAllocations?.map((c, i) => (
          <div key={`c${i}`} className="t-vch-alloc t-vch-span">
            <b className="t-vch-alloc-name">{books.costCentres.get(c.costCentreId)?.data.name ?? ''}</b>
            <span className="t-vch-alloc-amt">{formatDrCr(c.amount)}</span>
          </div>
        ))}
        {l.bank && (l.bank.transactionType || l.bank.instrumentNo) ? (
          <div className="t-vch-alloc t-vch-span">
            <span className="t-vch-alloc-type">{TXN_TYPE[l.bank.transactionType ?? ''] ?? ''}</span>
            <b className="t-vch-alloc-name">{l.bank.instrumentNo ?? ''}</b>
            <span className="t-vch-alloc-amt">
              {l.bank.instrumentDate ? formatDate(l.bank.instrumentDate) : ''}
            </span>
          </div>
        ) : null}
      </>
    );
  };

  const lineNarration = (l: LineDraft) =>
    perLineNarration && l.ledgerId ? (
      <div className="t-vch-linenarr t-vch-span">
        <span className="t-vch-sub-lbl">Narration</span>
        <span className="t-vch-colon">:</span>
        <TextInput
          bare
          label="Line narration"
          value={l.narration ?? ''}
          onChange={(v) => setLineNarration(l.key, v)}
        />
      </div>
    ) : null;

  /** Ledger select of a line; the empty last line offers "End of List". */
  const ledgerSelect = (l: LineDraft, i: number, section: 'lines' | 'inv', isLast: boolean) => {
    const firstEmpty = isLast && realLines === 0 && section === 'lines';
    return (
      <span className="t-vch-cell t-vch-name" data-vmaster={l.ledgerId ? `ledger:${l.ledgerId}` : undefined}>
        <SelectInput
          bare
          label="Particulars"
          title="List of Ledger Accounts"
          options={isLast && !firstEmpty ? lineOptionsEnd : lineOptions}
          value={l.ledgerId}
          displayValue={l.ledgerId ? ledgerName(l.ledgerId) : ''}
          emptyLabel={isLast && !firstEmpty ? END_OF_LIST : undefined}
          onChange={(id) => setLineLedger(l.key, id)}
          afterPick={(id) => {
            if (id !== null || !isLast) return;
            queueMicrotask(() => void endOfList(section));
            return false;
          }}
          required={firstEmpty ? 'Particulars cannot be empty' : undefined}
          onCreate={createFor(lineRole(base, mode))}
          skip={l.forexGain || undefined}
          testId={`t-vch-ledger-${section}-${i}`}
        />
      </span>
    );
  };

  const lineRows = (section: 'lines' | 'inv') =>
    draft.lines.map((l, i) => {
      const isLast = i === draft.lines.length - 1;
      const testAmt = `t-vch-amount-${section}-${i}`;
      if (mode === 'single-entry') {
        return (
          <div key={l.key} className="t-vch-row" data-vrow={l.key} data-section={section}>
            {ledgerSelect(l, i, section, isLast)}
            <span className="t-vch-cell is-num" data-vamt={l.key} data-section={section}>
              {l.ledgerId ? (
                <AmountInput
                  bare
                  label="Amount"
                  value={l.amount}
                  onChange={(v) => setLineAmount(l.key, v)}
                  {...fxProps(l)}
                  allowNegative={l.forexGain}
                  skip={l.forexGain}
                  testId={testAmt}
                />
              ) : null}
            </span>
            {details(l)}
            {lineNarration(l)}
          </div>
        );
      }
      if (isDoubleMode(mode)) {
        const side = sides[i] ?? 'Dr';
        const amount = l.ledgerId ? (
          <AmountInput
            bare
            label={side === 'Dr' ? 'Debit' : 'Credit'}
            value={l.amount}
            onChange={(v) => setLineAmount(l.key, v)}
            {...fxProps(l)}
            skip={l.forexGain}
            testId={testAmt}
          />
        ) : null;
        return (
          <div key={l.key} className="t-vch-row" data-vrow={l.key} data-section={section}>
            <span className="t-vch-cell t-vch-side-cell">
              <SideInput
                value={side}
                label={sideLabel}
                onChange={(s) => setLineSide(l.key, s)}
                testId={`t-vch-side-${i}`}
              />
            </span>
            {ledgerSelect(l, i, section, isLast)}
            <span
              className="t-vch-cell is-num"
              data-vamt={side === 'Dr' ? l.key : undefined}
              data-section={section}
            >
              {side === 'Dr' ? amount : null}
            </span>
            <span
              className="t-vch-cell is-num"
              data-vamt={side === 'Cr' ? l.key : undefined}
              data-section={section}
            >
              {side === 'Cr' ? amount : null}
            </span>
            {details(l)}
            {lineNarration(l)}
          </div>
        );
      }
      // Invoice rows: additional ledgers (item invoice) / accounting invoice lines.
      const value = l.auto ? (calc?.lineAmounts[i] ?? 0) : l.amount;
      const rate = calc?.lineRates[i];
      return (
        <div key={l.key} className="t-vch-row t-vch-invrow" data-vrow={l.key} data-section={section}>
          {ledgerSelect(l, i, section, isLast)}
          <span className="t-vch-cell is-num t-vch-rate">
            {l.ledgerId && rate !== undefined ? `${roundTo(rate, 2)} %` : ''}
          </span>
          <span className="t-vch-cell t-vch-per" />
          <span className="t-vch-cell is-num" data-vamt={l.key} data-section={section}>
            {l.ledgerId ? (
              <AmountInput
                bare
                label="Amount"
                value={value}
                allowNegative
                onChange={(v) => setLineAmount(l.key, v)}
                {...fxProps(l)}
                testId={testAmt}
              />
            ) : null}
          </span>
          {mode === 'accounting-invoice' ? details(l) : null}
          {lineNarration(l)}
        </div>
      );
    });

  // Forex party's invoice: "$10" in Rate / Amount is converted at the voucher's rate (forex area).
  const itemFx = itemForexParse(books, draft);
  const itemRows = draft.items.map((it, i) => {
    const isLast = i === draft.items.length - 1;
    const firstEmpty = isLast && realItems === 0;
    const item = it.stockItemId ? books.stockItems.get(it.stockItemId)?.data : undefined;
    const unit = item ? books.unitSymbol(item.unitId) : '';
    const decimals = item?.unitId ? books.unitDecimals(item.unitId) : 4;
    return (
      <div key={it.key} className="t-vch-row" data-vrow={it.key} data-section="items">
        <span
          className="t-vch-cell t-vch-name"
          data-vmaster={it.stockItemId ? `stockItem:${it.stockItemId}` : undefined}
        >
          <SelectInput
            bare
            label="Name of Item"
            title="List of Stock Items"
            options={isLast && !firstEmpty ? stockOptionsEnd : stockOptions}
            value={it.stockItemId}
            displayValue={item?.name ?? ''}
            emptyLabel={isLast && !firstEmpty ? END_OF_LIST : undefined}
            onChange={(id) => setItemStock(it.key, id)}
            afterPick={(id) => {
              if (id !== null || !isLast) return;
              queueMicrotask(() => void endOfList('items'));
              return false;
            }}
            onCreate={(typed) => createStockItem(app, typed)}
            createLabel="Create Stock Item"
            testId={`t-vch-item-${i}`}
          />
          {it.stockItemId ? (
            <BatchCell
              books={books}
              itemId={it.stockItemId}
              date={draft.date}
              inward={defaultInward(base)}
              voucherId={init.existing?.id}
              value={it.extra}
              onChange={(b) => patchItem(it.key, (x) => ({ ...x, extra: { ...x.extra, ...b } }))}
              testId={`t-vch-batch-${i}`}
            />
          ) : null}
        </span>
        {showGodown ? (
          <span className="t-vch-cell">
            {it.stockItemId ? (
              <SelectInput
                bare
                label="Godown"
                title="List of Godowns"
                options={godownOptionsByItem.get(it.stockItemId) ?? godownOptions}
                value={it.godownId}
                onChange={(id) => id && patchItem(it.key, (x) => ({ ...x, godownId: id }))}
                onCreate={(typed) => createGodown(app, typed)}
                testId={`t-vch-godown-${i}`}
              />
            ) : null}
          </span>
        ) : null}
        <span className="t-vch-cell is-num">
          {it.stockItemId ? (
            <NumberInput
              bare
              label="Quantity"
              value={it.qty}
              decimals={decimals}
              suffix={unit}
              onChange={(v) => setItemQty(it.key, v)}
              testId={`t-vch-qty-${i}`}
            />
          ) : null}
        </span>
        <span className="t-vch-cell is-num">
          {it.stockItemId ? (
            <AmountInput
              bare
              label="Rate"
              value={it.rate}
              onChange={(v) => setItemRate(it.key, v)}
              {...itemFx}
              testId={`t-vch-rate-${i}`}
            />
          ) : null}
        </span>
        <span className="t-vch-cell t-vch-per">{it.stockItemId ? unit : ''}</span>
        <span className="t-vch-cell is-num">
          {it.stockItemId ? (
            <AmountInput
              bare
              label="Amount"
              value={it.amount ?? (itemAmount(it) || null)}
              onChange={(v) => setItemAmount(it.key, v)}
              {...itemFx}
              testId={`t-vch-item-amount-${i}`}
            />
          ) : null}
        </span>
      </div>
    );
  });

  let totals: ReactNode = null;
  if (mode === 'single-entry') {
    totals = (
      <span className="t-vch-total is-num" data-testid="t-vch-total">
        {formatAmount(singleTotal, { blankZero: true })}
      </span>
    );
  } else if (isDoubleMode(mode)) {
    totals = (
      <>
        <span className="t-vch-total is-num" data-testid="t-vch-total-dr">
          {formatAmount(dTotals.debit, { blankZero: true })}
        </span>
        <span className="t-vch-total is-num" data-testid="t-vch-total-cr">
          {formatAmount(dTotals.credit, { blankZero: true })}
        </span>
      </>
    );
  } else if (mode === 'item-invoice') {
    totals = (
      <>
        <span className="t-vch-total is-num t-vch-total-qty">
          {calc && calc.qtyTotal && qtyUnit !== null
            ? formatQty(calc.qtyTotal, books.unitSymbol(qtyUnit), books.unitDecimals(qtyUnit))
            : ''}
        </span>
        <span className="t-vch-total-gap" />
        <span className="t-vch-total is-num" data-testid="t-vch-total">
          {formatAmount(calc?.total ?? 0, { blankZero: true })}
        </span>
      </>
    );
  } else {
    totals = (
      <span className="t-vch-total is-num" data-testid="t-vch-total">
        {formatAmount(calc?.total ?? 0, { blankZero: true })}
      </span>
    );
  }

  const diff = isDoubleMode(mode) ? round2(dTotals.debit - dTotals.credit) : 0;
  // (tools) Accounting invoice: a sales / purchase ledger without any GST rate gets a warning line.
  const noGstRate = missingGstRates(books, draft);

  return (
    <div className={`t-vch-body ${colsClass}`} ref={rootRef}>
      {header}
      {draft.isCancelled ? (
        <div className="t-vch-cancelled">This voucher is cancelled. It does not affect the books.</div>
      ) : null}
      {top}
      <div className="t-vch-grid" data-testid="t-vch-grid">
        <div className="t-vch-row t-vch-caps">{captions}</div>
        <div className="t-vch-rows">
          {mode === 'item-invoice' ? (
            <>
              <div data-section-block="items">{itemRows}</div>
              {realItems > 0 ? (
                <div className="t-vch-row t-vch-subtotal">
                  <span className="t-vch-subtotal-amt is-num">{formatAmount(calc?.itemsTotal ?? 0)}</span>
                </div>
              ) : null}
              <div data-section="inv" className="t-vch-inv">
                {lineRows('inv')}
              </div>
            </>
          ) : mode === 'accounting-invoice' ? (
            <div data-section="inv">{lineRows('inv')}</div>
          ) : (
            <>
              {lineRows('lines')}
              {draft.keptInventory?.length ? (
                <div className="t-vch-kept" data-testid="t-vch-kept">
                  <div className="t-vch-kept-title">Inventory allocations (kept as entered)</div>
                  {draft.keptInventory.map((e) => {
                    const item = books.stockItems.get(e.stockItemId)?.data;
                    const unit = books.unitSymbol(e.perUnitId ?? item?.unitId);
                    return (
                      <div key={e.id} className="t-vch-alloc">
                        <b className="t-vch-alloc-name">{item?.name ?? ''}</b>
                        <span className="t-vch-alloc-type">
                          {formatQty(e.qty, unit, books.unitDecimals(e.perUnitId ?? item?.unitId))}
                        </span>
                        <span className="t-vch-alloc-type">
                          {formatAmount(e.rate)}/{unit}
                        </span>
                        <span className="t-vch-alloc-amt">{formatAmount(e.amount)}</span>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
      <div className="t-vch-row t-vch-foot">
        {allowNarration ? (
          <span className="t-vch-narr" data-vnarr>
            <span className="t-vch-narr-lbl">Narration:</span>
            <NarrationInput
              value={draft.narration}
              onChange={(v) => update((d) => ({ ...d, narration: v }))}
            />
          </span>
        ) : (
          <span className="t-vch-narr" />
        )}
        {totals}
      </div>
      {diff !== 0 ? (
        <div className="t-vch-diff" data-testid="t-vch-diff">
          Difference: {formatAmount(Math.abs(diff))} {diff > 0 ? 'Dr' : 'Cr'}
        </div>
      ) : null}
      {noGstRate.length ? (
        <div className="t-vch-diff" data-testid="t-vch-gst-warning">
          GST rate is not set for {noGstRate.join(', ')}: its tax is 0. Set the rate in the ledger (GST
          Details), its group or the company.
        </div>
      ) : null}
    </div>
  );
}

/* ================================================================ fields */

/** Dr/Cr (By/To) column: type D/C (or B/T); Space toggles. */
function SideInput({
  value,
  onChange,
  label,
  testId,
}: {
  value: Side;
  onChange: (s: Side) => void;
  label: (s: Side) => string;
  testId?: string;
}) {
  const [focused, setFocused] = useState(false);
  useKeys(
    (k) => {
      const c = k.char?.toLowerCase();
      if (c === 'd' || c === 'b') {
        onChange('Dr');
        return true;
      }
      if (c === 'c' || c === 't') {
        onChange('Cr');
        return true;
      }
      if (k.combo === 'Space') {
        onChange(value === 'Dr' ? 'Cr' : 'Dr');
        return true;
      }
      // Other printable keys are ignored (the field only holds Dr/Cr).
      return Boolean(k.char);
    },
    { active: focused, priority: PRIORITY.field },
  );
  return (
    <input
      data-tfield={`side-${testId ?? ''}`}
      data-testid={testId}
      className="t-input t-vch-side"
      value={label(value)}
      readOnly
      aria-label="Dr or Cr"
      onFocus={(e) => {
        setFocused(true);
        e.target.select();
      }}
      onBlur={() => setFocused(false)}
      onDoubleClick={() => onChange(value === 'Dr' ? 'Cr' : 'Dr')}
    />
  );
}

function NarrationInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <textarea
      data-tfield="vch-narration"
      data-testid="t-vch-narration"
      className="t-input t-vch-narr-input"
      value={value}
      rows={1}
      spellCheck={false}
      aria-label="Narration"
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
