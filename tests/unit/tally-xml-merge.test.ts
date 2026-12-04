import { describe, expect, it } from 'vitest';
import { getBooks } from '@/lib/tally/engine/books';
import { buildTallyXml, decodeTallyBytes, parseTallyXml } from '@/lib/tally/tallyxml';
import type { Ledger, TallyRecord } from '@/lib/tally/types';
import {
  elements,
  fixtureBytes,
  fixtureText,
  importFixture,
  importGarments,
} from '../fixtures/tally/helpers';

const REAL = 'tallyprime-oct2026-utf16le.xml';

/** daybook.xml without GUID / REMOTEID / VCHKEY. */
function daybookWithoutIds(): string {
  return fixtureText('daybook.xml')
    .replace(/\s*<GUID>[^<]*<\/GUID>/g, '')
    .replace(/ (REMOTEID|VCHKEY)="[^"]*"/g, '');
}

describe('Tally XML merge without GUIDs', () => {
  it('merging a GUID-less file twice adds its vouchers once', async () => {
    const { store, companyId } = await importFixture('masters.xml');
    const text = daybookWithoutIds();
    for (let i = 0; i < 3; i++) {
      const r = parseTallyXml(text, { books: getBooks(store, companyId), fileName: 'daybook.xml' });
      store.putMany(r.records);
      expect(getBooks(store, companyId).vouchers).toHaveLength(7);
      if (i > 0) expect(r.counts.created).toBe(0);
    }
  });

  it('matches GUID-less vouchers against vouchers that came with GUIDs', async () => {
    const { store, books } = await importGarments();
    const companyId = books().companyId;
    const r = parseTallyXml(daybookWithoutIds(), { books: books(), fileName: 'daybook.xml' });
    store.putMany(r.records);
    expect(getBooks(store, companyId).vouchers).toHaveLength(7);
    expect(r.counts.created).toBe(0);
  });

  it('vouchers created here, exported (no GUID) and merged back are not duplicated', async () => {
    const { store, books } = await importGarments();
    const b = books();
    const sales = b.vouchers.find((v) => b.voucherTypeName(v) === 'Sales')!;
    const copy: TallyRecord<'voucher'> = {
      ...sales,
      id: `${sales.id}-copy`,
      data: { ...structuredClone(sales.data), number: '99' },
    };
    delete copy.data.tally;
    store.put(copy);
    const out = buildTallyXml(books(), { scope: 'vouchers' });
    expect(out.text).toContain('<VOUCHERNUMBER>99</VOUCHERNUMBER>');
    const r = parseTallyXml(out.text, { books: books(), fileName: out.filename });
    store.putMany(r.records);
    expect(books().vouchers).toHaveLength(8);
    expect(r.counts.created).toBe(0);
  });
});

describe('TallyPrime export (UTF-16LE, GST duty heads "CGST" / "SGST/UTGST" / "IGST")', () => {
  it('reads every duty head and writes untouched masters back byte-for-byte', async () => {
    const { store, companyId, result } = await importFixture(REAL);
    expect(result.warnings).toEqual([]);
    expect(result.counts.voucher).toBe(21);
    const b = getBooks(store, companyId);
    const head = (name: string) => b.ledgerByName(name)!.data.gstDutyHead;
    expect([head('Output CGST'), head('Output SGST'), head('Output IGST'), head('Input SGST')]).toEqual([
      'CGST',
      'SGST',
      'IGST',
      'SGST',
    ]);
    expect(b.ledgerByName('Deccan Fashions')!.data.pincode).toBe('411002');
    const out = buildTallyXml(b, { scope: 'all' });
    expect(Buffer.from(out.bytes).equals(Buffer.from(fixtureBytes(REAL)))).toBe(true);
    expect(decodeTallyBytes(out.bytes).encoding).toBe('utf-16le');
  });

  it('altering a party (TAXTYPE "Others" in the file, none in the model) patches only the changed field', async () => {
    const { store, companyId } = await importFixture(REAL);
    const b = getBooks(store, companyId);
    const deccan = b.ledgerByName('Deccan Fashions')!;
    const data: Ledger = { ...deccan.data, pincode: '411030', taxType: undefined };
    store.put({ ...deccan, data });
    const text = buildTallyXml(getBooks(store, companyId), { scope: 'all' }).text;
    const before = elements(fixtureText(REAL), 'LEDGER').find((e) =>
      e.startsWith('<LEDGER NAME="Deccan Fashions"'),
    )!;
    const after = elements(text, 'LEDGER').find((e) => e.startsWith('<LEDGER NAME="Deccan Fashions"'))!;
    const a = before.split(/\r?\n/);
    const changed = after
      .split(/\r?\n/)
      .filter((line, i) => line !== a[i])
      .map((l) => l.trim());
    expect(changed).toEqual([
      '<LEDGER NAME="Deccan Fashions" RESERVEDNAME="" ACTION="Alter">',
      '<PINCODE>411030</PINCODE>',
    ]);
  });
});
