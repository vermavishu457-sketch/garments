import { describe, expect, it } from 'vitest';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks, numericPartOf } from '@/lib/tally/engine/books';
import { computeGst } from '@/lib/tally/engine/gst';
import { itemPeriod } from '@/lib/tally/engine/inventory-reports';
import { balanceSheet, profitAndLoss, trialBalance } from '@/lib/tally/engine/statements';
import { formatAmount, parseAmount, parseDateInput } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { Ledger, TallyRecord, Voucher } from '@/lib/tally/types';

async function setup() {
  const store = new TallyStore();
  await store.open('test', { db: memoryDb() });
  const company = defaultCompany({ name: 'Test Garments', fyStart: '2026-04-01', state: 'Maharashtra' });
  const records = seedCompany(company);
  store.putMany(records);
  const companyId = records[0]!.id;
  const books0 = getBooks(store, companyId);
  const gid = (name: string) => books0.groupByName(name)!.id;
  const vt = (name: string) => [...books0.voucherTypes.values()].find((v) => v.data.name === name)!.id;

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
    store.put({
      id: newId(),
      companyId,
      kind: 'voucher',
      deleted: false,
      updatedAt: '',
      data: {
        voucherTypeId: vt(type),
        number: '1',
        date,
        mode: 'double-entry',
        ledgerEntries: entries.map(([ledgerId, amount]) => ({ id: newId(), ledgerId, amount })),
        inventoryEntries: [],
        ...extra,
      },
    });
  };
  return { store, companyId, ledger, voucher, gid, vt };
}

describe('tally engine', () => {
  it('trial balance sums to zero and balance sheet balances', async () => {
    const { store, companyId, ledger, voucher } = await setup();
    ledger('Owner Capital', 'Capital Account', { openingBalance: -100000 });
    const bank = ledger('HDFC Bank', 'Bank Accounts', { openingBalance: 80000 });
    const sales = ledger('Sales', 'Sales Accounts');
    const purchase = ledger('Purchase', 'Purchase Accounts');
    const rent = ledger('Rent', 'Indirect Expenses');
    const debtor = ledger('Shree Traders', 'Sundry Debtors');
    // Opening difference of 20,000 Cr (capital 1,00,000 vs bank 80,000).
    voucher('Sales', '2026-04-05', [
      [debtor, 50000],
      [sales, -50000],
    ]);
    voucher('Purchase', '2026-04-06', [
      [purchase, 30000],
      [bank, -30000],
    ]);
    voucher('Payment', '2026-04-07', [
      [rent, 5000],
      [bank, -5000],
    ]);
    voucher('Receipt', '2026-04-08', [
      [bank, 20000],
      [debtor, -20000],
    ]);

    const books = getBooks(store, companyId);
    const tb = trialBalance(books, '2026-04-01', '2027-03-31');
    expect(tb.totalDebit).toBe(tb.totalCredit);

    const pl = profitAndLoss(books, '2026-04-01', '2027-03-31');
    expect(pl.grossProfit).toBe(20000);
    expect(pl.netProfit).toBe(15000);
    expect(pl.tradingTotal).toBe(50000);

    const bs = balanceSheet(books, '2026-04-01', '2027-03-31');
    expect(bs.totalAssets).toBe(bs.totalLiabilities);
    expect(books.openingDifference()).toBe(-20000);
    expect(bs.totalAssets).toBe(round(80000 - 30000 - 5000 + 20000 + 30000 + 20000)); // bank + debtor + diff
  });

  it('values closing stock at average cost and keeps the balance sheet balanced', async () => {
    const { store, companyId, ledger, vt } = await setup();
    const books0 = getBooks(store, companyId);
    const godown = [...books0.godowns.values()][0]!.id;
    const unit = newId();
    store.put({
      id: unit,
      companyId,
      kind: 'unit',
      deleted: false,
      updatedAt: '',
      data: { type: 'simple', symbol: 'Pcs', decimals: 0 },
    });
    const item = newId();
    store.put({
      id: item,
      companyId,
      kind: 'stockItem',
      deleted: false,
      updatedAt: '',
      data: {
        name: 'T-Shirt',
        groupId: null,
        categoryId: null,
        unitId: unit,
        gstApplicable: true,
        gstRate: 5,
        costingMethod: 'avg',
        marketValuation: 'avg-price',
        openingQty: 10,
        openingRate: 100,
        openingValue: 1000,
        openingGodownId: godown,
      },
    });
    const capital = ledger('Capital', 'Capital Account', { openingBalance: -1000 });
    void capital;
    const sales = ledger('Sales', 'Sales Accounts');
    const purchase = ledger('Purchase', 'Purchase Accounts');
    const cash = [...getBooks(store, companyId).ledgers.values()].find((l) => l.data.name === 'Cash')!.id;
    const inv = (
      type: string,
      date: string,
      qty: number,
      rate: number,
      inward: boolean,
      ledgerId: string,
      sign: 1 | -1,
    ) =>
      store.put({
        id: newId(),
        companyId,
        kind: 'voucher',
        deleted: false,
        updatedAt: '',
        data: {
          voucherTypeId: vt(type),
          number: '1',
          date,
          mode: 'item-invoice',
          partyLedgerId: cash,
          ledgerEntries: [
            { id: newId(), ledgerId: cash, amount: -sign * qty * rate },
            { id: newId(), ledgerId, amount: sign * qty * rate },
          ],
          inventoryEntries: [
            {
              id: newId(),
              stockItemId: item,
              godownId: godown,
              qty,
              rate,
              amount: qty * rate,
              inward,
              ledgerId,
            },
          ],
        },
      });
    inv('Purchase', '2026-05-01', 10, 120, true, purchase, 1);
    inv('Sales', '2026-05-02', 15, 200, false, sales, -1);

    const books = getBooks(store, companyId);
    const bal = books.stockBalance(item, '2027-03-31');
    expect(bal.qty).toBe(5);
    expect(bal.rate).toBe(110); // (1000 + 1200) / 20
    expect(bal.value).toBe(550);

    const pl = profitAndLoss(books, '2026-04-01', '2027-03-31');
    // Sales 3000 + closing 550 − opening 1000 − purchase 1200 = 1350
    expect(pl.grossProfit).toBe(1350);
    const bs = balanceSheet(books, '2026-04-01', '2027-03-31');
    expect(bs.totalAssets).toBe(bs.totalLiabilities);
    const tb = trialBalance(books, '2026-04-01', '2027-03-31');
    expect(tb.totalDebit).toBe(tb.totalCredit);
  });

  it('computes CGST+SGST intra-state and IGST inter-state', async () => {
    const { store, companyId, ledger } = await setup();
    const cgst = ledger('CGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'CGST' });
    const sgst = ledger('SGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'SGST' });
    const igst = ledger('IGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'IGST' });
    const sales = ledger('Sales 12%', 'Sales Accounts', { gstRate: 12 });
    const books = getBooks(store, companyId);
    const local = computeGst(books, [{ ledgerId: sales, amount: 1000 }], [cgst, sgst, igst], 'Maharashtra');
    expect(local.get(cgst)!.amount).toBe(60);
    expect(local.get(sgst)!.amount).toBe(60);
    expect(local.get(igst)!.amount).toBe(0);
    const inter = computeGst(books, [{ ledgerId: sales, amount: 1000 }], [cgst, sgst, igst], 'Gujarat');
    expect(inter.get(igst)!.amount).toBe(120);
    expect(inter.get(cgst)!.amount).toBe(0);
  });

  it('formats and parses like Tally', () => {
    expect(formatAmount(1234567.5)).toBe('12,34,567.50');
    expect(formatAmount(-500)).toBe('(-)500.00');
    expect(parseAmount('1,200*3')).toBe(3600);
    expect(parseAmount('500 cr')).toBe(-500);
    expect(parseDateInput('5-6', '2026-12-03')).toBe('2026-06-05');
    expect(parseDateInput('5-2', '2026-12-03')).toBe('2027-02-05');
    expect(parseDateInput('15', '2026-12-03')).toBe('2026-12-15');
    expect(parseDateInput('1-apr-26', '2026-12-03')).toBe('2026-04-01');
    expect(parseDateInput('31-2', '2026-12-03')).toBeNull();
  });

  it('a physical stock count in one godown leaves the other godowns alone', async () => {
    const { store, companyId, vt } = await setup();
    const main = [...getBooks(store, companyId).godowns.values()].find(
      (g) => g.data.name === 'Main Location',
    )!.id;
    const shop = newId();
    store.put({
      id: shop,
      companyId,
      kind: 'godown',
      deleted: false,
      updatedAt: '',
      data: { name: 'Shop', parentId: null },
    });
    const unit = newId();
    store.put({
      id: unit,
      companyId,
      kind: 'unit',
      deleted: false,
      updatedAt: '',
      data: { type: 'simple', symbol: 'Pcs', decimals: 0 },
    });
    const item = newId();
    store.put({
      id: item,
      companyId,
      kind: 'stockItem',
      deleted: false,
      updatedAt: '',
      data: {
        name: 'Kurta',
        groupId: null,
        categoryId: null,
        unitId: unit,
        gstApplicable: false,
        costingMethod: 'avg',
        marketValuation: 'avg-price',
        openingQty: 10,
        openingRate: 100,
        openingValue: 1000,
      },
    });
    const stockVoucher = (type: string, date: string, entries: Voucher['inventoryEntries']) =>
      store.put({
        id: newId(),
        companyId,
        kind: 'voucher',
        deleted: false,
        updatedAt: '',
        data: {
          voucherTypeId: vt(type),
          number: '1',
          date,
          mode: 'double-entry',
          ledgerEntries: [],
          inventoryEntries: entries,
        },
      });
    stockVoucher('Stock Journal', '2026-04-05', [
      { id: newId(), stockItemId: item, godownId: main, qty: 4, rate: 100, amount: 400, inward: false },
      { id: newId(), stockItemId: item, godownId: shop, qty: 4, rate: 100, amount: 400, inward: true },
    ]);
    stockVoucher('Physical Stock', '2026-04-10', [
      { id: newId(), stockItemId: item, godownId: shop, qty: 3, rate: 0, amount: 0, inward: true },
    ]);
    const books = getBooks(store, companyId);
    expect(books.stockBalance(item, '2027-03-31', main).qty).toBe(6);
    expect(books.stockBalance(item, '2027-03-31', shop).qty).toBe(3);
    expect(books.stockBalance(item, '2027-03-31').qty).toBe(9);
    const p = itemPeriod(books, item, '2026-04-01', '2027-03-31');
    expect(p.closing.qty).toBe(9);
    expect(p.closing.value).toBe(900);
  });

  it('a post-dated voucher stays out of the books until its date', async () => {
    const { store, companyId, ledger, voucher } = await setup();
    const bank = ledger('HDFC Bank', 'Bank Accounts', { openingBalance: 200000 });
    ledger('Capital', 'Capital Account', { openingBalance: -200000 });
    const supplier = ledger('Supplier', 'Sundry Creditors');
    const future = '2099-01-20';
    voucher(
      'Payment',
      future,
      [
        [supplier, 100000],
        [bank, -100000],
      ],
      { isPostDated: true },
    );
    // Post-dated, but its date has come: a regular voucher.
    voucher(
      'Payment',
      '2026-04-15',
      [
        [supplier, 5000],
        [bank, -5000],
      ],
      { isPostDated: true },
    );
    const books = getBooks(store, companyId);
    expect(books.ledgerBalance(bank, future)).toBe(195000);
    expect(books.vouchers.filter((v) => books.isPendingPostDated(v))).toHaveLength(1);
    const tb = trialBalance(books, '2026-04-01', '2027-03-31');
    expect(tb.totalDebit).toBe(tb.totalCredit);
  });

  it('reads the running number of a voucher after its prefix and suffix', () => {
    expect(numericPartOf('INV/24-25/12', 'INV/24-25/')).toBe(12);
    expect(numericPartOf('GST/2026/7/A', 'GST/2026/', '/A')).toBe(7);
    expect(numericPartOf('S-0042', 'S-')).toBe(42);
    expect(numericPartOf('INV/24-25/9')).toBe(9);
    expect(numericPartOf('abc')).toBeNaN();
  });
});

function round(n: number) {
  return Math.round(n * 100) / 100;
}
