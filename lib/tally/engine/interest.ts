/**
 * Interest calculations (Display More Reports > Statements of Accounts > Interest Calculations).
 *
 * Simple interest on the DAILY CLOSING BALANCE of a ledger, balance-wise: the period
 * is cut into date ranges over which the closing balance stays the same, and each
 * range earns
 *
 *     interest = balance × rate% × days / divisor
 *
 * where `days` counts both ends (1-Apr to 30-Apr = 30 days) and the divisor follows
 * the ledger's "Per" setting:
 *
 *   365-day Year    → 365 (rate per year)
 *   Calendar Year   → 365 or 366, the length of the calendar year the days fall in
 *   30-day Month    → 30 (rate per month)
 *   Calendar Month  → 28 … 31, the length of the calendar month the days fall in
 *
 * Calendar bases split a range at year / month boundaries so every piece has one
 * divisor. Interest keeps the sign of the balance (+Dr receivable / −Cr payable).
 * "On" limits it to debit or credit balances. Rounding (Normal / Upward / Downward
 * to a limit such as 1) applies to each line's interest; totals add the rounded lines.
 */
import { addDays, daysBetween, daysInMonth, parseISO, round2, toISO } from '../format';
import type { ISODate, InterestOn, InterestPer, InterestRounding, Ledger } from '../types';
import type { Books } from './books';

export interface InterestParams {
  /** Rate in percent (12 → 12 %). */
  rate: number;
  per: InterestPer;
  on: InterestOn;
  rounding: InterestRounding;
  /** Rounding limit, e.g. 1 → nearest rupee. */
  roundLimit: number;
}

export const INTEREST_PER_LABELS: Record<InterestPer, string> = {
  '365-day-year': '365-day Year',
  'calendar-year': 'Calendar Year',
  '30-day-month': '30-day Month',
  'calendar-month': 'Calendar Month',
};

export const INTEREST_ON_LABELS: Record<InterestOn, string> = {
  all: 'All Balances',
  debit: 'Debit Balances Only',
  credit: 'Credit Balances Only',
};

export const INTEREST_ROUNDING_LABELS: Record<InterestRounding, string> = {
  none: 'Not Applicable',
  normal: 'Normal Rounding',
  upward: 'Upward Rounding',
  downward: 'Downward Rounding',
};

/** Interest parameters of a ledger master (defaults: 0 % per 365-day year on all balances, no rounding). */
export function interestParamsOf(
  ledger: Pick<
    Ledger,
    'interestRate' | 'interestPer' | 'interestOn' | 'interestRounding' | 'interestRoundLimit'
  >,
): InterestParams {
  return {
    rate: Number.isFinite(ledger.interestRate) ? (ledger.interestRate as number) : 0,
    per: ledger.interestPer ?? '365-day-year',
    on: ledger.interestOn ?? 'all',
    rounding: ledger.interestRounding ?? 'none',
    roundLimit: ledger.interestRoundLimit && ledger.interestRoundLimit > 0 ? ledger.interestRoundLimit : 1,
  };
}

/** Round an interest amount (its magnitude) to the limit; 'none' → 2 decimals. */
export function roundInterest(value: number, rounding: InterestRounding, limit = 1): number {
  if (rounding === 'none' || !value) return round2(value);
  const step = limit > 0 ? limit : 1;
  const mag = Math.abs(value) / step;
  // Kill float noise before ceil/floor (e.g. 2.0000000001).
  const clean = Math.round(mag * 1e6) / 1e6;
  const n =
    rounding === 'upward'
      ? Math.ceil(clean)
      : rounding === 'downward'
        ? Math.floor(clean)
        : Math.round(clean);
  const r = round2(n * step);
  return value < 0 ? -r : r;
}

/** A date range with a constant daily closing balance. */
export interface BalanceRange {
  from: ISODate;
  to: ISODate;
  /** Signed +Dr / −Cr. */
  balance: number;
}

export interface InterestLine extends BalanceRange {
  /** Days in the range, both ends included. */
  days: number;
  /** Rate % used (0 when the balance's side does not earn interest). */
  rate: number;
  /** Divisor of the line (365, 366, 30, 28–31). */
  divisor: number;
  /** Signed interest (+Dr / −Cr), rounded per the parameters. */
  interest: number;
}

export interface InterestResult {
  lines: InterestLine[];
  /** Total debit (receivable) interest, positive. */
  debit: number;
  /** Total credit (payable) interest, positive. */
  credit: number;
  /** debit − credit (signed). */
  net: number;
}

/** Split a range at calendar-year (or month) boundaries; other bases keep it whole. */
function pieces(
  from: ISODate,
  to: ISODate,
  per: InterestPer,
): { from: ISODate; to: ISODate; divisor: number }[] {
  if (per === '365-day-year') return [{ from, to, divisor: 365 }];
  if (per === '30-day-month') return [{ from, to, divisor: 30 }];
  const out: { from: ISODate; to: ISODate; divisor: number }[] = [];
  let cur = from;
  while (cur <= to) {
    const { y, m } = parseISO(cur);
    let end: ISODate;
    let divisor: number;
    if (per === 'calendar-year') {
      end = toISO(y, 12, 31);
      divisor = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365;
    } else {
      const dim = daysInMonth(y, m);
      end = toISO(y, m, dim);
      divisor = dim;
    }
    const pieceTo = end < to ? end : to;
    out.push({ from: cur, to: pieceTo, divisor });
    cur = addDays(pieceTo, 1);
  }
  return out;
}

/** Does a balance of this sign earn interest under `on`? */
function earns(balance: number, on: InterestOn): boolean {
  if (!balance) return false;
  if (on === 'debit') return balance > 0;
  if (on === 'credit') return balance < 0;
  return true;
}

/** Interest lines for balance ranges (pure; the unit-tested core). Zero-balance ranges are dropped. */
export function interestOnRanges(ranges: readonly BalanceRange[], params: InterestParams): InterestResult {
  const lines: InterestLine[] = [];
  let debit = 0;
  let credit = 0;
  for (const r of ranges) {
    if (!r.balance || r.to < r.from) continue;
    const ok = earns(r.balance, params.on) && params.rate > 0;
    for (const p of pieces(r.from, r.to, params.per)) {
      const days = daysBetween(p.from, p.to) + 1;
      const raw = ok ? (r.balance * params.rate * days) / (100 * p.divisor) : 0;
      const interest = ok ? roundInterest(raw, params.rounding, params.roundLimit) : 0;
      if (interest > 0) debit += interest;
      else credit -= interest;
      lines.push({
        from: p.from,
        to: p.to,
        balance: round2(r.balance),
        days,
        rate: ok ? params.rate : 0,
        divisor: p.divisor,
        interest,
      });
    }
  }
  debit = round2(debit);
  credit = round2(credit);
  return { lines, debit, credit, net: round2(debit - credit) };
}

/**
 * Ranges of constant daily closing balance of a ledger inside [from, to]: the balance
 * at the end of each day (postings of that day included). Zero-balance ranges are kept.
 */
export function balanceRanges(books: Books, ledgerId: string, from: ISODate, to: ISODate): BalanceRange[] {
  if (to < from) return [];
  const out: BalanceRange[] = [];
  let balance = books.ledgerBalance(ledgerId, from);
  let start = from;
  const later = books.ledgerPostings(ledgerId, addDays(from, 1), to);
  let i = 0;
  while (i < later.length) {
    const date = later[i]!.date;
    let delta = 0;
    while (i < later.length && later[i]!.date === date) delta += later[i++]!.amount;
    const next = round2(balance + delta);
    if (next === balance) continue;
    out.push({ from: start, to: addDays(date, -1), balance });
    balance = next;
    start = date;
  }
  out.push({ from: start, to, balance });
  return out;
}

/** Interest of one ledger for a period (parameters from the master unless given). */
export function ledgerInterest(
  books: Books,
  ledgerId: string,
  from: ISODate,
  to: ISODate,
  params?: InterestParams,
): InterestResult {
  const l = books.ledgers.get(ledgerId);
  const p = params ?? (l ? interestParamsOf(l.data) : interestParamsOf({}));
  return books.memo(`interest|${ledgerId}|${from}|${to}|${JSON.stringify(p)}`, () =>
    interestOnRanges(balanceRanges(books, ledgerId, from, to), p),
  );
}

export interface InterestSummaryRow {
  ledgerId: string;
  name: string;
  /** Closing balance at `to` (signed). */
  closing: number;
  params: InterestParams;
  debit: number;
  credit: number;
}

/** Every interest-applicable ledger with its interest for the period (name order). */
export function interestSummary(books: Books, from: ISODate, to: ISODate): InterestSummaryRow[] {
  return books.memo(`interest-summary|${from}|${to}`, () => {
    const out: InterestSummaryRow[] = [];
    for (const l of books.ledgers.values()) {
      if (!l.data.interestApplicable) continue;
      const params = interestParamsOf(l.data);
      const r = ledgerInterest(books, l.id, from, to, params);
      out.push({
        ledgerId: l.id,
        name: l.data.name,
        closing: books.ledgerBalance(l.id, to),
        params,
        debit: r.debit,
        credit: r.credit,
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  });
}
