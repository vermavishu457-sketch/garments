import { describe, expect, it } from 'vitest';
import { csvResponse, parseCsv, parseCsvObjects, toCsv } from '@/lib/csv';

const BOM = '﻿';

describe('toCsv', () => {
  it('writes a BOM, CRLF line endings and a trailing newline (what Excel expects)', () => {
    expect(toCsv(['Order', 'Total'], [['ORD-2026-00001', 1050]])).toBe(
      `${BOM}Order,Total\r\nORD-2026-00001,1050\r\n`,
    );
  });

  it('renders null / undefined as empty cells and booleans as text', () => {
    expect(toCsv(['a', 'b', 'c', 'd'], [[null, undefined, true, false]])).toBe(
      `${BOM}a,b,c,d\r\n,,true,false\r\n`,
    );
  });

  it.each([
    ['comma', 'Surat, Gujarat', '"Surat, Gujarat"'],
    ['double quote', '5" zip', '"5"" zip"'],
    ['line feed', 'line 1\nline 2', '"line 1\nline 2"'],
    ['carriage return', 'a\rb', '"a\rb"'],
    ['plain text is not quoted', 'Black / XL', 'Black / XL'],
    ['unicode is kept', '₹ टी-शर्ट', '₹ टी-शर्ट'],
  ])('quoting: %s', (_label, value, cell) => {
    expect(toCsv(['h'], [[value]])).toBe(`${BOM}h\r\n${cell}\r\n`);
  });

  it('header-only export is still a valid file', () => {
    expect(toCsv(['a', 'b'], [])).toBe(`${BOM}a,b\r\n`);
  });
});

describe('toCsv – spreadsheet formula injection', () => {
  // A customer can type these into their name / notes; staff then open the export in Excel.
  it.each([
    ['=HYPERLINK("http://evil.example","Click")', `"'=HYPERLINK(""http://evil.example"",""Click"")"`],
    ['=1+1', "'=1+1"],
    ['+91 98765 43210', "'+91 98765 43210"],
    ['-2+3', "'-2+3"],
    ['@SUM(A1:A9)', "'@SUM(A1:A9)"],
    ['\t=1+1', "'\t=1+1"],
    ['\r=1+1', `"'\r=1+1"`],
  ])('neutralises %j', (value, cell) => {
    expect(toCsv(['h'], [[value]])).toBe(`${BOM}h\r\n${cell}\r\n`);
  });

  it('also protects header cells', () => {
    expect(toCsv(['=cmd'], [])).toBe(`${BOM}'=cmd\r\n`);
  });

  it('leaves harmless text alone (a formula character in the middle is fine)', () => {
    expect(toCsv(['h'], [['a=b'], ['T-shirt'], ['user@example.com']])).toBe(
      `${BOM}h\r\na=b\r\nT-shirt\r\nuser@example.com\r\n`,
    );
  });

  // KNOWN BUG in lib/csv.ts (not owned by the test module – reported to the coordinator):
  // escapeCell() stringifies first and then prefixes anything starting with "-", so a NUMERIC
  // cell such as a refund / credit-note amount of -500 is exported as the text "'-500" and no
  // longer sums in the accountant's spreadsheet. Numbers cannot carry a formula; only strings
  // need the apostrophe. Fix: skip the prefix when `typeof value === 'number'`.
  // `it.fails` passes while the bug exists; when lib/csv.ts is fixed, change it to `it`.
  it('keeps negative NUMBERS numeric (refunds, credit notes)', () => {
    expect(toCsv(['Amount'], [[-500], [-0.5]])).toBe(`${BOM}Amount\r\n-500\r\n-0.5\r\n`);
  });

  it('positive numbers are written as-is', () => {
    expect(toCsv(['Amount'], [[1050], [0], [99.5]])).toBe(`${BOM}Amount\r\n1050\r\n0\r\n99.5\r\n`);
  });
});

describe('parseCsv', () => {
  it('parses quoted cells, escaped quotes and embedded newlines', () => {
    expect(parseCsv('a,b\r\n"x ""q"", y","l1\nl2"\r\n')).toEqual([
      ['a', 'b'],
      ['x "q", y', 'l1\nl2'],
    ]);
  });

  it.each([
    ['CRLF', 'a,b\r\n1,2\r\n'],
    ['LF', 'a,b\n1,2\n'],
    ['CR', 'a,b\r1,2\r'],
    ['no trailing newline', 'a,b\n1,2'],
    ['with BOM', `${BOM}a,b\r\n1,2`],
  ])('line endings: %s', (_label, text) => {
    expect(parseCsv(text)).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('skips blank lines and rows of empty cells', () => {
    expect(parseCsv('a,b\n\n,\n  , \nlast,1\n\n')).toEqual([
      ['a', 'b'],
      ['last', '1'],
    ]);
  });

  it('keeps empty cells inside a row', () => {
    expect(parseCsv('a,,c\n,,z')).toEqual([
      ['a', '', 'c'],
      ['', '', 'z'],
    ]);
  });

  it('empty input → no rows', () => {
    expect(parseCsv('')).toEqual([]);
    expect(parseCsv('\r\n\r\n')).toEqual([]);
  });
});

describe('round trip', () => {
  it('toCsv → parseCsv returns the same strings', () => {
    const headers = ['sku', 'name', 'notes', 'price'];
    const rows = [
      ['DEMO-1-BLA-M', 'Classic Tee, 180 GSM', 'He said "soft"', '499'],
      ['DEMO-2', 'टी-शर्ट', 'two\nlines', '1,299.50'],
      ['DEMO-3', '', ' padded ', ''],
    ];
    expect(parseCsv(toCsv(headers, rows))).toEqual([headers, ...rows]);
  });

  it('formula-escaped cells come back with the apostrophe (they stay inert on re-import)', () => {
    expect(parseCsv(toCsv(['h'], [['=1+1']]))).toEqual([['h'], ["'=1+1"]]);
  });
});

describe('parseCsvObjects', () => {
  it('keys rows by trimmed, lower-cased header and trims values', () => {
    const text = ' SKU , Name,Retail Price\r\nA-1,  Tee  ,499\r\nA-2,Hoodie\r\n';
    expect(parseCsvObjects(text)).toEqual([
      { sku: 'A-1', name: 'Tee', 'retail price': '499' },
      // a short row gets empty strings, never undefined
      { sku: 'A-2', name: 'Hoodie', 'retail price': '' },
    ]);
  });

  it('header only or empty → no objects', () => {
    expect(parseCsvObjects('sku,name\n')).toEqual([]);
    expect(parseCsvObjects('')).toEqual([]);
  });
});

describe('csvResponse', () => {
  it('is a download that is never cached', async () => {
    const res = csvResponse('orders 2026/04.csv', 'a,b\r\n');
    expect(res.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await res.text()).toBe('a,b\r\n');
  });

  it('sanitises the file name (no header injection, no path characters)', () => {
    const header = csvResponse('../../etc/pass"wd\r\nX-Evil: 1.csv', '').headers.get('Content-Disposition');
    expect(header).toBe('attachment; filename=".._.._etc_pass_wd_X-Evil_1.csv"');
  });
});
