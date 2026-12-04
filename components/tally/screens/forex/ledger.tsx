'use client';

/**
 * Ledger master additions for multi-currency (used by masters/LedgerForm.tsx):
 *
 *   CurrencyOfLedgerField   "Currency of ledger" (base currency or a Currency master), shown when
 *                           F11 "Enable multiple currencies" is Yes.
 *   useForexOpening         Opening Balance of a forex ledger typed the Tally way ("$1,000 @ 80",
 *                           or a bare number in the ledger's currency at the standard rate of the
 *                           books-beginning date) → openingBalance (₹) + openingForex.
 */
import { useRef } from 'react';
import type { Books } from '@/lib/tally/engine/books';
import { forexEditText, formatForexLine, parseForexInput, rateOn } from '@/lib/tally/engine/forex';
import type { Ledger } from '@/lib/tally/types';
import { SelectInput } from '../../ui/Form';
import type { ListOption } from '../../ui/ListPopup';
import { forexParseContext } from './entry';

const BASE = '__base__';

export function CurrencyOfLedgerField({
  books,
  data,
  patch,
  disabled,
  labelWidth,
}: {
  books: Books;
  data: Ledger;
  patch: (p: Partial<Ledger>) => void;
  disabled?: boolean;
  labelWidth?: string;
}) {
  if (!books.data.features.multiCurrency || books.currencies.size === 0) return null;
  const base = `${books.data.currencySymbol || '₹'} (${books.data.currencyFormal || 'INR'})`;
  const options: ListOption[] = [
    { id: BASE, label: base },
    ...[...books.currencies.values()]
      .sort((a, b) => a.data.symbol.localeCompare(b.data.symbol))
      .map((c) => ({ id: c.id, label: c.data.symbol, sub: c.data.formalName })),
  ];
  const value = data.currencyId && books.currencies.has(data.currencyId) ? data.currencyId : BASE;
  return (
    <SelectInput
      label="Currency of ledger"
      title="List of Currencies"
      options={options}
      value={value}
      onChange={(id) => {
        const next = !id || id === BASE ? undefined : id;
        if (next === (data.currencyId ?? undefined)) return;
        patch({ currencyId: next, openingForex: undefined });
      }}
      disabled={disabled}
      labelWidth={labelWidth}
      testId="t-ledger-currency"
    />
  );
}

/** Extra AmountInput props for the Opening Balance of a forex ledger, and its forex line. */
export function useForexOpening(books: Books, data: Ledger, patch: (p: Partial<Ledger>) => void) {
  const pending = useRef<{ amount: number; rate: number } | null | undefined>(undefined);
  const cid =
    books.data.features.multiCurrency && data.currencyId && books.currencies.has(data.currencyId)
      ? data.currencyId
      : null;
  const cur = cid ? books.currencies.get(cid)?.data : undefined;
  const fx = cid ? data.openingForex : undefined;
  if (!cid)
    return { props: {}, onChange: (v: number | null) => patch({ openingBalance: v ?? 0 }), line: null };
  const ctx = {
    ...forexParseContext(books, cid, books.booksFrom, 'Journal'),
    defaultRate: () => rateOn(cur, books.booksFrom, 'standard') ?? cur?.rate ?? null,
  };
  return {
    props: {
      parseText: (raw: string) => {
        const p = parseForexInput(raw, ctx);
        return p && p.rate ? Math.abs(p.amount) : null;
      },
      onText: (raw: string) => {
        const p = parseForexInput(raw, ctx);
        pending.current =
          p && p.forex !== null && p.rate ? { amount: Math.abs(p.forex), rate: p.rate } : null;
      },
      editText: fx && cur ? forexEditText(fx, cur) : undefined,
    },
    onChange: (v: number | null) => {
      const p = pending.current;
      pending.current = undefined;
      const sign = (v ?? 0) < 0 ? -1 : 1;
      patch({
        openingBalance: v ?? 0,
        openingForex:
          v && p
            ? { amount: sign * p.amount, rate: p.rate }
            : p === undefined
              ? data.openingForex
              : undefined,
      });
    },
    line:
      fx && cur ? (
        <span className="t-mform-curbal" data-testid="t-ledger-opening-forex">
          {formatForexLine(fx, cur, books.data.currencySymbol || '₹', data.openingBalance)}
        </span>
      ) : null,
  };
}
