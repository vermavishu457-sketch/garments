import { describe, expect, it } from 'vitest';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import { balanceSheet, profitAndLoss, trialBalance } from '@/lib/tally/engine/statements';
import { newId } from '@/lib/tally/ids';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { Ledger, TallyRecord, Voucher } from '@/lib/tally/types';
import {
  flowModel,
  groupTable,
  groupVouchers,
  ledgerOpeningAt,
  ledgerVouchers,
  monthlySummary,
  ratioModel,
  trialTable,
  fyStartOf,
} from '@/components/tally/screens/reports-financial/model';

async function setup(opts: { inventory?: boolean } = {}) {
  const store = new TallyStore();
  await store.open(`stmt-${newId()}`, { db: memoryDb() });
  const company = defaultCompany({
    name: 'Stmt Garments',
    fyStart: '2026-04-01',
    state: 'Maharashtra',
    features: { integrateInventory: opts.inventory ?? true } as never,
  });
  const records = seedCompany(company);
  store.putMany(records);
  const companyId = records[0]!.id;
  const books0 = getBooks(store, companyId);
  const gid = (name: string) => books0.groupByName(name)!.id;
  const vt = (name: string) => [...books0.voucherTypes.values()].find((v) => v.data.name === name)!.id;
  const cash = [...books0.ledgers.values()].find((l) => l.data.name === 'Cash')!.id;
  const godown = [...books0.godowns.values()][0]!.id;
  let n = 0;

  const ledger = (name: string, group: string, extra: Partial<Ledger> = {}) => {
    const rec: TallyRecord<'ledger'> = {
      id: newId(),
      companyId,
      kind: 'ledger',
      deleted: false,
      updatedAt: '',
      data: {
        name,
        groupId: gid(group),
        openingBalance: 0,
        billWise: false,
        inventoryAffected: false,
        costCentresApplicable: false,
        ...extra,
      },
    };
    store.put(rec);
    return rec.id;
  };
  const voucher = (type: string, date: string, entries: [string, number][], extra: Partial<Voucher> = {}) => {
    const id = newId();
    store.put({
      id,
      companyId,
      kind: 'voucher',
      deleted: false,
      updatedAt: '',
      data: {
        voucherTypeId: vt(type),
        number: String(++n),
        date,
        mode: 'double-entry',
        ledgerEntries: entries.map(([ledgerId, amount]) => ({ id: newId(), ledgerId, amount })),
        inventoryEntries: [],
        ...extra,
      },
    });
    return id;
  };
  const item = (name: string, openingQty: number, openingRate: number) => {
    const unit = newId();
    store.put({
      id: unit,
      companyId,
      kind: 'unit',
      deleted: false,
      updatedAt: '',
      data: { type: 'simple', symbol: 'Pcs', decimals: 0 },
    });
    const id = newId();
    store.put({
      id,
      companyId,
      kind: 'stockItem',
      deleted: false,
      updatedAt: '',
      data: {
        name,
        groupId: null,
        categoryId: null,
        unitId: unit,
        gstApplicable: false,
        costingMethod: 'avg',
        marketValuation: 'avg-price',
        openingQty,
        openingRate,
        openingValue: openingQty * openingRate,
        openingGodownId: godown,
      },
    });
    return id;
  };
  const invoice = (
    type: 'Sales' | 'Purchase',
    date: string,
    itemId: string,
    qty: number,
    rate: number,
    party: string,
    account: string,
  ) => {
    const amount = qty * rate;
    const sign = type === 'Purchase' ? 1 : -1;
    return voucher(
      type,
      date,
      [
        [party, -sign * amount],
        [account, sign * amount],
      ],
      {
        mode: 'item-invoice',
        partyLedgerId: party,
        inventoryEntries: [
          {
            id: newId(),
            stockItemId: itemId,
            godownId: godown,
            qty,
            rate,
            amount,
            inward: type === 'Purchase',
            ledgerId: account,
          },
        ],
      },
    );
  };
  return {
    store,
    companyId,
    ledger,
    voucher,
    item,
    invoice,
    cash,
    gid,
    books: () => getBooks(store, companyId),
  };
}

const FY1 = ['2026-04-01', '2027-03-31'] as const;
const FY2 = ['2027-04-01', '2028-03-31'] as const;

/** Check every identity the financial reports rely on, for one period. */
function checkIdentities(books: ReturnType<typeof getBooks>, from: string, to: string) {
  const tb = trialBalance(books, from, to);
  expect(tb.totalDebit).toBe(tb.totalCredit);
  const table = trialTable(books, from, to);
  expect(table.total.grossDr).toBe(table.total.grossCr);
  expect(table.total.closing).toBe(0);
  expect(table.total.opening).toBe(0);
  expect(table.total.debit).toBe(table.total.credit);
  const lw = trialTable(books, from, to, { ledgerWise: true });
  expect(lw.total.grossDr).toBe(lw.total.grossCr);
  expect(lw.total.grossDr).toBe(table.total.grossDr);

  const bs = balanceSheet(books, from, to);
  expect(bs.totalAssets).toBe(bs.totalLiabilities);
  const pl = profitAndLoss(books, from, to);
  const plLine = bs.liabilities.find((l) => l.kind === 'profit-loss');
  const current = plLine?.children?.find((c) => c.key === 'pl-cur')?.display ?? 0;
  expect(current).toBe(pl.netProfit);
  // Both halves of each P&L part add up.
  const sum = (ls: { display: number }[]) => Math.round(ls.reduce((s, l) => s + l.display, 0) * 100) / 100;
  expect(sum(pl.tradingDr)).toBe(sum(pl.tradingCr));
  expect(sum(pl.plDr)).toBe(sum(pl.plCr));
  // Drilling into any statement group shows lines that add up to the amount drilled from.
  for (const l of [
    ...bs.liabilities,
    ...bs.assets,
    ...pl.tradingDr,
    ...pl.tradingCr,
    ...pl.plDr,
    ...pl.plCr,
  ]) {
    if (l.kind !== 'group' || !l.refId) continue;
    expect(groupTable(books, l.refId, from, to).total.closing).toBe(l.signed);
  }
  // Trial Balance group lines open into Group Summaries with the same gross Dr / Cr.
  for (const r of table.rows) {
    if (r.kind !== 'group' || !r.refId || r.children.some((c) => c.kind === 'stock-opening')) continue;
    const gs = groupTable(books, r.refId, from, to, { stock: 'opening' });
    expect([gs.total.grossDr, gs.total.grossCr]).toEqual([r.grossDr, r.grossCr]);
  }
  return { tb, table, bs, pl };
}

describe('financial statements', () => {
  it('balances across several months with opening balances and a difference in opening balances', async () => {
    const t = await setup({ inventory: false });
    const capital = t.ledger('Owner Capital', 'Capital Account', { openingBalance: -200000 });
    const bank = t.ledger('HDFC Bank', 'Bank Accounts', { openingBalance: 150000 });
    const debtor = t.ledger('Shree Traders', 'Sundry Debtors', { openingBalance: 30000 });
    const creditor = t.ledger('Mills Ltd', 'Sundry Creditors');
    const sales = t.ledger('Sales', 'Sales Accounts');
    const purchase = t.ledger('Purchase', 'Purchase Accounts');
    const rent = t.ledger('Rent', 'Indirect Expenses');
    const interest = t.ledger('Interest Received', 'Indirect Incomes');
    void capital;
    t.voucher('Sales', '2026-04-10', [
      [debtor, 50000],
      [sales, -50000],
    ]);
    t.voucher('Purchase', '2026-05-12', [
      [purchase, 30000],
      [creditor, -30000],
    ]);
    t.voucher('Payment', '2026-06-01', [
      [rent, 6000],
      [bank, -6000],
    ]);
    t.voucher('Receipt', '2026-07-15', [
      [bank, 40000],
      [debtor, -40000],
    ]);
    t.voucher('Payment', '2026-08-20', [
      [creditor, 25000],
      [bank, -25000],
    ]);
    t.voucher('Receipt', '2026-09-30', [
      [bank, 1500],
      [interest, -1500],
    ]);
    t.voucher('Contra', '2026-10-01', [
      [t.cash, 5000],
      [bank, -5000],
    ]);
    const books = t.books();
    expect(books.openingDifference()).toBe(-20000);

    const { table, bs, pl } = checkIdentities(books, ...FY1);
    expect(pl.grossProfit).toBe(20000);
    expect(pl.netProfit).toBe(15500);
    // Difference in opening balances goes to the assets side when Cr is short.
    expect(bs.assets.some((l) => l.kind === 'opening-diff' && l.display === 20000)).toBe(true);
    // Trial balance groups show gross Dr / Cr.
    const ca = table.rows.find((r) => r.name === 'Current Assets')!;
    expect(ca.grossDr).toBe(150000 - 6000 + 40000 - 25000 + 1500 - 5000 + 5000 + (30000 + 50000 - 40000));
    expect(table.rows.at(-1)!.kind).toBe('opening-diff');

    // Mid-year periods keep every identity (accumulated profit moves to the P&L A/c line).
    checkIdentities(books, '2026-06-01', '2026-09-30');
    checkIdentities(books, '2026-04-01', '2026-04-30');
    const mid = trialTable(books, '2026-06-01', '2026-09-30');
    const plRow = mid.rows.find((r) => r.kind === 'profit-loss')!;
    expect(plRow.opening).toBe(-20000); // profit of Apr–May (50,000 − 30,000)
  });

  it('values stock and keeps statements balanced with an opening stock', async () => {
    const t = await setup({ inventory: true });
    const shirt = t.item('Shirt', 10, 100); // opening stock 1,000
    const capital = t.ledger('Capital', 'Capital Account', { openingBalance: -6000 });
    void capital;
    t.voucher('Journal', '2026-04-01', [
      [t.cash, 5000],
      [t.ledger('Opening Adj', 'Suspense A/c'), -5000],
    ]);
    const sales = t.ledger('Sales', 'Sales Accounts');
    const purchase = t.ledger('Purchase', 'Purchase Accounts');
    const wages = t.ledger('Wages', 'Direct Expenses');
    t.invoice('Purchase', '2026-05-01', shirt, 10, 120, t.cash, purchase);
    t.invoice('Sales', '2026-06-02', shirt, 15, 200, t.cash, sales);
    t.voucher('Payment', '2026-06-10', [
      [wages, 300],
      [t.cash, -300],
    ]);
    const books = t.books();
    expect(books.openingDifference()).toBe(1000 - 6000 + 0);

    const { pl, bs, table } = checkIdentities(books, ...FY1);
    // Sales 3000 + closing 550 − opening 1000 − purchase 1200 − wages 300 = 1050
    expect(pl.closingStock).toBe(550);
    expect(pl.grossProfit).toBe(1050);
    expect(pl.netProfit).toBe(1050);
    const ca = bs.assets.find((l) => l.name === 'Current Assets')!;
    expect(ca.children?.[0]?.name).toBe('Closing Stock');
    // Opening stock is folded into Current Assets in the Trial Balance.
    const caRow = table.rows.find((r) => r.name === 'Current Assets')!;
    expect(caRow.children[0]!.name).toBe('Opening Stock');
    expect(caRow.children[0]!.closing).toBe(1000);
    // Group summary of Current Assets from the Balance Sheet shows Closing Stock.
    const gs = groupTable(books, caRow.refId!, ...FY1);
    expect(gs.rows[0]!.name).toBe('Closing Stock');
    expect(gs.total.closing).toBe(ca.display);

    // A later period starts with the stock valued at the end of the previous day.
    checkIdentities(books, '2026-06-01', '2026-06-30');
    expect(books.openingStock('2026-06-01')).toBe(books.closingStock('2026-05-31'));
  });

  it('carries the first year profit into the second financial year', async () => {
    const t = await setup({ inventory: false });
    const capital = t.ledger('Capital', 'Capital Account', { openingBalance: -100000 });
    const bank = t.ledger('Axis Bank', 'Bank Accounts', { openingBalance: 100000 });
    const sales = t.ledger('Sales', 'Sales Accounts');
    const salary = t.ledger('Salary', 'Indirect Expenses');
    void capital;
    t.voucher('Receipt', '2026-08-01', [
      [bank, 80000],
      [sales, -80000],
    ]);
    t.voucher('Payment', '2026-09-01', [
      [salary, 30000],
      [bank, -30000],
    ]);
    t.voucher('Receipt', '2027-05-01', [
      [bank, 25000],
      [sales, -25000],
    ]);
    t.voucher('Payment', '2027-06-01', [
      [salary, 10000],
      [bank, -10000],
    ]);
    const books = t.books();

    const y1 = checkIdentities(books, ...FY1);
    expect(y1.pl.netProfit).toBe(50000);
    const y2 = checkIdentities(books, ...FY2);
    expect(y2.pl.netProfit).toBe(15000);
    const plLine = y2.bs.liabilities.find((l) => l.kind === 'profit-loss')!;
    expect(plLine.children!.find((c) => c.key === 'pl-open')!.display).toBe(50000);
    expect(plLine.display).toBe(65000);
    // Revenue ledgers restart every financial year; balance sheet ledgers carry forward.
    expect(fyStartOf(books, '2027-06-15')).toBe('2027-04-01');
    expect(ledgerOpeningAt(books, sales, '2027-04-01')).toBe(0);
    expect(ledgerOpeningAt(books, sales, '2027-06-01')).toBe(-25000);
    expect(ledgerOpeningAt(books, bank, '2027-04-01')).toBe(150000);
    // The P&L A/c line of the FY2 trial balance holds the FY1 profit as its opening.
    const tb2 = trialTable(books, ...FY2);
    expect(tb2.rows.find((r) => r.kind === 'profit-loss')!.opening).toBe(-50000);
    // A period spanning both years.
    checkIdentities(books, '2026-04-01', '2028-03-31');
  });

  it('builds ledger vouchers, group vouchers and the monthly summary consistently', async () => {
    const t = await setup({ inventory: false });
    const debtor = t.ledger('Ravi & Co', 'Sundry Debtors', { openingBalance: 10000 });
    const debtor2 = t.ledger('Asha Stores', 'Sundry Debtors');
    const sales = t.ledger('Sales', 'Sales Accounts');
    const cgst = t.ledger('CGST', 'Duties & Taxes');
    const sgst = t.ledger('SGST', 'Duties & Taxes');
    const bank = t.ledger('Kotak Bank', 'Bank Accounts');
    const v1 = t.voucher(
      'Sales',
      '2026-04-05',
      [
        [debtor, 11800],
        [sales, -10000],
        [cgst, -900],
        [sgst, -900],
      ],
      { partyLedgerId: debtor },
    );
    t.voucher('Receipt', '2026-05-07', [
      [bank, 15000],
      [debtor, -15000],
    ]);
    t.voucher('Sales', '2026-05-09', [
      [debtor2, 5000],
      [sales, -5000],
    ]);
    t.voucher('Journal', '2026-06-01', [
      [debtor, 100],
      [debtor2, 100],
      [sales, -200],
    ]);
    const books = t.books();

    const lv = ledgerVouchers(books, debtor, ...FY1);
    expect(lv.opening).toBe(10000);
    expect(lv.lines.map((l) => l.particulars)).toEqual(['Sales', 'Kotak Bank', 'Sales']);
    expect(lv.lines[0]!.voucherId).toBe(v1);
    expect(lv.debit).toBe(11900);
    expect(lv.credit).toBe(15000);
    expect(lv.closing).toBe(books.ledgerBalance(debtor, FY1[1]));
    expect(lv.lines.at(-1)!.balance).toBe(lv.closing);

    const salesLv = ledgerVouchers(books, sales, ...FY1);
    expect(salesLv.lines[2]!.particulars).toBe('(as per details)');

    const gv = groupVouchers(books, t.gid('Sundry Debtors'), ...FY1);
    expect(gv.opening).toBe(10000);
    expect(gv.lines.length).toBe(5);
    expect(gv.closing).toBe(round(lv.closing + books.ledgerBalance(debtor2, FY1[1])));

    const ms = monthlySummary(books, { ledgerId: debtor }, ...FY1);
    expect(ms.months.length).toBe(12);
    expect(ms.months[0]!.debit).toBe(11800);
    expect(ms.months[1]!.credit).toBe(15000);
    expect(ms.months[1]!.closing).toBe(books.ledgerBalance(debtor, '2026-05-31'));
    expect(ms.closing).toBe(lv.closing);

    // A period that starts later opens with the balance up to the previous day.
    const later = ledgerVouchers(books, debtor, '2026-05-01', '2026-05-31');
    expect(later.opening).toBe(21800);
    expect(later.closing).toBe(6800);
  });

  it('computes cash flow, funds flow and ratios', async () => {
    const t = await setup({ inventory: false });
    const capital = t.ledger('Capital', 'Capital Account', { openingBalance: -50000 });
    const bank = t.ledger('SBI', 'Bank Accounts', { openingBalance: 50000 });
    const debtor = t.ledger('Kiran', 'Sundry Debtors');
    const sales = t.ledger('Sales', 'Sales Accounts');
    const rent = t.ledger('Rent', 'Indirect Expenses');
    const loan = t.ledger('Term Loan', 'Secured Loans');
    void capital;
    t.voucher('Sales', '2026-04-03', [
      [debtor, 40000],
      [sales, -40000],
    ]);
    t.voucher('Receipt', '2026-04-20', [
      [bank, 30000],
      [debtor, -30000],
    ]);
    t.voucher('Payment', '2026-05-02', [
      [rent, 8000],
      [bank, -8000],
    ]);
    t.voucher('Receipt', '2026-05-15', [
      [bank, 20000],
      [loan, -20000],
    ]);
    t.voucher('Contra', '2026-05-20', [
      [t.cash, 1000],
      [bank, -1000],
    ]);
    const books = t.books();

    const cf = flowModel(books, 'cash', ...FY1);
    expect(cf.months[0]!.inflow).toBe(30000);
    expect(cf.months[1]!.inflow).toBe(20000);
    expect(cf.months[1]!.outflow).toBe(8000); // the contra transfer is not a flow
    const cashNow = books.ledgerBalance(bank, FY1[1]) + books.ledgerBalance(t.cash, FY1[1]);
    expect(cf.net).toBe(cashNow - 50000);

    const ff = flowModel(books, 'funds', ...FY1);
    // Funds (working capital) grow by the sale and the loan, shrink by rent.
    expect(ff.inflow).toBe(60000);
    expect(ff.outflow).toBe(8000);

    const r = ratioModel(books, ...FY1, '2027-03-31');
    expect(r.sales).toBe(40000);
    expect(r.netProfit).toBe(32000);
    expect(r.workingCapital).toBe(round(50000 + 30000 - 8000 + 20000 + 10000));
    expect(r.currentRatio).toBeNull(); // no current liabilities
    expect(r.debtEquity).toBeCloseTo(20000 / (50000 + 32000), 6);
    expect(r.gpPct).toBe(100);
    expect(r.npPct).toBe(80);
    expect(r.operatingCostPct).toBe(20);
  });
});

function round(n: number) {
  return Math.round(n * 100) / 100;
}
