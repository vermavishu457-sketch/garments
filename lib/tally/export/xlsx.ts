/**
 * Real Excel workbooks (.xlsx, Office Open XML SpreadsheetML), no dependency.
 *
 * One worksheet per report:
 *   row 1   company name (bold 14, merged and centred across the table)
 *   row 2   report title (bold, merged)
 *   row 3   period / subtitle (italic, merged; only when there is one)
 *   row 4   column captions (bold, shaded, ruled) — frozen, and repeated on every printed page
 *   …       data: numbers stay numbers in the Indian format #,##,##0.00; "1,234.00 Dr/Cr"
 *           strings become numbers (+Dr / −Cr) shown with a Dr/Cr format; Tally dates
 *           ("1-Apr-26") become real dates; totals are bold with a rule above; indented
 *           sub-lines use the cell indent.
 * Column widths come from the content. Text is written as shared strings, so a
 * cell that looks like a formula ("=1+1") is never evaluated.
 *
 * Opens in Excel, LibreOffice and Google Sheets without a repair prompt: parts
 * and element order follow ECMA-376 (tests/unit/tally-export-tools.test.ts
 * unzips the output and checks every part).
 */
import { formatAmount } from '@/lib/tally/format';
import { boldRowSet, classify, type CompanyHeader, type ReportTable } from './table';
import { zip, zipStore, type ZipEntry } from './zip';

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

export interface XlsxSheet {
  table: ReportTable;
  /** Worksheet tab name (default: the report title). Made unique and valid automatically. */
  name?: string;
}

export interface XlsxOptions {
  company?: CompanyHeader | string;
  /** Application name written to docProps (the site's brand). */
  application?: string;
  /** Fixed timestamp (tests). */
  now?: Date;
}

/* --------------------------------------------------------------- helpers */

/** Escape text for XML and drop characters XML 1.0 does not allow. */
export function xmlText(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 0 → "A", 25 → "Z", 26 → "AA". */
export function columnLetter(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Valid, unique worksheet names (≤ 31 chars, none of []:*?/\, not blank, no edge apostrophes). */
export function sheetNames(wanted: string[]): string[] {
  const used = new Set<string>();
  return wanted.map((w) => {
    let base = w
      .replace(/[[\]:*?/\\]/g, '-')
      .replace(/^'+|'+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!base || base.toLowerCase() === 'history') base = 'Sheet';
    base = base.slice(0, 31).trim();
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) {
      const suffix = ` (${n})`;
      name = `${base.slice(0, 31 - suffix.length).trim()}${suffix}`;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

function companyOf(c: XlsxOptions['company']): CompanyHeader | null {
  if (!c) return null;
  return typeof c === 'string' ? { name: c } : c;
}

function numText(n: number): string {
  // Two decimals are what the books hold; avoid 0.30000000000000004.
  const v = Math.round(n * 100) / 100;
  return Object.is(v, -0) ? '0' : String(v);
}

function w3cdtf(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/* ---------------------------------------------------------------- styles */

/** cellXfs indices (see stylesXml). */
const S = {
  normal: 0,
  company: 1,
  title: 2,
  subtitle: 3,
  capText: 4,
  capNum: 5,
  num: 6,
  numBold: 7,
  drcr: 8,
  drcrBold: 9,
  int: 10,
  intBold: 11,
  date: 12,
  dateBold: 13,
  textBold: 14,
  indent1: 15,
  indent2: 16,
  indent3: 17,
  indent4: 18,
  address: 19,
} as const;

function stylesXml(): string {
  const font = (opts: { b?: boolean; i?: boolean; sz?: number }) =>
    `<font>${opts.b ? '<b/>' : ''}${opts.i ? '<i/>' : ''}<sz val="${opts.sz ?? 10}"/><color rgb="FF000000"/><name val="Arial"/><family val="2"/></font>`;
  const xf = (a: { numFmt?: number; font?: number; fill?: number; border?: number; align?: string }) => {
    const attrs = [
      `numFmtId="${a.numFmt ?? 0}"`,
      `fontId="${a.font ?? 0}"`,
      `fillId="${a.fill ?? 0}"`,
      `borderId="${a.border ?? 0}"`,
      'xfId="0"',
      a.numFmt ? 'applyNumberFormat="1"' : '',
      a.font ? 'applyFont="1"' : '',
      a.fill ? 'applyFill="1"' : '',
      a.border ? 'applyBorder="1"' : '',
      a.align ? 'applyAlignment="1"' : '',
    ]
      .filter(Boolean)
      .join(' ');
    return a.align ? `<xf ${attrs}><alignment ${a.align}/></xf>` : `<xf ${attrs}/>`;
  };
  // Order = the S indices above.
  const xfs = [
    xf({}),
    xf({ font: 2, align: 'horizontal="center"' }),
    xf({ font: 4, align: 'horizontal="center"' }),
    xf({ font: 3, align: 'horizontal="center"' }),
    xf({ font: 1, fill: 2, border: 1, align: 'horizontal="left" vertical="center"' }),
    xf({ font: 1, fill: 2, border: 1, align: 'horizontal="right" vertical="center"' }),
    xf({ numFmt: 164 }),
    xf({ numFmt: 164, font: 1, border: 2 }),
    xf({ numFmt: 165 }),
    xf({ numFmt: 165, font: 1, border: 2 }),
    xf({ numFmt: 166 }),
    xf({ numFmt: 166, font: 1, border: 2 }),
    xf({ numFmt: 167, align: 'horizontal="left"' }),
    xf({ numFmt: 167, font: 1, border: 2, align: 'horizontal="left"' }),
    xf({ font: 1, border: 2 }),
    xf({ align: 'indent="1"' }),
    xf({ align: 'indent="2"' }),
    xf({ align: 'indent="3"' }),
    xf({ align: 'indent="4"' }),
    xf({ align: 'horizontal="center"' }),
  ];
  return (
    XML_HEAD +
    `<styleSheet xmlns="${NS_MAIN}">` +
    '<numFmts count="4">' +
    '<numFmt numFmtId="164" formatCode="#,##,##0.00"/>' +
    '<numFmt numFmtId="165" formatCode="#,##,##0.00&quot; Dr&quot;;#,##,##0.00&quot; Cr&quot;;0.00"/>' +
    '<numFmt numFmtId="166" formatCode="#,##,##0"/>' +
    '<numFmt numFmtId="167" formatCode="d\\-mmm\\-yy"/>' +
    '</numFmts>' +
    `<fonts count="5">${font({})}${font({ b: true })}${font({ b: true, sz: 14 })}${font({ i: true })}${font({ b: true, sz: 12 })}</fonts>` +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFDEF1FC"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="3">' +
    '<border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border><left/><right/><top style="thin"><color indexed="64"/></top><bottom style="thin"><color indexed="64"/></bottom><diagonal/></border>' +
    '<border><left/><right/><top style="thin"><color indexed="64"/></top><bottom/><diagonal/></border>' +
    '</borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '<dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/>' +
    '</styleSheet>'
  );
}

/* ----------------------------------------------------------- worksheets */

class SharedStrings {
  private index = new Map<string, number>();
  private list: string[] = [];
  count = 0;
  id(s: string): number {
    this.count++;
    let i = this.index.get(s);
    if (i === undefined) {
      i = this.list.length;
      this.list.push(s);
      this.index.set(s, i);
    }
    return i;
  }
  xml(): string {
    const items = this.list.map((s) => {
      const space = /^\s|\s$|\n/.test(s) ? ' xml:space="preserve"' : '';
      return `<si><t${space}>${xmlText(s)}</t></si>`;
    });
    return (
      XML_HEAD +
      `<sst xmlns="${NS_MAIN}" count="${this.count}" uniqueCount="${this.list.length}">${items.join('')}</sst>`
    );
  }
}

interface BuiltSheet {
  xml: string;
  /** 1-based row of the caption row (print titles). */
  captionRow: number;
}

const AMOUNTISH =
  /amount|debit|credit|balance|value|total|tax|rate|price|dr|cr|cost|salary|pay|net|gross|cgst|sgst|igst|cess/i;

function buildSheet(
  table: ReportTable,
  company: CompanyHeader | null,
  sst: SharedStrings,
  first: boolean,
): BuiltSheet {
  const ncols = Math.max(1, table.columns.length);
  const last = columnLetter(ncols - 1);
  const bold = boldRowSet(table);
  const rowsXml: string[] = [];
  const merges: string[] = [];
  const widths = table.columns.map((c) => Math.max(8, (c ?? '').length + 2));
  let r = 0;

  const textCell = (ref: string, text: string, style: number) =>
    `<c r="${ref}" s="${style}" t="s"><v>${sst.id(text)}</v></c>`;
  const headerRow = (text: string, style: number) => {
    r++;
    rowsXml.push(`<row r="${r}">${textCell(`A${r}`, text, style)}</row>`);
    if (ncols > 1) merges.push(`A${r}:${last}${r}`);
  };

  if (company?.name) headerRow(company.name, S.company);
  if (company?.address)
    for (const line of company.address
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 4))
      headerRow(line, S.address);
  if (company?.gstin) headerRow(`GSTIN/UIN: ${company.gstin}`, S.address);
  headerRow(table.title, S.title);
  if (table.subtitle) headerRow(table.subtitle, S.subtitle);

  // Integer-only, non-amount columns (quantities, counts) get #,##,##0.
  const intCols = table.columns.map((c, i) => {
    if (AMOUNTISH.test(c ?? '')) return false;
    let any = false;
    for (const row of table.rows) {
      const v = row[i];
      if (typeof v === 'number') {
        any = true;
        if (!Number.isInteger(v)) return false;
      } else if (typeof v === 'string') {
        const t = classify(v).t;
        if (t !== 'text' && t !== 'empty') return false;
      }
    }
    return any;
  });
  const numericCol = table.columns.map((_, i) =>
    table.rows.some((row) => {
      const k = classify(row[i]);
      return k.t === 'number' || k.t === 'drcr';
    }),
  );

  // Caption row.
  r++;
  const captionRow = r;
  rowsXml.push(
    `<row r="${r}">${table.columns
      .map((c, i) => textCell(`${columnLetter(i)}${r}`, c ?? '', numericCol[i] ? S.capNum : S.capText))
      .join('')}${table.columns.length ? '' : `<c r="A${r}" s="${S.capText}"/>`}</row>`,
  );

  // Data.
  table.rows.forEach((row, ri) => {
    r++;
    const isBold = bold.has(ri);
    const cells: string[] = [];
    for (let i = 0; i < ncols; i++) {
      const ref = `${columnLetter(i)}${r}`;
      const k = classify(row[i]);
      switch (k.t) {
        case 'empty':
          if (isBold) cells.push(`<c r="${ref}" s="${S.textBold}"/>`);
          break;
        case 'number': {
          const style =
            intCols[i] && Number.isInteger(k.value)
              ? isBold
                ? S.intBold
                : S.int
              : isBold
                ? S.numBold
                : S.num;
          cells.push(`<c r="${ref}" s="${style}"><v>${numText(k.value)}</v></c>`);
          widths[i] = Math.max(widths[i]!, formatAmount(k.value).length + 2);
          break;
        }
        case 'drcr':
          cells.push(`<c r="${ref}" s="${isBold ? S.drcrBold : S.drcr}"><v>${numText(k.value)}</v></c>`);
          widths[i] = Math.max(widths[i]!, formatAmount(Math.abs(k.value)).length + 5);
          break;
        case 'date':
          cells.push(`<c r="${ref}" s="${isBold ? S.dateBold : S.date}"><v>${k.serial}</v></c>`);
          widths[i] = Math.max(widths[i]!, 11);
          break;
        case 'text': {
          const style = isBold ? S.textBold : k.indent ? S.indent1 + Math.min(3, k.indent - 1) : S.normal;
          cells.push(textCell(ref, k.text, style));
          const longest = k.text.split('\n').reduce((m, l) => Math.max(m, l.length), 0);
          widths[i] = Math.max(widths[i]!, longest + 2 + k.indent * 2);
          break;
        }
      }
    }
    rowsXml.push(cells.length ? `<row r="${r}">${cells.join('')}</row>` : `<row r="${r}"/>`);
  });

  const cols = widths
    .map(
      (w, i) =>
        `<col min="${i + 1}" max="${i + 1}" width="${Math.min(60, Math.max(8, w)).toFixed(1)}" customWidth="1"/>`,
    )
    .join('');
  const totalWidth = widths.reduce((s, w) => s + Math.min(60, w), 0);
  const top = `A${captionRow + 1}`;
  const xml =
    XML_HEAD +
    `<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
    '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
    `<dimension ref="A1:${last}${Math.max(r, 1)}"/>` +
    `<sheetViews><sheetView ${first ? 'tabSelected="1" ' : ''}workbookViewId="0">` +
    `<pane ySplit="${captionRow}" topLeftCell="${top}" activePane="bottomLeft" state="frozen"/>` +
    `<selection pane="bottomLeft" activeCell="${top}" sqref="${top}"/>` +
    '</sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="13.2"/>' +
    (cols ? `<cols>${cols}</cols>` : '') +
    `<sheetData>${rowsXml.join('')}</sheetData>` +
    (merges.length
      ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
      : '') +
    '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/>' +
    `<pageSetup paperSize="9" orientation="${totalWidth > 100 ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>` +
    '<headerFooter><oddFooter>&amp;RPage &amp;P of &amp;N</oddFooter></headerFooter>' +
    '</worksheet>';
  return { xml, captionRow };
}

/* -------------------------------------------------------------- package */

/** Every part of the workbook (pure; the zip step is separate so tests can inspect the XML). */
export function xlsxParts(sheets: XlsxSheet[], opts: XlsxOptions = {}): ZipEntry[] {
  const list = sheets.length ? sheets : [{ table: { title: 'Report', columns: [], rows: [] } }];
  const names = sheetNames(list.map((s) => s.name ?? s.table.title));
  const company = companyOf(opts.company);
  const sst = new SharedStrings();
  const built = list.map((s, i) => buildSheet(s.table, company, sst, i === 0));
  const now = opts.now ?? new Date();
  const date = now;
  const title = list.length === 1 ? list[0]!.table.title : 'Reports';
  const n = list.length;

  const contentTypes =
    XML_HEAD +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    built
      .map(
        (_, i) =>
          `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
      )
      .join('') +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
    '</Types>';

  const rootRels =
    XML_HEAD +
    `<Relationships xmlns="${NS_PKG_REL}">` +
    `<Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/>` +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    `<Relationship Id="rId3" Type="${NS_REL}/extended-properties" Target="docProps/app.xml"/>` +
    '</Relationships>';

  const quoted = (name: string) => `'${name.replace(/'/g, "''")}'`;
  const workbook =
    XML_HEAD +
    `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
    '<workbookPr defaultThemeVersion="124226"/>' +
    '<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="16000" windowHeight="9000" activeTab="0"/></bookViews>' +
    `<sheets>${names.map((name, i) => `<sheet name="${xmlText(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>` +
    `<definedNames>${built
      .map(
        (b, i) =>
          `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${xmlText(quoted(names[i]!))}!$${b.captionRow}:$${b.captionRow}</definedName>`,
      )
      .join('')}</definedNames>` +
    '<calcPr calcId="191029"/>' +
    '</workbook>';

  const workbookRels =
    XML_HEAD +
    `<Relationships xmlns="${NS_PKG_REL}">` +
    built
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Type="${NS_REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
      )
      .join('') +
    `<Relationship Id="rId${n + 1}" Type="${NS_REL}/styles" Target="styles.xml"/>` +
    `<Relationship Id="rId${n + 2}" Type="${NS_REL}/sharedStrings" Target="sharedStrings.xml"/>` +
    '</Relationships>';

  const core =
    XML_HEAD +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${xmlText(title)}</dc:title>` +
    `<dc:creator>${xmlText(company?.name ?? opts.application ?? 'Accounts')}</dc:creator>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${w3cdtf(date)}</dcterms:created>` +
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${w3cdtf(date)}</dcterms:modified>` +
    '</cp:coreProperties>';

  const app =
    XML_HEAD +
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
    `<Application>${xmlText(opts.application ?? 'Accounts')}</Application><DocSecurity>0</DocSecurity><ScaleCrop>false</ScaleCrop>` +
    `<HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>Worksheets</vt:lpstr></vt:variant><vt:variant><vt:i4>${n}</vt:i4></vt:variant></vt:vector></HeadingPairs>` +
    `<TitlesOfParts><vt:vector size="${n}" baseType="lpstr">${names.map((s) => `<vt:lpstr>${xmlText(s)}</vt:lpstr>`).join('')}</vt:vector></TitlesOfParts>` +
    '<LinksUpToDate>false</LinksUpToDate><SharedDoc>false</SharedDoc><HyperlinksChanged>false</HyperlinksChanged><AppVersion>16.0300</AppVersion>' +
    '</Properties>';

  return [
    { name: '[Content_Types].xml', data: contentTypes, date },
    { name: '_rels/.rels', data: rootRels, date },
    { name: 'docProps/app.xml', data: app, date },
    { name: 'docProps/core.xml', data: core, date },
    { name: 'xl/workbook.xml', data: workbook, date },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRels, date },
    { name: 'xl/styles.xml', data: stylesXml(), date },
    ...built.map((b, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: b.xml, date })),
    { name: 'xl/sharedStrings.xml', data: sst.xml(), date },
  ];
}

/** A workbook with one sheet per report (DEFLATE when the browser can). */
export async function tablesToXlsx(sheets: XlsxSheet[], opts: XlsxOptions = {}): Promise<Uint8Array> {
  return zip(xlsxParts(sheets, opts));
}

/** Synchronous variant (STORE only). */
export function tablesToXlsxSync(sheets: XlsxSheet[], opts: XlsxOptions = {}): Uint8Array {
  return zipStore(xlsxParts(sheets, opts));
}
