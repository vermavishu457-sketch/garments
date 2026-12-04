import { describe, expect, it } from 'vitest';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import { trialBalance } from '@/lib/tally/engine/statements';
import { newId } from '@/lib/tally/ids';
import { buildTallyXml, parseTallyXml } from '@/lib/tally/tallyxml';
import type { Ledger, TallyRecord, Voucher } from '@/lib/tally/types';
import {
  elements,
  fixtureText,
  importFixture,
  importGarments,
  newStore,
  normalizeXml,
} from '../fixtures/tally/helpers';

/** Lines that differ between two texts with the same number of lines. */
function changedLines(a: string, b: string): { before: string; after: string }[] {
  const la = a.split(/\r?\n/);
  const lb = b.split(/\r?\n/);
  expect(lb.length).toBe(la.length);
  const out: { before: string; after: string }[] = [];
  la.forEach((line, i) => {
    if (line !== lb[i]) out.push({ before: line.trim(), after: lb[i]!.trim() });
  });
  return out;
}

function byName(xml: string, tag: string, name: string): string {
  const el = elements(xml, tag).find((e) => e.startsWith(`<${tag} NAME="${name}"`));
  if (!el) throw new Error(`${tag} ${name} not found`);
  return el;
}

function byRemoteId(xml: string, id: string): string {
  const el = elements(xml, 'VOUCHER').find((e) => e.includes(`REMOTEID="${id}"`));
  if (!el) throw new Error(`voucher ${id} not found`);
  return el;
}

describe('Tally XML export (round trip)', () => {
  it('writes an untouched masters file back byte-for-byte', async () => {
    const { store, companyId } = await importFixture('masters.xml');
    const out = buildTallyXml(getBooks(store, companyId), { scope: 'masters' });
    expect(out.text).toBe(fixtureText('masters.xml'));
    expect(out.filename).toBe('masters.xml');
  });

  it('writes untouched masters and day book back identically after a merge', async () => {
    const { books } = await importGarments();
    const masters = buildTallyXml(books(), { scope: 'masters' });
    expect(masters.text).toBe(fixtureText('masters.xml'));
    const vouchers = buildTallyXml(books(), { scope: 'vouchers' });
    expect(vouchers.text).toBe(fixtureText('daybook.xml'));
    const all = buildTallyXml(books(), { scope: 'all' });
    // Same objects as both files together, every element byte-identical.
    for (const tag of ['LEDGER', 'GROUP', 'STOCKITEM', 'VOUCHER', 'UNIT', 'GODOWN', 'BUDGET']) {
      const expected = [
        ...elements(fixtureText('masters.xml'), tag),
        ...elements(fixtureText('daybook.xml'), tag),
      ];
      expect(elements(all.text, tag)).toEqual(expected);
    }
    expect(elements(all.text, 'COMPANY')).toHaveLength(1);
    expect(
      normalizeXml(all.text).startsWith(normalizeXml(fixtureText('masters.xml')).split('<TALLYMESSAGE')[0]!),
    ).toBe(true);
  });

  it('patches only what was edited (ledger rename + opening, voucher amount)', async () => {
    const { store, books } = await importGarments();
    const b = books();
    const shree = b.ledgerByName('Shree Traders')!;
    store.put({ ...shree, data: { ...shree.data, name: 'Shree Traders & Co', openingBalance: 60000 } });
    const receipt = b.vouchers.find((v) => b.voucherTypeName(v) === 'Receipt')!;
    const bank = b.ledgerByName('HDFC Bank')!.id;
    const data: Voucher = structuredClone(receipt.data);
    for (const e of data.ledgerEntries) {
      e.amount = e.ledgerId === bank ? 16000 : -16000;
      if (e.billAllocations) e.billAllocations[0]!.amount = -11000;
    }
    data.narration = 'Ch. No. 445566 received (revised)';
    store.put({ ...receipt, data });

    const before = { masters: fixtureText('masters.xml'), daybook: fixtureText('daybook.xml') };
    const all = buildTallyXml(books(), { scope: 'all' }).text;

    // The edited ledger: only name, opening (ledger + opening bill stays) and ACTION change.
    const oldLedger = byName(before.masters, 'LEDGER', 'Shree Traders');
    const newLedger = byName(all, 'LEDGER', 'Shree Traders');
    expect(changedLines(oldLedger, newLedger)).toEqual([
      {
        before: '<LEDGER NAME="Shree Traders" RESERVEDNAME="">',
        after: '<LEDGER NAME="Shree Traders" RESERVEDNAME="" ACTION="Alter">',
      },
      {
        before: '<OPENINGBALANCE>-50000.00</OPENINGBALANCE>',
        after: '<OPENINGBALANCE>-60000.00</OPENINGBALANCE>',
      },
      { before: '<NAME>Shree Traders</NAME>', after: '<NAME>Shree Traders &amp; Co</NAME>' },
    ]);
    // Every other master is untouched.
    for (const tag of ['LEDGER', 'GROUP', 'STOCKITEM', 'UNIT', 'GODOWN', 'VOUCHERTYPE']) {
      const a = elements(before.masters, tag).filter((x) => !x.startsWith('<LEDGER NAME="Shree Traders"'));
      const c = elements(all, tag).filter((x) => !x.startsWith('<LEDGER NAME="Shree Traders"'));
      expect(c).toEqual(a);
    }

    // The edited receipt: amounts, bill, narration, ACTION and the renamed party.
    const id103 = 'a1b2c3d4-0000-0000-0000-000000000001-00000103';
    const diff = changedLines(byRemoteId(before.daybook, id103), byRemoteId(all, id103));
    expect(diff).toEqual([
      {
        before: expect.stringContaining('ACTION="Create"') as unknown as string,
        after: expect.stringContaining('ACTION="Alter"') as unknown as string,
      },
      {
        before: '<NARRATION>Ch. No. 445566 received against bills 1 &amp; OB/1</NARRATION>',
        after: '<NARRATION>Ch. No. 445566 received (revised)</NARRATION>',
      },
      {
        before: '<PARTYLEDGERNAME>Shree Traders</PARTYLEDGERNAME>',
        after: '<PARTYLEDGERNAME>Shree Traders &amp; Co</PARTYLEDGERNAME>',
      },
      {
        before: '<LEDGERNAME>Shree Traders</LEDGERNAME>',
        after: '<LEDGERNAME>Shree Traders &amp; Co</LEDGERNAME>',
      },
      { before: '<AMOUNT>15000.00</AMOUNT>', after: '<AMOUNT>16000.00</AMOUNT>' },
      { before: '<AMOUNT>10000.00</AMOUNT>', after: '<AMOUNT>11000.00</AMOUNT>' },
      { before: '<AMOUNT>-15000.00</AMOUNT>', after: '<AMOUNT>-16000.00</AMOUNT>' },
      { before: '<AMOUNT>-15000.00</AMOUNT>', after: '<AMOUNT>-16000.00</AMOUNT>' },
    ]);

    // Vouchers that only mention the renamed party get the new name, nothing else; ACTION unchanged.
    const id102 = 'a1b2c3d4-0000-0000-0000-000000000001-00000102';
    const saleDiff = changedLines(byRemoteId(before.daybook, id102), byRemoteId(all, id102));
    expect(
      saleDiff.every((d) => d.before.replace(/Shree Traders/g, 'Shree Traders &amp; Co') === d.after),
    ).toBe(true);
    expect(saleDiff.map((d) => d.before.replace(/>.*</, '><'))).toEqual([
      '<PARTYNAME></PARTYNAME>',
      '<PARTYLEDGERNAME></PARTYLEDGERNAME>',
      '<BASICBASEPARTYNAME></BASICBASEPARTYNAME>',
      '<LEDGERNAME></LEDGERNAME>',
    ]);
    // Vouchers not touching the party are byte-identical.
    for (const id of ['00000101', '00000104', '00000105', '00000106']) {
      const rid = `a1b2c3d4-0000-0000-0000-000000000001-${id}`;
      expect(byRemoteId(all, rid)).toBe(byRemoteId(before.daybook, rid));
    }

    // The exported file reads back to the same books.
    const back = parseTallyXml(all, { books: null, fileName: 'back.xml' });
    const s2 = await newStore();
    s2.putMany(back.records);
    const b2 = getBooks(s2, back.records[0]!.id);
    const b1 = books();
    for (const l of b1.ledgers.values()) {
      const other = b2.ledgerByName(l.data.name);
      expect(other, l.data.name).toBeDefined();
      expect(b2.ledgerBalance(other!.id, '2027-03-31'), l.data.name).toBe(
        b1.ledgerBalance(l.id, '2027-03-31'),
      );
    }
  });

  it('writes new masters and vouchers as fresh Tally XML that reads back the same', async () => {
    const { store, companyId, books } = await importGarments();
    const b = books();
    const debtors = b.groupByName('Sundry Debtors')!.id;
    const ledger: TallyRecord<'ledger'> = {
      id: newId(),
      companyId,
      kind: 'ledger',
      deleted: false,
      updatedAt: '',
      data: {
        name: 'New Fashion <Pune>',
        groupId: debtors,
        openingBalance: 2500,
        billWise: true,
        inventoryAffected: false,
        costCentresApplicable: false,
        state: 'Maharashtra',
        gstin: '27AAAAA0000A1Z5',
        gstRegistrationType: 'regular',
        address: 'Line 1\nLine 2',
      } satisfies Ledger,
    };
    store.put(ledger);
    const salesVt = [...b.voucherTypes.values()].find((v) => v.data.name === 'Sales')!.id;
    const tshirt = [...b.stockItems.values()].find((i) => i.data.name === 'T-Shirt')!.id;
    const salesLedger = b.ledgerByName('Sales GST 5%')!.id;
    const cgst = b.ledgerByName('CGST')!.id;
    const sgst = b.ledgerByName('SGST')!.id;
    const main = [...b.godowns.values()].find((g) => g.data.name === 'Main Location')!.id;
    store.put({
      id: newId(),
      companyId,
      kind: 'voucher',
      deleted: false,
      updatedAt: '',
      data: {
        voucherTypeId: salesVt,
        number: '2',
        date: '2026-05-02',
        mode: 'item-invoice',
        partyLedgerId: ledger.id,
        narration: 'New sale',
        ledgerEntries: [
          {
            id: newId(),
            ledgerId: ledger.id,
            amount: 3150,
            billAllocations: [{ type: 'new', name: '2', amount: 3150 }],
          },
          { id: newId(), ledgerId: salesLedger, amount: -3000 },
          { id: newId(), ledgerId: cgst, amount: -75 },
          { id: newId(), ledgerId: sgst, amount: -75 },
        ],
        inventoryEntries: [
          {
            id: newId(),
            stockItemId: tshirt,
            godownId: main,
            qty: 6,
            rate: 500,
            amount: 3000,
            inward: false,
            ledgerId: salesLedger,
          },
        ],
      },
    });
    const out = buildTallyXml(books(), { scope: 'all' }).text;
    const newLedger = byName(out, 'LEDGER', 'New Fashion &lt;Pune&gt;');
    expect(newLedger).toContain('ACTION="Create"');
    expect(newLedger).toContain('<PARENT>Sundry Debtors</PARENT>');
    expect(newLedger).toContain('<OPENINGBALANCE>-2500.00</OPENINGBALANCE>');
    // New masters come before the first voucher; new vouchers after the last one.
    expect(out.indexOf(newLedger)).toBeLessThan(out.indexOf('<VOUCHER '));
    const fresh = elements(out, 'VOUCHER').at(-1)!;
    expect(fresh).toContain('VCHTYPE="Sales" ACTION="Create"');
    expect(fresh).toContain('<ACTUALQTY> 6 Pcs</ACTUALQTY>');
    expect(fresh).toContain('<RATE>500.00/Pcs</RATE>');
    expect(fresh).toContain('<LEDGERNAME>Sales GST 5%</LEDGERNAME>');

    const back = parseTallyXml(out, { books: null, fileName: 'x.xml' });
    expect(back.counts.autoCreated).toBe(0);
    const s2 = await newStore();
    s2.putMany(back.records);
    const b2 = getBooks(s2, back.records[0]!.id);
    const b1 = books();
    expect(b2.vouchers).toHaveLength(b1.vouchers.length);
    for (const l of b1.ledgers.values()) {
      expect(b2.ledgerBalance(b2.ledgerByName(l.data.name)!.id, '2027-03-31'), l.data.name).toBe(
        b1.ledgerBalance(l.id, '2027-03-31'),
      );
    }
    const tb = trialBalance(b2, '2026-04-01', '2027-03-31');
    expect(tb.totalDebit).toBe(tb.totalCredit);
    const item = [...b2.stockItems.values()].find((i) => i.data.name === 'T-Shirt')!.id;
    expect(b2.stockBalance(item, '2027-03-31').qty).toBe(176);
  });

  it('writes deleted originals as ACTION="Delete" when given the store', async () => {
    const { store, books } = await importGarments();
    const b = books();
    const journal = b.vouchers.find((v) => b.voucherTypeName(v) === 'Journal')!;
    store.remove(journal.id);
    const without = buildTallyXml(books(), { scope: 'vouchers' }).text;
    expect(without).not.toContain('00000105');
    const out = buildTallyXml(books(), { scope: 'vouchers', store }).text;
    const del = byRemoteId(out, 'a1b2c3d4-0000-0000-0000-000000000001-00000105');
    expect(del).toContain('ACTION="Delete"');
    expect(del).toContain('<VOUCHERNUMBER>1</VOUCHERNUMBER>');
    expect(del).not.toContain('ALLLEDGERENTRIES');

    // Reading that file into another copy of the books deletes the voucher there too.
    const other = await importGarments();
    expect(other.books().vouchers).toHaveLength(7);
    const res = parseTallyXml(out, { books: other.books(), fileName: 'with-delete.xml' });
    expect(res.counts.deleted).toBe(1);
    other.store.putMany(res.records);
    expect(other.books().vouchers).toHaveLength(6);
    expect(other.books().vouchers.some((v) => v.data.tally?.guid === journal.data.tally?.guid)).toBe(false);
  });

  it('exports a company created here (no source file) in TallyPrime format', async () => {
    const store = await newStore();
    const records = seedCompany(
      defaultCompany({ name: 'Local Co', fyStart: '2026-04-01', state: 'Gujarat' }),
    );
    store.putMany(records);
    const companyId = records[0]!.id;
    const b0 = getBooks(store, companyId);
    const cash = b0.ledgerByName('Cash')!.id;
    const capital = newId();
    store.put({
      id: capital,
      companyId,
      kind: 'ledger',
      deleted: false,
      updatedAt: '',
      data: {
        name: 'Owner',
        groupId: b0.groupByName('Capital Account')!.id,
        openingBalance: -1000,
        billWise: false,
        inventoryAffected: false,
        costCentresApplicable: false,
      },
    });
    const vt = [...b0.voucherTypes.values()].find((v) => v.data.name === 'Receipt')!.id;
    store.put({
      id: newId(),
      companyId,
      kind: 'voucher',
      deleted: false,
      updatedAt: '',
      data: {
        voucherTypeId: vt,
        number: '1',
        date: '2026-06-01',
        mode: 'double-entry',
        ledgerEntries: [
          { id: newId(), ledgerId: cash, amount: 700 },
          { id: newId(), ledgerId: capital, amount: -700 },
        ],
        inventoryEntries: [],
      },
    });
    const unitId = newId();
    store.put({
      id: unitId,
      companyId,
      kind: 'unit',
      deleted: false,
      updatedAt: '',
      data: { type: 'simple', symbol: 'Mtr', formalName: 'Metre', uqc: 'MTR-METERS', decimals: 2 },
    });
    store.put({
      id: newId(),
      companyId,
      kind: 'stockItem',
      deleted: false,
      updatedAt: '',
      data: {
        name: 'Denim Fabric',
        groupId: null,
        categoryId: null,
        unitId,
        gstApplicable: true,
        hsn: '5209',
        gstRate: 5,
        costingMethod: 'avg',
        marketValuation: 'avg-price',
        openingQty: 12.5,
        openingRate: 80,
        openingValue: 1000,
      },
    });
    const out = buildTallyXml(getBooks(store, companyId), { scope: 'all' });
    expect(out.text.startsWith('<ENVELOPE>\r\n <HEADER>\r\n  <TALLYREQUEST>Import Data</TALLYREQUEST>')).toBe(
      true,
    );
    expect(byName(out.text, 'UNIT', 'Mtr')).toContain('<NAME>Mtr</NAME>');
    expect(byName(out.text, 'STOCKITEM', 'Denim Fabric')).toContain(
      '<OPENINGBALANCE> 12.50 Mtr</OPENINGBALANCE>',
    );
    expect(out.text).toContain('<SVCURRENTCOMPANY>Local Co</SVCURRENTCOMPANY>');
    expect(out.filename).toBe('Local Co - Masters and Vouchers.xml');
    // Predefined masters are Tally's own: not written.
    expect(out.text).not.toContain('<GROUP NAME="Sundry Debtors"');
    const back = parseTallyXml(out.text, { books: null });
    const s2 = await newStore();
    s2.putMany(back.records);
    const b2 = getBooks(s2, back.records[0]!.id);
    expect(back.counts.autoCreated).toBe(0);
    expect(b2.ledgerBalance(b2.ledgerByName('Owner')!.id, '2027-03-31')).toBe(-1700);
    expect(b2.ledgerBalance(b2.ledgerByName('Cash')!.id, '2027-03-31')).toBe(700);
    const denim = [...b2.stockItems.values()].find((i) => i.data.name === 'Denim Fabric')!;
    expect(denim.data).toMatchObject({
      openingQty: 12.5,
      openingRate: 80,
      openingValue: 1000,
      hsn: '5209',
      gstRate: 5,
    });
    expect(b2.units.get(denim.data.unitId!)!.data).toMatchObject({
      symbol: 'Mtr',
      formalName: 'Metre',
      uqc: 'MTR-METERS',
      decimals: 2,
    });
    // UTF-16 on request, with BOM.
    const u16 = buildTallyXml(getBooks(store, companyId), { scope: 'masters', encoding: 'utf-16le' });
    expect([u16.bytes[0], u16.bytes[1]]).toEqual([0xff, 0xfe]);
  });
});
