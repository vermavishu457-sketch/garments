/**
 * Multi-currency (forex) — TallyPrime "Enable multiple currencies".
 *
 * Postings always stay in the base currency (₹), so the rest of the engine is
 * unchanged. A ledger may have a "Currency of ledger"; an amount typed in a
 * foreign currency ("$1,000 @ 83.25") is kept on the entry as `forex`
 * ({ currencyId, amount, rate }) next to the rupee amount, and the same for
 * bill allocations of forex ledgers.
 *
 *   Rates of Exchange   Currency.rates: per date Standard / Selling / Buying rate
 *   Default rate        selling (sales), buying (purchases, receipts), standard otherwise
 *   Realised gain/loss  a receipt / payment that settles a forex bill at another rate:
 *                       the party is credited at the bill's book rate and the difference
 *                       goes to "Forex Gain/Loss" (settleForex)
 *   Unrealised          open forex balances / bills revalued at the date's standard rate
 *                       (unrealisedForex) → "Adjust Forex Gain/Loss" journal
 *                       (forexAdjustmentVoucher)
 *
 * Everything here is pure; derived indexes are memoised on the Books instance.
 */
import { billKey, dueDateOf } from './bills';
import type { Books } from './books';
import { evalArithmetic, formatAmount, round2, roundTo } from '../format';
import { newId } from '../ids';
import type {
  BillAllocation,
  BillRefType,
  Currency,
  ForexAmount,
  ForexRate,
  ISODate,
  Ledger,
  LedgerEntry,
  TallyRecord,
  Voucher,
  VoucherBase,
} from '../types';

type R<K extends 'currency' | 'ledger' | 'voucher'> = TallyRecord<K>;

/* ------------------------------------------------------------ rates ---- */

export type RateKind = 'standard' | 'selling' | 'buying';

export const RATE_KIND_LABEL: Record<RateKind, string> = {
  standard: 'Standard Rate',
  selling: 'Selling Rate',
  buying: 'Buying Rate',
};

/**
 * Rate a voucher of this type uses by default (TallyPrime): the selling rate for sales
 * and sales returns, the buying rate for purchases, purchase returns and receipts, the
 * standard rate for everything else.
 */
export function rateKindFor(base: VoucherBase): RateKind {
  switch (base) {
    case 'Sales':
    case 'Credit Note':
    case 'Sales Order':
    case 'Delivery Note':
      return 'selling';
    case 'Purchase':
    case 'Debit Note':
    case 'Purchase Order':
    case 'Receipt Note':
    case 'Receipt':
      return 'buying';
    default:
      return 'standard';
  }
}

/** Rates sorted by date (oldest first), without empty rows. */
export function sortedRates(rates: readonly ForexRate[] | undefined): ForexRate[] {
  return (rates ?? [])
    .filter((r) => r.date && (r.standard || r.selling || r.buying))
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * Rate of a kind as on a date: the latest Rates of Exchange row on/before the date that
 * has that kind (selling / buying fall back to the standard rate), else the master's
 * simple `rate`. null when nothing is set.
 */
export function rateOn(
  currency: Currency | undefined,
  date: ISODate,
  kind: RateKind = 'standard',
): number | null {
  if (!currency) return null;
  const rows = sortedRates(currency.rates);
  const pick = (k: RateKind): number | null => {
    for (let i = rows.length - 1; i >= 0; i--) {
      const r = rows[i]!;
      if (r.date > date) continue;
      const v = r[k];
      if (v && v > 0) return v;
    }
    return null;
  };
  return (
    (kind !== 'standard' ? pick(kind) : null) ??
    pick('standard') ??
    (currency.rate && currency.rate > 0 ? currency.rate : null)
  );
}

/** The Rates of Exchange row of exactly this date (or undefined). */
export function rateRowOn(currency: Currency | undefined, date: ISODate): ForexRate | undefined {
  return currency?.rates?.find((r) => r.date === date);
}

/** Rates with the row of `date` replaced by `patch` (kinds set to 0/undefined are cleared; empty rows dropped). */
export function upsertRate(
  rates: readonly ForexRate[] | undefined,
  date: ISODate,
  patch: Partial<Omit<ForexRate, 'date'>>,
): ForexRate[] {
  const list = (rates ?? []).filter((r) => r.date !== date);
  const prev = rates?.find((r) => r.date === date);
  const row: ForexRate = { date };
  for (const k of ['standard', 'selling', 'buying'] as const) {
    const v = k in patch ? patch[k] : prev?.[k];
    if (v && v > 0) row[k] = roundTo(v, 6);
  }
  if (row.standard || row.selling || row.buying) list.push(row);
  return sortedRates(list);
}

/**
 * Rate of the last voucher (on/before `date`) that used this currency, by kind of voucher
 * (selling / buying / any). Memoised per Books.
 */
export function lastVoucherRate(
  books: Books,
  currencyId: string,
  date: ISODate,
  kind: RateKind | 'any' = 'any',
): number | null {
  const list = books.memo(`fx-vrates|${currencyId}`, () => {
    const out: { date: ISODate; rate: number; kind: RateKind }[] = [];
    for (const v of books.vouchers) {
      if (!books.postsToAccounts(v)) continue;
      const k = rateKindFor(books.baseOf(v));
      for (const e of v.data.ledgerEntries) {
        if (e.forex && e.forex.currencyId === currencyId && e.forex.rate > 0) {
          out.push({ date: v.data.date, rate: e.forex.rate, kind: k });
          break;
        }
      }
    }
    return out;
  });
  for (let i = list.length - 1; i >= 0; i--) {
    const x = list[i]!;
    if (x.date > date) continue;
    if (kind === 'any' || x.kind === kind) return x.rate;
  }
  return null;
}

/** Default rate of exchange for a voucher: Rates of Exchange (by kind), else the last voucher rate. */
export function defaultRate(
  books: Books,
  currencyId: string,
  date: ISODate,
  base: VoucherBase,
): number | null {
  const cur = books.currencies.get(currencyId)?.data;
  if (!cur) return null;
  const kind = rateKindFor(base);
  const rows = sortedRates(cur.rates);
  if (rows.some((r) => r.date <= date)) return rateOn(cur, date, kind);
  return (
    lastVoucherRate(books, currencyId, date, kind) ??
    lastVoucherRate(books, currencyId, date) ??
    rateOn(cur, date, kind)
  );
}

/* ------------------------------------------------------------ ledgers ---- */

/** Currency id of a forex ledger (only when that currency exists), else null. */
export function ledgerCurrencyId(books: Books, ledgerId: string | null | undefined): string | null {
  if (!ledgerId) return null;
  const id = books.ledgers.get(ledgerId)?.data.currencyId;
  return id && books.currencies.has(id) ? id : null;
}

/** Is multi-currency on and does the company have at least one currency? */
export function forexOn(books: Books): boolean {
  return Boolean(books.data.features.multiCurrency) && books.currencies.size > 0;
}

/**
 * An export party (TallyPrime: Registration type Overseas, or a country other than India)
 * billed in a foreign currency. Export invoices under LUT are zero-rated: no GST rows are
 * added automatically.
 */
export function isExportParty(books: Books, partyId: string | null | undefined): boolean {
  if (!partyId || !ledgerCurrencyId(books, partyId)) return false;
  const l = books.ledgers.get(partyId)?.data;
  if (!l) return false;
  const country = (l.country ?? '').trim().toLowerCase();
  return l.gstRegistrationType === 'overseas' || (country !== '' && country !== 'india');
}

/** Forex amount of a ledger entry for the entry's own ledger currency (0 when typed in rupees). */
export function entryForex(books: Books, e: LedgerEntry): number {
  const cid = ledgerCurrencyId(books, e.ledgerId);
  if (!cid || !e.forex || e.forex.currencyId !== cid) return 0;
  return e.forex.amount;
}

/** Forex of one ledger in one voucher (sum of its entries, rate of the first), or null. */
export function voucherForexOf(
  books: Books,
  voucherId: string,
  ledgerId: string,
): { currencyId: string; amount: number; rate: number } | null {
  const cid = ledgerCurrencyId(books, ledgerId);
  const v = cid ? books.voucherById.get(voucherId) : undefined;
  if (!cid || !v) return null;
  let amount = 0;
  let rate = 0;
  for (const e of v.data.ledgerEntries) {
    if (e.ledgerId !== ledgerId || !e.forex || e.forex.currencyId !== cid) continue;
    amount += e.forex.amount;
    rate ||= e.forex.rate;
  }
  return amount || rate ? { currencyId: cid, amount: roundTo(amount, 4), rate } : null;
}

/** "$ 400.00 Cr @ 82.00" for a report column ('' when none). */
export function forexCellText(
  books: Books,
  fx: { currencyId: string; amount: number; rate: number } | null,
): string {
  if (!fx || !fx.amount) return '';
  const cur = books.currencies.get(fx.currencyId)?.data;
  return `${formatForexAmount(Math.abs(fx.amount), cur)} ${fx.amount > 0 ? 'Dr' : 'Cr'}${fx.rate ? ` @ ${formatAmount(fx.rate, { decimals: rateDecimals(fx.rate) })}` : ''}`;
}

/**
 * Forex texts for outstanding rows of forex ledgers: a bill row gets its pending forex
 * ("$ 600.00 Dr"), a ledger-balance row the ledger's forex balance. Empty map when no row
 * belongs to a forex ledger (or multi-currency is off).
 */
export function forexOutstandingTexts(
  books: Books,
  rows: readonly { key: string; ledgerId: string; ref?: string; ledgerWise?: boolean }[],
  asOf: ISODate,
): Map<string, string> {
  const out = new Map<string, string>();
  if (!forexOn(books)) return out;
  const bills = new Map<string, Map<string, ForexBill>>();
  const text = (cid: string, n: number) =>
    n ? `${formatForexAmount(Math.abs(n), books.currencies.get(cid)?.data)} ${n > 0 ? 'Dr' : 'Cr'}` : '';
  for (const r of rows) {
    const cid = ledgerCurrencyId(books, r.ledgerId);
    if (!cid) continue;
    if (r.ledgerWise || !r.ref) {
      out.set(r.key, text(cid, ledgerForexBalance(books, r.ledgerId, asOf).forex));
      continue;
    }
    let m = bills.get(r.ledgerId);
    if (!m) {
      m = new Map(pendingForexBills(books, r.ledgerId, asOf).map((b) => [billKey(b.name), b]));
      bills.set(r.ledgerId, m);
    }
    out.set(r.key, text(cid, m.get(billKey(r.ref))?.forex ?? 0));
  }
  return out;
}

/** Balance of a forex ledger as at a date: in its currency and in the base currency. */
export function ledgerForexBalance(
  books: Books,
  ledgerId: string,
  asOf: ISODate,
): { currencyId: string | null; forex: number; rupees: number } {
  const currencyId = ledgerCurrencyId(books, ledgerId);
  const rupees = books.ledgerBalance(ledgerId, asOf);
  if (!currencyId) return { currencyId, forex: 0, rupees };
  const dec = books.currencies.get(currencyId)?.data.decimals ?? 2;
  let forex = books.ledgers.get(ledgerId)?.data.openingForex?.amount ?? 0;
  const seen = new Set<string>();
  for (const p of books.ledgerPostings(ledgerId, undefined, asOf)) {
    if (seen.has(p.voucherId)) continue;
    seen.add(p.voucherId);
    const v = books.voucherById.get(p.voucherId);
    if (!v) continue;
    for (const e of v.data.ledgerEntries) if (e.ledgerId === ledgerId) forex += entryForex(books, e);
  }
  return { currencyId, forex: roundTo(forex, dec), rupees };
}

/* ------------------------------------------------------- parse / format -- */

const BASE_WORDS = ['rs', 'rs.', 'inr', '₹'];

export interface ForexParseContext {
  currencies: readonly { id: string; data: Currency }[];
  /** Base currency symbol (₹) and formal name (INR). */
  baseSymbol: string;
  baseFormal?: string;
  /** The ledger's currency: a number without a symbol is an amount in it. */
  ledgerCurrencyId?: string | null;
  /** Default rate for a currency (Rates of Exchange for this voucher). */
  defaultRate: (currencyId: string) => number | null;
}

export interface ParsedForex {
  /** null → plain base-currency amount. */
  currencyId: string | null;
  /** Signed amount in the foreign currency (null for a plain base amount). */
  forex: number | null;
  /** Base currency per unit (null when no rate is known). */
  rate: number | null;
  /** Signed base-currency amount (0 when the rate is unknown). */
  amount: number;
}

/** Currency for a typed symbol / ISO code / formal name: an id, 'base', or null (unknown). */
export function findCurrency(
  ctx: Pick<ForexParseContext, 'currencies' | 'baseSymbol' | 'baseFormal'>,
  symbol: string,
): string | 'base' | null {
  const t = symbol.trim().toLowerCase();
  if (!t) return null;
  if (t === ctx.baseSymbol.trim().toLowerCase() || t === (ctx.baseFormal ?? '').trim().toLowerCase())
    return 'base';
  if (BASE_WORDS.includes(t)) return 'base';
  for (const c of ctx.currencies) {
    const d = c.data;
    if (
      d.symbol.trim().toLowerCase() === t ||
      (d.isoCode ?? '').trim().toLowerCase() === t ||
      d.formalName.trim().toLowerCase() === t
    )
      return c.id;
  }
  return null;
}

/** "$1,000" / "1000 USD" / "-$ 50" → symbol + numeric text. */
function splitSymbol(text: string): { symbol: string; num: string; neg: boolean } | null {
  let t = text.trim().replace(/\brs\.\s*/i, 'Rs ');
  let neg = false;
  if (t.startsWith('-') || t.startsWith('(-)')) {
    neg = true;
    t = t.replace(/^\(-\)|^-/, '').trim();
  }
  const m = /^([^\d\s.,+\-*/()%]*)\s*([-+]?[\d.,][\d.,\s+\-*/()%xX]*?)\s*([^\d\s.,+\-*/()%]*)$/.exec(t);
  if (!m) return null;
  const pre = m[1]!.trim();
  const post = m[3]!.trim();
  if (pre && post) return null;
  return { symbol: pre || post, num: m[2]!.replace(/[,\s]/g, ''), neg };
}

/**
 * Parse an amount typed the Tally way in a forex-aware amount field:
 *   "$1,000@83.25", "1000$ @ 83.25", "USD 1000 @ ₹83.25/$", "$ 1,000.00 @ ₹ 83.25/$ = ₹ 83,250.00"
 *   "1000" on a forex ledger → 1000 in the ledger's currency at the default rate
 *   "₹ 83250" on a forex ledger → the forex amount at the default (or typed) rate
 * Returns null when the text is not a forex expression (a plain number on a base-currency
 * ledger, an unknown symbol, or bad syntax) — the caller then parses it as a plain amount.
 */
export function parseForexInput(text: string, ctx: ForexParseContext): ParsedForex | null {
  let t = text.trim();
  if (!t) return null;
  const eq = t.indexOf('=');
  if (eq >= 0) t = t.slice(0, eq).trim();
  const at = t.indexOf('@');
  const left = at >= 0 ? t.slice(0, at) : t;
  const right = at >= 0 ? t.slice(at + 1) : '';
  const parts = splitSymbol(left);
  if (!parts) return null;
  let value = evalArithmetic(parts.num);
  if (value === null) return null;
  if (parts.neg) value = -value;

  let typedRate: number | null = null;
  if (at >= 0) {
    const rm = /^\s*(?:₹|rs\.?|inr)?\s*([\d,]*\.?\d+)\s*(?:\/\s*\S*)?\s*$/i.exec(right);
    if (!rm) return null;
    typedRate = Number(rm[1]!.replace(/,/g, ''));
    if (!Number.isFinite(typedRate) || typedRate <= 0) return null;
  }

  const sym = parts.symbol ? findCurrency(ctx, parts.symbol) : null;
  if (parts.symbol && sym === null) return null;
  const ledgerCur = ctx.ledgerCurrencyId ?? null;
  const decOf = (id: string) => ctx.currencies.find((c) => c.id === id)?.data.decimals ?? 2;

  // Foreign currency: the typed symbol, or a bare number on a forex ledger.
  const cid = sym && sym !== 'base' ? sym : !sym && ledgerCur ? ledgerCur : null;
  if (cid) {
    const forex = roundTo(value, decOf(cid));
    const rate = typedRate ?? ctx.defaultRate(cid);
    return { currencyId: cid, forex, rate, amount: rate ? round2(forex * rate) : 0 };
  }
  if (sym === 'base') {
    const amount = round2(value);
    if (ledgerCur) {
      const rate = typedRate ?? ctx.defaultRate(ledgerCur);
      const forex = rate ? roundTo(amount / rate, decOf(ledgerCur)) : null;
      return { currencyId: ledgerCur, forex, rate, amount };
    }
    if (at >= 0) return null;
    return { currencyId: null, forex: null, rate: null, amount };
  }
  return null;
}

/** "$ 1,000.00" (or "1,000.00 €" for a suffix symbol); negative as "-$ 1,000.00". */
export function formatForexAmount(
  amount: number,
  currency: Currency | undefined,
  opts: { abs?: boolean } = {},
): string {
  const dec = currency?.decimals ?? 2;
  const v = opts.abs ? Math.abs(amount) : amount;
  const body = formatAmount(Math.abs(v), { decimals: dec });
  const sign = v < 0 ? '-' : '';
  const sym = currency?.symbol ?? '';
  return currency?.suffixSymbol ? `${sign}${body} ${sym}` : `${sign}${sym} ${body}`;
}

/** Rate text "₹ 83.25/$". */
export function formatForexRate(rate: number, currency: Currency | undefined, baseSymbol: string): string {
  return `${baseSymbol} ${formatAmount(rate, { decimals: rateDecimals(rate) })}/${currency?.symbol ?? ''}`;
}

/** Decimals to show for a rate: 2, more when it needs them (max 4). */
export function rateDecimals(rate: number): number {
  for (let d = 2; d < 4; d++) if (roundTo(rate, d) === roundTo(rate, 6)) return d;
  return 4;
}

/** "$ 1,000.00 @ ₹ 83.25/$ = ₹ 83,250.00" (amounts shown without sign). */
export function formatForexLine(
  fx: Pick<ForexAmount, 'amount' | 'rate'>,
  currency: Currency | undefined,
  baseSymbol: string,
  rupees?: number,
): string {
  const value = rupees ?? round2(fx.amount * fx.rate);
  return `${formatForexAmount(fx.amount, currency, { abs: true })} @ ${formatForexRate(fx.rate, currency, baseSymbol)} = ${baseSymbol} ${formatAmount(Math.abs(value))}`;
}

/** Text the amount field shows while editing a forex amount: "$ 1,000.00 @ 83.25". */
export function forexEditText(
  fx: Pick<ForexAmount, 'amount' | 'rate'>,
  currency: Currency | undefined,
): string {
  return `${formatForexAmount(fx.amount, currency, { abs: true })} @ ${roundTo(fx.rate, 6)}`;
}

/* -------------------------------------------------------------- bills ---- */

export interface ForexBillMove {
  type: BillRefType | 'opening';
  name: string;
  date: ISODate;
  dueDate: ISODate | null;
  /** Signed +Dr / −Cr, base currency. */
  rupees: number;
  /** Signed, the ledger's currency. */
  forex: number;
  voucherId: string | null;
}

export interface ForexBill {
  name: string;
  date: ISODate;
  dueDate: ISODate | null;
  /** Pending amount in the ledger's currency (signed +Dr / −Cr). */
  forex: number;
  /** Pending book value in the base currency (signed). */
  rupees: number;
  /** Book rate (rupees ÷ forex), null when no forex is pending. */
  rate: number | null;
  voucherId: string | null;
}

/** Forex of one bill allocation: its own forex, else its share of the entry's forex. */
function allocForex(a: BillAllocation, e: LedgerEntry, cid: string): number {
  if (a.forex && a.forex.currencyId === cid) return a.forex.amount;
  if (!e.forex || e.forex.currencyId !== cid || !e.amount) return 0;
  return (a.amount / e.amount) * e.forex.amount;
}

/** Every bill movement of every forex ledger (opening bills first), memoised per Books. */
function forexBillIndex(books: Books): Map<string, ForexBillMove[]> {
  return books.memo('fx-bill-index', () => {
    const index = new Map<string, ForexBillMove[]>();
    const add = (ledgerId: string, m: ForexBillMove) => {
      const list = index.get(ledgerId);
      if (list) list.push(m);
      else index.set(ledgerId, [m]);
    };
    for (const l of books.ledgers.values()) {
      const cid = ledgerCurrencyId(books, l.id);
      if (!cid) continue;
      const rate = l.data.openingForex?.rate ?? 0;
      for (const b of l.data.openingBills ?? []) {
        if (!b.name || !b.amount) continue;
        add(l.id, {
          type: 'opening',
          name: b.name,
          date: b.date || books.booksFrom,
          dueDate: b.dueDate ?? null,
          rupees: round2(b.amount),
          forex: rate ? b.amount / rate : 0,
          voucherId: null,
        });
      }
    }
    for (const list of index.values()) list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    for (const v of books.vouchers) {
      if (!books.postsToAccounts(v)) continue;
      for (const e of v.data.ledgerEntries) {
        if (!e.billAllocations?.length) continue;
        const cid = ledgerCurrencyId(books, e.ledgerId);
        if (!cid) continue;
        for (const a of e.billAllocations) {
          if (!a.amount && !a.forex?.amount) continue;
          add(e.ledgerId, {
            type: a.type,
            name: a.name ?? '',
            date: v.data.date,
            dueDate: a.type === 'new' || a.type === 'advance' ? dueDateOf(v.data.date, a.creditDays) : null,
            rupees: round2(a.amount),
            forex: allocForex(a, e, cid),
            voucherId: v.id,
          });
        }
      }
    }
    return index;
  });
}

/** Pending bills of a forex ledger as at a date, in its currency and at book value. */
export function pendingForexBills(
  books: Books,
  ledgerId: string,
  asOf: ISODate,
  opts: { excludeVoucherId?: string | null } = {},
): ForexBill[] {
  const cid = ledgerCurrencyId(books, ledgerId);
  if (!cid) return [];
  const dec = books.currencies.get(cid)?.data.decimals ?? 2;
  const bills = new Map<string, ForexBill>();
  for (const m of forexBillIndex(books).get(ledgerId) ?? []) {
    if (m.date > asOf && m.type !== 'opening') continue;
    if (opts.excludeVoucherId && m.voucherId === opts.excludeVoucherId) continue;
    if (m.type === 'on-account' || !m.name.trim()) continue;
    const k = billKey(m.name);
    const b = bills.get(k);
    if (b) {
      b.forex += m.forex;
      b.rupees += m.rupees;
      if (!b.dueDate && m.dueDate) b.dueDate = m.dueDate;
    } else {
      bills.set(k, {
        name: m.name.trim(),
        date: m.date,
        dueDate: m.dueDate,
        forex: m.forex,
        rupees: m.rupees,
        rate: null,
        voucherId: m.voucherId,
      });
    }
  }
  const out: ForexBill[] = [];
  for (const b of bills.values()) {
    b.forex = roundTo(b.forex, dec);
    b.rupees = round2(b.rupees);
    if (!b.forex && !b.rupees) continue;
    b.rate = b.forex ? roundTo(b.rupees / b.forex, 6) : null;
    out.push(b);
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.name.localeCompare(b.name)));
}

/* ------------------------------------------------------ realised gain ---- */

export interface ForexAllocInput {
  type: BillRefType;
  name: string;
  /** Signed like the entry, in the ledger's currency. */
  forex: number;
  creditDays?: number;
}

export interface ForexSettlement {
  /** Allocations with base-currency amounts (Agst Ref at the bill's book rate) and their forex. */
  allocations: BillAllocation[];
  /** Signed base-currency amount of the party entry (sum of the allocations). */
  rupees: number;
  /** Signed forex of the party entry (sum of the allocations). */
  forex: number;
  /** Base-currency value at the voucher rate (what the bank / other side gets). */
  atVoucherRate: number;
  /**
   * Signed amount for the Forex Gain/Loss ledger (+Dr = loss, −Cr = gain) so that the
   * voucher still balances: atVoucherRate − rupees.
   */
  gain: number;
}

/**
 * Settle forex bill allocations at the voucher rate. New Ref / Advance / On Account lines
 * are valued at the voucher rate; Agst Ref lines at the bill's book rate (the full book
 * value when the bill is settled completely). The difference is the realised gain/loss.
 */
export function settleForex(
  books: Books,
  input: {
    ledgerId: string;
    currencyId: string;
    rate: number;
    date: ISODate;
    allocations: readonly ForexAllocInput[];
    excludeVoucherId?: string | null;
  },
): ForexSettlement {
  const dec = books.currencies.get(input.currencyId)?.data.decimals ?? 2;
  const pending = new Map(
    pendingForexBills(books, input.ledgerId, input.date, { excludeVoucherId: input.excludeVoucherId }).map(
      (b) => [billKey(b.name), { ...b }],
    ),
  );
  const allocations: BillAllocation[] = [];
  let rupees = 0;
  let forex = 0;
  for (const a of input.allocations) {
    const fx = roundTo(a.forex, dec);
    if (!fx) continue;
    let value = round2(fx * input.rate);
    if (a.type === 'agst') {
      const bill = pending.get(billKey(a.name));
      if (bill && bill.forex && bill.rate) {
        if (Math.abs(roundTo(bill.forex + fx, dec)) < 10 ** -dec / 2) value = round2(-bill.rupees);
        else value = round2(fx * bill.rate);
        bill.forex = roundTo(bill.forex + fx, dec);
        bill.rupees = round2(bill.rupees + value);
      }
    }
    const alloc: BillAllocation = {
      type: a.type,
      name: a.type === 'on-account' ? '' : a.name.trim(),
      amount: value,
      forex: { currencyId: input.currencyId, amount: fx, rate: input.rate },
    };
    if (a.creditDays !== undefined && (a.type === 'new' || a.type === 'advance'))
      alloc.creditDays = a.creditDays;
    allocations.push(alloc);
    rupees += value;
    forex += fx;
  }
  forex = roundTo(forex, dec);
  rupees = round2(rupees);
  const atVoucherRate = round2(forex * input.rate);
  return { allocations, rupees, forex, atVoucherRate, gain: round2(atVoucherRate - rupees) };
}

/* ------------------------------------------------------ gain ledger ------ */

export const FOREX_GAIN_LEDGER = 'Forex Gain/Loss';

/** The company's Forex Gain/Loss ledger (by name), if any. */
export function forexGainLedger(books: Books): R<'ledger'> | undefined {
  for (const l of books.ledgers.values()) {
    if (
      /^\s*forex\s+gain\s*\/?\s*loss\s*$/i.test(l.data.name) ||
      /^exchange\s+(gain|fluctuation)/i.test(l.data.name)
    )
      return l;
  }
  return undefined;
}

/** A new "Forex Gain/Loss" ledger record (under Indirect Incomes for a gain, Indirect Expenses for a loss). */
export function newForexGainLedger(books: Books, gain: boolean): R<'ledger'> {
  const group =
    books.groupByName(gain ? 'Indirect Incomes' : 'Indirect Expenses') ??
    books.groupByName('Indirect Expenses');
  const data: Ledger = {
    name: FOREX_GAIN_LEDGER,
    groupId: group?.id ?? null,
    openingBalance: 0,
    billWise: false,
    inventoryAffected: false,
    costCentresApplicable: false,
  };
  return { id: newId(), companyId: books.companyId, kind: 'ledger', data, deleted: false, updatedAt: '' };
}

/* ---------------------------------------------------- unrealised gain ---- */

export interface RevalBill {
  name: string;
  date: ISODate;
  forex: number;
  bookValue: number;
  revalued: number;
  difference: number;
}

export interface RevalRow {
  ledgerId: string;
  currencyId: string;
  /** Closing balance in the ledger's currency (signed). */
  forex: number;
  /** Book value in the base currency (signed). */
  bookValue: number;
  /** Rate used (standard rate as on the date). */
  rate: number | null;
  /** forex × rate (signed). */
  revalued: number;
  /** revalued − bookValue: + → gain (the ledger is debited), − → loss. 0 when no rate is set. */
  difference: number;
  /** Bill-wise ledgers: pending bills revalued. */
  bills: RevalBill[];
}

/**
 * Unadjusted Forex Gain/Loss as on a date: every forex ledger revalued at the standard rate
 * of that date (`rates` overrides by currency id). Ledgers with nothing to adjust are left out.
 */
export function unrealisedForex(
  books: Books,
  asOf: ISODate,
  rates: Readonly<Record<string, number>> = {},
): RevalRow[] {
  const out: RevalRow[] = [];
  const ids = books.ledgerIdsByName();
  for (const id of ids) {
    const cid = ledgerCurrencyId(books, id);
    if (!cid) continue;
    const cur = books.currencies.get(cid)!.data;
    const bal = ledgerForexBalance(books, id, asOf);
    const rate = rates[cid] ?? rateOn(cur, asOf, 'standard') ?? lastVoucherRate(books, cid, asOf);
    const revalued = rate ? round2(bal.forex * rate) : bal.rupees;
    const difference = rate ? round2(revalued - bal.rupees) : 0;
    const bills: RevalBill[] = [];
    const l = books.ledgers.get(id)!.data;
    if (l.billWise && books.data.features.billWise && rate) {
      for (const b of pendingForexBills(books, id, asOf)) {
        const rv = round2(b.forex * rate);
        bills.push({
          name: b.name,
          date: b.date,
          forex: b.forex,
          bookValue: b.rupees,
          revalued: rv,
          difference: round2(rv - b.rupees),
        });
      }
    }
    if (!bal.forex && !bal.rupees) continue;
    out.push({
      ledgerId: id,
      currencyId: cid,
      forex: bal.forex,
      bookValue: bal.rupees,
      rate,
      revalued,
      difference,
      bills,
    });
  }
  return out;
}

/**
 * "Adjust Forex Gain/Loss": the Journal that books the unrealised differences. Each forex
 * ledger is debited / credited with its difference (no forex amount, so its forex balance
 * stays); bill-wise ledgers get the difference against each pending bill (Agst Ref) and
 * the rest On Account. The Forex Gain/Loss ledger takes the total on the other side.
 */
export function forexAdjustmentVoucher(
  rows: readonly RevalRow[],
  opts: { date: ISODate; voucherTypeId: string; gainLedgerId: string; number: string; narration?: string },
): Voucher | null {
  const ledgerEntries: LedgerEntry[] = [];
  let total = 0;
  for (const r of rows) {
    const diff = round2(r.difference);
    if (!diff) continue;
    const e: LedgerEntry = { id: newId(), ledgerId: r.ledgerId, amount: diff };
    if (r.bills.length) {
      const allocs: BillAllocation[] = [];
      let used = 0;
      for (const b of r.bills) {
        if (!b.difference) continue;
        allocs.push({
          type: 'agst',
          name: b.name,
          amount: b.difference,
          forex: { currencyId: r.currencyId, amount: 0, rate: r.rate ?? 0 },
        });
        used += b.difference;
      }
      const rest = round2(diff - used);
      if (rest) allocs.push({ type: 'on-account', name: '', amount: rest });
      if (allocs.length) e.billAllocations = allocs;
    }
    ledgerEntries.push(e);
    total += diff;
  }
  total = round2(total);
  if (!ledgerEntries.length) return null;
  if (total)
    ledgerEntries.push({ id: newId(), ledgerId: opts.gainLedgerId, amount: -total, isForexGain: true });
  return {
    voucherTypeId: opts.voucherTypeId,
    number: opts.number,
    date: opts.date,
    mode: 'double-entry',
    partyLedgerId: null,
    ledgerEntries,
    inventoryEntries: [],
    narration: opts.narration ?? `Forex Gain/Loss adjusted as on rates of exchange`,
    createdAt: new Date().toISOString(),
  };
}
