/**
 * Direct PDF downloads (pdf-lib, standard Helvetica faces — no font files):
 *
 *  · tablesToPdf(): any report → A4, portrait or (automatically, when wide)
 *    landscape. Tally-style header (company, address, GSTIN, report title,
 *    period) on the first page of each report, the column captions repeated on
 *    every page, amounts right-aligned in the Indian format, totals bold with a
 *    rule above, long names wrapped (main column, up to 3 lines) or cut with "…",
 *    and "Page n of m" on every page. Several reports → one combined PDF.
 *  · vouchersToPdf(): voucher / tax-invoice documents (the same content as the
 *    print preview: GSTIN, HSN summary, amount in words, bank details,
 *    signatory, IRN + QR code) — one or many (multi-voucher print) per file.
 *
 * Speed: page content streams are written directly (one string per page,
 * flate-compressed) instead of one pdf-lib call per text run, so a 20,000-line
 * Day Book takes a couple of seconds.
 *
 * The standard fonts only cover WinAnsi: pdfSafe() writes "Rs." for ₹ and "?"
 * for scripts it cannot encode.
 */
import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';
import { pdfSafe } from '@/lib/pdf/layout';
import { boldRowSet, cellText, classify, type Cell, type CompanyHeader, type ReportTable } from './table';

export const PDF_MIME = 'application/pdf';

const A4 = { w: 595.28, h: 841.89 };
const MARGIN = 28;
const FOOT = 18;

type FontKey = 'R' | 'B' | 'I' | 'BI';
type Fonts = Record<FontKey, PDFFont>;

/* ================================================================ canvas */

function n2(v: number): string {
  return (Math.round(v * 100) / 100).toString();
}

class Canvas {
  ops: string[] = [];
  private keys: Record<FontKey, string>;
  constructor(
    readonly page: PDFPage,
    readonly fonts: Fonts,
  ) {
    this.keys = {
      R: page.node.newFontDictionary('R', fonts.R.ref).toString(),
      B: page.node.newFontDictionary('B', fonts.B.ref).toString(),
      I: page.node.newFontDictionary('I', fonts.I.ref).toString(),
      BI: page.node.newFontDictionary('BI', fonts.BI.ref).toString(),
    };
  }
  get width() {
    return this.page.getWidth();
  }
  get height() {
    return this.page.getHeight();
  }
  /** Text with its baseline at y. `text` must already be pdfSafe. */
  text(x: number, y: number, text: string, font: FontKey = 'R', size = 8, gray = 0): void {
    if (!text) return;
    const hex = this.fonts[font].encodeText(text).toString();
    this.ops.push(`BT ${gray} g ${this.keys[font]} ${size} Tf ${n2(x)} ${n2(y)} Td ${hex} Tj ET`);
  }
  textRight(xRight: number, y: number, text: string, font: FontKey = 'R', size = 8, gray = 0): void {
    this.text(xRight - this.fonts[font].widthOfTextAtSize(text, size), y, text, font, size, gray);
  }
  textCenter(xMid: number, y: number, text: string, font: FontKey = 'R', size = 8, gray = 0): void {
    this.text(xMid - this.fonts[font].widthOfTextAtSize(text, size) / 2, y, text, font, size, gray);
  }
  line(x1: number, y1: number, x2: number, y2: number, width = 0.5, gray = 0): void {
    this.ops.push(`${gray} G ${width} w ${n2(x1)} ${n2(y1)} m ${n2(x2)} ${n2(y2)} l S`);
  }
  box(x: number, y: number, w: number, h: number, width = 0.6, gray = 0): void {
    this.ops.push(`${gray} G ${width} w ${n2(x)} ${n2(y)} ${n2(w)} ${n2(h)} re S`);
  }
  fill(x: number, y: number, w: number, h: number, gray: number): void {
    this.ops.push(`${gray} g ${n2(x)} ${n2(y)} ${n2(w)} ${n2(h)} re f`);
  }
  raw(op: string): void {
    this.ops.push(op);
  }
  finish(doc: PDFDocument): void {
    const stream = doc.context.flateStream(this.ops.join('\n'));
    this.page.node.addContentStream(doc.context.register(stream));
  }
}

async function newDoc(
  title: string,
  author: string | undefined,
): Promise<{ doc: PDFDocument; fonts: Fonts }> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(title));
  if (author) {
    doc.setAuthor(pdfSafe(author));
    doc.setCreator(pdfSafe(author));
  }
  doc.setProducer('pdf-lib');
  const [R, B, I, BI] = await Promise.all([
    doc.embedFont(StandardFonts.Helvetica),
    doc.embedFont(StandardFonts.HelveticaBold),
    doc.embedFont(StandardFonts.HelveticaOblique),
    doc.embedFont(StandardFonts.HelveticaBoldOblique),
  ]);
  return { doc, fonts: { R, B, I, BI } };
}

/* ========================================================== text fitting */

/** Cut `text` to `width` with "…". */
export function ellipsize(font: PDFFont, text: string, size: number, width: number): string {
  if (width <= 0) return '';
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (font.widthOfTextAtSize(`${text.slice(0, mid).trimEnd()}…`, size) <= width) lo = mid;
    else hi = mid - 1;
  }
  return lo ? `${text.slice(0, lo).trimEnd()}…` : '';
}

/** Word-wrap to `width`, at most `maxLines` lines (the last one cut with "…"). */
export function wrapText(font: PDFFont, text: string, size: number, width: number, maxLines = 3): string[] {
  const out: string[] = [];
  const paragraphs = text.split('\n');
  for (let p = 0; p < paragraphs.length; p++) {
    const words = paragraphs[p]!.split(/\s+/).filter(Boolean);
    let line = '';
    for (let w = 0; w < words.length; w++) {
      const word = words[w]!;
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      line = word;
      // A single word wider than the column: hard-break it.
      while (font.widthOfTextAtSize(line, size) > width && line.length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(line.slice(0, cut), size) > width) cut--;
        out.push(line.slice(0, cut));
        line = line.slice(cut);
      }
      if (out.length >= maxLines) break;
    }
    if (line) out.push(line);
    if (out.length >= maxLines) {
      const rest = out.length > maxLines || p < paragraphs.length - 1 || words.join(' ') !== out.slice(-1)[0];
      const kept = out.slice(0, maxLines);
      if (out.length > maxLines || rest)
        kept[maxLines - 1] = ellipsize(
          font,
          `${kept[maxLines - 1]}${out.length > maxLines ? ' …' : ''}`,
          size,
          width,
        );
      return kept;
    }
  }
  return out.length ? out : [''];
}

/* ============================================================== reports */

export interface PdfReportOptions {
  company?: CompanyHeader;
  orientation?: 'auto' | 'portrait' | 'landscape';
  /** "Printed on …" text at the bottom left (default: none). */
  footerNote?: string;
  /** Written to the document properties. */
  author?: string;
}

interface Layout {
  landscape: boolean;
  size: number;
  widths: number[];
  numeric: boolean[];
  /** Column whose text wraps (the widest text column). */
  wrapCol: number;
}

const BODY = 8;

function layoutTable(t: ReportTable, fonts: Fonts, orientation: PdfReportOptions['orientation']): Layout {
  const n = Math.max(1, t.columns.length);
  const pad = 8;
  const numeric = t.columns.map((_, i) => {
    let num = 0;
    let txt = 0;
    const step = Math.max(1, Math.floor(t.rows.length / 500));
    for (let r = 0; r < t.rows.length; r += step) {
      const k = classify(t.rows[r]![i]);
      if (k.t === 'number' || k.t === 'drcr') num++;
      else if (k.t === 'text') txt++;
    }
    return num > 0 && num >= txt;
  });
  const nat = t.columns.map((c) => fonts.B.widthOfTextAtSize(pdfSafe(c ?? ''), BODY) + pad);
  const step = t.rows.length > 3000 ? Math.ceil(t.rows.length / 3000) : 1;
  const measure = (row: Cell[], font: PDFFont) => {
    for (let i = 0; i < n; i++) {
      const s = pdfSafe(cellText(row[i])).trim();
      if (!s) continue;
      const w = font.widthOfTextAtSize(s.length > 120 ? s.slice(0, 120) : s, BODY) + pad;
      if (w > nat[i]!) nat[i] = w;
    }
  };
  for (let r = 0; r < t.rows.length; r += step) measure(t.rows[r]!, fonts.R);
  for (const r of boldRowSet(t)) if (t.rows[r]) measure(t.rows[r]!, fonts.B);
  for (let i = 0; i < n; i++) nat[i] = Math.min(nat[i]!, numeric[i] ? 120 : 300);
  while (nat.length < n) nat.push(40);

  const portraitW = A4.w - 2 * MARGIN;
  const landscapeW = A4.h - 2 * MARGIN;
  const sum = nat.reduce((s, w) => s + w, 0);
  const landscape = orientation === 'landscape' || (orientation !== 'portrait' && sum > portraitW);
  const usable = landscape ? landscapeW : portraitW;

  // The main (wrapping) column: the widest text column.
  let wrapCol = -1;
  for (let i = 0; i < n; i++) if (!numeric[i] && (wrapCol < 0 || nat[i]! > nat[wrapCol]!)) wrapCol = i;
  if (wrapCol < 0) wrapCol = 0;

  const widths = [...nat];
  let total = sum;
  if (total > usable) {
    // Shrink the text columns first (not below 60 pt), the main one last.
    const minText = 60;
    const shrinkable = widths.map((w, i) => (numeric[i] ? 0 : Math.max(0, w - minText)));
    const room = shrinkable.reduce((s, w) => s + w, 0);
    const excess = total - usable;
    if (room > 0) {
      const f = Math.min(1, excess / room);
      for (let i = 0; i < n; i++) widths[i] = widths[i]! - shrinkable[i]! * f;
      total = widths.reduce((s, w) => s + w, 0);
    }
  }
  let size = BODY;
  if (total > usable) {
    const f = usable / total;
    for (let i = 0; i < n; i++) widths[i] = widths[i]! * f;
    size = Math.max(5, BODY * f);
  } else if (total < usable) {
    widths[wrapCol] = widths[wrapCol]! + (usable - total);
  }
  return { landscape, size, widths, numeric, wrapCol };
}

/** One or more reports → a PDF (each report starts on a new page). */
export async function tablesToPdf(tables: ReportTable[], opts: PdfReportOptions = {}): Promise<Uint8Array> {
  const list = tables.length ? tables : [{ title: 'Report', columns: [], rows: [] }];
  const { doc, fonts } = await newDoc(
    list.length === 1 ? list[0]!.title : 'Reports',
    opts.author ?? opts.company?.name,
  );
  const canvases: Canvas[] = [];
  const company = opts.company;

  for (const table of list) {
    const lay = layoutTable(table, fonts, opts.orientation ?? 'auto');
    const size = lay.size;
    const lineH = size * 1.32;
    const pageSize: [number, number] = lay.landscape ? [A4.h, A4.w] : [A4.w, A4.h];
    const x0 = MARGIN;
    const xs: number[] = [];
    let acc = x0;
    for (const w of lay.widths) {
      xs.push(acc);
      acc += w;
    }
    const right = acc;
    const bold = boldRowSet(table);
    const columns = table.columns.map((c) => pdfSafe(c ?? ''));

    let c: Canvas = null as unknown as Canvas;
    let y = 0;
    let first = true;

    const captions = () => {
      c.line(x0, y, right, y, 0.6);
      const capY = y - lineH + 1.5;
      columns.forEach((cap, i) => {
        const w = lay.widths[i]! - 4;
        const text = ellipsize(fonts.B, cap, size, w);
        if (lay.numeric[i]) c.textRight(xs[i]! + lay.widths[i]! - 2, capY, text, 'B', size);
        else c.text(xs[i]! + 2, capY, text, 'B', size);
      });
      y -= lineH + 3;
      c.line(x0, y, right, y, 0.6);
      y -= lineH;
    };

    const newPage = () => {
      const page = doc.addPage(pageSize);
      c = new Canvas(page, fonts);
      canvases.push(c);
      y = page.getHeight() - MARGIN;
      const mid = (x0 + right) / 2;
      if (first) {
        if (company?.name) {
          y -= 12;
          c.textCenter(mid, y, ellipsize(fonts.B, pdfSafe(company.name), 12, right - x0), 'B', 12);
          y -= 3;
          for (const l of (company.address ?? '')
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 3)) {
            y -= 9.5;
            c.textCenter(mid, y, ellipsize(fonts.R, pdfSafe(l), 7.5, right - x0), 'R', 7.5);
          }
          if (company.gstin) {
            y -= 9.5;
            c.textCenter(mid, y, pdfSafe(`GSTIN/UIN : ${company.gstin}`), 'R', 7.5);
          }
          y -= 6;
        }
        y -= 11;
        c.textCenter(mid, y, ellipsize(fonts.B, pdfSafe(table.title), 10.5, right - x0), 'B', 10.5);
        if (table.subtitle) {
          y -= 10.5;
          c.textCenter(mid, y, ellipsize(fonts.R, pdfSafe(table.subtitle), 8, right - x0), 'R', 8);
        }
        y -= 8;
        first = false;
      } else {
        y -= 8;
        const left = pdfSafe([company?.name, table.title].filter(Boolean).join(' - '));
        c.text(x0, y, ellipsize(fonts.B, left, 7.5, (right - x0) * 0.6), 'B', 7.5, 0.25);
        if (table.subtitle)
          c.textRight(
            right,
            y,
            ellipsize(fonts.R, pdfSafe(table.subtitle), 7.5, (right - x0) * 0.38),
            'R',
            7.5,
            0.25,
          );
        y -= 6;
      }
      captions();
    };
    newPage();
    const bottom = MARGIN + FOOT;

    if (!table.rows.length) {
      c.text(x0 + 2, y, 'No entries for this period.', 'I', size, 0.35);
    }
    for (let r = 0; r < table.rows.length; r++) {
      const row = table.rows[r]!;
      const isBold = bold.has(r);
      const font: FontKey = isBold ? 'B' : 'R';
      // Main column: wrap (with indentation); others: one line.
      const main = row[lay.wrapCol];
      let mainLines: string[] = [''];
      let indent = 0;
      if (main !== null && main !== undefined && main !== '') {
        const k = classify(main);
        if (k.t === 'text') {
          indent = Math.min(4, k.indent) * 6;
          const s = pdfSafe(k.text);
          const w = lay.widths[lay.wrapCol]! - 4 - indent;
          mainLines =
            fonts[font].widthOfTextAtSize(s.length > 400 ? s.slice(0, 400) : s, size) <= w
              ? [s]
              : wrapText(fonts[font], s, size, w, 3);
        }
      }
      const h = Math.max(1, mainLines.length) * lineH;
      if (y - h + lineH < bottom + lineH) newPage();
      if (isBold) {
        for (let i = 0; i < columns.length; i++)
          if (lay.numeric[i] && row[i] !== null && row[i] !== '' && row[i] !== undefined)
            c.line(xs[i]! + 4, y + lineH - 2.5, xs[i]! + lay.widths[i]!, y + lineH - 2.5, 0.4, 0.3);
      }
      for (let i = 0; i < columns.length; i++) {
        const v = row[i];
        if (v === null || v === undefined || v === '') continue;
        const w = lay.widths[i]! - 4;
        if (i === lay.wrapCol && classify(v).t === 'text') {
          mainLines.forEach((l, li) => c.text(xs[i]! + 2 + indent, y - li * lineH, l, font, size));
          continue;
        }
        const s = pdfSafe(cellText(v)).trim();
        if (lay.numeric[i])
          c.textRight(xs[i]! + lay.widths[i]! - 2, y, ellipsize(fonts[font], s, size, w), font, size);
        else c.text(xs[i]! + 2, y, ellipsize(fonts[font], s, size, w), font, size);
      }
      y -= h;
    }
    c.line(x0, y + lineH - 3, right, y + lineH - 3, 0.6);
  }

  // Footers: "Page n of m" on every page.
  const total = canvases.length;
  canvases.forEach((cv, i) => {
    const w = cv.width;
    cv.textRight(w - MARGIN, MARGIN - 8, `Page ${i + 1} of ${total}`, 'R', 7, 0.3);
    if (opts.footerNote)
      cv.text(MARGIN, MARGIN - 8, ellipsize(fonts.R, pdfSafe(opts.footerNote), 7, w / 2), 'R', 7, 0.3);
    cv.finish(doc);
  });
  return doc.save({ useObjectStreams: true });
}

/* ============================================================= vouchers */

export interface PartyBlock {
  heading: string;
  name?: string;
  address?: string;
  gstin?: string;
  state?: string;
  stateCode?: string;
  placeOfSupply?: string;
}

export interface InvoiceItem {
  sl?: number;
  name: string;
  description?: string;
  hsn?: string;
  qty?: string;
  rate?: string;
  per?: string;
  disc?: string;
  amount: string;
  /** Tax / charge lines (right-aligned bold italic name). */
  extra?: boolean;
}

export interface TaxRow {
  hsn: string;
  taxable: string;
  /** [rate, amount] pairs: CGST + SGST (intra) or IGST. */
  heads: [string, string][];
  total: string;
}

export interface InvoicePrint {
  kind: 'invoice';
  title: string;
  copy?: string;
  company: CompanyHeader & { lines: string[] };
  irn?: { irn: string; ackNo?: string; ackDate?: string; cancelled?: boolean; qr?: string };
  parties: PartyBlock[];
  /** Right-hand reference cells: [label, value, wide?]. */
  cells: [string, string, boolean?][];
  showQty: boolean;
  showDisc: boolean;
  items: InvoiceItem[];
  subtotal?: string;
  qtyTotal?: string;
  total: string;
  currencySymbol: string;
  amountInWords: string;
  intra: boolean;
  taxRows: TaxRow[];
  taxTotals?: TaxRow;
  taxInWords?: string;
  remarks?: string;
  pan?: string;
  bank?: { name?: string; accountNo?: string; branchIfsc?: string; holder?: string };
  declaration: string;
  signatoryFor: string;
  footer: string;
}

export interface VoucherLinePrint {
  /** "Dr" / "Cr" (journal style) or "" (payment / receipt). */
  side: string;
  name: string;
  details: string[];
  debit?: string;
  credit?: string;
  amount?: string;
}

export interface VoucherPrint {
  kind: 'voucher';
  title: string;
  company: CompanyHeader & { lines: string[] };
  number: string;
  date: string;
  party?: string;
  /** Payment / Receipt slip (Account / Through / On Account of) or a Dr/Cr table. */
  slip: boolean;
  account: VoucherLinePrint[];
  through: VoucherLinePrint[];
  lines: VoucherLinePrint[];
  stock: { name: string; godown: string; qty: string; rate: string; per: string; amount: string }[];
  totalDebit: string;
  totalCredit: string;
  total: string;
  currencySymbol: string;
  narration?: string;
  amountInWords?: string;
  receiverLabel?: string;
}

export type PrintDoc = InvoicePrint | VoucherPrint;

class Flow {
  canvases: Canvas[] = [];
  c!: Canvas;
  y = 0;
  readonly left = MARGIN;
  readonly right = A4.w - MARGIN;
  readonly bottom = MARGIN + FOOT;
  constructor(
    readonly doc: PDFDocument,
    readonly fonts: Fonts,
  ) {}
  page(): void {
    const page = this.doc.addPage([A4.w, A4.h]);
    this.c = new Canvas(page, this.fonts);
    this.canvases.push(this.c);
    this.y = A4.h - MARGIN;
  }
  /** Room for `h` more points on this page? Otherwise a new page. */
  ensure(h: number): boolean {
    if (this.y - h >= this.bottom) return false;
    this.page();
    return true;
  }
  w(text: string, font: FontKey, size: number): number {
    return this.fonts[font].widthOfTextAtSize(text, size);
  }
  wrap(text: string, font: FontKey, size: number, width: number, max = 6): string[] {
    return wrapText(this.fonts[font], pdfSafe(text), size, width, max);
  }
  fit(text: string, font: FontKey, size: number, width: number): string {
    return ellipsize(this.fonts[font], pdfSafe(text), size, width);
  }
}

const S = 7.6; // body size of voucher documents
const LH = 9.6;

function drawQr(c: Canvas, text: string, x: number, yTop: number, size: number): void {
  try {
    const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
    const n = qr.modules.size;
    const cell = size / n;
    const parts: string[] = ['0 g'];
    for (let r = 0; r < n; r++)
      for (let col = 0; col < n; col++)
        if (qr.modules.data[r * n + col])
          parts.push(
            `${n2(x + col * cell)} ${n2(yTop - (r + 1) * cell)} ${n2(cell + 0.05)} ${n2(cell + 0.05)} re`,
          );
    parts.push('f');
    c.raw(parts.join('\n'));
  } catch {
    // A QR that cannot be encoded is left out; the IRN is printed as text.
  }
}

function blockHeight(f: Flow, lines: { text: string; font: FontKey }[], width: number): number {
  let h = 0;
  for (const l of lines) h += f.wrap(l.text, l.font, S, width, 3).length * LH;
  return h;
}

function drawLines(
  f: Flow,
  lines: { text: string; font: FontKey; size?: number }[],
  x: number,
  yTop: number,
  width: number,
): number {
  let y = yTop;
  for (const l of lines) {
    const size = l.size ?? S;
    for (const t of f.wrap(l.text, l.font, size, width, 3)) {
      y -= size === S ? LH : size + 2.5;
      f.c.text(x, y + 2.2, t, l.font, size);
    }
  }
  return yTop - y;
}

function drawInvoice(f: Flow, inv: InvoicePrint): void {
  const L = f.left;
  const R = f.right;
  const W = R - L;
  const mid = L + W * 0.5;
  const c = () => f.c;

  // Title + copy.
  f.y -= 12;
  c().textCenter((L + R) / 2, f.y, pdfSafe(inv.title), 'B', 12);
  if (inv.copy) c().textRight(R, f.y, pdfSafe(inv.copy), 'I', 7);
  f.y -= 6;

  // IRN block with QR.
  if (inv.irn?.irn) {
    const qrSize = 64;
    const top = f.y;
    const textLines = [
      `IRN : ${inv.irn.irn}`,
      [
        inv.irn.ackNo ? `Ack No. : ${inv.irn.ackNo}` : '',
        inv.irn.ackDate ? `Ack Date : ${inv.irn.ackDate}` : '',
      ]
        .filter(Boolean)
        .join('    '),
      inv.irn.cancelled ? '(IRN Cancelled)' : '',
    ].filter(Boolean);
    let y = top;
    for (const t of textLines) {
      for (const l of f.wrap(t, 'R', S, W - qrSize - 12, 2)) {
        y -= LH;
        c().text(L, y + 2, l, 'R', S);
      }
    }
    if (inv.irn.qr) {
      c().textCenter(R - qrSize / 2, top - 7, 'e-Invoice', 'B', 6.5);
      drawQr(c(), inv.irn.qr, R - qrSize, top - 9, qrSize);
    }
    f.y = Math.min(y, inv.irn.qr ? top - qrSize - 12 : y) - 4;
  }

  // Head: company + parties (left), reference cells (right).
  const leftW = mid - L - 8;
  const companyLines: { text: string; font: FontKey; size?: number }[] = [
    { text: inv.company.name, font: 'B', size: 9 },
    ...inv.company.lines.map((text) => ({ text, font: 'R' as FontKey })),
  ];
  const partyLines = inv.parties.map((p) => {
    const lines: { text: string; font: FontKey }[] = [{ text: p.heading, font: 'I' }];
    if (p.name) lines.push({ text: p.name, font: 'B' });
    for (const l of (p.address ?? '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean))
      lines.push({ text: l, font: 'R' });
    if (p.gstin) lines.push({ text: `GSTIN/UIN : ${p.gstin}`, font: 'R' });
    if (p.state)
      lines.push({
        text: `State Name : ${p.state}${p.stateCode ? `, Code : ${p.stateCode}` : ''}`,
        font: 'R',
      });
    if (p.placeOfSupply) lines.push({ text: `Place of Supply : ${p.placeOfSupply}`, font: 'R' });
    return lines;
  });
  const blocks = [companyLines, ...partyLines];
  const blockHeights = blocks.map((b) => blockHeight(f, b, leftW) + 8);
  // Right cells: two per row unless wide.
  const cellRows: [string, string, boolean?][][] = [];
  for (let i = 0; i < inv.cells.length;) {
    const a = inv.cells[i]!;
    if (a[2]) {
      cellRows.push([a]);
      i++;
    } else {
      const b = inv.cells[i + 1];
      if (b && !b[2]) {
        cellRows.push([a, b]);
        i += 2;
      } else {
        cellRows.push([a]);
        i++;
      }
    }
  }
  const cellH = LH * 2 + 4;
  const rightH = cellRows.length * cellH;
  const headH = Math.max(
    blockHeights.reduce((s, h) => s + h, 0),
    rightH,
  );
  f.ensure(headH + 4);
  const top = f.y;
  c().box(L, top - headH, W, headH);
  c().line(mid, top, mid, top - headH);
  let y = top;
  blocks.forEach((b, i) => {
    drawLines(f, b, L + 4, y - 3, leftW);
    y -= blockHeights[i]!;
    if (i < blocks.length - 1) c().line(L, y, mid, y);
  });
  let ry = top;
  const rw = R - mid;
  cellRows.forEach((row, i) => {
    row.forEach((cell, j) => {
      const cw = row.length === 1 ? rw : rw / 2;
      const cx = mid + j * cw;
      c().text(cx + 4, ry - LH + 1, f.fit(cell[0], 'R', 6.8, cw - 8), 'R', 6.8, 0.25);
      c().text(cx + 4, ry - 2 * LH + 1, f.fit(cell[1] ?? '', 'B', S, cw - 8), 'B', S);
      if (j === 1) c().line(cx, ry, cx, ry - cellH);
    });
    ry -= cellH;
    if (i < cellRows.length - 1 || ry > top - headH) c().line(mid, ry, R, ry);
  });
  f.y = top - headH;

  // Items table.
  type Col = { key: keyof InvoiceItem; label: string; w: number; num?: boolean };
  const cols: Col[] = [
    { key: 'sl', label: 'Sl No.', w: 26 },
    { key: 'name', label: inv.showQty ? 'Description of Goods' : 'Particulars', w: 0 },
    { key: 'hsn', label: 'HSN/SAC', w: 48 },
    ...(inv.showQty ? [{ key: 'qty' as const, label: 'Quantity', w: 58, num: true }] : []),
    { key: 'rate', label: 'Rate', w: 52, num: true },
    ...(inv.showQty ? [{ key: 'per' as const, label: 'per', w: 26 }] : []),
    ...(inv.showDisc ? [{ key: 'disc' as const, label: 'Disc. %', w: 34, num: true }] : []),
    { key: 'amount', label: 'Amount', w: 72, num: true },
  ];
  const fixed = cols.reduce((s, col) => s + col.w, 0);
  cols[1]!.w = W - fixed;
  const xs: number[] = [];
  let acc = L;
  for (const col of cols) {
    xs.push(acc);
    acc += col.w;
  }
  const headerH = LH + 6;
  let segTop = f.y;
  const header = () => {
    segTop = f.y;
    c().line(L, f.y, R, f.y);
    cols.forEach((col, i) => {
      const t = f.fit(col.label, 'B', 6.8, col.w - 4);
      if (col.num) c().textRight(xs[i]! + col.w - 3, f.y - LH, t, 'B', 6.8);
      else c().textCenter(xs[i]! + col.w / 2, f.y - LH, t, 'B', 6.8);
    });
    f.y -= headerH;
    c().line(L, f.y, R, f.y);
  };
  const closeSegment = () => {
    c().line(L, segTop, L, f.y);
    c().line(R, segTop, R, f.y);
    for (let i = 1; i < cols.length; i++) c().line(xs[i]!, segTop, xs[i]!, f.y, 0.4);
    c().line(L, f.y, R, f.y);
  };
  if (f.ensure(headerH + LH * 3)) f.y -= 4;
  header();
  const rowOf = (it: InvoiceItem) => {
    const nameLines = f.wrap(it.name, it.extra ? 'BI' : 'B', S, cols[1]!.w - 6, 3);
    const desc = it.description ? f.wrap(it.description, 'I', 6.8, cols[1]!.w - 10, 3) : [];
    return { nameLines, desc, h: (nameLines.length + desc.length) * LH + 3 };
  };
  // Sub-total goes between the items and the tax lines.
  const items = inv.items.filter((x) => !x.extra);
  const extras = inv.items.filter((x) => x.extra);
  const ordered: { it: InvoiceItem; sub?: boolean }[] = [
    ...items.map((it) => ({ it })),
    ...(extras.length && inv.subtotal
      ? [{ it: { name: '', amount: inv.subtotal } as InvoiceItem, sub: true }]
      : []),
    ...extras.map((it) => ({ it })),
  ];
  for (const { it, sub } of ordered) {
    const r = rowOf(it);
    if (f.y - r.h < f.bottom + LH * 2) {
      closeSegment();
      c().textRight(R, f.y - LH, 'continued ...', 'I', 6.8, 0.3);
      f.page();
      header();
    }
    let yy = f.y - LH + 2;
    cols.forEach((col, i) => {
      const x = xs[i]!;
      if (col.key === 'name') {
        if (sub) return;
        r.nameLines.forEach((l, li) => {
          if (it.extra) c().textRight(x + col.w - 4, yy - li * LH, l, 'BI', S);
          else c().text(x + 3, yy - li * LH, l, 'B', S);
        });
        r.desc.forEach((l, li) => c().text(x + 8, yy - (r.nameLines.length + li) * LH, l, 'I', 6.8));
        return;
      }
      const raw = it[col.key];
      const v = raw === undefined || raw === null ? '' : String(raw);
      if (!v) return;
      const font: FontKey = col.key === 'amount' || col.key === 'qty' ? 'B' : 'R';
      if (sub && col.key === 'amount') c().line(x + 4, yy + LH - 3, x + col.w, yy + LH - 3, 0.4);
      const t = f.fit(v, font, S, col.w - 5);
      if (col.num) c().textRight(x + col.w - 3, yy, t, font, S);
      else if (col.key === 'sl') c().textCenter(x + col.w / 2, yy, t, 'R', S);
      else c().text(x + 3, yy, t, 'R', S);
    });
    f.y -= r.h;
    yy = f.y;
  }
  f.y -= 6;
  closeSegment();
  // Total row.
  f.ensure(LH + 6);
  const tTop = f.y;
  f.y -= LH + 5;
  c().box(L, f.y, W, tTop - f.y);
  c().textRight(xs[1]! + cols[1]!.w - 4, f.y + 4, 'Total', 'R', S);
  const qi = cols.findIndex((col) => col.key === 'qty');
  if (qi >= 0 && inv.qtyTotal)
    c().textRight(xs[qi]! + cols[qi]!.w - 3, f.y + 4, pdfSafe(inv.qtyTotal), 'B', S);
  c().textRight(R - 3, f.y + 4, pdfSafe(`${inv.currencySymbol} ${inv.total}`), 'B', S);

  // Amount in words.
  const words = f.wrap(inv.amountInWords, 'B', S, W - 8, 3);
  const wh = LH * (1 + words.length) + 6;
  f.ensure(wh);
  const wTop = f.y;
  c().box(L, wTop - wh, W, wh);
  c().text(L + 4, wTop - LH + 1, 'Amount Chargeable (in words)', 'R', 6.8);
  c().textRight(R - 4, wTop - LH + 1, 'E. & O.E', 'I', 6.8);
  words.forEach((l, i) => c().text(L + 4, wTop - LH * (i + 2) + 1, l, 'B', S));
  f.y = wTop - wh;

  // HSN / tax summary.
  if (inv.taxRows.length) {
    const nHeads = inv.intra ? 2 : 1;
    const headW = 110;
    const taxCols = [W - 72 - 72 - headW * nHeads, 72, ...Array<number>(nHeads).fill(headW), 72];
    const txs: number[] = [];
    let a = L;
    for (const w of taxCols) {
      txs.push(a);
      a += w;
    }
    const hh = LH * 2 + 4;
    const rows = [...inv.taxRows, ...(inv.taxTotals ? [inv.taxTotals] : [])];
    f.ensure(hh + LH * Math.min(rows.length, 6) + 4);
    let tTop2 = f.y;
    const taxHeader = () => {
      tTop2 = f.y;
      c().line(L, f.y, R, f.y);
      c().textCenter(txs[0]! + taxCols[0]! / 2, f.y - LH - 2, 'HSN/SAC', 'B', 6.8);
      c().textRight(txs[1]! + taxCols[1]! - 3, f.y - LH - 2, 'Taxable Value', 'B', 6.8);
      const names = inv.intra ? ['Central Tax', 'State/UT Tax'] : ['Integrated Tax'];
      names.forEach((nm, i) => {
        const x = txs[2 + i]!;
        c().textCenter(x + headW / 2, f.y - LH + 2, nm, 'B', 6.8);
        c().line(x, f.y - LH - 1, x + headW, f.y - LH - 1, 0.4);
        c().textCenter(x + headW * 0.3, f.y - 2 * LH + 1, 'Rate', 'B', 6.8);
        c().textRight(x + headW - 3, f.y - 2 * LH + 1, 'Amount', 'B', 6.8);
        c().line(x + headW * 0.45, f.y - LH - 1, x + headW * 0.45, f.y - hh, 0.4);
      });
      c().textRight(R - 3, f.y - LH - 2, 'Total Tax Amount', 'B', 6.8);
      f.y -= hh;
      c().line(L, f.y, R, f.y);
    };
    const closeTax = () => {
      c().line(L, tTop2, L, f.y);
      c().line(R, tTop2, R, f.y);
      for (let i = 1; i < txs.length; i++) c().line(txs[i]!, tTop2, txs[i]!, f.y, 0.4);
      c().line(L, f.y, R, f.y);
    };
    taxHeader();
    rows.forEach((row, ri) => {
      const isTotal = Boolean(inv.taxTotals) && ri === rows.length - 1;
      if (f.y - LH - 2 < f.bottom) {
        closeTax();
        f.page();
        taxHeader();
      }
      const font: FontKey = isTotal ? 'B' : 'R';
      const yy = f.y - LH + 1;
      if (isTotal) c().textRight(txs[0]! + taxCols[0]! - 3, yy, 'Total', 'B', S);
      else c().text(txs[0]! + 3, yy, f.fit(row.hsn, 'R', S, taxCols[0]! - 6), 'R', S);
      c().textRight(txs[1]! + taxCols[1]! - 3, yy, pdfSafe(row.taxable), font, S);
      row.heads.forEach(([rate, amount], i) => {
        const x = txs[2 + i]!;
        if (rate) c().textCenter(x + headW * 0.22, yy, pdfSafe(rate), font, S);
        c().textRight(x + headW - 3, yy, pdfSafe(amount), font, S);
        c().line(x + headW * 0.45, f.y, x + headW * 0.45, f.y - LH - 2, 0.4);
      });
      c().textRight(R - 3, yy, pdfSafe(row.total), font, S);
      f.y -= LH + 2;
      if (isTotal) c().line(L, f.y + LH + 2, R, f.y + LH + 2, 0.4);
    });
    closeTax();
  }

  // Foot: tax in words, remarks, PAN, bank details, declaration, signatory.
  const half = W / 2 - 8;
  const leftLines: { text: string; font: FontKey }[] = [];
  if (inv.taxInWords) leftLines.push({ text: `Tax Amount (in words) : ${inv.taxInWords}`, font: 'B' });
  if (inv.remarks) leftLines.push({ text: `Remarks : ${inv.remarks}`, font: 'R' });
  if (inv.pan) leftLines.push({ text: `Company's PAN : ${inv.pan}`, font: 'B' });
  const bankLines: { text: string; font: FontKey }[] = [];
  if (inv.bank && (inv.bank.accountNo || inv.bank.name)) {
    bankLines.push({ text: "Company's Bank Details", font: 'B' });
    if (inv.bank.holder) bankLines.push({ text: `A/c Holder's Name : ${inv.bank.holder}`, font: 'R' });
    if (inv.bank.name) bankLines.push({ text: `Bank Name : ${inv.bank.name}`, font: 'R' });
    if (inv.bank.accountNo) bankLines.push({ text: `A/c No. : ${inv.bank.accountNo}`, font: 'R' });
    if (inv.bank.branchIfsc)
      bankLines.push({ text: `Branch & IFS Code : ${inv.bank.branchIfsc}`, font: 'R' });
  }
  const declLines = f.wrap(inv.declaration, 'R', 6.8, half, 4);
  const upper = Math.max(blockHeight(f, leftLines, W - 8), 0);
  const middle = Math.max(blockHeight(f, bankLines, half), 0);
  const signH = LH * (declLines.length + 1) + 30;
  const footH = upper + middle + signH + 14;
  f.ensure(footH + 14);
  const fTop = f.y;
  c().box(L, fTop - footH, W, footH);
  let fy = fTop - 2;
  fy -= drawLines(f, leftLines, L + 4, fy, W - 8);
  if (bankLines.length) {
    drawLines(f, bankLines, L + W / 2 + 4, fy, half);
    fy -= middle;
  }
  fy -= 6;
  c().text(L + 4, fy - LH + 2, 'Declaration', 'B', 6.8);
  c().line(L + 4, fy - LH + 1, L + 4 + f.w('Declaration', 'B', 6.8), fy - LH + 1, 0.4);
  declLines.forEach((l, i) => c().text(L + 4, fy - LH * (i + 2) + 2, l, 'R', 6.8));
  const sx = L + W / 2;
  c().line(sx, fy + 2, sx, fTop - footH);
  c().line(sx, fy + 2, R, fy + 2);
  c().textRight(R - 4, fy - LH + 2, f.fit(`for ${inv.signatoryFor}`, 'B', S, half), 'B', S);
  c().textRight(R - 4, fTop - footH + 5, 'Authorised Signatory', 'R', 6.8);
  f.y = fTop - footH - 10;
  c().textCenter((L + R) / 2, f.y, pdfSafe(inv.footer), 'R', 6.8, 0.25);
}

function drawVoucher(f: Flow, v: VoucherPrint): void {
  const L = f.left;
  const R = f.right;
  const W = R - L;
  const c = () => f.c;
  const mid = (L + R) / 2;

  // Header.
  f.y -= 12;
  c().textCenter(mid, f.y, f.fit(v.company.name, 'B', 11, W), 'B', 11);
  for (const l of v.company.lines) {
    f.y -= LH;
    c().textCenter(mid, f.y, f.fit(l, 'R', S, W), 'R', S);
  }
  f.y -= 16;
  c().textCenter(mid, f.y, pdfSafe(v.title), 'B', 10);
  f.y -= 16;
  c().text(L, f.y, pdfSafe(`No. : ${v.number}`), 'B', S);
  c().textRight(R, f.y, pdfSafe(`Dated : ${v.date}`), 'B', S);
  f.y -= 8;
  if (v.party) {
    f.y -= LH;
    c().text(L, f.y, f.fit(`Party : ${v.party}`, 'B', S, W), 'B', S);
    f.y -= 4;
  }

  const amtW = 90;
  const twoCols = !v.slip;
  const nameW = W - (twoCols ? amtW * 2 : amtW) - 8;
  let segTop = f.y;
  const header = () => {
    segTop = f.y;
    c().line(L, f.y, R, f.y);
    c().text(L + 4, f.y - LH, 'Particulars', 'B', S);
    if (twoCols) {
      c().textRight(R - amtW - 4, f.y - LH, 'Debit', 'B', S);
      c().textRight(R - 4, f.y - LH, 'Credit', 'B', S);
    } else c().textRight(R - 4, f.y - LH, 'Amount', 'B', S);
    f.y -= LH + 5;
    c().line(L, f.y, R, f.y);
    f.y -= 3;
  };
  const close = () => {
    c().line(L, segTop, L, f.y);
    c().line(R, segTop, R, f.y);
    c().line(R - amtW, segTop, R - amtW, f.y, 0.4);
    if (twoCols) c().line(R - 2 * amtW, segTop, R - 2 * amtW, f.y, 0.4);
    c().line(L, f.y, R, f.y);
  };
  const line = (ln: VoucherLinePrint, caption?: string) => {
    const name = f.wrap(`${ln.side ? `${ln.side}  ` : ''}${ln.name}`, 'B', S, nameW, 2);
    const details = ln.details.flatMap((d) => f.wrap(d, 'I', 6.8, nameW - 10, 2));
    const h = (name.length + details.length + (caption ? 1 : 0)) * LH + 3;
    if (f.y - h < f.bottom + LH * 3) {
      close();
      f.page();
      header();
    }
    let y = f.y - LH + 2;
    if (caption) {
      c().text(L + 4, y, caption, 'I', 6.8, 0.3);
      y -= LH;
    }
    name.forEach((t, i) => c().text(L + 4, y - i * LH, t, 'B', S));
    if (twoCols) {
      if (ln.debit) c().textRight(R - amtW - 4, y, pdfSafe(ln.debit), 'B', S);
      if (ln.credit) c().textRight(R - 4, y, pdfSafe(ln.credit), 'B', S);
    } else if (ln.amount) c().textRight(R - 4, y, pdfSafe(ln.amount), 'B', S);
    details.forEach((t, i) => c().text(L + 14, y - (name.length + i) * LH, t, 'I', 6.8));
    f.y -= h;
  };
  const textBlock = (caption: string, text: string, font: FontKey) => {
    const lines = f.wrap(text, font, S, nameW, 6);
    const h = (lines.length + 1) * LH + 3;
    if (f.y - h < f.bottom + LH * 3) {
      close();
      f.page();
      header();
    }
    c().text(L + 4, f.y - LH + 2, caption, 'I', 6.8, 0.3);
    lines.forEach((t, i) => c().text(L + 4, f.y - (i + 2) * LH + 2, t, font, S));
    f.y -= h;
  };

  f.ensure(LH * 6);
  header();
  if (v.slip) {
    v.account.forEach((ln, i) => line(ln, i === 0 ? 'Account :' : undefined));
    v.through.forEach((ln, i) => line(ln, i === 0 ? 'Through :' : undefined));
    if (v.narration) textBlock('On Account of :', v.narration, 'R');
    if (v.amountInWords) textBlock('Amount (in words) :', v.amountInWords, 'B');
  } else {
    v.lines.forEach((ln) => line(ln));
  }
  f.y -= 4;
  close();
  // Totals.
  f.ensure(LH + 8);
  const tTop = f.y;
  f.y -= LH + 5;
  c().box(L, f.y, W, tTop - f.y);
  if (twoCols) {
    c().textRight(R - amtW - 4, f.y + 4, pdfSafe(`${v.currencySymbol} ${v.totalDebit}`), 'B', S);
    c().textRight(R - 4, f.y + 4, pdfSafe(`${v.currencySymbol} ${v.totalCredit}`), 'B', S);
  } else c().textRight(R - 4, f.y + 4, pdfSafe(`${v.currencySymbol} ${v.total}`), 'B', S);

  // Stock lines.
  if (v.stock.length) {
    f.y -= 10;
    const cols = [W - 70 - 60 - 60 - 30 - 70, 70, 60, 60, 30, 70];
    const labels = ['Name of Item', 'Godown', 'Quantity', 'Rate', 'per', 'Amount'];
    const xs: number[] = [];
    let a = L;
    for (const w of cols) {
      xs.push(a);
      a += w;
    }
    f.ensure(LH * 3);
    c().line(L, f.y, R, f.y);
    labels.forEach((lb, i) => {
      if (i >= 2 && i !== 4) c().textRight(xs[i]! + cols[i]! - 3, f.y - LH, lb, 'B', S);
      else c().text(xs[i]! + 3, f.y - LH, lb, 'B', S);
    });
    f.y -= LH + 4;
    c().line(L, f.y, R, f.y);
    for (const s of v.stock) {
      f.ensure(LH + 2);
      const vals = [s.name, s.godown, s.qty, s.rate, s.per, s.amount];
      vals.forEach((t, i) => {
        const txt = f.fit(t, i === 0 ? 'B' : 'R', S, cols[i]! - 6);
        if (i >= 2 && i !== 4)
          c().textRight(xs[i]! + cols[i]! - 3, f.y - LH + 2, txt, i === 2 || i === 5 ? 'B' : 'R', S);
        else c().text(xs[i]! + 3, f.y - LH + 2, txt, i === 0 ? 'B' : 'R', S);
      });
      f.y -= LH + 1;
    }
    c().line(L, f.y, R, f.y);
  }

  if (!v.slip) {
    if (v.narration) {
      f.y -= 6;
      const lines = f.wrap(`Narration : ${v.narration}`, 'R', S, W, 6);
      f.ensure(lines.length * LH);
      lines.forEach((t) => {
        f.y -= LH;
        c().text(L, f.y, t, 'R', S);
      });
    }
    if (v.amountInWords) {
      f.y -= 4;
      const lines = f.wrap(`Amount (in words) : ${v.amountInWords}`, 'B', S, W, 4);
      f.ensure(lines.length * LH);
      lines.forEach((t) => {
        f.y -= LH;
        c().text(L, f.y, t, 'B', S);
      });
    }
  }
  // Signatures.
  f.ensure(46);
  f.y -= 40;
  if (v.receiverLabel) c().text(L, f.y, pdfSafe(v.receiverLabel), 'R', S);
  c().textRight(R, f.y, 'Authorised Signatory', 'R', S);
}

/** One or more voucher / invoice documents → one PDF (each starts on a new page). */
export async function vouchersToPdf(
  docs: PrintDoc[],
  opts: { author?: string; title?: string } = {},
): Promise<Uint8Array> {
  const { doc, fonts } = await newDoc(
    opts.title ?? (docs.length === 1 ? docs[0]!.title : 'Vouchers'),
    opts.author,
  );
  const f = new Flow(doc, fonts);
  for (const d of docs) {
    f.page();
    if (d.kind === 'invoice') drawInvoice(f, d);
    else drawVoucher(f, d);
  }
  if (!docs.length) {
    f.page();
    f.c.text(MARGIN, A4.h - MARGIN - 12, 'No vouchers.', 'I', 9, 0.35);
  }
  const total = f.canvases.length;
  f.canvases.forEach((cv, i) => {
    cv.textRight(cv.width - MARGIN, MARGIN - 8, `Page ${i + 1} of ${total}`, 'R', 7, 0.3);
    cv.finish(doc);
  });
  return doc.save({ useObjectStreams: true });
}
