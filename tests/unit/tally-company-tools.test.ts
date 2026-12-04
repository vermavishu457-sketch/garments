/**
 * Company tools (lib/tally/engine/consolidate.ts): Group Company consolidation, Split
 * Company Data carry-forward, Create Company from existing masters, and POS invoice
 * postings (components/tally/screens/company-tools/pos.ts).
 */
import { describe, expect, it } from 'vitest';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks, type Books } from '@/lib/tally/engine/books';
import { pendingBills } from '@/lib/tally/engine/bills';
import {
  closingAllocations,
  companyFromMasters,
  consolidatedBalanceSheet,
  consolidatedGroupSummary,
  consolidatedProfitAndLoss,
  consolidatedTrialBalance,
  fyStartFor,
  groupMembers,
  membersWithLedger,
  splitCompany,
  splitProblem,
} from '@/lib/tally/engine/consolidate';
import { itemBatches } from '@/lib/tally/engine/stock-adv';
import { balanceSheet, trialBalance } from '@/lib/tally/engine/statements';
import { addDays, round2 } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import { createSampleCompany } from '@/lib/tally/sample';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { Company, Ledger, StockItem, TallyRecord, Voucher } from '@/lib/tally/types';
import {
  buildPosVoucher,
  posCashPart,
  posRegister,
  posTotals,
} from '@/components/tally/screens/company-tools/pos';

async function newStore() {
  const store = new TallyStore();
  await store.open('test', { db: memoryDb() });
  return store;
}

/** A small hand-checked company: capital, cash sale, credit sale, expenses, stock in two godowns/batches. */
function smallCompany(store: TallyStore, name: string, scale = 1) {
  const company = defaultCompany({ name, fyStart: '2026-04-01', state: 'Maharashtra' });
  company.features = {
    ...company.features,
    inventory: true,
    integrateInventory: true,
    billWise: true,
    batches: true,
    multipleGodowns: true,
  };
  const records = seedCompany(company);
  store.putMany(records);
  const companyId = records[0]!.id;
  const b0 = getBooks(store, companyId);
  const gid = (g: string) => b0.groupByName(g)!.id;
  const vt = (t: string) => [...b0.voucherTypes.values()].find((v) => v.data.name === t)!.id;
  const rec = <K extends TallyRecord['kind']>(kind: K, data: TallyRecord<K>['data']): string => {
    const id = newId();
    store.put({ id, companyId, kind, data, deleted: false, updatedAt: '' } as TallyRecord);
    return id;
  };
  const ledger = (n: string, g: string, extra: Partial<Ledger> = {}) =>
    rec('ledger', {
      name: n,
      groupId: gid(g),
      openingBalance: 0,
      billWise: false,
      inventoryAffected: false,
      costCentresApplicable: false,
      ...extra,
    });
  const cash = [...b0.ledgers.values()].find((l) => l.data.special === 'cash')!.id;
  const capital = ledger('Capital', 'Capital Account', { openingBalance: -100000 * scale });
  const bank = ledger('HDFC Bank', 'Bank Accounts', { openingBalance: 60000 * scale });
  const sales = ledger('Sales', 'Sales Accounts', { inventoryAffected: true });
  const purchase = ledger('Purchase', 'Purchase Accounts', { inventoryAffected: true });
  const rent = ledger('Rent', 'Indirect Expenses');
  const debtor = ledger('Mehta Traders', 'Sundry Debtors', {
    billWise: true,
    openingBalance: 15000 * scale,
    openingBills: [{ name: 'OB/1', date: '2026-03-20', amount: 15000 * scale }],
  });
  const unit = rec('unit', { type: 'simple', symbol: 'Pcs', decimals: 0 });
  const main = [...b0.godowns.values()][0]?.id ?? null;
  const shop = rec('godown', { name: 'Shop', parentId: null });
  const item = rec('stockItem', {
    name: 'Shirt',
    groupId: null,
    categoryId: null,
    unitId: unit,
    gstApplicable: false,
    costingMethod: 'avg',
    marketValuation: 'avg-price',
    batchWise: true,
    openingQty: 100,
    openingRate: 250 * scale,
    openingValue: 25000 * scale,
    openingGodownId: main,
    openingBatch: 'B1',
  } as StockItem);
  // Opening TB: capital −100000, bank 60000, debtor 15000, stock 25000 → agrees.
  let n = 0;
  const voucher = (type: string, date: string, entries: [string, number][], extra: Partial<Voucher> = {}) =>
    rec('voucher', {
      voucherTypeId: vt(type),
      number: String(++n),
      date,
      mode: 'double-entry',
      ledgerEntries: entries.map(([ledgerId, amount]) => ({ id: newId(), ledgerId, amount })),
      inventoryEntries: [],
      ...extra,
    } as Voucher);
  const inv = (
    qty: number,
    rate: number,
    inward: boolean,
    godownId: string | null,
    batch: string,
    ledgerId: string,
  ) => ({
    id: newId(),
    stockItemId: item,
    godownId,
    batch,
    qty,
    rate,
    amount: round2(qty * rate),
    inward,
    ledgerId,
  });
  // Purchase 50 pcs @ 280 into the shop, batch B2 (cash).
  voucher(
    'Purchase',
    '2026-05-10',
    [
      [purchase, 14000 * scale],
      [cash, -14000 * scale],
    ],
    {
      mode: 'item-invoice',
      inventoryEntries: [inv(50, 280 * scale, true, shop, 'B2', purchase)],
    },
  );
  // Credit sale: 30 from main/B1 + 10 from shop/B2 @ 500 to Mehta, bill INV/1.
  voucher(
    'Sales',
    '2026-06-15',
    [
      [debtor, 20000 * scale],
      [sales, -20000 * scale],
    ],
    {
      mode: 'item-invoice',
      partyLedgerId: debtor,
      inventoryEntries: [
        inv(30, 500 * scale, false, main, 'B1', sales),
        inv(10, 500 * scale, false, shop, 'B2', sales),
      ],
    },
  );
  // Receipt against the opening bill (part).
  const r = voucher('Receipt', '2026-07-01', [
    [bank, 10000 * scale],
    [debtor, -10000 * scale],
  ]);
  const rv = store.get<'voucher'>(r)!;
  rv.data.ledgerEntries[1]!.billAllocations = [{ type: 'agst', name: 'OB/1', amount: -10000 * scale }];
  store.put(rv);
  const sv = [...store.list(companyId, 'voucher')].find((v) => v.data.date === '2026-06-15')!;
  sv.data.ledgerEntries[0]!.billAllocations = [
    { type: 'new', name: 'INV/1', amount: 20000 * scale, creditDays: 30 },
  ];
  store.put(sv);
  voucher('Payment', '2026-08-31', [
    [rent, 5000 * scale],
    [cash, -5000 * scale],
  ]);
  // After the split date: another sale.
  voucher(
    'Sales',
    '2026-10-05',
    [
      [debtor, 5000 * scale],
      [sales, -5000 * scale],
    ],
    { mode: 'item-invoice', inventoryEntries: [inv(10, 500 * scale, false, main, 'B1', sales)] },
  );
  return { companyId, ledgers: { cash, capital, bank, sales, purchase, rent, debtor }, item, main, shop };
}

function groupCompany(store: TallyStore, name: string, memberIds: string[]): string {
  const data: Company = {
    ...defaultCompany({ name, fyStart: '2026-04-01', state: 'Maharashtra' }),
    groupOf: memberIds,
  };
  const records = seedCompany(data);
  store.putMany(records);
  return records[0]!.id;
}

describe('Group Company consolidation (merged by name, column per member, Total = Σ members)', () => {
  it('Balance Sheet: every column balances and Total = A + B line by line', async () => {
    const store = await newStore();
    const a = smallCompany(store, 'Alpha Garments', 1);
    const b = smallCompany(store, 'Beta Garments', 2);
    const g = groupCompany(store, 'Alpha Beta Group', [a.companyId, b.companyId]);
    const members = groupMembers(store, g);
    expect(members.map((m) => m.name)).toEqual(['Alpha Garments', 'Beta Garments']);
    const bs = consolidatedBalanceSheet(members, '2026-04-01', '2027-03-31');
    // Each member balances, and so does the total.
    bs.totalLiabilities.forEach((t, i) => expect(t).toBe(bs.totalAssets[i]));
    expect(bs.grandLiabilities).toBe(bs.grandAssets);
    // Hand check, Alpha at 31-Mar-27: capital 100000; P&L: sales 25000 − (purchase 14000 + opening stock
    // 25000 − closing stock) − rent 5000. Closing stock 100 + 50 − 40 − 10 = 100 pcs at the average cost
    // (25000 + 14000) / 150 = 260 → 26,000. Net profit = 25000 − 14000 − 25000 + 26000 − 5000 = 7,000.
    const capital = bs.liabilities.find((r) => r.name === 'Capital Account')!;
    expect(capital.values).toEqual([100000, 200000]);
    expect(capital.total).toBe(300000);
    const pl = bs.liabilities.find((r) => r.kind === 'profit-loss')!;
    expect(pl.values).toEqual([7000, 14000]);
    expect(pl.total).toBe(21000);
    // Every row's Total is the sum of its member values (also for the children).
    const walk = (rows: typeof bs.assets) => {
      for (const r of rows) {
        expect(r.total).toBe(round2(r.values.reduce<number>((s, v) => s + (v ?? 0), 0)));
        if (r.children) walk(r.children);
      }
    };
    walk(bs.assets);
    walk(bs.liabilities);
    // Equal to each member's own Balance Sheet.
    const own = balanceSheet(getBooks(store, a.companyId), '2026-04-01', '2027-03-31');
    expect(bs.totalAssets[0]).toBe(own.totalAssets);
  });

  it('P&L (vertical): Gross / Nett Profit per member and Total; Trial Balance Dr = Cr; Group Summary', async () => {
    const store = await newStore();
    const a = smallCompany(store, 'Alpha Garments', 1);
    const b = smallCompany(store, 'Beta Garments', 2);
    const g = groupCompany(store, 'Alpha Beta Group', [a.companyId, b.companyId]);
    const members = groupMembers(store, g);
    const pl = consolidatedProfitAndLoss(members, '2026-04-01', '2027-03-31');
    // Gross profit Alpha = 25000 + 26000 − 25000 − 14000 = 12,000; Nett = 12,000 − 5,000 rent = 7,000.
    expect(pl.grossProfit).toEqual([12000, 24000]);
    expect(pl.netProfit).toEqual([7000, 14000]);
    expect(pl.netTotal).toBe(21000);
    // Rows add up to the profits: Σ rows above "Gross Profit" = gross profit per column.
    const gpAt = pl.rows.findIndex((r) => r.kind === 'gross');
    const above = pl.rows.slice(0, gpAt);
    expect(round2(above.reduce((s, r) => s + (r.values[0] ?? 0), 0))).toBe(12000);
    const rent = pl.rows.find((r) => r.name === 'Indirect Expenses')!;
    expect(rent.values).toEqual([-5000, -10000]);

    const tb = consolidatedTrialBalance(members, '2026-04-01', '2027-03-31');
    expect(tb.grandDebit).toBe(tb.grandCredit);
    tb.totalDebit.forEach((d, i) => expect(d).toBe(tb.totalCredit[i]));
    const own = trialBalance(getBooks(store, b.companyId), '2026-04-01', '2027-03-31');
    expect(tb.totalDebit[1]).toBe(own.totalDebit);

    // Group Summary of Sundry Debtors: Mehta Traders 15000 − 10000 + 20000 + 5000 = 30,000 Dr (Beta ×2).
    const gs = consolidatedGroupSummary(members, 'sundry debtors', '2026-04-01', '2027-03-31');
    expect(gs.totals).toEqual([30000, 60000]);
    expect(gs.total).toBe(90000);
    expect(gs.rows[0]!.ledger).toBe('Mehta Traders');
    expect(membersWithLedger(members, 'MEHTA TRADERS').map((x) => x.member.name)).toEqual([
      'Alpha Garments',
      'Beta Garments',
    ]);
  });

  it('a group skips missing members and nested groups', async () => {
    const store = await newStore();
    const a = smallCompany(store, 'Alpha Garments', 1);
    const inner = groupCompany(store, 'Inner Group', [a.companyId]);
    const g = groupCompany(store, 'Outer Group', [a.companyId, inner, 'missing-id']);
    expect(groupMembers(store, g).map((m) => m.id)).toEqual([a.companyId]);
  });
});

/** Closing of the first company = opening of the second, ledger by ledger and item by item. */
function expectCarriedForward(first: Books, second: Books, end1: string) {
  const plFirst = first.profitLossBalance(end1);
  for (const l of first.ledgers.values()) {
    const twin = second.ledgerByName(l.data.name);
    expect(twin, l.data.name).toBeTruthy();
    const opening = second.ledgerMasterOpening(twin!.id);
    if (first.isRevenueGroup(l.data.groupId)) expect(opening, l.data.name).toBe(0);
    else if (l.data.special === 'profit-loss') expect(opening, l.data.name).toBe(plFirst);
    else expect(opening, l.data.name).toBe(first.ledgerBalance(l.id, end1));
    if (l.data.billWise && !first.isRevenueGroup(l.data.groupId)) {
      const before = pendingBills(first, l.id, end1).map((b) => [b.name, b.amount]);
      const after = pendingBills(second, twin!.id, second.booksFrom).map((b) => [b.name, b.amount]);
      // Bills settled on the first day of the second company would differ; compare the openings.
      const openingBills = (twin!.data.openingBills ?? []).map((b) => [b.name, b.amount]);
      expect(openingBills, l.data.name).toEqual(before);
      void after;
    }
  }
  for (const i of first.stockItems.values()) {
    const twin = [...second.stockItems.values()].find((x) => x.data.name === i.data.name)!;
    const closing = first.stockBalance(i.id, end1);
    expect(twin.data.openingQty, i.data.name).toBe(closing.qty);
    expect(twin.data.openingValue, i.data.name).toBe(closing.qty ? closing.value : 0);
    // Opening of the second (balance before any of its vouchers) = closing of the first.
    const day0 = addDays(second.booksFrom, -1);
    expect(second.stockBalance(twin.id, day0).qty, i.data.name).toBe(closing.qty);
    expect(second.stockBalance(twin.id, day0).value, i.data.name).toBe(closing.qty ? closing.value : 0);
    // Per godown.
    for (const gd of first.godowns.values()) {
      const g2 = [...second.godowns.values()].find((x) => x.data.name === gd.data.name)!;
      expect(second.stockBalance(twin.id, day0, g2.id).qty, `${i.data.name} @ ${gd.data.name}`).toBe(
        first.stockBalance(i.id, end1, gd.id).qty,
      );
    }
  }
  // Statements agree: the second's opening Balance Sheet = the first's closing one.
  const bs1 = balanceSheet(first, first.booksFrom, end1);
  const bs2 = balanceSheet(second, second.booksFrom, addDays(second.booksFrom, -1));
  expect(bs2.totalAssets).toBe(bs1.totalAssets);
  expect(second.openingDifference() + 0).toBe(first.openingDifference() + 0);
}

describe('Split Company Data (first keeps vouchers before the date; second opens with its closing balances)', () => {
  it('hand-checked company: ledgers, P&L A/c, pending bills, stock per godown and batch', async () => {
    const store = await newStore();
    const a = smallCompany(store, 'Alpha Garments', 1);
    expect(splitProblem(store, a.companyId, '2026-04-01')).toMatch(/after the books beginning/);
    const res = splitCompany(store, a.companyId, { splitFrom: '2026-10-01' });
    store.putMany([...res.first, ...res.second]);
    expect(res.firstVouchers).toBe(4);
    expect(res.secondVouchers).toBe(1);
    const first = getBooks(store, res.firstId);
    const second = getBooks(store, res.secondId);
    expect(second.booksFrom).toBe('2026-10-01');
    expect(second.data.fyStart).toBe('2026-04-01');
    expectCarriedForward(first, second, '2026-09-30');
    // Hand check at 30-Sep-26: Mehta 15000 − 10000 + 20000 = 25,000 Dr with bills OB/1 5,000 and INV/1 20,000.
    const mehta = second.ledgerByName('Mehta Traders')!;
    expect(mehta.data.openingBalance).toBe(25000);
    expect(mehta.data.openingBills?.map((b) => [b.name, b.amount])).toEqual([
      ['OB/1', 5000],
      ['INV/1', 20000],
    ]);
    // P&L A/c opening: profit to 30-Sep = 20000 sales − 14000 purchase − 25000 opening + closing stock
    // (110 pcs × 260 = 28,600) − 5000 rent = 4,600 (Cr → −4,600).
    expect(second.ledgerByName('Profit & Loss A/c')!.data.openingBalance).toBe(-4600);
    // Stock: 70 pcs main/B1 and 40 pcs shop/B2, valued at 260 → 18,200 + 10,400.
    const shirt = [...second.stockItems.values()].find((x) => x.data.name === 'Shirt')!;
    expect(shirt.data.openingQty).toBe(110);
    expect(shirt.data.openingValue).toBe(28600);
    expect(shirt.data.openingAllocations?.map((x) => [x.batch, x.qty, x.value])).toEqual([
      ['B1', 70, 18200],
      ['B2', 40, 10400],
    ]);
    const batches = itemBatches(second, shirt.id, null, '2026-09-30').map((x) => [x.name, x.closing.qty]);
    expect(batches).toEqual([
      ['B1', 70],
      ['B2', 40],
    ]);
    // The original is untouched.
    expect(store.list(a.companyId, 'voucher')).toHaveLength(5);
  });

  it('sample company split mid-year: every ledger and item carries forward exactly', async () => {
    const store = await newStore();
    const records = createSampleCompany({ fyStart: '2025-04-01', seed: 7 });
    store.putMany(records);
    const id = records[0]!.id;
    const res = splitCompany(store, id, { splitFrom: '2025-10-01' });
    store.putMany([...res.first, ...res.second]);
    expect(res.firstVouchers + res.secondVouchers).toBe(store.list(id, 'voucher').length);
    const first = getBooks(store, res.firstId);
    const second = getBooks(store, res.secondId);
    expectCarriedForward(first, second, '2025-09-30');
    // At the year end every balance-sheet ledger and every item quantity of the second company
    // equals the original's (stock VALUES may differ: the weighted average cost restarts at the split).
    const orig = getBooks(store, id);
    for (const l of orig.ledgers.values()) {
      if (orig.isRevenueGroup(l.data.groupId) || l.data.special === 'profit-loss') continue;
      expect(second.ledgerBalance(second.ledgerByName(l.data.name)!.id, '2026-03-31'), l.data.name).toBe(
        orig.ledgerBalance(l.id, '2026-03-31'),
      );
    }
    for (const i of orig.stockItems.values()) {
      const twin = [...second.stockItems.values()].find((x) => x.data.name === i.data.name)!;
      expect(second.stockBalance(twin.id, '2026-03-31').qty, i.data.name).toBe(
        orig.stockBalance(i.id, '2026-03-31').qty,
      );
    }
    expect(trialBalance(second, '2025-10-01', '2026-03-31').totalDebit).toBeGreaterThan(0);
  });

  it('closing allocations add up to the item closing value (rounding goes to the last line)', async () => {
    const store = await newStore();
    const a = smallCompany(store, 'Alpha Garments', 1);
    const books = getBooks(store, a.companyId);
    const lines = closingAllocations(books, a.item, '2026-06-30');
    const closing = books.stockBalance(a.item, '2026-06-30');
    expect(round2(lines.reduce((s, l) => s + l.value, 0))).toBe(closing.value);
    expect(lines.reduce((s, l) => s + l.qty, 0)).toBe(closing.qty);
    expect(fyStartFor('2027-02-10', '2026-04-01')).toBe('2026-04-01');
    expect(fyStartFor('2027-04-01', '2026-04-01')).toBe('2027-04-01');
    expect(fyStartFor('2027-02-10', '2026-01-01')).toBe('2027-01-01');
  });
});

describe('Create company from existing masters', () => {
  it('copies masters with fresh ids, no vouchers, openings optional', async () => {
    const store = await newStore();
    const a = smallCompany(store, 'Alpha Garments', 1);
    const src = store.get<'company'>(a.companyId)!;
    const data = { ...src.data, name: 'Alpha Branch', fyStart: '2027-04-01', booksFrom: '2027-04-01' };
    const zero = companyFromMasters(store, a.companyId, data, { openings: false });
    store.putMany(zero);
    const b = getBooks(store, zero[0]!.id);
    expect(b.vouchers).toHaveLength(0);
    expect(b.ledgers.size).toBe(getBooks(store, a.companyId).ledgers.size);
    expect(b.ledgerByName('Capital')!.data.openingBalance).toBe(0);
    expect([...b.stockItems.values()][0]!.data.openingQty).toBe(0);
    expect(b.openingDifference()).toBe(0);
    // References point inside the new company.
    for (const l of b.ledgers.values()) if (l.data.groupId) expect(b.groups.has(l.data.groupId)).toBe(true);
    const keep = companyFromMasters(store, a.companyId, { ...data, name: 'Alpha Copy' }, { openings: true });
    store.putMany(keep);
    expect(getBooks(store, keep[0]!.id).ledgerByName('Capital')!.data.openingBalance).toBe(-100000);
    expect(new Set(keep.map((r) => r.id)).size).toBe(keep.length);
    expect(keep.some((r) => store.list(a.companyId, r.kind).some((x) => x.id === r.id))).toBe(false);
  });
});

describe('POS invoice postings (party = the cash / bank ledgers per payment mode)', () => {
  it('cash + UPI with GST 5% intra-state: Dr cash part and bank, Cr sales and CGST/SGST 2.5% each', async () => {
    const store = await newStore();
    const a = smallCompany(store, 'Alpha Garments', 1);
    const b0 = getBooks(store, a.companyId);
    const gid = (g: string) => b0.groupByName(g)!.id;
    const tax = (name: string, head: 'CGST' | 'SGST') => {
      const id = newId();
      store.put({
        id,
        companyId: a.companyId,
        kind: 'ledger',
        deleted: false,
        updatedAt: '',
        data: {
          name,
          groupId: gid('Duties & Taxes'),
          openingBalance: 0,
          billWise: false,
          inventoryAffected: false,
          costCentresApplicable: false,
          taxType: 'gst',
          gstDutyHead: head,
          taxRate: 0,
        },
      });
      return id;
    };
    const cgst = tax('Output CGST', 'CGST');
    const sgst = tax('Output SGST', 'SGST');
    const item = store.get<'stockItem'>(a.item)!;
    store.put({ ...item, data: { ...item.data, gstApplicable: true, gstRate: 5 } });
    const books = getBooks(store, a.companyId);
    const lines = [{ stockItemId: a.item, godownId: a.main, qty: 3, rate: 400, discountPct: 0 }];
    const t = posTotals(books, lines, a.ledgers.sales, [cgst, sgst]);
    // 3 × 400 = 1,200; CGST 2.5% = 30; SGST 2.5% = 30 → 1,260.
    expect(t.subtotal).toBe(1200);
    expect(t.taxes.map((x) => x.amount)).toEqual([30, 30]);
    expect(t.total).toBe(1260);
    const payments = [
      { mode: 'upi' as const, ledgerId: a.ledgers.bank, amount: 1000, reference: 'UPI-77881' },
      { mode: 'cash' as const, ledgerId: a.ledgers.cash, amount: 0 },
    ];
    // Cash part = 1,260 − 1,000 = 260; tendered 500 → return 240.
    expect(posCashPart(t.total, payments)).toBe(260);
    const v = buildPosVoucher(books, {
      voucherTypeId: [...books.voucherTypes.values()].find((x) => x.data.name === 'Sales')!.id,
      number: '1',
      date: '2026-11-01',
      lines,
      salesLedgerId: a.ledgers.sales,
      taxLedgerIds: [cgst, sgst],
      payments,
      tendered: 500,
      customer: 'Walk-in',
    });
    expect(round2(v.ledgerEntries.reduce((s, e) => s + e.amount, 0))).toBe(0);
    const amountOf = (id: string) =>
      v.ledgerEntries.filter((e) => e.ledgerId === id).reduce((s, e) => s + e.amount, 0);
    expect(amountOf(a.ledgers.bank)).toBe(1000);
    expect(amountOf(a.ledgers.cash)).toBe(260);
    expect(amountOf(a.ledgers.sales)).toBe(-1200);
    expect(amountOf(cgst)).toBe(-30);
    expect(v.pos?.returned).toBe(240);
    expect(v.partyLedgerId).toBe(a.ledgers.cash);
    expect(v.inventoryEntries[0]).toMatchObject({ qty: 3, rate: 400, amount: 1200, inward: false });
    // Posted: the register splits it by mode.
    store.put({
      id: newId(),
      companyId: a.companyId,
      kind: 'voucher',
      deleted: false,
      updatedAt: '',
      data: v,
    });
    const reg = posRegister(getBooks(store, a.companyId), '2026-04-01', '2027-03-31');
    expect(reg.rows).toHaveLength(1);
    expect(reg.rows[0]).toMatchObject({ cash: 260, card: 0, upi: 1000, gift: 0, total: 1260 });
    expect(reg.totals.total).toBe(1260);
  });
});
