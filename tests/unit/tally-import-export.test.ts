import { describe, expect, it } from 'vitest';
import {
  applyBankDates,
  bankLedgers,
  bankLines,
  brsSummary,
  buildBackup,
  importLedgerRows,
  importStockItemRows,
  ledgerCsvTemplate,
  ledgersToCsvRows,
  matchStatement,
  mergeIntoCompany,
  parseBackup,
  parseBankStatement,
  parseCsv,
  parseStatementDate,
  remapIds,
  restoreAsNew,
  restoreReplace,
  serializeBackup,
  stockItemCsvTemplate,
  stockItemsToCsvRows,
  tableToCsv,
  tableToExcelHtml,
  tableToJson,
  tableToPrintHtml,
  toCsv,
  uniqueCompanyName,
  vouchersToCsvRows,
} from '@/components/tally/screens/utilities/io';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import { trialBalance } from '@/lib/tally/engine/statements';
import { newId } from '@/lib/tally/ids';
import { createSampleCompany } from '@/lib/tally/sample';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import { buildTallyXml, decodeTallyBytes, parseTallyXml } from '@/lib/tally/tallyxml';
import type { Ledger, TallyRecord, Voucher } from '@/lib/tally/types';

async function emptyStore() {
  const store = new TallyStore();
  await store.open(`test-${newId()}`, { db: memoryDb() });
  return store;
}

async function sampleStore() {
  const store = await emptyStore();
  const records = createSampleCompany({ fyStart: '2026-04-01', seed: 7 });
  store.putMany(records);
  return { store, companyId: records.find((r) => r.kind === 'company')!.id };
}

async function smallCompany(name = 'Test Garments') {
  const store = await emptyStore();
  const records = seedCompany(defaultCompany({ name, fyStart: '2026-04-01', state: 'Maharashtra' }));
  store.putMany(records);
  const companyId = records[0]!.id;
  const books = getBooks(store, companyId);
  const gid = (n: string) => books.groupByName(n)!.id;
  const vt = (n: string) => [...books.voucherTypes.values()].find((v) => v.data.name === n)!.id;
  const ledger = (n: string, group: string, extra: Partial<Ledger> = {}) => {
    const id = newId();
    store.put({
      id,
      companyId,
      kind: 'ledger',
      deleted: false,
      updatedAt: '',
      data: {
        name: n,
        groupId: gid(group),
        openingBalance: 0,
        billWise: false,
        inventoryAffected: false,
        costCentresApplicable: false,
        ...extra,
      },
    });
    return id;
  };
  const voucher = (
    type: string,
    number: string,
    date: string,
    entries: [string, number, Partial<Voucher['ledgerEntries'][number]>?][],
  ) => {
    const id = newId();
    store.put({
      id,
      companyId,
      kind: 'voucher',
      deleted: false,
      updatedAt: '',
      data: {
        voucherTypeId: vt(type),
        number,
        date,
        mode: 'double-entry',
        ledgerEntries: entries.map(([ledgerId, amount, extra]) => ({
          id: newId(),
          ledgerId,
          amount,
          ...extra,
        })),
        inventoryEntries: [],
      },
    });
    return id;
  };
  return { store, companyId, books: () => getBooks(store, companyId), ledger, voucher, gid };
}

/* ------------------------------------------------------------------ backup */

describe('backup / restore (JSON)', () => {
  it('round-trips a company through the backup file', async () => {
    const { store, companyId } = await sampleStore();
    const file = buildBackup(store, [companyId], { source: 'Test' });
    const parsed = parseBackup(serializeBackup(file));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.companies).toHaveLength(1);
    const original = file.companies[0]!.records;
    const restored = parsed.value.companies[0]!.records;
    expect(restored).toHaveLength(original.length);
    expect(restored[0]!.kind).toBe('company');
    const byId = new Map(original.map((r) => [r.id, r]));
    for (const r of restored) expect(r.data).toEqual(byId.get(r.id)!.data);
  });

  it('restores as a NEW company with fresh ids and identical figures', async () => {
    const { store, companyId } = await sampleStore();
    const file = buildBackup(store, [companyId]);
    const parsed = parseBackup(serializeBackup(file));
    if (!parsed.ok) throw new Error(parsed.error);
    const records = restoreAsNew(
      parsed.value.companies[0]!,
      store.companies().map((c) => c.data.name),
    );
    const oldIds = new Set(file.companies[0]!.records.map((r) => r.id));
    expect(records.every((r) => !oldIds.has(r.id))).toBe(true);
    // No reference to an old id survives anywhere in the data.
    expect(oldIds.size).toBeGreaterThan(10);
    const json = JSON.stringify(records);
    for (const id of [...oldIds].slice(0, 200)) expect(json.includes(id)).toBe(false);

    store.putMany(records);
    const newCompany = records.find((r) => r.kind === 'company') as TallyRecord<'company'>;
    expect(newCompany.data.name).toMatch(/\(Restored\)$/);
    const a = getBooks(store, companyId);
    const b = getBooks(store, newCompany.id);
    expect(b.vouchers.length).toBe(a.vouchers.length);
    const from = a.data.booksFrom;
    const to = '2027-03-31';
    const ta = trialBalance(a, from, to);
    const tb = trialBalance(b, from, to);
    expect([tb.totalDebit, tb.totalCredit]).toEqual([ta.totalDebit, ta.totalCredit]);
    expect(tb.totalDebit).toBeGreaterThan(0);
  });

  it('replace restore tombstones records created after the backup', async () => {
    const { store, companyId, ledger } = await smallCompany();
    const file = buildBackup(store, [companyId]);
    const extra = ledger('Created Later', 'Sundry Debtors');
    const plan = restoreReplace(store, file.companies[0]!);
    const tomb = plan.find((r) => r.id === extra);
    expect(tomb?.deleted).toBe(true);
    store.putMany(plan);
    expect(store.get(extra)).toBeUndefined();
    expect(store.dirtyCount()).toBeGreaterThan(0);
  });

  it('rejects files that are not valid backups', () => {
    expect(parseBackup('not json').ok).toBe(false);
    expect(parseBackup('{"hello":1}').ok).toBe(false);
    expect(parseBackup(JSON.stringify({ format: 'tally-books-backup', version: 99, companies: [] })).ok).toBe(
      false,
    );
    const cid = newId();
    const company = {
      id: cid,
      companyId: cid,
      kind: 'company',
      data: { name: 'X', fyStart: '2026-04-01' },
      deleted: false,
      updatedAt: '',
    };
    const dup = {
      id: newId(),
      companyId: cid,
      kind: 'ledger',
      data: { name: 'A' },
      deleted: false,
      updatedAt: '',
    };
    const badFile = (records: unknown[]) =>
      JSON.stringify({
        format: 'tally-books-backup',
        version: 1,
        scope: 'all',
        createdAt: '',
        companies: [{ id: cid, name: 'X', records }],
      });
    expect(parseBackup(badFile([company, dup, dup])).ok).toBe(false);
    expect(parseBackup(badFile([company, { ...dup, companyId: newId() }])).ok).toBe(false);
    expect(parseBackup(badFile([dup])).ok).toBe(false);
    const ok = parseBackup(badFile([company, dup, { id: newId(), companyId: cid, kind: 'nope', data: {} }]));
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.warnings.join(' ')).toMatch(/damaged/);
  });

  it('remaps every reference and makes names unique', () => {
    const cid = 'c1';
    const records = [
      { id: cid, companyId: cid, kind: 'company', data: { name: 'A' }, deleted: false, updatedAt: '' },
      {
        id: 'g1',
        companyId: cid,
        kind: 'group',
        data: { name: 'G', parentId: null },
        deleted: false,
        updatedAt: '',
      },
      {
        id: 'l1',
        companyId: cid,
        kind: 'ledger',
        data: { name: 'L', groupId: 'g1' },
        deleted: false,
        updatedAt: '',
      },
    ] as unknown as TallyRecord[];
    const { records: out, idMap } = remapIds(records);
    expect((out[2]!.data as unknown as Ledger).groupId).toBe(idMap.get('g1'));
    expect(out[2]!.companyId).toBe(idMap.get('c1'));
    expect(uniqueCompanyName('A', ['a', 'A (Restored)'])).toBe('A (Restored 2)');
  });

  it('merges another company by master name and skips vouchers already present', async () => {
    const src = await smallCompany('Source');
    const party = src.ledger('Sharma Textiles', 'Sundry Debtors');
    const cash = src.books().ledgerByName('Cash')!.id;
    src.voucher('Receipt', '1', '2026-05-01', [
      [cash, 500],
      [party, -500],
    ]);
    const dst = await smallCompany('Target');
    dst.ledger('Sharma Textiles', 'Sundry Debtors');
    const incoming = buildBackup(src.store, [src.companyId]).companies[0]!.records;
    const first = mergeIntoCompany(dst.store, dst.companyId, incoming);
    expect(first.created.voucher).toBe(1);
    expect(first.created.ledger ?? 0).toBe(0); // Cash and Sharma Textiles already exist
    expect(first.created.group ?? 0).toBe(0);
    dst.store.putMany(first.records);
    const books = dst.books();
    const v = books.vouchers[0]!;
    expect(v.data.ledgerEntries.map((e) => books.ledgers.get(e.ledgerId)?.data.name).sort()).toEqual([
      'Cash',
      'Sharma Textiles',
    ]);
    const again = mergeIntoCompany(dst.store, dst.companyId, incoming);
    expect(again.created.voucher ?? 0).toBe(0);
  });

  it('skips merged vouchers dated before the books beginning date', async () => {
    const src = await smallCompany('Source');
    const cash = src.books().ledgerByName('Cash')!.id;
    const sales = src.ledger('Sales', 'Sales Accounts');
    src.voucher('Receipt', '1', '2026-03-15', [
      [cash, 5000],
      [sales, -5000],
    ]);
    src.voucher('Receipt', '2', '2026-05-01', [
      [cash, 700],
      [sales, -700],
    ]);
    const dst = await smallCompany('Target');
    const incoming = buildBackup(src.store, [src.companyId]).companies[0]!.records;
    const res = mergeIntoCompany(dst.store, dst.companyId, incoming);
    expect(res.created.voucher).toBe(1);
    expect(res.warnings.some((w) => /1 voucher\(s\) dated before the books beginning date/.test(w))).toBe(
      true,
    );
  });
});

/* --------------------------------------------------------------------- CSV */

describe('CSV', () => {
  it('writes and reads quotes, commas, new lines and BOM', () => {
    const rows = [
      ['Name', 'Address', 'Amount'],
      ['Shah & Sons', '12, "Main" Road\nSurat', 1500.5],
      ['  padded ', '', null],
    ];
    const text = '﻿' + toCsv(rows);
    expect(parseCsv(text)).toEqual([
      ['Name', 'Address', 'Amount'],
      ['Shah & Sons', '12, "Main" Road\nSurat', '1500.5'],
      ['  padded ', '', ''],
    ]);
  });

  it('detects semicolon and tab delimiters', () => {
    expect(parseCsv('a;b;c\n1;2;3\n')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ]);
    expect(parseCsv('a\tb\r\n1\t2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('imports ledgers from the template and exports them back', async () => {
    const { store, companyId, books } = await smallCompany();
    const res = importLedgerRows(store, companyId, parseCsv(ledgerCsvTemplate()));
    expect(res.created).toBe(2);
    expect(res.warnings).toEqual([]);
    store.putMany(res.records);
    const b = books();
    const party = b.ledgerByName('Sharma Textiles')!;
    expect(b.groups.get(party.data.groupId!)!.data.name).toBe('Sundry Debtors');
    expect(party.data.openingBalance).toBe(25000);
    expect(party.data.gstin).toBe('24ABCDE1234F1Z5');
    expect(party.data.billWise).toBe(true);
    const bank = b.ledgerByName('HDFC Bank Current A/c')!;
    expect(bank.data.bank?.ifsc).toBe('HDFC0001234');

    // Round trip into another company.
    const other = await smallCompany('Other');
    const csv = toCsv(ledgersToCsvRows(store, companyId));
    const again = importLedgerRows(other.store, other.companyId, parseCsv(csv));
    other.store.putMany(again.records);
    expect(other.books().ledgerByName('Sharma Textiles')!.data.openingBalance).toBe(25000);
    expect(again.updated).toBe(1); // Cash already exists → altered
  });

  it('applies the Dr/Cr column, the group nature and reports bad rows', async () => {
    const { store, companyId } = await smallCompany();
    const rows = parseCsv(
      toCsv([
        ['Ledger Name', 'Group', 'Opening Balance', 'Dr/Cr'],
        ['Capital - Ravi', 'Capital Account', '100000', ''],
        ['Advance to Staff', 'Loans & Advances (Asset)', '5000', 'Cr'],
        ['Nowhere', 'No Such Group', '1', ''],
        ['', 'Capital Account', '', ''],
      ]),
    );
    const res = importLedgerRows(store, companyId, rows);
    expect(res.created).toBe(2);
    expect(res.skipped).toBe(2);
    const by = new Map(res.records.map((r) => [(r.data as Ledger).name, r.data as Ledger]));
    expect(by.get('Capital - Ravi')!.openingBalance).toBe(-100000);
    expect(by.get('Advance to Staff')!.openingBalance).toBe(-5000);
    expect(res.warnings.some((w) => w.includes('No Such Group'))).toBe(true);
  });

  it('imports stock items creating missing groups and units', async () => {
    const { store, companyId, books } = await smallCompany();
    const res = importStockItemRows(store, companyId, parseCsv(stockItemCsvTemplate()));
    expect(res.created).toBe(2);
    expect(res.extra).toBeGreaterThanOrEqual(4); // Shirts, Fabric, Men, Pcs, Mtr
    store.putMany(res.records);
    const b = books();
    const fabric = [...b.stockItems.values()].find((s) => s.data.name === 'Denim Fabric')!;
    expect(fabric.data.openingValue).toBe(90000);
    expect(b.units.get(fabric.data.unitId!)!.data.symbol).toBe('Mtr');
    const rows = stockItemsToCsvRows(store, companyId);
    expect(rows).toHaveLength(3);
    expect(rows[1]![0]).toBe('Cotton Shirt - Blue M');
  });

  it('exports transactions with one row per ledger line', async () => {
    const { store, companyId } = await sampleStore();
    const books = getBooks(store, companyId);
    const rows = vouchersToCsvRows(books, books.data.booksFrom, '2027-03-31');
    const lines = books.vouchers.reduce(
      (n, v) => n + v.data.ledgerEntries.length + v.data.inventoryEntries.length,
      0,
    );
    expect(rows.length).toBe(lines + 1);
  });
});

/* ----------------------------------------------------------- reconciliation */

describe('bank reconciliation', () => {
  it('computes the bank balance and writes bank dates', async () => {
    const c = await smallCompany();
    const bank = c.ledger('HDFC Bank', 'Bank Accounts', { openingBalance: 10000 });
    const party = c.ledger('Sharma Textiles', 'Sundry Debtors');
    const supplier = c.ledger('Cotton Mills', 'Sundry Creditors');
    c.voucher('Receipt', '1', '2026-04-10', [
      [bank, 5000, { transactionType: 'cheque', instrumentNo: '000123', instrumentDate: '2026-04-10' }],
      [party, -5000],
    ]);
    c.voucher('Payment', '1', '2026-04-12', [
      [supplier, 2000],
      [bank, -2000, { transactionType: 'cheque', instrumentNo: '555', bankDate: '2026-04-14' }],
    ]);
    c.voucher('Payment', '2', '2026-04-20', [
      [supplier, 700],
      [bank, -700, { transactionType: 'cheque', instrumentNo: '556' }],
    ]);
    const books = c.books();
    expect(bankLedgers(books).map((l) => l.data.name)).toEqual(['HDFC Bank']);
    const lines = bankLines(books, bank);
    expect(lines).toHaveLength(3);
    expect(lines[0]!.particulars).toBe('Sharma Textiles');
    const asOn = '2026-04-30';
    const s = brsSummary(lines, books.ledgerBalance(bank, asOn), asOn);
    expect(s.books).toBe(12300);
    expect(s.notInBankDebit).toBe(5000);
    expect(s.notInBankCredit).toBe(700);
    expect(s.bank).toBe(8000);

    // Statement: the deposit cleared on the 13th, cheque 556 on the 25th.
    const csv = [
      'HDFC BANK LTD,Statement of account',
      '',
      'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
      '13/04/26,CLG SHARMA TEXTILES,000123,13/04/26,,"5,000.00",15000',
      '14/04/26,CHQ PAID 555,555,14/04/26,2000.00,,13000',
      '25/04/26,CHQ PAID 556,556,25/04/26,700.00,,12300',
      '26/04/26,BANK CHARGES,,26/04/26,59.00,,12241',
    ].join('\n');
    const { lines: st } = parseBankStatement(parseCsv(csv), asOn);
    expect(st).toHaveLength(4);
    expect(st[0]).toMatchObject({ date: '2026-04-13', amount: 5000, ref: '123' });
    const { matches, unmatched } = matchStatement(st, lines);
    expect(matches).toHaveLength(2); // 555 is already reconciled
    expect(unmatched.map((u) => u.description)).toEqual(['CHQ PAID 555', 'BANK CHARGES']);
    const changes = new Map(matches.map((m) => [m.key, m.line.date] as [string, string | null]));
    c.store.putMany(applyBankDates(books, changes));
    const after = c.books();
    const s2 = brsSummary(bankLines(after, bank), after.ledgerBalance(bank, asOn), asOn);
    expect(s2.notInBankDebit).toBe(0);
    expect(s2.notInBankCredit).toBe(0);
    expect(s2.bank).toBe(12300);
  });

  it('parses statement dates in the usual bank formats', () => {
    expect(parseStatementDate('05/04/2026', '2026-12-01')).toBe('2026-04-05');
    expect(parseStatementDate('2026-04-05', '2026-12-01')).toBe('2026-04-05');
    expect(parseStatementDate('05-Apr-26', '2026-12-01')).toBe('2026-04-05');
    expect(parseStatementDate('Opening Balance', '2026-12-01')).toBeNull();
  });
});

/* ------------------------------------------------------------- table export */

describe('report export (Ctrl+E)', () => {
  const table = {
    title: 'Trial Balance',
    subtitle: '1-Apr-26 to 31-Mar-27',
    columns: ['Particulars', 'Debit', 'Credit'],
    rows: [
      ['Capital Account', null, 100000],
      ['Cash <in hand>', 100000, null],
    ] as (string | number | null)[][],
  };
  it('CSV keeps numbers and titles', () => {
    const rows = parseCsv(tableToCsv(table));
    expect(rows[0]).toEqual(['Trial Balance']);
    expect(rows[2]).toEqual(['Particulars', 'Debit', 'Credit']);
    expect(rows[4]).toEqual(['Cash <in hand>', '100000', '']);
  });
  it('JSON has one object per row', () => {
    const json = JSON.parse(tableToJson(table));
    expect(json.rows[0]).toEqual({ Particulars: 'Capital Account', Debit: null, Credit: 100000 });
  });
  it('Excel / print HTML escape text and format numbers', () => {
    const xls = tableToExcelHtml(table, 'Acme & Co');
    expect(xls).toContain('Acme &amp; Co');
    expect(xls).toContain('Cash &lt;in hand&gt;');
    expect(xls).toContain('>100000<');
    expect(tableToPrintHtml(table)).toContain('1,00,000.00');
  });
});

/* ---------------------------------------------------------------- Tally XML */

const SAMPLE_TALLY_XML = `<ENVELOPE>
 <HEADER>
  <TALLYREQUEST>Import Data</TALLYREQUEST>
 </HEADER>
 <BODY>
  <IMPORTDATA>
   <REQUESTDESC>
    <REPORTNAME>All Masters</REPORTNAME>
    <STATICVARIABLES>
     <SVCURRENTCOMPANY>Sharma Garments</SVCURRENTCOMPANY>
    </STATICVARIABLES>
   </REQUESTDESC>
   <REQUESTDATA>
    <TALLYMESSAGE xmlns:UDF="TallyUDF">
     <LEDGER NAME="Sharma Textiles" RESERVEDNAME="">
      <GUID>5d7c1c1e-1d8e-4c55-9a39-1f0b6b1d0001-00000011</GUID>
      <PARENT>Sundry Debtors</PARENT>
      <OPENINGBALANCE>-25000.00</OPENINGBALANCE>
      <ISBILLWISEON>Yes</ISBILLWISEON>
      <LANGUAGENAME.LIST>
       <NAME.LIST TYPE="String">
        <NAME>Sharma Textiles</NAME>
       </NAME.LIST>
      </LANGUAGENAME.LIST>
     </LEDGER>
    </TALLYMESSAGE>
    <TALLYMESSAGE xmlns:UDF="TallyUDF">
     <LEDGER NAME="Sales Account" RESERVEDNAME="">
      <GUID>5d7c1c1e-1d8e-4c55-9a39-1f0b6b1d0001-00000012</GUID>
      <PARENT>Sales Accounts</PARENT>
      <LANGUAGENAME.LIST>
       <NAME.LIST TYPE="String">
        <NAME>Sales Account</NAME>
       </NAME.LIST>
      </LANGUAGENAME.LIST>
     </LEDGER>
    </TALLYMESSAGE>
    <TALLYMESSAGE xmlns:UDF="TallyUDF">
     <VOUCHER REMOTEID="5d7c1c1e-1d8e-4c55-9a39-1f0b6b1d0001-00000021" VCHKEY="5d7c1c1e-1d8e-4c55-9a39-1f0b6b1d0001-0000a7f1:00000008" VCHTYPE="Sales" ACTION="Create" OBJVIEW="Accounting Voucher View">
      <GUID>5d7c1c1e-1d8e-4c55-9a39-1f0b6b1d0001-00000021</GUID>
      <DATE>20260415</DATE>
      <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>
      <VOUCHERNUMBER>1</VOUCHERNUMBER>
      <PARTYLEDGERNAME>Sharma Textiles</PARTYLEDGERNAME>
      <NARRATION>Shirts sold</NARRATION>
      <ALLLEDGERENTRIES.LIST>
       <LEDGERNAME>Sharma Textiles</LEDGERNAME>
       <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
       <AMOUNT>-11800.00</AMOUNT>
      </ALLLEDGERENTRIES.LIST>
      <ALLLEDGERENTRIES.LIST>
       <LEDGERNAME>Sales Account</LEDGERNAME>
       <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
       <AMOUNT>11800.00</AMOUNT>
      </ALLLEDGERENTRIES.LIST>
     </VOUCHER>
    </TALLYMESSAGE>
   </REQUESTDATA>
  </IMPORTDATA>
 </BODY>
</ENVELOPE>
`;

describe('Tally XML (lib/tally/tallyxml)', () => {
  it('opens a TallyPrime export as a new company and exports it back', async () => {
    const bytes = new TextEncoder().encode(SAMPLE_TALLY_XML);
    const { text, encoding } = decodeTallyBytes(bytes);
    expect(encoding).toBe('utf-8');
    const result = parseTallyXml(text, { books: null, fileName: 'Master.xml', encoding });
    expect(result.companyName).toBe('Sharma Garments');
    const company = result.records.find((r) => r.kind === 'company');
    expect(company).toBeTruthy();
    const store = await emptyStore();
    store.putMany(result.records);
    const books = getBooks(store, company!.id);
    const party = books.ledgerByName('Sharma Textiles')!;
    expect(party).toBeTruthy();
    expect(books.groups.get(party.data.groupId!)!.data.name).toBe('Sundry Debtors');
    // Tally writes debit balances as negative numbers: −25000 in the file = 25,000 Dr.
    expect(party.data.openingBalance).toBe(25000);
    expect(books.vouchers).toHaveLength(1);
    expect(books.ledgerBalance(party.id, '2026-04-30')).toBe(36800);

    const out = buildTallyXml(books, { scope: 'all' });
    expect(out.bytes.length).toBeGreaterThan(0);
    const back = decodeTallyBytes(out.bytes).text;
    expect(back).toContain('Sharma Textiles');
    const again = parseTallyXml(back, { books: null, fileName: out.filename });
    expect(again.records.filter((r) => r.kind === 'voucher')).toHaveLength(1);
  });

  it('merging the same file into its own company does not duplicate anything', async () => {
    const first = parseTallyXml(SAMPLE_TALLY_XML, { books: null, fileName: 'Master.xml' });
    const store = await emptyStore();
    store.putMany(first.records);
    const companyId = first.records.find((r) => r.kind === 'company')!.id;
    const before = getBooks(store, companyId);
    const ledgers = before.ledgers.size;
    const merged = parseTallyXml(SAMPLE_TALLY_XML, { books: before, fileName: 'Master.xml' });
    expect(merged.records.some((r) => r.kind === 'company' && r.id !== companyId)).toBe(false);
    store.putMany(merged.records);
    const after = getBooks(store, companyId);
    expect(after.ledgers.size).toBe(ledgers);
    expect(after.vouchers).toHaveLength(1);
    expect(after.ledgerBalance(after.ledgerByName('Sharma Textiles')!.id, '2026-04-30')).toBe(36800);
  });
});
