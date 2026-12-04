import { describe, expect, it } from 'vitest';
import {
  autoTaxLines,
  balancingAmount,
  buildVoucher,
  bumpNumber,
  computeInvoice,
  convertDraft,
  discountedAmount,
  doubleTotals,
  draftFromVoucher,
  draftWarnings,
  emptyLine,
  itemAmount,
  rateForAmount,
  lastNarration,
  lastPartyNarration,
  ledgersForRole,
  mergeVoucher,
  renumberForInsert,
  resolveSides,
  validateDraft,
  withTrailingLine,
  type ItemDraft,
  type LineDraft,
  type VoucherDraft,
} from '@/components/tally/screens/vouchers/accounting/logic';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import { trialBalance } from '@/lib/tally/engine/statements';
import { newId } from '@/lib/tally/ids';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { Ledger, StockItem, TallyRecord, Voucher, VoucherBase } from '@/lib/tally/types';

async function setup() {
  const store = new TallyStore();
  await store.open('test', { db: memoryDb() });
  const company = defaultCompany({ name: 'Voucher Garments', fyStart: '2026-04-01', state: 'Maharashtra' });
  const records = seedCompany(company);
  store.putMany(records);
  const companyId = records[0]!.id;
  const books0 = getBooks(store, companyId);
  const gid = (name: string) => books0.groupByName(name)!.id;
  const vt = (name: string) => [...books0.voucherTypes.values()].find((v) => v.data.name === name)!.id;
  const cash = [...books0.ledgers.values()].find((l) => l.data.special === 'cash')!.id;
  const godown = [...books0.godowns.values()][0]!.id;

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
  const unitId = newId();
  store.put({
    id: unitId,
    companyId,
    kind: 'unit',
    deleted: false,
    updatedAt: '',
    data: { type: 'simple', symbol: 'Pcs', decimals: 0 },
  });
  const item = (name: string, extra: Partial<StockItem> = {}) => {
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
        unitId,
        gstApplicable: true,
        gstRate: 18,
        costingMethod: 'avg',
        marketValuation: 'avg-price',
        openingQty: 0,
        openingRate: 0,
        openingValue: 0,
        ...extra,
      },
    });
    return id;
  };
  const books = () => getBooks(store, companyId);
  const save = (data: Voucher, id = newId()) => {
    store.put({ id, companyId, kind: 'voucher', deleted: false, updatedAt: '', data });
    return id;
  };
  const draft = (type: string, base: VoucherBase, extra: Partial<VoucherDraft>): VoucherDraft => ({
    voucherTypeId: vt(type),
    base,
    mode: 'double-entry',
    number: '1',
    date: '2026-04-10',
    reference: '',
    referenceDate: null,
    partyId: null,
    itemLedgerId: null,
    lines: [],
    items: [],
    narration: '',
    isOptional: false,
    isPostDated: false,
    isCancelled: false,
    ...extra,
  });
  return { store, companyId, ledger, item, books, save, draft, vt, cash, godown };
}

const line = (ledgerId: string, amount: number | null, extra: Partial<LineDraft> = {}): LineDraft => ({
  ...emptyLine(),
  ledgerId,
  amount,
  ...extra,
});
const itemLine = (
  stockItemId: string,
  qty: number,
  rate: number,
  godownId: string | null = null,
): ItemDraft => ({
  key: newId(),
  stockItemId,
  godownId,
  qty,
  rate,
  amount: Math.round(qty * rate * 100) / 100,
});

const ctx = { allowZeroValued: false, manualNumber: false, preventDuplicates: true };

function tbBalanced(books: ReturnType<typeof getBooks>) {
  const rows = trialBalance(books, books.booksFrom, '2027-03-31');
  void rows;
  let sum = 0;
  for (const l of books.ledgers.values()) sum += books.ledgerBalance(l.id, '2027-03-31');
  return Math.round(sum * 100) / 100 || 0;
}

describe('accounting voucher logic', () => {
  it('payment in single entry credits the account and debits the particulars', async () => {
    const t = await setup();
    const rent = t.ledger('Rent', 'Indirect Expenses');
    const wages = t.ledger('Wages', 'Direct Expenses');
    const d = t.draft('Payment', 'Payment', {
      mode: 'single-entry',
      partyId: t.cash,
      lines: withTrailingLine([line(rent, 5000), line(wages, 2500)]),
    });
    expect(validateDraft(t.books(), d, ctx)).toBeNull();
    const v = buildVoucher(t.books(), d);
    expect(v.mode).toBe('single-entry');
    expect(v.ledgerEntries.map((e) => [e.ledgerId, e.amount])).toEqual([
      [rent, 5000],
      [wages, 2500],
      [t.cash, -7500],
    ]);
    // Data contract: partyLedgerId = the single-entry Account.
    expect(v.partyLedgerId).toBe(t.cash);
    const id = t.save(v);
    expect(tbBalanced(t.books())).toBe(0);
    // Round trip for alteration.
    const back = draftFromVoucher(t.books(), t.books().voucherById.get(id)!.data, 'Payment');
    expect(back.mode).toBe('single-entry');
    expect(back.partyId).toBe(t.cash);
    expect(back.lines.map((l) => [l.ledgerId, l.amount])).toEqual([
      [rent, 5000],
      [wages, 2500],
    ]);
  });

  it('receipt in single entry debits the account', async () => {
    const t = await setup();
    const bank = t.ledger('HDFC Bank', 'Bank Accounts');
    const debtor = t.ledger('Shree Traders', 'Sundry Debtors');
    const d = t.draft('Receipt', 'Receipt', {
      mode: 'single-entry',
      partyId: bank,
      lines: [line(debtor, 10000)],
    });
    const v = buildVoucher(t.books(), d);
    expect(v.ledgerEntries.find((e) => e.ledgerId === bank)!.amount).toBe(10000);
    expect(v.ledgerEntries.find((e) => e.ledgerId === debtor)!.amount).toBe(-10000);
    expect(validateDraft(t.books(), { ...d, lines: [line(bank, 100)] }, ctx)).toMatch(
      /Account ledger cannot be used again/,
    );
  });

  it('journal: default sides balance, totals must agree', async () => {
    const t = await setup();
    const salary = t.ledger('Salary', 'Indirect Expenses');
    const payable = t.ledger('Salary Payable', 'Current Liabilities');
    const d = t.draft('Journal', 'Journal', {
      lines: [line(salary, 150000), line(payable, null), emptyLine()],
    });
    // First line Dr, the next defaults to Cr and its amount to the difference.
    const sides = resolveSides(d);
    expect(sides[0]).toBe('Dr');
    expect(sides[1]).toBe('Cr');
    expect(balancingAmount(d, 'Cr', d.lines[1]!.key)).toBe(150000);
    expect(validateDraft(t.books(), d, ctx)).toMatch(/do not match|zero/);
    d.lines[1]!.amount = 150000;
    d.lines[1]!.side = 'Cr';
    expect(doubleTotals(d)).toEqual({ debit: 150000, credit: 150000 });
    expect(validateDraft(t.books(), d, ctx)).toBeNull();
    const v = buildVoucher(t.books(), d);
    expect(v.ledgerEntries.map((e) => e.amount)).toEqual([150000, -150000]);
    t.save(v);
    expect(tbBalanced(t.books())).toBe(0);
    // Receipt in double entry starts with Cr.
    expect(resolveSides(t.draft('Receipt', 'Receipt', { lines: [emptyLine()] }))[0]).toBe('Cr');
  });

  it('sales item invoice with intra-state GST, round off and a default New Ref bill', async () => {
    const t = await setup();
    const party = t.ledger('Ganesh Traders', 'Sundry Debtors', {
      billWise: true,
      state: 'Maharashtra',
      creditPeriodDays: 30,
    });
    const sales = t.ledger('Sales Account', 'Sales Accounts');
    const cgst = t.ledger('CGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'CGST' });
    const sgst = t.ledger('SGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'SGST' });
    t.ledger('IGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'IGST' });
    const round = t.ledger('Round Off', 'Indirect Expenses', { ledgerKind: 'round-off' });
    const shirt = t.item('Shirt');
    const d = t.draft('Sales', 'Sales', {
      mode: 'item-invoice',
      number: '7',
      partyId: party,
      itemLedgerId: sales,
      items: [itemLine(shirt, 3, 333.33, t.godown)],
      lines: [],
    });
    // GST rows are suggested when the item list ends.
    const auto = autoTaxLines(t.books(), d);
    expect(auto.map((l) => l.ledgerId)).toEqual([cgst, sgst]);
    d.lines = withTrailingLine([...auto, { ...emptyLine(), ledgerId: round, auto: true }]);
    const calc = computeInvoice(t.books(), d);
    expect(calc.itemsTotal).toBe(999.99);
    expect(calc.lineAmounts.slice(0, 2)).toEqual([90, 90]);
    expect(calc.lineRates.slice(0, 2)).toEqual([9, 9]);
    expect(calc.lineAmounts[2]).toBe(0.01);
    expect(calc.total).toBe(1180);
    expect(validateDraft(t.books(), d, ctx)).toBeNull();
    const v = buildVoucher(t.books(), d);
    expect(v.partyLedgerId).toBe(party);
    const amt = (id: string) =>
      v.ledgerEntries.filter((e) => e.ledgerId === id).reduce((s, e) => s + e.amount, 0);
    expect(amt(party)).toBe(1180);
    expect(amt(sales)).toBe(-999.99);
    expect(amt(cgst)).toBe(-90);
    expect(amt(sgst)).toBe(-90);
    expect(amt(round)).toBe(-0.01);
    expect(v.ledgerEntries.find((e) => e.ledgerId === party)!.billAllocations).toEqual([
      { type: 'new', name: '7', amount: 1180, creditDays: 30 },
    ]);
    expect(v.inventoryEntries).toHaveLength(1);
    expect(v.inventoryEntries[0]).toMatchObject({
      stockItemId: shirt,
      qty: 3,
      inward: false,
      ledgerId: sales,
      godownId: t.godown,
      amount: 999.99,
    });
    const id = t.save(v);
    expect(tbBalanced(t.books())).toBe(0);
    // Alteration round trip keeps the invoice layout and the auto tax rows.
    const back = draftFromVoucher(t.books(), t.books().voucherById.get(id)!.data, 'Sales');
    expect(back.mode).toBe('item-invoice');
    expect(back.partyId).toBe(party);
    expect(back.itemLedgerId).toBe(sales);
    expect(back.items.map((i) => [i.stockItemId, i.qty, i.rate])).toEqual([[shirt, 3, 333.33]]);
    expect(back.lines.map((l) => [l.ledgerId, l.auto])).toEqual([
      [cgst, true],
      [sgst, true],
      [round, true],
    ]);
    expect(buildVoucher(t.books(), back).ledgerEntries.map((e) => e.amount)).toEqual(
      v.ledgerEntries.map((e) => e.amount),
    );
  });

  it('purchase (inter-state IGST) is inward and credits the party; notes follow their direction', async () => {
    const t = await setup();
    const supplier = t.ledger('Surat Mills', 'Sundry Creditors', { state: 'Gujarat' });
    const purchase = t.ledger('Purchase Account', 'Purchase Accounts');
    const igst = t.ledger('IGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'IGST' });
    const cgst = t.ledger('CGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'CGST' });
    const fabric = t.item('Fabric', { gstRate: 5 });
    const d = t.draft('Purchase', 'Purchase', {
      mode: 'item-invoice',
      partyId: supplier,
      itemLedgerId: purchase,
      reference: 'SM/101',
      referenceDate: '2026-04-08',
      items: [itemLine(fabric, 100, 200)],
      lines: [],
    });
    expect(autoTaxLines(t.books(), d).map((l) => l.ledgerId)).toEqual([igst]);
    d.lines = [
      { ...emptyLine(), ledgerId: igst, auto: true },
      { ...emptyLine(), ledgerId: cgst, auto: true },
    ];
    const v = buildVoucher(t.books(), d);
    expect(v.reference).toBe('SM/101');
    expect(v.inventoryEntries[0]!.inward).toBe(true);
    const amt = (id: string) =>
      v.ledgerEntries.filter((e) => e.ledgerId === id).reduce((s, e) => s + e.amount, 0);
    expect(amt(supplier)).toBe(-21000);
    expect(amt(purchase)).toBe(20000);
    expect(amt(igst)).toBe(1000);
    expect(amt(cgst)).toBe(0);
    t.save(v);
    expect(tbBalanced(t.books())).toBe(0);
    expect(t.books().stockBalance(fabric, '2026-04-30').qty).toBe(100);

    const customer = t.ledger('Ganesh Traders', 'Sundry Debtors');
    const sales = t.ledger('Sales', 'Sales Accounts');
    const cn = buildVoucher(
      t.books(),
      t.draft('Credit Note', 'Credit Note', {
        mode: 'item-invoice',
        partyId: customer,
        itemLedgerId: sales,
        items: [itemLine(fabric, 2, 300)],
      }),
    );
    expect(cn.inventoryEntries[0]!.inward).toBe(true);
    expect(cn.ledgerEntries.find((e) => e.ledgerId === customer)!.amount).toBe(-600);
    const dn = buildVoucher(
      t.books(),
      t.draft('Debit Note', 'Debit Note', {
        mode: 'item-invoice',
        partyId: supplier,
        itemLedgerId: purchase,
        items: [itemLine(fabric, 5, 200)],
      }),
    );
    expect(dn.inventoryEntries[0]!.inward).toBe(false);
    expect(dn.ledgerEntries.find((e) => e.ledgerId === supplier)!.amount).toBe(1000);
  });

  it('accounting invoice computes GST on ledger lines that carry a rate', async () => {
    const t = await setup();
    const party = t.ledger('Ganesh Traders', 'Sundry Debtors');
    const service = t.ledger('Stitching Charges', 'Sales Accounts', { gstRate: 12 });
    const cgst = t.ledger('CGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'CGST' });
    const sgst = t.ledger('SGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'SGST' });
    const d = t.draft('Sales', 'Sales', {
      mode: 'accounting-invoice',
      partyId: party,
      lines: [
        line(service, 10000),
        { ...emptyLine(), ledgerId: cgst, auto: true },
        { ...emptyLine(), ledgerId: sgst, auto: true },
      ],
    });
    const v = buildVoucher(t.books(), d);
    expect(v.ledgerEntries.map((e) => e.amount)).toEqual([11200, -10000, -600, -600]);
    expect(v.ledgerEntries[2]!.isAutoTax).toBe(true);
    t.save(v);
    expect(tbBalanced(t.books())).toBe(0);
  });

  it('validation catches the usual mistakes', async () => {
    const t = await setup();
    const party = t.ledger('Ganesh Traders', 'Sundry Debtors');
    const sales = t.ledger('Sales', 'Sales Accounts');
    const shirt = t.item('Shirt');
    const b = t.books();
    expect(
      validateDraft(
        b,
        t.draft('Sales', 'Sales', {
          mode: 'item-invoice',
          itemLedgerId: sales,
          items: [itemLine(shirt, 1, 10)],
        }),
        ctx,
      ),
    ).toMatch(/Party/);
    expect(
      validateDraft(
        b,
        t.draft('Sales', 'Sales', { mode: 'item-invoice', partyId: party, items: [itemLine(shirt, 1, 10)] }),
        ctx,
      ),
    ).toMatch(/Sales ledger/);
    expect(
      validateDraft(
        b,
        t.draft('Journal', 'Journal', {
          date: '2026-03-31',
          lines: [line(party, 1), line(sales, 1, { side: 'Cr' })],
        }),
        ctx,
      ),
    ).toMatch(/books beginning/);
    expect(
      validateDraft(
        b,
        t.draft('Payment', 'Payment', { mode: 'single-entry', lines: [line(sales, 10)] }),
        ctx,
      ),
    ).toMatch(/Account/);
    expect(
      validateDraft(
        b,
        t.draft('Payment', 'Payment', { mode: 'single-entry', partyId: t.cash, lines: [line(sales, 0)] }),
        ctx,
      ),
    ).toMatch(/zero/);
    expect(
      validateDraft(
        b,
        t.draft('Payment', 'Payment', { mode: 'single-entry', partyId: t.cash, lines: [line(sales, 0)] }),
        { ...ctx, allowZeroValued: true },
      ),
    ).toBeNull();
    t.save(
      buildVoucher(
        b,
        t.draft('Journal', 'Journal', {
          number: '5',
          lines: [line(party, 1), line(sales, 1, { side: 'Cr' })],
        }),
      ),
    );
    expect(
      validateDraft(
        t.books(),
        t.draft('Journal', 'Journal', {
          number: '5',
          lines: [line(party, 1), line(sales, 1, { side: 'Cr' })],
        }),
        ctx,
      ),
    ).toMatch(/already exists/);
  });

  it('warns on negative cash and negative stock', async () => {
    const t = await setup();
    const rent = t.ledger('Rent', 'Indirect Expenses');
    const party = t.ledger('Ganesh Traders', 'Sundry Debtors');
    const sales = t.ledger('Sales', 'Sales Accounts');
    const shirt = t.item('Shirt', { openingQty: 2, openingRate: 100, openingValue: 200 });
    const pay = buildVoucher(
      t.books(),
      t.draft('Payment', 'Payment', { mode: 'single-entry', partyId: t.cash, lines: [line(rent, 500)] }),
    );
    expect(draftWarnings(t.books(), pay).join()).toMatch(/Cash will go negative: 500.00 Cr/);
    const sale = buildVoucher(
      t.books(),
      t.draft('Sales', 'Sales', {
        mode: 'item-invoice',
        partyId: party,
        itemLedgerId: sales,
        items: [itemLine(shirt, 5, 150)],
      }),
    );
    expect(draftWarnings(t.books(), sale).join()).toMatch(/Negative stock: Shirt \(-3 Pcs\)/);
    const ok = buildVoucher(
      t.books(),
      t.draft('Sales', 'Sales', {
        mode: 'item-invoice',
        partyId: party,
        itemLedgerId: sales,
        items: [itemLine(shirt, 2, 150)],
      }),
    );
    expect(draftWarnings(t.books(), ok)).toEqual([]);
  });

  it('retrieves narrations, renumbers inserts and keeps unknown fields on alteration', async () => {
    const t = await setup();
    const rent = t.ledger('Rent', 'Indirect Expenses');
    const party = t.ledger('Ganesh Traders', 'Sundry Debtors');
    const mk = (n: string, narration: string, ledger = rent) =>
      t.save(
        buildVoucher(
          t.books(),
          t.draft('Payment', 'Payment', {
            number: n,
            mode: 'single-entry',
            partyId: t.cash,
            narration,
            lines: [line(ledger, 10)],
          }),
        ),
      );
    mk('1', 'first');
    mk('2', 'to party', party);
    const third = mk('3', 'third');
    const b = t.books();
    expect(lastNarration(b, t.vt('Payment'))).toBe('third');
    expect(lastNarration(b, t.vt('Payment'), third)).toBe('to party');
    expect(lastPartyNarration(b, party)).toBe('to party');
    expect(bumpNumber('INV/009', 1)).toBe('INV/010');
    expect(bumpNumber('ABC', 1)).toBeNull();
    const moved = renumberForInsert(b, t.vt('Payment'), '2');
    expect(moved.map((r) => r.data.number).sort()).toEqual(['3', '4']);
    const prev = { ...b.voucherById.get(third)!.data, tally: { guid: 'g-1' } } as Voucher & {
      tally: { guid: string };
    };
    const merged = mergeVoucher(prev, { ...prev, narration: 'changed' }) as Voucher & {
      tally?: { guid: string };
    };
    expect(merged.tally?.guid).toBe('g-1');
    expect(merged.narration).toBe('changed');
  });

  it('changes mode without losing ledgers', async () => {
    const t = await setup();
    const rent = t.ledger('Rent', 'Indirect Expenses');
    const party = t.ledger('Ganesh Traders', 'Sundry Debtors');
    const sales = t.ledger('Sales', 'Sales Accounts');
    const shirt = t.item('Shirt');
    const b = t.books();
    const single = t.draft('Payment', 'Payment', {
      mode: 'single-entry',
      partyId: t.cash,
      lines: [line(rent, 700)],
    });
    const dbl = convertDraft(b, single, 'double-entry');
    expect(buildVoucher(b, dbl).ledgerEntries.map((e) => [e.ledgerId, e.amount])).toEqual([
      [rent, 700],
      [t.cash, -700],
    ]);
    const backToSingle = convertDraft(b, dbl, 'single-entry');
    expect(backToSingle.partyId).toBe(t.cash);
    expect(backToSingle.lines.filter((l) => l.ledgerId).map((l) => [l.ledgerId, l.amount])).toEqual([
      [rent, 700],
    ]);
    const inv = t.draft('Sales', 'Sales', {
      mode: 'item-invoice',
      partyId: party,
      itemLedgerId: sales,
      items: [itemLine(shirt, 2, 50)],
    });
    const acc = convertDraft(b, inv, 'accounting-invoice');
    expect(buildVoucher(b, acc).ledgerEntries.map((e) => e.amount)).toEqual([100, -100]);
    expect(ledgersForRole(b, 'cash-bank')).toEqual([t.cash]);
    expect(ledgersForRole(b, 'party')).toContain(party);
    expect(ledgersForRole(b, 'journal')).not.toContain(t.cash);
  });

  it('suggests output GST on sales / credit notes and input GST on purchases / debit notes', async () => {
    const t = await setup();
    const party = t.ledger('Ganesh Traders', 'Sundry Debtors', { state: 'Maharashtra' });
    const outC = t.ledger('Output CGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'CGST' });
    const outS = t.ledger('Output SGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'SGST' });
    const inC = t.ledger('Input CGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'CGST' });
    const inS = t.ledger('Input SGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'SGST' });
    const shirt = t.item('Shirt', { gstRate: 5 });
    const mk = (type: string, base: VoucherBase) =>
      autoTaxLines(
        t.books(),
        t.draft(type, base, { mode: 'item-invoice', partyId: party, items: [itemLine(shirt, 1, 100)] }),
      ).map((l) => l.ledgerId);
    expect(mk('Sales', 'Sales')).toEqual([outC, outS]);
    expect(mk('Credit Note', 'Credit Note')).toEqual([outC, outS]);
    expect(mk('Purchase', 'Purchase')).toEqual([inC, inS]);
    expect(mk('Debit Note', 'Debit Note')).toEqual([inC, inS]);
  });

  it('keeps the stock lines of a voucher it can only show as a voucher', async () => {
    const t = await setup();
    const party = t.ledger('Ganesh Traders', 'Sundry Debtors');
    const sales = t.ledger('Sales', 'Sales Accounts');
    const shirt = t.item('Shirt');
    // Item total 500 but the sales ledger line says 450 (e.g. an imported voucher): not an item invoice we can rebuild.
    const data: Voucher = {
      voucherTypeId: t.vt('Sales'),
      number: '9',
      date: '2026-04-12',
      mode: 'item-invoice',
      partyLedgerId: party,
      ledgerEntries: [
        { id: 'a', ledgerId: party, amount: 450 },
        { id: 'b', ledgerId: sales, amount: -450 },
      ],
      inventoryEntries: [
        {
          id: 'i',
          stockItemId: shirt,
          godownId: t.godown,
          qty: 5,
          rate: 100,
          amount: 500,
          inward: false,
          ledgerId: sales,
        },
      ],
    };
    const d = draftFromVoucher(t.books(), data, 'Sales');
    expect(d.mode).toBe('as-voucher');
    expect(d.keptInventory).toHaveLength(1);
    const v = buildVoucher(t.books(), d);
    expect(v.inventoryEntries).toEqual(data.inventoryEntries);
    expect(v.ledgerEntries.map((e) => e.amount)).toEqual([450, -450]);
  });
});

describe('accounting voucher logic — review fixes', () => {
  it('automatic numbering reads the running number after a prefix that contains digits', async () => {
    const t = await setup();
    const vtRec = t.books().voucherTypes.get(t.vt('Sales'))!;
    t.store.put({ ...vtRec, data: { ...vtRec.data, prefix: 'INV/24-25/', suffix: '/GST26' } });
    const sales = t.ledger('Sales', 'Sales Accounts');
    for (let i = 0; i < 3; i++) {
      const number = t.books().nextVoucherNumber(t.vt('Sales'));
      expect(number).toBe(`INV/24-25/${i + 1}/GST26`);
      t.save({
        voucherTypeId: t.vt('Sales'),
        number,
        date: '2026-04-10',
        mode: 'double-entry',
        ledgerEntries: [
          { id: 'a', ledgerId: t.cash, amount: 100 },
          { id: 'b', ledgerId: sales, amount: -100 },
        ],
        inventoryEntries: [],
      });
    }
    // A number typed by hand without the prefix still counts.
    t.save({
      voucherTypeId: t.vt('Sales'),
      number: '7',
      date: '2026-04-11',
      mode: 'double-entry',
      ledgerEntries: [],
      inventoryEntries: [],
    });
    expect(t.books().nextVoucherNumber(t.vt('Sales'))).toBe('INV/24-25/8/GST26');
  });

  it('altering an item invoice keeps each item on its own sales ledger', async () => {
    const t = await setup();
    const party = t.ledger('Ganesh Traders', 'Sundry Debtors');
    const salesA = t.ledger('Sales @5%', 'Sales Accounts');
    const salesB = t.ledger('Sales @12%', 'Sales Accounts');
    const shirt = t.item('Shirt');
    const trouser = t.item('Trouser');
    const data: Voucher = {
      voucherTypeId: t.vt('Sales'),
      number: '7',
      date: '2026-04-12',
      mode: 'item-invoice',
      partyLedgerId: party,
      ledgerEntries: [
        { id: 'p', ledgerId: party, amount: 300 },
        { id: 'a', ledgerId: salesA, amount: -100 },
        { id: 'b', ledgerId: salesB, amount: -200 },
      ],
      inventoryEntries: [
        {
          id: 'i1',
          stockItemId: shirt,
          godownId: t.godown,
          qty: 1,
          rate: 100,
          amount: 100,
          inward: false,
          ledgerId: salesA,
        },
        {
          id: 'i2',
          stockItemId: trouser,
          godownId: t.godown,
          qty: 1,
          rate: 200,
          amount: 200,
          inward: false,
          ledgerId: salesB,
        },
      ],
    };
    const d = draftFromVoucher(t.books(), data, 'Sales');
    expect(d.mode).toBe('item-invoice');
    const v = buildVoucher(t.books(), d);
    const byLedger = Object.fromEntries(v.ledgerEntries.map((e) => [e.ledgerId, e.amount]));
    expect(byLedger).toEqual({ [party]: 300, [salesA]: -100, [salesB]: -200 });
    expect(v.inventoryEntries.map((e) => e.ledgerId)).toEqual([salesA, salesB]);
    // Single-ledger invoices still follow the invoice's Sales ledger (changing it moves every item).
    const single = draftFromVoucher(
      t.books(),
      {
        ...data,
        ledgerEntries: [data.ledgerEntries[0]!, { id: 'a', ledgerId: salesA, amount: -300 }],
        inventoryEntries: data.inventoryEntries.map((e) => ({ ...e, ledgerId: salesA })),
      },
      'Sales',
    );
    const moved = buildVoucher(t.books(), { ...single, itemLedgerId: salesB });
    expect(moved.inventoryEntries.map((e) => e.ledgerId)).toEqual([salesB, salesB]);
    // Item → accounting invoice keeps the split too.
    const acc = convertDraft(t.books(), d, 'accounting-invoice');
    expect(acc.lines.filter((l) => l.ledgerId).map((l) => [l.ledgerId, l.amount])).toEqual([
      [salesA, 100],
      [salesB, 200],
    ]);
  });

  it('TDS on a purchase invoice is deducted from the supplier, TCS is added', async () => {
    const t = await setup();
    const contractor = t.ledger('Ravi Contractor', 'Sundry Creditors');
    const jobWork = t.ledger('Job Work Charges', 'Direct Expenses');
    const tds = t.ledger('TDS on Contract', 'Duties & Taxes', { taxType: 'tds', taxRate: 2 });
    const d = t.draft('Purchase', 'Purchase', {
      mode: 'accounting-invoice',
      partyId: contractor,
      lines: [line(jobWork, 10000), line(tds, null, { auto: true })],
    });
    const v = buildVoucher(t.books(), d);
    const byLedger = Object.fromEntries(v.ledgerEntries.map((e) => [e.ledgerId, e.amount]));
    expect(byLedger).toEqual({ [contractor]: -9800, [jobWork]: 10000, [tds]: -200 });
    const tcs = t.ledger('TCS Payable', 'Duties & Taxes', { taxType: 'tcs', taxRate: 1 });
    const debtor = t.ledger('Big Buyer', 'Sundry Debtors');
    const sales = t.ledger('Sales', 'Sales Accounts');
    const s = buildVoucher(
      t.books(),
      t.draft('Sales', 'Sales', {
        mode: 'accounting-invoice',
        partyId: debtor,
        lines: [line(sales, 10000), line(tcs, null, { auto: true })],
      }),
    );
    expect(Object.fromEntries(s.ledgerEntries.map((e) => [e.ledgerId, e.amount]))).toEqual({
      [debtor]: 10100,
      [sales]: -10000,
      [tcs]: -100,
    });
  });

  it('a generic GST ledger and rate-specific ones of the same head never charge tax twice', async () => {
    const t = await setup();
    const party = t.ledger('Ganesh Traders', 'Sundry Debtors', { state: 'Maharashtra' });
    const sales = t.ledger('Sales', 'Sales Accounts');
    const cgst = t.ledger('CGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'CGST' });
    const sgst = t.ledger('SGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'SGST' });
    const outC9 = t.ledger('Output CGST 9%', 'Duties & Taxes', {
      taxType: 'gst',
      gstDutyHead: 'CGST',
      taxRate: 9,
    });
    const outS9 = t.ledger('Output SGST 9%', 'Duties & Taxes', {
      taxType: 'gst',
      gstDutyHead: 'SGST',
      taxRate: 9,
    });
    const shirt = t.item('Shirt', { gstRate: 18 });
    const cap = t.item('Cap', { gstRate: 5 });
    const draft18 = t.draft('Sales', 'Sales', {
      mode: 'item-invoice',
      partyId: party,
      itemLedgerId: sales,
      items: [itemLine(shirt, 1, 1000)],
    });
    const auto = autoTaxLines(t.books(), draft18);
    expect(auto.map((l) => l.ledgerId)).toEqual([outC9, outS9]);
    expect(computeInvoice(t.books(), { ...draft18, lines: auto }).total).toBe(1180);
    // Mixed rates: the 9% ledgers take the 18% item, the generic ones only the 5% item.
    const mixed = t.draft('Sales', 'Sales', {
      mode: 'item-invoice',
      partyId: party,
      itemLedgerId: sales,
      items: [itemLine(shirt, 1, 1000), itemLine(cap, 1, 100)],
    });
    const lines = autoTaxLines(t.books(), mixed);
    expect(new Set(lines.map((l) => l.ledgerId))).toEqual(new Set([cgst, sgst, outC9, outS9]));
    const calc = computeInvoice(t.books(), { ...mixed, lines });
    expect(calc.total).toBe(1180 + 105);
  });

  it('a sales invoice against a delivery note does not move the stock again', async () => {
    const t = await setup();
    const party = t.ledger('Ganesh Traders', 'Sundry Debtors');
    const other = t.ledger('Other Buyer', 'Sundry Debtors');
    const sales = t.ledger('Sales', 'Sales Accounts');
    const shirt = t.item('Shirt', { openingQty: 8, openingRate: 100, openingValue: 800 });
    t.save({
      voucherTypeId: t.vt('Delivery Note'),
      number: 'DN-1',
      date: '2026-04-11',
      mode: 'item-invoice',
      partyLedgerId: party,
      ledgerEntries: [],
      inventoryEntries: [
        {
          id: 'd1',
          stockItemId: shirt,
          godownId: t.godown,
          qty: 2,
          rate: 150,
          amount: 300,
          inward: false,
          trackingNo: 'DN-1',
        },
      ],
    });
    expect(t.books().stockBalance(shirt, '2027-03-31').qty).toBe(6);
    const d = t.draft('Sales', 'Sales', {
      mode: 'item-invoice',
      partyId: party,
      itemLedgerId: sales,
      items: [itemLine(shirt, 2, 150, t.godown)],
      details: { dispatch: { deliveryNoteNos: 'dn-1' } },
    });
    const v = buildVoucher(t.books(), d);
    expect(v.inventoryEntries[0]!.trackingNo).toBe('DN-1');
    t.save(v);
    expect(t.books().stockBalance(shirt, '2027-03-31').qty).toBe(6);
    // Another party's invoice naming the same note number is not linked.
    const foreign = buildVoucher(t.books(), { ...d, partyId: other });
    expect(foreign.inventoryEntries[0]!.trackingNo).toBeUndefined();
    // A credit note tracked to a Rejections In does not bring the stock back twice.
    t.save({
      voucherTypeId: t.vt('Rejections In'),
      number: 'RI-1',
      date: '2026-04-12',
      mode: 'item-invoice',
      partyLedgerId: party,
      ledgerEntries: [],
      inventoryEntries: [
        {
          id: 'r1',
          stockItemId: shirt,
          godownId: t.godown,
          qty: 1,
          rate: 150,
          amount: 150,
          inward: true,
          trackingNo: 'RI-1',
        },
      ],
    });
    t.save({
      voucherTypeId: t.vt('Credit Note'),
      number: 'CN-1',
      date: '2026-04-13',
      mode: 'item-invoice',
      partyLedgerId: party,
      ledgerEntries: [
        { id: 'p', ledgerId: party, amount: -150 },
        { id: 's', ledgerId: sales, amount: 150 },
      ],
      inventoryEntries: [
        {
          id: 'c1',
          stockItemId: shirt,
          godownId: t.godown,
          qty: 1,
          rate: 150,
          amount: 150,
          inward: true,
          ledgerId: sales,
          trackingNo: 'RI-1',
        },
      ],
    });
    expect(t.books().stockBalance(shirt, '2027-03-31').qty).toBe(7);
  });

  it('editing quantity or rate keeps the line discount', () => {
    expect(discountedAmount(11, 100, 10)).toBe(990);
    expect(discountedAmount(10, 100, undefined)).toBe(1000);
    expect(rateForAmount(990, 11, 10)).toBe(100);
    expect(rateForAmount(100, 1, 100)).toBeNull();
    expect(
      itemAmount({
        key: 'k',
        stockItemId: 'x',
        godownId: null,
        qty: 10,
        rate: 100,
        amount: null,
        extra: { discountPct: 10 },
      }),
    ).toBe(900);
  });
});
