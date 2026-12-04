import { describe, expect, it } from 'vitest';
import { getBooks } from '@/lib/tally/engine/books';
import { balanceSheet, trialBalance } from '@/lib/tally/engine/statements';
import { buildTallyXml, decodeTallyBytes, parseTallyXml } from '@/lib/tally/tallyxml';
import {
  fixtureBytes,
  fixtureText,
  importFixture,
  importGarments,
  newStore,
} from '../fixtures/tally/helpers';

describe('Tally XML import', () => {
  it('reads a TallyPrime masters export into a new company', async () => {
    const { store, companyId, result } = await importFixture('masters.xml');
    expect(result.companyName).toBe('Shree Garments Pvt Ltd');
    expect(result.counts).toMatchObject({
      group: 4,
      ledger: 13,
      voucherType: 2,
      unit: 3,
      godown: 2,
      stockGroup: 2,
      stockCategory: 1,
      stockItem: 2,
      costCategory: 1,
      costCentre: 1,
      currency: 1,
      preserved: 2,
      autoCreated: 0,
    });
    expect(result.warnings).toEqual([]);

    const books = getBooks(store, companyId);
    expect(books.company.data.state).toBe('Maharashtra');
    // Reserved groups map onto our predefined ones (no duplicates).
    expect([...books.groups.values()].filter((g) => g.data.name === 'Sundry Debtors')).toHaveLength(1);
    expect(books.groups.size).toBe(29); // 28 predefined + Mumbai Debtors
    const mumbai = books.groupByName('Mumbai Debtors')!;
    expect(mumbai.data.alias).toBe('MUM-DR');
    expect(books.groups.get(mumbai.data.parentId!)!.data.name).toBe('Sundry Debtors');
    expect(books.natureOf(mumbai.id)).toBe('assets');

    // Ledgers: Tally negative opening = Debit.
    const shree = books.ledgerByName('Shree Traders')!;
    expect(shree.data.openingBalance).toBe(50000);
    expect(shree.data.groupId).toBe(mumbai.id);
    expect(shree.data.gstin).toBe('27AABCS1234K1Z5');
    expect(shree.data.state).toBe('Maharashtra');
    expect(shree.data.address).toBe('12, Kalbadevi Road\nMumbai');
    expect(shree.data.billWise).toBe(true);
    expect(shree.data.creditPeriodDays).toBe(30);
    expect(shree.data.openingBills).toEqual([
      { name: 'OB/1', date: '2026-03-15', amount: 50000, dueDate: '2026-04-14' },
    ]);
    expect(books.ledgerByName('Capital A/c')!.data.openingBalance).toBe(-500000);
    expect(books.ledgerByName('HDFC Bank')!.data.bank).toEqual({
      accountHolder: 'Shree Garments Pvt Ltd',
      accountNo: '50200012345678',
      ifsc: 'HDFC0000123',
      bankName: 'HDFC Bank',
      branch: 'Andheri East',
    });
    expect(books.ledgerByName('CGST')!.data).toMatchObject({ taxType: 'gst', gstDutyHead: 'CGST' });
    expect(books.ledgerByName('Sales GST 5%')!.data).toMatchObject({
      hsn: '6109',
      gstRate: 5,
      gstApplicable: true,
      taxability: 'taxable',
    });
    const pl = books.profitLossLedger()!;
    expect(pl.data.name).toBe('Profit & Loss A/c');
    expect([...books.ledgers.values()].filter((l) => l.data.special === 'profit-loss')).toHaveLength(1);
    expect([...books.ledgers.values()].filter((l) => l.data.name === 'Cash')).toHaveLength(1);

    // Voucher types: user type inherits its base.
    const salesGst = [...books.voucherTypes.values()].find((v) => v.data.name === 'Sales GST')!;
    expect(salesGst.data).toMatchObject({
      base: 'Sales',
      abbreviation: 'SalesG',
      prefix: 'SG/',
      numbering: 'automatic',
    });

    // Inventory masters.
    const units = [...books.units.values()];
    const pcs = units.find((u) => u.data.symbol === 'Pcs')!;
    expect(pcs.data).toMatchObject({ type: 'simple', formalName: 'Pieces', uqc: 'PCS-PIECES', decimals: 0 });
    const box12 = units.find((u) => u.data.symbol === 'Box of 12 Pcs')!;
    expect(box12.data.type).toBe('compound');
    expect(books.units.get(box12.data.firstUnitId!)!.data.symbol).toBe('Box');
    expect(box12.data.conversion).toBe(12);
    const tshirt = [...books.stockItems.values()].find((i) => i.data.name === 'T-Shirt')!;
    expect(tshirt.data).toMatchObject({
      openingQty: 100,
      openingRate: 250,
      openingValue: 25000,
      hsn: '6109',
      gstRate: 5,
      alias: 'TS-01',
    });
    expect(books.stockGroups.get(tshirt.data.groupId!)!.data.name).toBe("Men's Wear");
    expect(books.stockCategories.get(tshirt.data.categoryId!)!.data.name).toBe('Cotton');
    const jeans = [...books.stockItems.values()].find((i) => i.data.name === 'Jeans')!;
    expect(jeans.data.categoryId).toBeNull();
    expect(books.godowns.get(jeans.data.openingGodownId!)!.data.name).toBe('Warehouse 2');
    expect([...books.godowns.values()].filter((g) => g.data.name === 'Main Location')).toHaveLength(1);
    expect(books.currencies.size).toBe(1);

    // Opening balances agree (ledgers + opening stock).
    expect(books.openingDifference()).toBe(0);
  });

  it('merges a day book into the company and computes balances', async () => {
    const { vouchers, books } = await importGarments();
    expect(vouchers.counts.voucher).toBe(7);
    expect(vouchers.counts.autoCreated).toBe(0);
    expect(vouchers.warnings).toEqual([]);
    const b = books();
    expect(b.vouchers).toHaveLength(7);
    // No master was duplicated by the merge.
    expect(b.ledgers.size).toBe(13);

    const bal = (name: string) => b.ledgerBalance(b.ledgerByName(name)!.id, '2027-03-31');
    expect(bal('Capital A/c')).toBe(-495000);
    expect(bal('HDFC Bank')).toBe(305000);
    expect(bal('Cash')).toBe(15000);
    expect(bal('Shree Traders')).toBe(54950);
    expect(bal('Gujarat Fabrics')).toBe(-141000);
    expect(bal('Sales GST 5%')).toBe(-19000);
    expect(bal('Purchase GST 5%')).toBe(20000);
    expect(bal('CGST')).toBe(-475);
    expect(bal('SGST')).toBe(-475);
    expect(bal('IGST')).toBe(1000);
    expect(bal('Rent')).toBe(10000);

    for (const v of b.vouchers) {
      const t = b.voucherTotals(v);
      expect(t.debit).toBe(t.credit);
    }
    const tb = trialBalance(b, '2026-04-01', '2027-03-31');
    expect(tb.totalDebit).toBe(tb.totalCredit);

    // Item invoice: sales ledger line = sum of items; stock moved.
    const sale = b.vouchers.find((v) => b.voucherTypeName(v) === 'Sales')!;
    expect(sale.data.mode).toBe('item-invoice');
    expect(sale.data.inventoryEntries).toHaveLength(2);
    expect(sale.data.inventoryEntries.every((e) => !e.inward)).toBe(true);
    const salesLedger = b.ledgerByName('Sales GST 5%')!.id;
    expect(sale.data.ledgerEntries.find((e) => e.ledgerId === salesLedger)!.amount).toBe(-20000);
    expect(sale.data.party).toMatchObject({ gstin: '27AABCS1234K1Z5', placeOfSupply: 'Maharashtra' });
    expect(sale.data.dispatch).toMatchObject({ dispatchedThrough: 'VRL Logistics', destination: 'Mumbai' });
    const receipt = b.vouchers.find((v) => b.voucherTypeName(v) === 'Receipt')!;
    const shreeLine = receipt.data.ledgerEntries.find(
      (e) => e.ledgerId === b.ledgerByName('Shree Traders')!.id,
    )!;
    expect(shreeLine.billAllocations).toEqual([
      { type: 'agst', name: '1', amount: -10000 },
      { type: 'agst', name: 'OB/1', amount: -5000 },
    ]);
    const bankLine = receipt.data.ledgerEntries.find((e) => e.ledgerId === b.ledgerByName('HDFC Bank')!.id)!;
    expect(bankLine).toMatchObject({
      transactionType: 'cheque',
      instrumentNo: '445566',
      instrumentDate: '2026-04-09',
    });
    const payment = b.vouchers.find((v) => b.voucherTypeName(v) === 'Payment')!;
    expect(payment.data.narration).toBe('Factory rent for April <paid by NEFT>');
    expect(payment.data.ledgerEntries[0]!.costAllocations).toHaveLength(1);
    const journal = b.vouchers.find((v) => b.voucherTypeName(v) === 'Journal')!;
    expect(journal.data.narration).toBe('Drawings by partner\nApproved by MD');

    const tshirt = [...b.stockItems.values()].find((i) => i.data.name === 'T-Shirt')!.id;
    const jeans = [...b.stockItems.values()].find((i) => i.data.name === 'Jeans')!.id;
    expect(b.stockBalance(tshirt, '2027-03-31').qty).toBe(182);
    expect(b.stockBalance(jeans, '2027-03-31').qty).toBe(40);
    const w2 = [...b.godowns.values()].find((g) => g.data.name === 'Warehouse 2')!.id;
    expect(b.stockBalance(tshirt, '2027-03-31', w2).qty).toBe(10);
  });

  it('re-importing the same day book does not duplicate anything', async () => {
    const { store, companyId } = await importGarments();
    const again = parseTallyXml(fixtureText('daybook.xml'), {
      books: getBooks(store, companyId),
      fileName: 'daybook.xml',
    });
    expect(again.counts.unchanged).toBe(7);
    expect(again.records.filter((r) => r.kind !== 'company')).toHaveLength(0);
    const m = parseTallyXml(fixtureText('masters.xml'), {
      books: getBooks(store, companyId),
      fileName: 'masters.xml',
    });
    expect(m.records.filter((r) => r.kind !== 'company' && r.kind !== 'voucher')).toHaveLength(0);
  });

  it('decodes a UTF-16 LE (Unicode) export with BOM and keeps it on export', async () => {
    const bytes = fixtureBytes('unicode-utf16le.xml');
    const decoded = decodeTallyBytes(bytes);
    expect(decoded.encoding).toBe('utf-16le');
    expect(decoded.bom).toBe(true);
    const { store, companyId, result } = await importFixture('unicode-utf16le.xml');
    expect(result.companyName).toBe('श्री वस्त्र भंडार');
    const books = getBooks(store, companyId);
    expect(books.ledgerByName('राम ट्रेडर्स')!.data.openingBalance).toBe(1500.5);
    expect(books.ledgerByName('Capital ₹ Account')!.data.openingBalance).toBe(-1500.5);
    const out = buildTallyXml(books, { scope: 'masters' });
    expect(out.bytes[0]).toBe(0xff);
    expect(out.bytes[1]).toBe(0xfe);
    expect(Buffer.from(out.bytes).equals(Buffer.from(bytes))).toBe(true);
  });

  it('sniffs UTF-16 without BOM and falls back for odd input', () => {
    const text = '<ENVELOPE></ENVELOPE>';
    const le = new Uint8Array(Buffer.from(text, 'utf16le'));
    expect(decodeTallyBytes(le)).toMatchObject({ text, encoding: 'utf-16le', bom: false });
    const be = new Uint8Array(le.length);
    for (let i = 0; i < le.length; i += 2) {
      be[i] = le[i + 1]!;
      be[i + 1] = le[i]!;
    }
    expect(decodeTallyBytes(be)).toMatchObject({ text, encoding: 'utf-16be' });
    expect(decodeTallyBytes(new Uint8Array([0xef, 0xbb, 0xbf, 0x3c, 0x41, 0x3e]))).toMatchObject({
      text: '<A>',
      encoding: 'utf-8',
      bom: true,
    });
  });

  it('auto-creates masters a voucher uses but the file does not define', () => {
    const xml = `<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA><TALLYMESSAGE xmlns:UDF="TallyUDF">
<VOUCHER VCHTYPE="Payment" ACTION="Create"><DATE>20260501</DATE><VOUCHERTYPENAME>Payment</VOUCHERTYPENAME><VOUCHERNUMBER>7</VOUCHERNUMBER>
<ALLLEDGERENTRIES.LIST><LEDGERNAME>Electricity</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-1200.00</AMOUNT></ALLLEDGERENTRIES.LIST>
<ALLLEDGERENTRIES.LIST><LEDGERNAME>Cash</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>1200.00</AMOUNT></ALLLEDGERENTRIES.LIST>
</VOUCHER></TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
    const res = parseTallyXml(xml, { books: null, fileName: 'Electricity Co.xml' });
    expect(res.companyName).toBe('Electricity Co');
    expect(res.counts.autoCreated).toBe(1);
    expect(res.warnings.some((w) => w.includes('"Electricity"'))).toBe(true);
    const company = res.records.find((r) => r.kind === 'company')!;
    expect((company.data as { fyStart: string }).fyStart).toBe('2026-04-01');
  });

  it('never imports vouchers dated before the books beginning date (the books would stop agreeing)', async () => {
    const vch = (
      date: string,
      no: string,
    ) => `<VOUCHER VCHTYPE="Sales" ACTION="Create"><DATE>${date}</DATE><VOUCHERTYPENAME>Sales</VOUCHERTYPENAME><VOUCHERNUMBER>${no}</VOUCHERNUMBER>
<ALLLEDGERENTRIES.LIST><LEDGERNAME>Cash</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-5000.00</AMOUNT></ALLLEDGERENTRIES.LIST>
<ALLLEDGERENTRIES.LIST><LEDGERNAME>Sales</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>5000.00</AMOUNT></ALLLEDGERENTRIES.LIST>
</VOUCHER>`;
    const wrap = (body: string) =>
      `<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA><TALLYMESSAGE xmlns:UDF="TallyUDF">${body}</TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
    const { store, companyId } = await importGarments();
    const books = getBooks(store, companyId);
    expect(books.booksFrom).toBe('2026-04-01');
    const res = parseTallyXml(wrap(vch('20260315', 'OLD-1') + vch('20260420', 'NEW-1')), {
      books,
      fileName: 'late.xml',
    });
    const vouchers = res.records.filter((r) => r.kind === 'voucher');
    expect(vouchers.map((r) => (r.data as { number: string }).number)).toEqual(['NEW-1']);
    expect(res.warnings.some((w) => /1 voucher\(s\) dated before the books beginning date/.test(w))).toBe(
      true,
    );
    store.putMany(res.records);
    const tb = trialBalance(getBooks(store, companyId), '2026-04-01', '2027-03-31');
    expect(tb.totalDebit).toBe(tb.totalCredit);

    // A new company opens its books early enough for every voucher of the file.
    const fresh = parseTallyXml(wrap(vch('20260315', 'OLD-1') + vch('20260420', 'NEW-1')), {
      books: null,
      fileName: 'two-years.xml',
      fyStart: '2026-04-01',
    });
    const company = fresh.records.find((r) => r.kind === 'company')!.data as {
      fyStart: string;
      booksFrom: string;
    };
    expect(company).toMatchObject({ fyStart: '2026-04-01', booksFrom: '2025-04-01' });
    expect(fresh.records.filter((r) => r.kind === 'voucher')).toHaveLength(2);
    const s2 = await newStore();
    s2.putMany(fresh.records);
    const b2 = getBooks(s2, fresh.records.find((r) => r.kind === 'company')!.id);
    const tb2 = trialBalance(b2, '2026-04-01', '2027-03-31');
    expect(tb2.totalDebit).toBe(tb2.totalCredit);
    const bs2 = balanceSheet(b2, '2026-04-01', '2027-03-31');
    expect(bs2.totalAssets).toBe(bs2.totalLiabilities);
    expect(bs2.totalAssets).toBe(10000);
  });

  it('reads the COLLECTION-style XML of Tally HTTP / ODBC exports', () => {
    const xml = `<ENVELOPE>
 <HEADER><VERSION>1</VERSION><STATUS>1</STATUS></HEADER>
 <BODY><DESC></DESC><DATA><COLLECTION>
  <LEDGER NAME="Axis Bank" RESERVEDNAME=""><PARENT TYPE="String">Bank Accounts</PARENT><OPENINGBALANCE TYPE="Amount">-1000.00</OPENINGBALANCE></LEDGER>
  <LEDGER NAME="Loan from Director" RESERVEDNAME=""><PARENT TYPE="String">Unsecured Loans</PARENT><OPENINGBALANCE TYPE="Amount">1000.00</OPENINGBALANCE></LEDGER>
 </COLLECTION></DATA></BODY>
</ENVELOPE>`;
    const res = parseTallyXml(xml, { books: null, fileName: 'ledgers.xml' });
    expect(res.counts.ledger).toBe(2);
    const axis = res.records.find(
      (r) => r.kind === 'ledger' && (r.data as { name: string }).name === 'Axis Bank',
    )!;
    expect((axis.data as { openingBalance: number }).openingBalance).toBe(1000);
  });
});
