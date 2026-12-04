'use client';

/**
 * Forex in voucher entry (vouchers/accounting/Editor.tsx calls these; everything is a no-op
 * unless F11 "Enable multiple currencies" is on and the company has currencies).
 *
 *   lineForexProps   amount field of a ledger line: "$1,000@83.25", "1000$ @ 83.25", a bare
 *                    number on a forex ledger (its currency at the default rate) → rupees,
 *                    and the forex kept on the line; shows "$ 1,000.00 @ 83.25" while editing.
 *   forexDetailLine  "$ 1,000.00 @ ₹ 83.25/$ = ₹ 83,250.00" under the line.
 *   itemForexParse   item Rate / Amount of a forex party's invoice: "$10" → ₹ at the voucher rate.
 *   settleForexLine  Enter on the amount of a bill-wise forex ledger: bill-wise details in the
 *                    currency, Agst Ref valued at the bill's book rate, and the Forex Gain/Loss
 *                    line added / updated / removed (ledger created on demand).
 *   ForexRateField   "Rate of Exchange" of a forex party's invoice.
 */
import type { ReactNode } from 'react';
import type { Books } from '@/lib/tally/engine/books';
import {
  defaultRate,
  forexEditText,
  forexGainLedger,
  formatForexAmount,
  formatForexLine,
  forexOn,
  ledgerCurrencyId,
  newForexGainLedger,
  parseForexInput,
  settleForex,
  type ForexParseContext,
} from '@/lib/tally/engine/forex';
import { round2, roundTo } from '@/lib/tally/format';
import type { ForexAmount, ISODate, VoucherBase } from '@/lib/tally/types';
import type { TallyApp } from '../../core/app';
import { AmountInput } from '../../ui/Form';
import { accountSign, isDoubleMode, type LineDraft, type VoucherDraft } from '../vouchers/accounting/logic';
import { openForexBillAllocation } from './ForexBills';

/** Parse context for a ledger's amount field. */
export function forexParseContext(
  books: Books,
  ledgerCurrency: string | null,
  date: ISODate,
  base: VoucherBase,
  rate?: number | null,
): ForexParseContext {
  return {
    currencies: [...books.currencies.values()],
    baseSymbol: books.data.currencySymbol || '₹',
    baseFormal: books.data.currencyFormal || 'INR',
    ledgerCurrencyId: ledgerCurrency,
    defaultRate: (cid) => (rate && rate > 0 ? rate : defaultRate(books, cid, date, base)),
  };
}

type AmountExtras = {
  parseText?: (raw: string) => number | null;
  editText?: string;
  onText?: (raw: string) => void;
};

/**
 * Extra AmountInput props for the amount of a ledger line (empty when multi-currency is off).
 * `onForex` receives the forex typed (absolute amount) or undefined for a plain amount.
 */
export function lineForexProps(
  books: Books,
  draft: Pick<VoucherDraft, 'date' | 'base'>,
  line: Pick<LineDraft, 'ledgerId' | 'forex' | 'forexGain'>,
  onForex: (fx: ForexAmount | undefined) => void,
): AmountExtras {
  if (!line.ledgerId || line.forexGain || !forexOn(books)) return {};
  const ctx = forexParseContext(books, ledgerCurrencyId(books, line.ledgerId), draft.date, draft.base);
  const cur = line.forex ? books.currencies.get(line.forex.currencyId)?.data : undefined;
  return {
    parseText: (raw) => {
      const p = parseForexInput(raw, ctx);
      if (!p) return null;
      return p.currencyId && !p.rate ? null : p.amount;
    },
    onText: (raw) => {
      const p = parseForexInput(raw, ctx);
      onForex(
        p && p.currencyId && p.forex !== null && p.rate
          ? { currencyId: p.currencyId, amount: Math.abs(p.forex), rate: p.rate }
          : undefined,
      );
    },
    editText: line.forex && cur ? forexEditText(line.forex, cur) : undefined,
  };
}

/** "Forex: $ 1,000.00 @ ₹ 83.25/$ = ₹ 83,250.00" detail line under a ledger line (null when none). */
export function forexDetailLine(books: Books, line: Pick<LineDraft, 'forex'>, testId?: string): ReactNode {
  const fx = line.forex;
  if (!fx) return null;
  const cur = books.currencies.get(fx.currencyId)?.data;
  if (!cur) return null;
  return (
    <div className="t-vch-sub t-vch-span" data-testid={testId}>
      <span className="t-vch-sub-lbl">Forex:</span>
      <span className="t-vch-sub-val">{formatForexLine(fx, cur, books.data.currencySymbol || '₹')}</span>
    </div>
  );
}

/** Parser for the item Rate / Amount of a forex party's invoice ("$10" → ₹ at the voucher rate). */
export function itemForexParse(
  books: Books,
  draft: Pick<VoucherDraft, 'partyId' | 'forexRate' | 'date' | 'base'>,
): AmountExtras {
  if (!forexOn(books) || !draft.forexRate || !ledgerCurrencyId(books, draft.partyId)) return {};
  const ctx = forexParseContext(books, null, draft.date, draft.base, draft.forexRate);
  return {
    parseText: (raw) => {
      const p = parseForexInput(raw, ctx);
      return p?.currencyId && p.rate ? p.amount : null;
    },
  };
}

/** Default rate of exchange for a party picked in an invoice (undefined when it is not a forex party). */
export function partyForexRate(
  books: Books,
  partyId: string | null,
  date: ISODate,
  base: VoucherBase,
): number | undefined {
  if (!forexOn(books)) return undefined;
  const cid = ledgerCurrencyId(books, partyId);
  return cid ? (defaultRate(books, cid, date, base) ?? undefined) : undefined;
}

/**
 * Enter on the amount of a bill-wise forex line: bill-wise details in the ledger's currency,
 * then the line is valued like TallyPrime (Agst Ref at the bill's book rate) and the
 * difference goes to the Forex Gain/Loss line right below it.
 *
 * Returns undefined when the line is not a bill-wise forex line (the caller opens the usual
 * bill-wise screen), null when the user pressed Esc, else a function that applies the result
 * to the draft's lines.
 */
export async function settleForexLine(
  app: TallyApp,
  books: Books,
  draft: VoucherDraft,
  key: string,
  signedAmount: number,
  opts: { voucherNumber: string; voucherId?: string },
): Promise<((lines: LineDraft[]) => LineDraft[]) | null | undefined> {
  if (!forexOn(books) || !books.data.features.billWise) return undefined;
  const line = draft.lines.find((l) => l.key === key);
  if (!line?.ledgerId || !line.forex || line.forexGain) return undefined;
  const ledger = books.ledgers.get(line.ledgerId)?.data;
  const cid = ledgerCurrencyId(books, line.ledgerId);
  if (!ledger?.billWise || !cid || line.forex.currencyId !== cid || !line.forex.rate) return undefined;
  if (draft.mode !== 'single-entry' && !isDoubleMode(draft.mode)) return undefined;

  const sign = signedAmount < 0 ? -1 : 1;
  const forex = sign * Math.abs(line.forex.amount);
  const rate = line.forex.rate;
  const picked = await openForexBillAllocation(app, {
    books,
    ledgerId: line.ledgerId,
    currencyId: cid,
    forex,
    rate,
    existing: line.billAllocations,
    voucherDate: draft.date,
    voucherNumber: opts.voucherNumber,
    voucherId: opts.voucherId,
  });
  if (!picked) return null;
  const s = settleForex(books, {
    ledgerId: line.ledgerId,
    currencyId: cid,
    rate,
    date: draft.date,
    allocations: picked,
    excludeVoucherId: opts.voucherId ?? null,
  });

  let gainLedgerId: string | null = null;
  if (s.gain) {
    gainLedgerId = forexGainLedger(books)?.id ?? null;
    if (!gainLedgerId) {
      const rec = newForexGainLedger(books, s.gain < 0);
      app.store.put(rec);
      gainLedgerId = rec.id;
      app.notify(`Ledger "${rec.data.name}" created for the forex gain/loss.`);
    }
  }
  const single = draft.mode === 'single-entry';
  const side = accountSign(draft.base);
  // Single entry lines hold −accountSign × entry; double entry lines hold |entry| with a side.
  const lineAmount = (signed: number) => (single ? round2(-side * signed) : Math.abs(round2(signed)));
  const gainKey = `${key}-fxgain`;
  const fx: ForexAmount = { currencyId: cid, amount: Math.abs(s.forex), rate };

  return (lines) => {
    const out: LineDraft[] = [];
    for (const l of lines) {
      if (l.key === gainKey) continue;
      if (l.key !== key) {
        out.push(l);
        continue;
      }
      out.push({ ...l, amount: lineAmount(s.rupees), forex: fx, billAllocations: s.allocations });
      if (s.gain && gainLedgerId) {
        out.push({
          key: gainKey,
          ledgerId: gainLedgerId,
          side: single ? null : s.gain > 0 ? 'Dr' : 'Cr',
          amount: lineAmount(s.gain),
          auto: false,
          forexGain: true,
        });
      }
    }
    return out;
  };
}

/** "Rate of Exchange" row of a forex party's invoice, with the invoice value in the currency. */
export function ForexRateField({
  books,
  draft,
  total,
  onChange,
}: {
  books: Books;
  draft: Pick<VoucherDraft, 'partyId' | 'forexRate'>;
  /** Invoice value in the base currency. */
  total: number;
  onChange: (rate: number | null) => void;
}) {
  if (!forexOn(books)) return null;
  const cid = ledgerCurrencyId(books, draft.partyId);
  if (!cid) return null;
  const cur = books.currencies.get(cid)?.data;
  const base = books.data.currencySymbol || '₹';
  const rate = draft.forexRate ?? null;
  const dec = cur?.decimals ?? 2;
  return (
    <>
      <div className="t-vch-field">
        <span className="t-vch-lbl">Rate of Exchange</span>
        <span className="t-vch-colon">:</span>
        <span className="t-vch-val">
          <AmountInput
            bare
            label="Rate of Exchange"
            value={rate}
            decimals={4}
            required
            width="9em"
            onChange={(v) => onChange(v === null ? null : Math.abs(v))}
            testId="t-vch-forex-rate"
          />{' '}
          {base}/{cur?.symbol ?? ''}
        </span>
      </div>
      <div className="t-vch-field t-vch-curbal" data-testid="t-vch-forex-total">
        <span className="t-vch-lbl">Value in {cur?.formalName || cur?.symbol}</span>
        <span className="t-vch-colon">:</span>
        <span className="t-vch-val">
          {rate && total ? formatForexAmount(roundTo(Math.abs(total) / rate, dec), cur) : ''}
        </span>
      </div>
    </>
  );
}
