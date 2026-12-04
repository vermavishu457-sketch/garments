/**
 * Financial statements built on Books: Trial Balance, Balance Sheet, Profit & Loss.
 *
 * Every line carries a SIGNED amount (+Dr / −Cr) plus, for statements, a display
 * amount already oriented for its side (liabilities/income positive when Cr).
 * The identities these functions rely on are covered by tests/unit/tally-*.test.ts:
 *   Σ Trial Balance = 0, Assets = Liabilities, P&L net profit flows to the BS.
 */
import { addDays, round2 } from '../format';
import { BALANCE_SHEET_ASSET_ORDER, BALANCE_SHEET_LIABILITY_ORDER } from '../defaults';
import type { ISODate } from '../types';
import type { Books } from './books';

export interface Line {
  /** Stable key for React lists / cursor memory. */
  key: string;
  kind: 'group' | 'ledger' | 'stock' | 'profit-loss' | 'opening-diff' | 'gross' | 'net' | 'stock-opening';
  name: string;
  /** Group / ledger id for drill-down. */
  refId?: string;
  /** Signed +Dr / −Cr. */
  signed: number;
  /** Amount oriented for its column/side (what Tally prints). */
  display: number;
  /** Sub-lines (detailed mode / Alt+F1). */
  children?: Line[];
}

/* ------------------------------------------------------------ trial balance */

export interface TrialBalance {
  lines: Line[];
  totalDebit: number;
  totalCredit: number;
}

/** Group-wise Trial Balance for a period (closing balances). */
export function trialBalance(books: Books, from: ISODate, to: ISODate): TrialBalance {
  const lines: Line[] = [];
  for (const id of books.groupChildren.get('') ?? []) {
    const g = books.groups.get(id)!;
    const signed = books.groupPeriod(id, from, to).closing;
    if (signed === 0 && books.ledgersUnder(id).length === 0) continue;
    lines.push({ key: id, kind: 'group', name: g.data.name, refId: id, signed, display: signed });
  }
  // Ledgers directly under "Primary" other than Profit & Loss (rare, but allowed).
  for (const lid of books.groupLedgers.get('') ?? []) {
    const l = books.ledgers.get(lid)!;
    if (l.data.special === 'profit-loss') continue;
    const signed = books.ledgerPeriod(lid, from, to).closing;
    if (signed)
      lines.push({ key: lid, kind: 'ledger', name: l.data.name, refId: lid, signed, display: signed });
  }
  const pl = books.profitLossLedger();
  const plSigned = round2(
    (pl ? books.ledgerBalance(pl.id, to) : 0) -
      (from > books.booksFrom ? books.profitAndLoss(books.booksFrom, addDays(from, -1)).netProfit : 0),
  );
  if (plSigned) {
    lines.push({
      key: 'pl',
      kind: 'profit-loss',
      name: 'Profit & Loss A/c',
      refId: pl?.id,
      signed: plSigned,
      display: plSigned,
    });
  }
  const openingStock = books.openingStock(from);
  if (openingStock) {
    lines.push({
      key: 'opening-stock',
      kind: 'stock-opening',
      name: 'Opening Stock',
      signed: openingStock,
      display: openingStock,
    });
  }
  const diff = books.openingDifference();
  if (diff) {
    lines.push({
      key: 'diff',
      kind: 'opening-diff',
      name: 'Diff. in Opening Balances',
      signed: -diff,
      display: -diff,
    });
  }
  sortPrimary(lines, books);
  let totalDebit = 0;
  let totalCredit = 0;
  for (const l of lines) {
    if (l.signed > 0) totalDebit += l.signed;
    else totalCredit -= l.signed;
  }
  return { lines, totalDebit: round2(totalDebit), totalCredit: round2(totalCredit) };
}

function sortPrimary(lines: Line[], books: Books): void {
  const rank = (l: Line) => {
    if (l.kind === 'profit-loss') return 1000;
    if (l.kind === 'stock-opening') return 1001;
    if (l.kind === 'opening-diff') return 1002;
    const g = l.refId ? books.groups.get(l.refId) : undefined;
    return g?.data.order ?? 500;
  };
  // Tally lists primary groups alphabetically in the Trial Balance; specials at the end.
  lines.sort((a, b) => {
    const ra = rank(a) >= 1000 ? rank(a) : 0;
    const rb = rank(b) >= 1000 ? rank(b) : 0;
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name);
  });
}

/* ------------------------------------------------------------ child lines */

/** Sub-groups and ledgers of a group with their closing balances (for drill-down / detailed mode). */
export function groupChildrenLines(
  books: Books,
  groupId: string,
  from: ISODate,
  to: ISODate,
  orient: 1 | -1 = 1,
  opts: { includeZero?: boolean } = {},
): Line[] {
  const out: Line[] = [];
  for (const id of books.groupChildren.get(groupId) ?? []) {
    const g = books.groups.get(id)!;
    const signed = books.groupPeriod(id, from, to).closing;
    if (!signed && !opts.includeZero) continue;
    out.push({
      key: id,
      kind: 'group',
      name: g.data.name,
      refId: id,
      signed,
      display: round2(signed * orient),
    });
  }
  for (const id of books.groupLedgers.get(groupId) ?? []) {
    const l = books.ledgers.get(id)!;
    const signed = books.statementBalance(id, from, to).closing;
    if (!signed && !opts.includeZero) continue;
    out.push({
      key: id,
      kind: 'ledger',
      name: l.data.name,
      refId: id,
      signed,
      display: round2(signed * orient),
    });
  }
  return out;
}

/* ------------------------------------------------------------ balance sheet */

export interface BalanceSheet {
  liabilities: Line[];
  assets: Line[];
  totalLiabilities: number;
  totalAssets: number;
}

/**
 * Balance Sheet as at `to`. `from` is the start of the current period (it only
 * decides how the Profit & Loss A/c line splits into Opening Balance / Current Period).
 */
export function balanceSheet(books: Books, from: ISODate, to: ISODate): BalanceSheet {
  const liabilities: Line[] = [];
  const assets: Line[] = [];

  const primaries = (books.groupChildren.get('') ?? []).map((id) => books.groups.get(id)!);
  const ordered = (order: string[], nature: 'liabilities' | 'assets') => {
    const list = primaries.filter((g) => g.data.nature === nature);
    return list.sort((a, b) => {
      const ia = order.indexOf(a.data.name);
      const ib = order.indexOf(b.data.name);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.data.name.localeCompare(b.data.name);
    });
  };

  for (const g of ordered(BALANCE_SHEET_LIABILITY_ORDER, 'liabilities')) {
    const signed = books.groupPeriod(g.id, from, to).closing;
    if (!signed && books.ledgersUnder(g.id).length === 0) continue;
    liabilities.push({
      key: g.id,
      kind: 'group',
      name: g.data.name,
      refId: g.id,
      signed,
      display: round2(-signed),
      children: groupChildrenLines(books, g.id, from, to, -1),
    });
  }

  // Profit & Loss A/c: accumulated profit shown on the liabilities side.
  const plTotal = books.profitLossBalance(to);
  const plOpening = books.profitLossBalance(addDays(from, -1));
  const plCurrent = round2(plTotal - plOpening);
  const pl = books.profitLossLedger();
  if (plTotal || plOpening || plCurrent) {
    liabilities.push({
      key: 'pl',
      kind: 'profit-loss',
      name: 'Profit & Loss A/c',
      refId: pl?.id,
      signed: plTotal,
      display: round2(-plTotal),
      children: [
        {
          key: 'pl-open',
          kind: 'profit-loss',
          name: 'Opening Balance',
          signed: plOpening,
          display: round2(-plOpening),
        },
        {
          key: 'pl-cur',
          kind: 'profit-loss',
          name: 'Current Period',
          signed: plCurrent,
          display: round2(-plCurrent),
        },
      ],
    });
  }

  for (const g of ordered(BALANCE_SHEET_ASSET_ORDER, 'assets')) {
    const signed0 = books.groupPeriod(g.id, from, to).closing;
    const children = groupChildrenLines(books, g.id, from, to, 1);
    let signed = signed0;
    if (g.data.name === 'Current Assets') {
      const stock = books.closingStock(to);
      if (stock) {
        children.unshift({
          key: 'closing-stock',
          kind: 'stock',
          name: 'Closing Stock',
          signed: stock,
          display: stock,
        });
        signed = round2(signed + stock);
      }
    }
    if (!signed && books.ledgersUnder(g.id).length === 0 && children.length === 0) continue;
    assets.push({
      key: g.id,
      kind: 'group',
      name: g.data.name,
      refId: g.id,
      signed,
      display: signed,
      children,
    });
  }

  const diff = books.openingDifference();
  if (diff > 0) {
    liabilities.push({
      key: 'diff',
      kind: 'opening-diff',
      name: 'Diff. in Opening Balances',
      signed: -diff,
      display: diff,
    });
  } else if (diff < 0) {
    assets.push({
      key: 'diff',
      kind: 'opening-diff',
      name: 'Diff. in Opening Balances',
      signed: -diff,
      display: -diff,
    });
  }

  const totalLiabilities = round2(liabilities.reduce((s, l) => s + l.display, 0));
  const totalAssets = round2(assets.reduce((s, l) => s + l.display, 0));
  return { liabilities, assets, totalLiabilities, totalAssets };
}

/* ----------------------------------------------------------- profit & loss */

export interface ProfitAndLoss {
  /** Trading part, debit side: Opening Stock, Purchase Accounts, Direct Expenses (+ Gross Profit c/o). */
  tradingDr: Line[];
  /** Trading part, credit side: Sales Accounts, Direct Incomes, Closing Stock (+ Gross Loss c/o). */
  tradingCr: Line[];
  /** Total of each trading side (they are equal). */
  tradingTotal: number;
  /** P&L part, debit side: Gross Loss b/f, Indirect Expenses, Nett Profit. */
  plDr: Line[];
  /** P&L part, credit side: Gross Profit b/f, Indirect Incomes, Nett Loss. */
  plCr: Line[];
  plTotal: number;
  grossProfit: number;
  netProfit: number;
  openingStock: number;
  closingStock: number;
}

export function profitAndLoss(books: Books, from: ISODate, to: ISODate): ProfitAndLoss {
  const summary = books.profitAndLoss(from, to);
  const primaries = (books.groupChildren.get('') ?? []).map((id) => books.groups.get(id)!);
  const line = (gId: string, orient: 1 | -1): Line => {
    const g = books.groups.get(gId)!;
    const signed = books.groupPeriod(gId, from, to).closing;
    return {
      key: gId,
      kind: 'group',
      name: g.data.name,
      refId: gId,
      signed,
      display: round2(signed * orient),
      children: groupChildrenLines(books, gId, from, to, orient),
    };
  };
  const has = (gId: string) => books.ledgersUnder(gId).length > 0;
  const named = (name: string) => primaries.find((g) => g.data.name === name);

  const tradingDr: Line[] = [];
  const tradingCr: Line[] = [];
  const plDr: Line[] = [];
  const plCr: Line[] = [];

  if (summary.openingStock) {
    tradingDr.push({
      key: 'opening-stock',
      kind: 'stock',
      name: 'Opening Stock',
      signed: summary.openingStock,
      display: summary.openingStock,
    });
  }
  // Gross-profit groups: expenses on the Dr side, incomes on the Cr side.
  const gpExpenseOrder = ['Purchase Accounts', 'Direct Expenses'];
  const gpIncomeOrder = ['Sales Accounts', 'Direct Incomes'];
  for (const name of gpExpenseOrder) {
    const g = named(name);
    if (g && has(g.id)) tradingDr.push(line(g.id, 1));
  }
  for (const g of primaries) {
    if (
      g.data.affectsGrossProfit &&
      g.data.nature === 'expenses' &&
      !gpExpenseOrder.includes(g.data.name) &&
      has(g.id)
    )
      tradingDr.push(line(g.id, 1));
  }
  for (const name of gpIncomeOrder) {
    const g = named(name);
    if (g && has(g.id)) tradingCr.push(line(g.id, -1));
  }
  for (const g of primaries) {
    if (
      g.data.affectsGrossProfit &&
      g.data.nature === 'income' &&
      !gpIncomeOrder.includes(g.data.name) &&
      has(g.id)
    )
      tradingCr.push(line(g.id, -1));
  }
  if (summary.closingStock) {
    tradingCr.push({
      key: 'closing-stock',
      kind: 'stock',
      name: 'Closing Stock',
      signed: -summary.closingStock,
      display: summary.closingStock,
    });
  }

  const gp = summary.grossProfit;
  if (gp > 0)
    tradingDr.push({ key: 'gp-co', kind: 'gross', name: 'Gross Profit c/o', signed: -gp, display: gp });
  if (gp < 0)
    tradingCr.push({ key: 'gl-co', kind: 'gross', name: 'Gross Loss c/o', signed: -gp, display: -gp });
  const tradingTotal = round2(Math.max(sum(tradingDr), sum(tradingCr)));

  if (gp < 0) plDr.push({ key: 'gl-bf', kind: 'gross', name: 'Gross Loss b/f', signed: -gp, display: -gp });
  if (gp > 0) plCr.push({ key: 'gp-bf', kind: 'gross', name: 'Gross Profit b/f', signed: -gp, display: gp });
  for (const g of primaries) {
    if (g.data.affectsGrossProfit || !has(g.id)) continue;
    if (g.data.nature === 'expenses') plDr.push(line(g.id, 1));
    if (g.data.nature === 'income') plCr.push(line(g.id, -1));
  }
  const np = summary.netProfit;
  if (np > 0) plDr.push({ key: 'np', kind: 'net', name: 'Nett Profit', signed: -np, display: np });
  if (np < 0) plCr.push({ key: 'nl', kind: 'net', name: 'Nett Loss', signed: -np, display: -np });
  const plTotal = round2(Math.max(sum(plDr), sum(plCr)));

  return {
    tradingDr,
    tradingCr,
    tradingTotal,
    plDr,
    plCr,
    plTotal,
    grossProfit: gp,
    netProfit: np,
    openingStock: summary.openingStock,
    closingStock: summary.closingStock,
  };
}

function sum(lines: Line[]): number {
  return round2(lines.reduce((s, l) => s + l.display, 0));
}
