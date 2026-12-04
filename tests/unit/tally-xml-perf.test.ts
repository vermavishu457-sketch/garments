import { describe, expect, it } from 'vitest';
import { getBooks } from '@/lib/tally/engine/books';
import { trialBalance } from '@/lib/tally/engine/statements';
import { buildTallyXml, parseTallyXml } from '@/lib/tally/tallyxml';
import { bigTallyFile } from '../fixtures/tally/generate';
import { newStore } from '../fixtures/tally/helpers';

describe('Tally XML performance', () => {
  it('parses a 5,000-voucher day book in under 3 seconds and writes it back unchanged', async () => {
    const file = bigTallyFile(5000);
    // Warm up the JIT on a small file, then take the best of three runs (other test files run in parallel).
    parseTallyXml(bigTallyFile(300).text, { books: null });
    let res = parseTallyXml(file.text, { books: null, fileName: 'DayBook.xml' });
    let parseMs = Infinity;
    for (let run = 0; run < 3; run++) {
      const t0 = performance.now();
      res = parseTallyXml(file.text, { books: null, fileName: 'DayBook.xml' });
      parseMs = Math.min(parseMs, performance.now() - t0);
    }
    console.info(`5,000 vouchers: parse ${parseMs.toFixed(0)} ms`);
    expect(parseMs).toBeLessThan(3000);
    expect(res.counts.voucher).toBe(5000);
    expect(res.warnings).toEqual([]);

    const store = await newStore();
    store.putMany(res.records);
    const companyId = res.records[0]!.id;
    const books = getBooks(store, companyId);
    expect(books.vouchers).toHaveLength(5000);
    const bank = books.ledgerByName('ICICI Bank')!.id;
    expect(books.ledgerBalance(bank, '2027-03-31')).toBe(100000 + file.receipts * 100 - file.journals * 50);
    const tb = trialBalance(books, '2026-04-01', '2027-03-31');
    expect(tb.totalDebit).toBe(tb.totalCredit);

    const t1 = performance.now();
    const out = buildTallyXml(books, { scope: 'all' });
    const buildMs = performance.now() - t1;
    console.info(`5,000 vouchers: build ${buildMs.toFixed(0)} ms`);
    expect(buildMs).toBeLessThan(5000);
    expect(out.text).toBe(file.text);
  });
});
