'use client';

/**
 * 80 mm thermal-style POS receipt: a print preview in the shared voucher print layer
 * (t-print-layer / t-print-doc, printed alone by its print CSS on an 80 mm page) and the
 * same receipt as a PDF (pdf-lib, 80 mm wide, Courier). P / Enter / Ctrl+P prints,
 * D downloads the PDF, Esc or ✕ closes.
 */
import { useRef } from 'react';
import type { Books } from '@/lib/tally/engine/books';
import { amountInWords, formatAmount, formatDate, formatQty, round2 } from '@/lib/tally/format';
import type { TallyRecord } from '@/lib/tally/types';
import type { TallyApp } from '../../core/app';
import { PRIORITY, useKeys } from '../../core/keys';
import { downloadFile } from '../utilities/files';
import { modeLabel } from './pos';

type V = TallyRecord<'voucher'>;

export interface ReceiptLine {
  text: string;
  /** Right column (amount). */
  right?: string;
  kind?: 'title' | 'center' | 'rule' | 'item' | 'total' | 'plain';
}

/** Receipt content as lines (shared by the preview and the PDF; unit testable). */
export function receiptLines(books: Books, v: V): ReceiptLine[] {
  const d = v.data;
  const vt = books.voucherTypes.get(d.voucherTypeId)?.data;
  const c = books.data;
  const out: ReceiptLine[] = [];
  out.push({ text: c.mailingName || c.name, kind: 'title' });
  for (const line of (c.address ?? '').split('\n').filter(Boolean)) out.push({ text: line, kind: 'center' });
  if (c.phone || c.mobile) out.push({ text: `Ph: ${c.mobile || c.phone}`, kind: 'center' });
  if (c.gstin) out.push({ text: `GSTIN: ${c.gstin}`, kind: 'center' });
  out.push({ text: vt?.posTitle || 'Retail Invoice', kind: 'center' });
  out.push({ text: '', kind: 'rule' });
  out.push({ text: `Bill No: ${d.number}`, right: formatDate(d.date) });
  out.push({ text: `Customer: ${d.pos?.customer || d.party?.name || 'Cash'}` });
  out.push({ text: '', kind: 'rule' });
  let qtyTotal = 0;
  for (const e of d.inventoryEntries) {
    const item = books.stockItems.get(e.stockItemId)?.data;
    const unit = books.unitSymbol(item?.unitId);
    qtyTotal += e.qty;
    out.push({ text: item?.name ?? '(item)', kind: 'item' });
    out.push({
      text: `  ${formatQty(e.qty, unit, books.unitDecimals(item?.unitId))} x ${formatAmount(e.rate)}${e.discountPct ? ` less ${e.discountPct}%` : ''}`,
      right: formatAmount(e.amount),
    });
  }
  out.push({ text: '', kind: 'rule' });
  const subtotal = round2(d.inventoryEntries.reduce((s, e) => s + e.amount, 0));
  out.push({
    text: `Items: ${d.inventoryEntries.length}  Qty: ${round2(qtyTotal)}`,
    right: formatAmount(subtotal),
  });
  for (const e of d.ledgerEntries) {
    if (!e.isAutoTax) continue;
    out.push({
      text: `${books.ledgers.get(e.ledgerId)?.data.name ?? 'Tax'}${e.rate ? ` @ ${e.rate}%` : ''}`,
      right: formatAmount(-e.amount),
    });
  }
  const total = round2(
    (d.pos?.payments ?? []).reduce((s, p) => s + p.amount, 0) ||
      d.ledgerEntries.filter((e) => e.amount > 0).reduce((s, e) => s + e.amount, 0),
  );
  out.push({ text: 'TOTAL', right: formatAmount(total), kind: 'total' });
  out.push({ text: '', kind: 'rule' });
  for (const p of d.pos?.payments ?? []) {
    out.push({
      text: `${modeLabel(p.mode)}${p.reference ? ` (${p.reference})` : ''}`,
      right: formatAmount(p.amount),
    });
  }
  if (d.pos?.tendered && d.pos.payments.some((p) => p.mode === 'cash')) {
    out.push({ text: 'Cash Tendered', right: formatAmount(d.pos.tendered) });
    out.push({ text: 'Balance Returned', right: formatAmount(d.pos.returned ?? 0) });
  }
  out.push({ text: '', kind: 'rule' });
  out.push({ text: amountInWords(total), kind: 'plain' });
  if (vt?.posMessage1) out.push({ text: vt.posMessage1, kind: 'center' });
  if (vt?.posMessage2) out.push({ text: vt.posMessage2, kind: 'center' });
  return out;
}

export function openPosReceipt(app: TallyApp, books: Books, voucher: V): void {
  void app.openDialog((close) => (
    <PosReceiptPreview app={app} books={books} voucher={voucher} onClose={() => close()} />
  ));
}

/* ---------------------------------------------------------------- PDF */

const MM = 72 / 25.4;

/** The receipt as an 80 mm wide PDF (height fits the content). */
export async function receiptPdf(lines: readonly ReceiptLine[]): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const { pdfSafe } = await import('@/lib/pdf/layout');
  const width = 80 * MM;
  const margin = 4 * MM;
  const size = 8;
  const lead = 10.5;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Courier);
  const bold = await doc.embedFont(StandardFonts.CourierBold);
  const inner = width - margin * 2;
  const charW = font.widthOfTextAtSize('M', size);
  const cols = Math.max(20, Math.floor(inner / charW));
  // Wrap long texts to the receipt width.
  const rows: { text: string; right?: string; kind: ReceiptLine['kind'] }[] = [];
  for (const l of lines) {
    const text = pdfSafe(l.text);
    const right = l.right ? pdfSafe(l.right) : undefined;
    const room = right ? cols - right.length - 1 : cols;
    const words = text.split(' ');
    let cur = '';
    const parts: string[] = [];
    for (const w of words) {
      if ((cur ? `${cur} ${w}` : w).length > room && cur) {
        parts.push(cur);
        cur = w;
      } else cur = cur ? `${cur} ${w}` : w;
    }
    parts.push(cur);
    parts.forEach((p, i) =>
      rows.push({ text: p, right: i === parts.length - 1 ? right : undefined, kind: l.kind }),
    );
  }
  const height = margin * 2 + rows.length * lead + 6;
  const page = doc.addPage([width, height]);
  let y = height - margin - size;
  const ink = rgb(0, 0, 0);
  for (const r of rows) {
    const f = r.kind === 'title' || r.kind === 'total' || r.kind === 'item' ? bold : font;
    if (r.kind === 'rule') {
      page.drawText('-'.repeat(cols), { x: margin, y, size, font, color: ink });
    } else if (r.kind === 'title' || r.kind === 'center') {
      const w = f.widthOfTextAtSize(r.text, size);
      page.drawText(r.text, { x: margin + Math.max(0, (inner - w) / 2), y, size, font: f, color: ink });
    } else {
      page.drawText(r.text, { x: margin, y, size, font: f, color: ink });
      if (r.right) {
        const w = f.widthOfTextAtSize(r.right, size);
        page.drawText(r.right, { x: width - margin - w, y, size, font: f, color: ink });
      }
    }
    y -= lead;
  }
  return doc.save();
}

/* ------------------------------------------------------------ preview */

function PosReceiptPreview({
  app,
  books,
  voucher,
  onClose,
}: {
  app: TallyApp;
  books: Books;
  voucher: V;
  onClose: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const lines = receiptLines(books, voucher);
  const doPrint = () => window.print();
  const pdf = () => {
    void receiptPdf(lines)
      .then((bytes) => {
        downloadFile(
          bytes as BlobPart,
          `Receipt-${voucher.data.number.replace(/[^\w-]+/g, '_')}.pdf`,
          'application/pdf',
        );
        app.notify('Receipt PDF downloaded.', 'success');
      })
      .catch((e: unknown) =>
        app.notify(`Could not make the PDF: ${e instanceof Error ? e.message : String(e)}`, 'error'),
      );
  };
  useKeys(
    (k) => {
      const el = scrollRef.current;
      switch (k.combo) {
        case 'Esc':
        case 'Ctrl+Q':
          onClose();
          return true;
        case 'Ctrl+P':
        case 'Enter':
        case 'p':
        case 'P':
          doPrint();
          return true;
        case 'd':
        case 'D':
          pdf();
          return true;
        case 'Up':
          el?.scrollBy({ top: -60 });
          return true;
        case 'Down':
          el?.scrollBy({ top: 60 });
          return true;
      }
      return true; // the preview owns the keyboard
    },
    { modal: true, priority: PRIORITY.dialog },
  );
  return (
    <div
      className="t-print-layer"
      role="dialog"
      aria-modal="true"
      aria-label="Receipt Preview"
      data-testid="t-ct-receipt"
    >
      <div className="t-print-toolbar">
        <span className="t-print-title">Receipt Preview — Bill No. {voucher.data.number}</span>
        <span className="t-print-actions">
          <button type="button" className="t-x-bar-btn" onClick={doPrint} data-testid="t-ct-receipt-print">
            <span className="t-x-bar-key">P:</span> Print
          </button>
          <button type="button" className="t-x-bar-btn" onClick={pdf} data-testid="t-ct-receipt-pdf">
            <span className="t-x-bar-key">D:</span> PDF
          </button>
          <button
            type="button"
            className="t-close-x"
            onClick={onClose}
            aria-label="Close (Esc)"
            title="Close (Esc)"
            data-testid="t-close-x"
          >
            ✕
          </button>
        </span>
      </div>
      <div className="t-print-scroll" ref={scrollRef}>
        <div className="t-print-doc t-ct-receipt" data-testid="t-ct-receipt-doc">
          {lines.map((l, i) =>
            l.kind === 'rule' ? (
              <div key={i} className="t-ct-r-rule" />
            ) : l.kind === 'title' ? (
              <div key={i} className="t-ct-r-title">
                {l.text}
              </div>
            ) : l.kind === 'center' ? (
              <div key={i} className="t-ct-r-center">
                {l.text}
              </div>
            ) : l.kind === 'item' ? (
              <div key={i} className="t-ct-r-item">
                {l.text}
              </div>
            ) : (
              <div key={i} className={`t-ct-r-row ${l.kind === 'total' ? 't-ct-r-total' : ''}`}>
                <span>{l.text}</span>
                <span>{l.right ?? ''}</span>
              </div>
            ),
          )}
        </div>
      </div>
    </div>
  );
}
