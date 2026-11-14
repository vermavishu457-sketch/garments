/**
 * Small layout engine on top of pdf-lib for business documents (quote, invoices,
 * packing slip, credit note): A4, margins, wrapped text, tables with repeated
 * headers across page breaks and a "Page x of y" footer.
 *
 * Fonts are the built-in Helvetica faces (no font files to ship, tiny PDFs).
 * They only cover WinAnsi (Latin) characters, so `pdfSafe()` writes "Rs."
 * instead of the rupee sign and replaces anything else it cannot encode —
 * Devanagari names come out as "?" until a Unicode font is embedded.
 *
 * Pure module (no Supabase, no server-only) so it is unit-testable.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';

export const A4 = { width: 595.28, height: 841.89 } as const;
export const MARGIN = 40;
/** space kept free above the bottom margin for the footer line */
const FOOTER_SPACE = 30;

export const INK = rgb(0.08, 0.09, 0.1);
export const MUTED = rgb(0.38, 0.4, 0.44);
export const RULE = rgb(0.82, 0.83, 0.85);
export const TINT = rgb(0.95, 0.95, 0.94);

/** Characters of Windows-1252 that live outside Latin-1 (all encodable by the standard fonts). */
const CP1252_EXTRAS = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';

/** Make any value printable with the standard fonts. */
export function pdfSafe(input: unknown): string {
  const text = String(input ?? '')
    .replace(/₹\s?/g, 'Rs. ')
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '  ')
    .replace(/[   ]/g, ' ')
    .replace(/[‐‑]/g, '-')
    .replace(/×/g, 'x');
  let out = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (char === '\n' || (code >= 0x20 && code <= 0x7e) || (code >= 0xa1 && code <= 0xff)) out += char;
    else if (CP1252_EXTRAS.includes(char)) out += char;
    else if (code > 0x7e) out += '?';
  }
  // "?????" for a whole Devanagari word is noise; collapse runs to a single mark.
  return out.replace(/\?{2,}/g, '?');
}

const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "Rs. 1,23,456.00" (Indian digit grouping). */
export function pdfMoney(amount: number | null | undefined, withSymbol = true): string {
  const value = Number(amount ?? 0);
  const text = inr.format(Math.abs(value));
  return `${value < 0 ? '-' : ''}${withSymbol ? 'Rs. ' : ''}${text}`;
}

/** "14 Nov 2026" in IST. Accepts ISO timestamps and yyyy-mm-dd dates. */
export function pdfDate(value: string | Date | null | undefined): string {
  if (!value) return '';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

export type Align = 'left' | 'right' | 'center';
export type TextOptions = { size?: number; bold?: boolean; color?: RGB; align?: Align; lineHeight?: number };
export type TableColumn = {
  header: string;
  /** points; the widths of all columns should add up to `layout.width` */
  width: number;
  align?: Align;
  /** draw an empty tick box instead of text (packing slip) */
  checkbox?: boolean;
};
export type TableRow = { cells: string[]; bold?: boolean; fill?: RGB };

export class PdfLayout {
  page!: PDFPage;
  /** cursor: top of the next thing to draw, in PDF points from the bottom of the page */
  y = 0;

  private constructor(
    readonly doc: PDFDocument,
    readonly regular: PDFFont,
    readonly bold: PDFFont,
    private readonly runningHeader: string,
    private readonly footerNote: string,
  ) {}

  static async create(options: {
    title: string;
    author?: string;
    /** repeated at the top of every page after the first, e.g. "Tax Invoice INV-2026-00001" */
    runningHeader?: string;
    /** left side of the footer on every page */
    footerNote?: string;
  }): Promise<PdfLayout> {
    const doc = await PDFDocument.create();
    doc.setTitle(pdfSafe(options.title));
    if (options.author) doc.setAuthor(pdfSafe(options.author));
    doc.setCreator('Order management');
    doc.setProducer('pdf-lib');
    const regular = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const layout = new PdfLayout(
      doc,
      regular,
      bold,
      pdfSafe(options.runningHeader ?? ''),
      pdfSafe(options.footerNote ?? ''),
    );
    layout.newPage();
    return layout;
  }

  get left(): number {
    return MARGIN;
  }
  get right(): number {
    return A4.width - MARGIN;
  }
  get width(): number {
    return A4.width - MARGIN * 2;
  }
  get bottom(): number {
    return MARGIN + FOOTER_SPACE;
  }

  newPage(): void {
    this.page = this.doc.addPage([A4.width, A4.height]);
    this.y = A4.height - MARGIN;
    if (this.doc.getPageCount() > 1 && this.runningHeader) {
      this.drawText(`${this.runningHeader} (continued)`, this.left, this.y, this.width, {
        size: 8,
        color: MUTED,
      });
      this.y -= 14;
      this.rule();
      this.y -= 8;
    }
  }

  /** Start a new page when `height` points do not fit above the footer. Returns true when it broke. */
  ensure(height: number): boolean {
    if (this.y - height >= this.bottom) return false;
    this.newPage();
    return true;
  }

  gap(height: number): void {
    this.y -= height;
  }

  font(bold?: boolean): PDFFont {
    return bold ? this.bold : this.regular;
  }

  textWidth(text: string, options: Pick<TextOptions, 'size' | 'bold'> = {}): number {
    return this.font(options.bold).widthOfTextAtSize(pdfSafe(text), options.size ?? 9);
  }

  /** Word-wrap to `width` points. Honours explicit line breaks; breaks words longer than the line. */
  wrap(text: string, width: number, options: Pick<TextOptions, 'size' | 'bold'> = {}): string[] {
    const size = options.size ?? 9;
    const font = this.font(options.bold);
    const measure = (s: string) => font.widthOfTextAtSize(s, size);
    const lines: string[] = [];
    for (const paragraph of pdfSafe(text).split('\n')) {
      let line = '';
      for (const word of paragraph.split(/ +/).filter(Boolean)) {
        const candidate = line ? `${line} ${word}` : word;
        if (measure(candidate) <= width) {
          line = candidate;
          continue;
        }
        if (line) lines.push(line);
        line = word;
        while (measure(line) > width && line.length > 1) {
          let cut = line.length - 1;
          while (cut > 1 && measure(line.slice(0, cut)) > width) cut -= 1;
          lines.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      }
      lines.push(line);
    }
    return lines;
  }

  /**
   * Draw wrapped text inside a box whose top-left corner is (x, top). Does not
   * paginate and does not move the cursor; returns the y just below the text.
   */
  drawText(text: string, x: number, top: number, width: number, options: TextOptions = {}): number {
    const size = options.size ?? 9;
    const lineHeight = options.lineHeight ?? size * 1.35;
    const font = this.font(options.bold);
    let y = top;
    for (const line of this.wrap(text, width, options)) {
      const lineWidth = font.widthOfTextAtSize(line, size);
      const dx =
        options.align === 'right'
          ? width - lineWidth
          : options.align === 'center'
            ? (width - lineWidth) / 2
            : 0;
      if (line) {
        this.page.drawText(line, {
          x: x + dx,
          // baseline sits ~0.8 em below the top of the line box
          y: y - size * 0.8 - (lineHeight - size) / 2,
          size,
          font,
          color: options.color ?? INK,
        });
      }
      y -= lineHeight;
    }
    return y;
  }

  /** Flowing text at the cursor (paginates line by line, moves the cursor). */
  paragraph(text: string, options: TextOptions & { x?: number; width?: number } = {}): void {
    const size = options.size ?? 9;
    const lineHeight = options.lineHeight ?? size * 1.35;
    const x = options.x ?? this.left;
    const width = options.width ?? this.right - x;
    for (const line of this.wrap(text, width, options)) {
      this.ensure(lineHeight);
      this.drawText(line, x, this.y, width, { ...options, lineHeight });
      this.y -= lineHeight;
    }
  }

  /** Small uppercase section label. */
  label(text: string, x = this.left, width = this.width): void {
    this.ensure(14);
    this.drawText(text.toUpperCase(), x, this.y, width, { size: 7.5, bold: true, color: MUTED });
    this.y -= 12;
  }

  rule(color: RGB = RULE, thickness = 0.6): void {
    this.page.drawLine({
      start: { x: this.left, y: this.y },
      end: { x: this.right, y: this.y },
      thickness,
      color,
    });
  }

  private tableHeader(columns: TableColumn[], size: number, padX: number): void {
    const height = size * 1.35 + 9;
    this.page.drawRectangle({ x: this.left, y: this.y - height, width: this.width, height, color: TINT });
    let x = this.left;
    for (const column of columns) {
      this.drawText(column.header, x + padX, this.y - 4.5, column.width - padX * 2, {
        size,
        bold: true,
        align: column.align,
      });
      x += column.width;
    }
    this.y -= height;
  }

  /** Table at the cursor. The header row is repeated whenever the table continues on a new page. */
  table(columns: TableColumn[], rows: TableRow[], options: { size?: number } = {}): void {
    const size = options.size ?? 8.5;
    const lineHeight = size * 1.35;
    const padX = 4;
    const padY = 4;
    this.ensure(lineHeight * 2 + 30);
    this.tableHeader(columns, size, padX);

    for (const row of rows) {
      const wrapped = columns.map((column, i) =>
        column.checkbox
          ? ['']
          : this.wrap(row.cells[i] ?? '', column.width - padX * 2, { size, bold: row.bold }),
      );
      const height = Math.max(...wrapped.map((lines) => lines.length)) * lineHeight + padY * 2;
      if (this.ensure(height)) this.tableHeader(columns, size, padX);
      if (row.fill) {
        this.page.drawRectangle({
          x: this.left,
          y: this.y - height,
          width: this.width,
          height,
          color: row.fill,
        });
      }
      let x = this.left;
      columns.forEach((column, i) => {
        if (column.checkbox) {
          const box = 9;
          this.page.drawRectangle({
            x: x + (column.width - box) / 2,
            y: this.y - padY - box - 1,
            width: box,
            height: box,
            borderColor: INK,
            borderWidth: 0.7,
          });
        } else {
          this.drawText((wrapped[i] ?? []).join('\n'), x + padX, this.y - padY, column.width - padX * 2, {
            size,
            bold: row.bold,
            align: column.align,
            lineHeight,
          });
        }
        x += column.width;
      });
      this.y -= height;
      this.rule();
    }
  }

  /** Right-aligned label / value rows (totals box). */
  totals(
    rows: Array<{ label: string; value: string; bold?: boolean }>,
    options: { width?: number } = {},
  ): void {
    const width = options.width ?? 240;
    const x = this.right - width;
    for (const row of rows) {
      const size = row.bold ? 10 : 9;
      const height = size * 1.35 + 5;
      this.ensure(height);
      if (row.bold) {
        this.page.drawRectangle({ x, y: this.y - height, width, height, color: TINT });
      }
      this.drawText(row.label, x + 5, this.y - 2.5, width * 0.58, {
        size,
        bold: row.bold,
        color: row.bold ? INK : MUTED,
      });
      this.drawText(row.value, x + width * 0.58, this.y - 2.5, width * 0.42 - 5, {
        size,
        bold: row.bold,
        align: 'right',
      });
      this.y -= height;
    }
  }

  /**
   * Draw several blocks side by side (seller / buyer, bill-to / ship-to). Each
   * block is a list of lines; the cursor moves below the tallest block.
   */
  columns(
    blocks: Array<{
      title?: string;
      lines: Array<{ text: string; bold?: boolean; size?: number; color?: RGB }>;
    }>,
    gutter = 16,
  ): void {
    const width = (this.width - gutter * (blocks.length - 1)) / blocks.length;
    const measure = (block: (typeof blocks)[number]) =>
      (block.title ? 12 : 0) +
      block.lines.reduce((sum, line) => {
        const size = line.size ?? 9;
        return sum + this.wrap(line.text, width, { size, bold: line.bold }).length * size * 1.35;
      }, 0);
    this.ensure(Math.min(Math.max(...blocks.map(measure)), 260));
    const top = this.y;
    let lowest = top;
    blocks.forEach((block, i) => {
      const x = this.left + i * (width + gutter);
      let y = top;
      if (block.title) {
        this.drawText(block.title.toUpperCase(), x, y, width, { size: 7.5, bold: true, color: MUTED });
        y -= 12;
      }
      for (const line of block.lines) {
        if (!line.text) continue;
        y = this.drawText(line.text, x, y, width, {
          size: line.size ?? 9,
          bold: line.bold,
          color: line.color,
        });
      }
      lowest = Math.min(lowest, y);
    });
    this.y = lowest;
  }

  /** Add the footer to every page and serialise. */
  async finish(): Promise<Uint8Array> {
    const pages = this.doc.getPages();
    pages.forEach((page, index) => {
      this.page = page;
      const y = MARGIN + 10;
      page.drawLine({
        start: { x: this.left, y: y + 4 },
        end: { x: this.right, y: y + 4 },
        thickness: 0.5,
        color: RULE,
      });
      if (this.footerNote) {
        this.drawText(this.footerNote, this.left, y, this.width - 80, { size: 7.5, color: MUTED });
      }
      this.drawText(`Page ${index + 1} of ${pages.length}`, this.right - 80, y, 80, {
        size: 7.5,
        color: MUTED,
        align: 'right',
      });
    });
    return this.doc.save();
  }
}

/** Concatenate PDFs (batch printing). Unreadable inputs are skipped rather than failing the batch. */
export async function mergePdfDocuments(documents: Uint8Array[]): Promise<Uint8Array> {
  const merged = await PDFDocument.create();
  for (const bytes of documents) {
    if (!bytes || bytes.length === 0) continue;
    try {
      const source = await PDFDocument.load(bytes);
      const pages = await merged.copyPages(source, source.getPageIndices());
      for (const page of pages) merged.addPage(page);
    } catch (error) {
      console.error('[pdf] could not merge a document', error);
    }
  }
  if (merged.getPageCount() === 0) merged.addPage([A4.width, A4.height]);
  return merged.save();
}
