/**
 * export-tools: ZIP (CRC-32, STORE / DEFLATE), the .xlsx writer (every part
 * well-formed, content types + relationships consistent, numbers numeric,
 * Indian number format, Dr/Cr kept numeric) and the PDF writer (page count and
 * text read back from the content streams).
 */
import { inflateRawSync } from 'node:zlib';
import { decodePDFRawStream, PDFDocument, PDFRawStream } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { classify, excelSerial } from '@/lib/tally/export/table';
import { tablesToPdf, vouchersToPdf, type InvoicePrint, type VoucherPrint } from '@/lib/tally/export/pdf';
import { columnLetter, sheetNames, tablesToXlsx, xlsxParts, xmlText } from '@/lib/tally/export/xlsx';
import { crc32, isZip, unzip, zip, zipStore } from '@/lib/tally/export/zip';

const dec = new TextDecoder();

/* ------------------------------------------------------------- helpers */

/** Minimal XML well-formedness check: balanced tags, legal entities, one root. */
function assertWellFormed(xml: string, part: string): void {
  const body = xml.replace(/^<\?xml[^?]*\?>\s*/, '');
  const stack: string[] = [];
  let roots = 0;
  const re =
    /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>|<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const checkText = (t: string) => {
    expect(t, `${part}: raw < in text`).not.toMatch(/</);
    expect(t, `${part}: bare &`).not.toMatch(/&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/);
  };
  while ((m = re.exec(body))) {
    checkText(body.slice(last, m.index));
    last = re.lastIndex;
    if (!m[2]) continue;
    const [, close, name, attrs, selfClose] = m;
    if (attrs) checkText(attrs.replace(/="[^"]*"/g, ''));
    for (const a of (attrs ?? '').matchAll(/="([^"]*)"/g)) checkText(a[1]!);
    if (close) {
      expect(stack.pop(), `${part}: </${name}>`).toBe(name);
      continue;
    }
    if (!stack.length) roots++;
    if (!selfClose) stack.push(name!);
  }
  checkText(body.slice(last));
  expect(stack, `${part}: unclosed`).toEqual([]);
  expect(roots, `${part}: one root element`).toBe(1);
}

/** Read a zip with Node's zlib (independent of our unzip). */
function nodeUnzip(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Map<string, Uint8Array>();
  let p = 0;
  while (view.getUint32(p, true) === 0x04034b50) {
    const method = view.getUint16(p + 8, true);
    const crc = view.getUint32(p + 14, true);
    const csize = view.getUint32(p + 18, true);
    const usize = view.getUint32(p + 22, true);
    const nlen = view.getUint16(p + 26, true);
    const xlen = view.getUint16(p + 28, true);
    const name = dec.decode(bytes.subarray(p + 30, p + 30 + nlen));
    const start = p + 30 + nlen + xlen;
    const body = bytes.subarray(start, start + csize);
    const data = method === 8 ? new Uint8Array(inflateRawSync(body)) : body.slice();
    expect(data.length, name).toBe(usize);
    expect(crc32(data), name).toBe(crc);
    out.set(name, data);
    p = start + csize;
  }
  expect(view.getUint32(p, true)).toBe(0x02014b50); // central directory follows
  return out;
}

/** Text runs ("<hex> Tj") of every page of a PDF made by our writer. */
async function pdfText(bytes: Uint8Array): Promise<{ pages: number; text: string[] }> {
  const doc = await PDFDocument.load(bytes);
  const text: string[] = [];
  for (const page of doc.getPages()) {
    const contents = page.node.Contents();
    const refs = contents && 'asArray' in contents ? contents.asArray() : contents ? [contents] : [];
    for (const ref of refs) {
      const obj = doc.context.lookup(ref);
      if (!(obj instanceof PDFRawStream)) continue;
      const raw = dec.decode(decodePDFRawStream(obj).decode());
      for (const m of raw.matchAll(/<([0-9A-Fa-f]*)> Tj/g)) {
        const hex = m[1]!;
        let s = '';
        for (let i = 0; i < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
        text.push(s);
      }
    }
  }
  return { pages: doc.getPageCount(), text };
}

const TB = {
  title: 'Trial Balance',
  subtitle: '1-Apr-26 to 31-Mar-27',
  columns: ['Particulars', 'Debit', 'Credit'],
  rows: [
    ['Capital Account', null, 500000],
    ['   Sharma Capital', null, 500000],
    ['Current Assets', 1234567.5, null],
    ['Formula =1+1', 'x<y & "z"', null],
    ['Grand Total', 1234567.5, 500000],
  ] as (string | number | null)[][],
};

/* ------------------------------------------------------------------ zip */

describe('zip / CRC-32', () => {
  it('CRC-32 matches the IEEE 802.3 check values ("123456789" → CBF43926)', () => {
    expect(crc32('')).toBe(0);
    expect(crc32('a')).toBe(0xe8b7be43);
    expect(crc32('123456789')).toBe(0xcbf43926);
    expect(crc32('The quick brown fox jumps over the lazy dog')).toBe(0x414fa339);
    // Running checksum = checksum of the whole.
    expect(crc32('6789', crc32('12345'))).toBe(0xcbf43926);
  });

  it('STORE archive: Node reads it, names are UTF-8, our unzip round-trips', async () => {
    const bytes = zipStore([
      { name: 'a.txt', data: 'hello' },
      { name: 'हिंदी/b.json', data: '{"x":1}' },
    ]);
    expect(isZip(bytes)).toBe(true);
    const files = nodeUnzip(bytes);
    expect(dec.decode(files.get('a.txt'))).toBe('hello');
    expect(dec.decode(files.get('हिंदी/b.json'))).toBe('{"x":1}');
    const back = await unzip(bytes);
    expect(back.map((f) => f.name)).toEqual(['a.txt', 'हिंदी/b.json']);
  });

  it('DEFLATE archive (CompressionStream deflate-raw) is smaller and reads back exactly', async () => {
    const big = 'Sales 1,23,456.00 Dr\n'.repeat(5000);
    const bytes = await zip([{ name: 'big.txt', data: big }]);
    expect(bytes.length).toBeLessThan(big.length / 10);
    expect(dec.decode(nodeUnzip(bytes).get('big.txt'))).toBe(big);
    expect(dec.decode((await unzip(bytes))[0]!.data)).toBe(big);
  });

  it('a damaged archive is refused (CRC check)', async () => {
    const bytes = zipStore([{ name: 'a.txt', data: 'hello world' }]);
    bytes[35] ^= 0xff; // flip a data byte
    await expect(unzip(bytes)).rejects.toThrow(/damaged|CRC/i);
  });
});

/* ----------------------------------------------------------------- xlsx */

describe('xlsx writer', () => {
  it('cells: amounts, Dr/Cr strings (Cr negative) and Tally dates are numeric', () => {
    expect(classify('1,23,456.00 Dr')).toEqual({ t: 'drcr', value: 123456 });
    expect(classify('500.00 Cr')).toEqual({ t: 'drcr', value: -500 });
    expect(classify('(-)1,234.50')).toEqual({ t: 'number', value: -1234.5 });
    expect(classify('1-Apr-26')).toMatchObject({ t: 'date', serial: excelSerial(2026, 4, 1) });
    // Excel serial: 1-Jan-2026 = 46023 (1900 date system).
    expect(excelSerial(2026, 1, 1)).toBe(46023);
    expect(classify('   Cash')).toEqual({ t: 'text', text: 'Cash', indent: 1 });
    expect(classify('INV-001')).toMatchObject({ t: 'text' });
    expect(columnLetter(0)).toBe('A');
    expect(columnLetter(25)).toBe('Z');
    expect(columnLetter(26)).toBe('AA');
    expect(columnLetter(701)).toBe('ZZ');
    expect(sheetNames(['Ledger: Cash/Bank [1]', 'Ledger: Cash/Bank [1]', 'x'.repeat(40)])).toEqual([
      'Ledger- Cash-Bank -1-',
      'Ledger- Cash-Bank -1- (2)',
      'x'.repeat(31),
    ]);
    expect(xmlText('a\u0001<b>&"')).toBe('a&lt;b&gt;&amp;&quot;');
  });

  it('every part is well-formed and the package is consistent (content types, relationships)', async () => {
    const parts = xlsxParts(
      [
        { table: TB },
        {
          table: {
            title: 'Day Book',
            columns: ['Date', 'Particulars', 'Debit Amount'],
            rows: [['1-Apr-26', 'Cash', '1,000.00']],
          },
        },
      ],
      {
        company: { name: 'Sharma & Sons <Pvt> Ltd', address: 'Shop 1\nMumbai', gstin: '27AAAAA0000A1Z5' },
        now: new Date('2026-12-04T10:00:00Z'),
      },
    );
    const names = parts.map((p) => p.name);
    expect(names).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'docProps/app.xml',
      'docProps/core.xml',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
      'xl/sharedStrings.xml',
    ]);
    const text = new Map(parts.map((p) => [p.name, p.data as string]));
    for (const [name, xml] of text) assertWellFormed(xml, name);

    // Every part except .rels has an Override (or the xml Default) in [Content_Types].xml.
    const ct = text.get('[Content_Types].xml')!;
    for (const name of names.filter((n) => !n.endsWith('.rels') && n !== '[Content_Types].xml'))
      expect(ct, name).toContain(`PartName="/${name}"`);
    // Relationship targets exist.
    for (const m of text.get('_rels/.rels')!.matchAll(/Target="([^"]+)"/g)) expect(names).toContain(m[1]);
    for (const m of text.get('xl/_rels/workbook.xml.rels')!.matchAll(/Target="([^"]+)"/g))
      expect(names).toContain(`xl/${m[1]}`);
    // Every sheet r:id in the workbook has a relationship.
    const rels = text.get('xl/_rels/workbook.xml.rels')!;
    for (const m of text.get('xl/workbook.xml')!.matchAll(/r:id="(rId\d+)"/g))
      expect(rels).toContain(`Id="${m[1]}"`);
    // Styles: cellXfs count matches; Indian number format and Dr/Cr format present.
    const styles = text.get('xl/styles.xml')!;
    const xfCount = Number(/<cellXfs count="(\d+)"/.exec(styles)![1]);
    const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)![1]!;
    expect(xfs.match(/<xf /g)!.length).toBe(xfCount);
    expect(styles).toContain('formatCode="#,##,##0.00"');
    expect(styles).toContain('formatCode="#,##,##0.00&quot; Dr&quot;;#,##,##0.00&quot; Cr&quot;;0.00"');
    // Every style index used by a cell exists.
    for (const s of ['xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml'])
      for (const m of text.get(s)!.matchAll(/ s="(\d+)"/g)) expect(Number(m[1])).toBeLessThan(xfCount);
    // Shared strings: count / uniqueCount and every index used is in range.
    const sst = text.get('xl/sharedStrings.xml')!;
    const unique = Number(/uniqueCount="(\d+)"/.exec(sst)![1]);
    expect(sst.match(/<si>/g)!.length).toBe(unique);
    for (const s of ['xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml'])
      for (const m of text.get(s)!.matchAll(/t="s"><v>(\d+)<\/v>/g))
        expect(Number(m[1])).toBeLessThan(unique);
  });

  it('sheet: merged header rows, frozen caption row, numeric cells, bold totals, widths from content', () => {
    const parts = xlsxParts([{ table: TB }], { company: 'Sharma Garments' });
    const sheet = parts.find((p) => p.name === 'xl/worksheets/sheet1.xml')!.data as string;
    const sst = parts.find((p) => p.name === 'xl/sharedStrings.xml')!.data as string;
    const strings = [...sst.matchAll(/<t(?: [^>]*)?>([^<]*)<\/t>/g)].map((m) => m[1]);
    // Rows: 1 company, 2 title, 3 period, 4 captions (frozen), data from 5.
    expect(sheet).toContain('<mergeCell ref="A1:C1"/>');
    expect(sheet).toContain('<mergeCell ref="A3:C3"/>');
    expect(sheet).toContain('<pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/>');
    // Capital Account credit 5,00,000 is a number cell, Current Assets 12,34,567.50 too.
    expect(sheet).toMatch(/<c r="C5" s="6"><v>500000<\/v><\/c>/);
    expect(sheet).toMatch(/<c r="B7" s="6"><v>1234567.5<\/v><\/c>/);
    // Indented sub-line uses the indent style, total row is bold (style 7 for numbers).
    expect(sheet).toMatch(/<c r="A6" s="15" t="s">/);
    expect(sheet).toMatch(/<c r="B9" s="7"><v>1234567.5<\/v><\/c>/);
    // Formula-looking text stays a string; markup is escaped.
    expect(strings).toContain('Formula =1+1');
    expect(strings).toContain('x&lt;y &amp; &quot;z&quot;');
    expect(sheet).not.toMatch(/<f>/);
    // Column widths: Particulars at least as wide as "Capital Account".
    const w1 = Number(/<col min="1" max="1" width="([\d.]+)"/.exec(sheet)![1]);
    expect(w1).toBeGreaterThanOrEqual('Capital Account'.length);
    // Print titles repeat the caption row.
    const wb = parts.find((p) => p.name === 'xl/workbook.xml')!.data as string;
    expect(wb).toContain(
      `<definedName name="_xlnm.Print_Titles" localSheetId="0">'Trial Balance'!$4:$4</definedName>`,
    );
  });

  it('Dr/Cr strings become signed numbers with the Dr/Cr format (style 8)', () => {
    const parts = xlsxParts([
      {
        table: {
          title: 'Ledger',
          columns: ['Particulars', 'Closing Balance'],
          rows: [
            ['Cash', '1,000.00 Dr'],
            ['Bank', '250.50 Cr'],
          ],
        },
      },
    ]);
    const sheet = parts.find((p) => p.name === 'xl/worksheets/sheet1.xml')!.data as string;
    expect(sheet).toMatch(/<c r="B3" s="8"><v>1000<\/v><\/c>/);
    expect(sheet).toMatch(/<c r="B4" s="8"><v>-250.5<\/v><\/c>/);
  });

  it('a one-column report has no single-cell merges (Excel would repair them)', () => {
    const parts = xlsxParts([{ table: { title: 'List', columns: ['Name'], rows: [['A']] } }], {
      company: 'X',
    });
    const sheet = parts.find((p) => p.name === 'xl/worksheets/sheet1.xml')!.data as string;
    expect(sheet).not.toContain('<mergeCells');
  });

  it('the .xlsx file is a zip Node can read; parts survive the DEFLATE round-trip', async () => {
    const bytes = await tablesToXlsx([{ table: TB }], { company: 'Sharma Garments' });
    expect(isZip(bytes)).toBe(true);
    const files = nodeUnzip(bytes);
    expect([...files.keys()][0]).toBe('[Content_Types].xml');
    assertWellFormed(dec.decode(files.get('xl/worksheets/sheet1.xml')), 'sheet1');
  });

  it('20,000 rows build in well under a few seconds', async () => {
    const rows = Array.from({ length: 20000 }, (_, i) => [
      '1-Apr-26',
      `Party ${i % 300}`,
      'Sales',
      String(i + 1),
      `${(i * 13.37).toFixed(2)}`,
      null,
    ]);
    const t0 = performance.now();
    const bytes = await tablesToXlsx([
      {
        table: {
          title: 'Day Book',
          columns: ['Date', 'Particulars', 'Vch Type', 'Vch No.', 'Debit Amount', 'Credit Amount'],
          rows,
        },
      },
    ]);
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(bytes.length).toBeGreaterThan(10000);
  });
});

/* ------------------------------------------------------------------ pdf */

describe('pdf writer', () => {
  it('report → A4 portrait, Tally header, amounts in Indian format, "Page n of m"', async () => {
    const bytes = await tablesToPdf([TB], {
      company: { name: 'Sharma Garments', address: 'Shop 1, Linking Road\nMumbai', gstin: '27AAAAA0000A1Z5' },
    });
    const { pages, text } = await pdfText(bytes);
    expect(pages).toBe(1);
    const doc = await PDFDocument.load(bytes);
    const { width, height } = doc.getPage(0).getSize();
    expect(Math.round(width)).toBe(595);
    expect(Math.round(height)).toBe(842);
    expect(text).toEqual(
      expect.arrayContaining(['Sharma Garments', 'Trial Balance', '1-Apr-26 to 31-Mar-27']),
    );
    expect(text).toContain('GSTIN/UIN : 27AAAAA0000A1Z5');
    expect(text).toContain('12,34,567.50'); // Indian grouping
    expect(text).toContain('5,00,000.00');
    expect(text).toContain('Page 1 of 1');
  });

  it('long report: captions repeated on every page, landscape when wide, long names cut with …', async () => {
    const rows = Array.from({ length: 300 }, (_, i) => [
      `Ledger ${i} ${'with a very long name '.repeat(i === 5 ? 20 : 0)}`,
      i * 10,
      null,
      `${i}.00 Dr`,
    ]);
    const columns = ['Particulars', 'Debit', 'Credit', 'Closing Balance'];
    const portrait = await pdfText(await tablesToPdf([{ title: 'Group Summary', columns, rows }]));
    expect(portrait.pages).toBeGreaterThan(3);
    expect(portrait.text.filter((t) => t === 'Closing Balance').length).toBe(portrait.pages);
    expect(portrait.text).toContain(`Page ${portrait.pages} of ${portrait.pages}`);
    expect(portrait.text.some((t) => t.endsWith('\u0085'))).toBe(true); // "…" in WinAnsi

    const wide = Array.from({ length: 12 }, (_, i) => `Column ${i + 1}`);
    const bytes = await tablesToPdf([
      { title: 'Wide', columns: ['Name', ...wide], rows: [['A', ...wide.map(() => 1234567.89)]] },
    ]);
    const page = (await PDFDocument.load(bytes)).getPage(0).getSize();
    expect(page.width).toBeGreaterThan(page.height);
  });

  it('several reports → one combined PDF, each on its own page', async () => {
    const { pages, text } = await pdfText(
      await tablesToPdf([
        TB,
        { title: 'Profit & Loss A/c', columns: ['Particulars', 'Amount'], rows: [['Sales', 1000]] },
      ]),
    );
    expect(pages).toBe(2);
    expect(text).toContain('Profit & Loss A/c');
    expect(text).toContain('Page 2 of 2');
  });

  it('a 20,000-line Day Book renders in a few seconds', async () => {
    const rows = Array.from({ length: 20000 }, (_, i) => [
      '1-Apr-26',
      `Party ${i % 300} Garments Pvt Ltd`,
      'Sales',
      String(i + 1),
      i * 13.37,
      null,
    ]);
    const t0 = performance.now();
    const bytes = await tablesToPdf([
      {
        title: 'Day Book',
        subtitle: '1-Apr-26 to 31-Mar-27',
        columns: ['Date', 'Particulars', 'Vch Type', 'Vch No.', 'Debit Amount', 'Credit Amount'],
        rows,
      },
    ]);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(8000);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(200);
  });

  const invoice: InvoicePrint = {
    kind: 'invoice',
    title: 'Tax Invoice',
    copy: '(ORIGINAL FOR RECIPIENT)',
    company: {
      name: 'Sharma Garments',
      gstin: '27AAAAA0000A1Z5',
      lines: ['Shop 1', 'GSTIN/UIN : 27AAAAA0000A1Z5', 'State Name : Maharashtra, Code : 27'],
    },
    irn: { irn: 'a'.repeat(64), ackNo: '112010036563310', ackDate: '4-Dec-26', qr: '{"Irn":"aaa"}' },
    parties: [
      {
        heading: 'Consignee (Ship to)',
        name: 'Mehta Traders',
        gstin: '24BBBBB1111B1Z5',
        state: 'Gujarat',
        stateCode: '24',
      },
      {
        heading: 'Buyer (Bill to)',
        name: 'Mehta Traders',
        gstin: '24BBBBB1111B1Z5',
        state: 'Gujarat',
        stateCode: '24',
      },
    ],
    cells: [
      ['Invoice No.', 'S/1'],
      ['Dated', '4-Dec-26'],
      ['Terms of Delivery', '', true],
    ],
    showQty: true,
    showDisc: false,
    items: [
      {
        sl: 1,
        name: 'Cotton Shirt',
        hsn: '6205',
        qty: '10 Pcs',
        rate: '500.00',
        per: 'Pcs',
        amount: '5,000.00',
      },
      { name: 'IGST', rate: '5 %', amount: '250.00', extra: true },
    ],
    subtotal: '5,000.00',
    qtyTotal: '10 Pcs',
    total: '5,250.00',
    currencySymbol: 'Rs.',
    amountInWords: 'INR Five Thousand Two Hundred Fifty Only',
    intra: false,
    taxRows: [{ hsn: '6205', taxable: '5,000.00', heads: [['5%', '250.00']], total: '250.00' }],
    taxTotals: { hsn: '', taxable: '5,000.00', heads: [['', '250.00']], total: '250.00' },
    taxInWords: 'INR Two Hundred Fifty Only',
    pan: 'AAAAA0000A',
    bank: { name: 'HDFC Bank', accountNo: '50100012345678', branchIfsc: 'Andheri & HDFC0000123' },
    declaration:
      'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.',
    signatoryFor: 'Sharma Garments',
    footer: 'This is a Computer Generated Invoice',
  };

  it('tax invoice: GSTIN, HSN summary, amount in words, bank details, signatory, IRN', async () => {
    const { pages, text } = await pdfText(await vouchersToPdf([invoice]));
    expect(pages).toBe(1);
    const all = text.join('\n');
    for (const s of [
      'Tax Invoice',
      'Sharma Garments',
      'GSTIN/UIN : 24BBBBB1111B1Z5',
      'Cotton Shirt',
      '6205',
      'Rs. 5,250.00',
      'INR Five Thousand Two Hundred Fifty Only',
      'Integrated Tax',
      "Company's Bank Details",
      'A/c No. : 50100012345678',
      'Authorised Signatory',
      'Ack No. : 112010036563310 Ack Date : 4-Dec-26',
      'This is a Computer Generated Invoice',
    ])
      expect(all).toContain(s);
    expect(all).toContain(`IRN : ${'a'.repeat(20)}`);
  });

  it('multi-voucher: one PDF, each voucher on its own page; many items continue on the next page', async () => {
    const many: InvoicePrint = {
      ...invoice,
      irn: undefined,
      items: Array.from({ length: 70 }, (_, i) => ({
        sl: i + 1,
        name: `Item ${i + 1}`,
        hsn: '6205',
        qty: '1 Pcs',
        rate: '10.00',
        per: 'Pcs',
        amount: '10.00',
      })),
    };
    const slip: VoucherPrint = {
      kind: 'voucher',
      title: 'Payment Voucher',
      company: { name: 'Sharma Garments', lines: ['Shop 1'] },
      number: '1',
      date: '4-Dec-26',
      slip: true,
      account: [{ side: '', name: 'Rent', details: [], amount: '10,000.00' }],
      through: [{ side: '', name: 'Cash', details: [] }],
      lines: [],
      stock: [],
      totalDebit: '10,000.00',
      totalCredit: '10,000.00',
      total: '10,000.00',
      currencySymbol: 'Rs.',
      narration: 'Rent for April',
      amountInWords: 'INR Ten Thousand Only',
      receiverLabel: "Receiver's Signature :",
    };
    const { pages, text } = await pdfText(await vouchersToPdf([invoice, many, slip]));
    expect(pages).toBeGreaterThanOrEqual(4);
    expect(text).toContain('continued ...');
    expect(text).toContain('Item 70');
    expect(text).toContain('Payment Voucher');
    expect(text).toContain('INR Ten Thousand Only');
    expect(text).toContain(`Page ${pages} of ${pages}`);
  });
});
