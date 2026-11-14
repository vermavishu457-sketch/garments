/**
 * Document builders: plain data in → PDF bytes out. No database access here
 * (lib/pdf/generate.ts loads the records), so these are unit-testable.
 */
import { amountInWords } from '@/lib/pricing/gst';
import { stateCodeOf } from '@/lib/india/states';
import { round2 } from '@/lib/utils';
import { INK, MUTED, PdfLayout, pdfDate, pdfMoney, type TableRow } from './layout';

export type SellerInfo = {
  /** legal name printed on documents */
  name: string;
  addressLines: string[];
  phone: string;
  email: string;
  gstin: string;
  pan: string;
  state: string;
};

export type PartyInfo = {
  name: string;
  business?: string | null;
  addressLines: string[];
  phone?: string | null;
  email?: string | null;
  gstin?: string | null;
  state?: string | null;
};

export type BankInfo = {
  account_name: string;
  account_number: string;
  ifsc: string;
  bank_name: string;
  branch: string;
  upi_id: string;
};

export type RateSummary = { rate: number; taxable: number; cgst: number; sgst: number; igst: number };

const COMPUTER_GENERATED = 'This is a computer generated document and does not require a signature.';

function stateWithCode(state: string | null | undefined): string {
  if (!state) return '';
  const code = stateCodeOf(state);
  return code ? `${state} (${code})` : state;
}

function partyLines(party: PartyInfo): Array<{ text: string; bold?: boolean }> {
  return [
    { text: party.business || party.name, bold: true },
    { text: party.business && party.name !== party.business ? `Attn: ${party.name}` : '' },
    ...party.addressLines.map((text) => ({ text })),
    { text: party.state ? `State: ${stateWithCode(party.state)}` : '' },
    { text: party.gstin ? `GSTIN: ${party.gstin}` : '' },
    { text: [party.phone ? `Phone: ${party.phone}` : '', party.email ?? ''].filter(Boolean).join('  |  ') },
  ].filter((line) => line.text);
}

/** Seller on the left, document title + reference fields on the right, then a rule. */
function letterhead(l: PdfLayout, seller: SellerInfo, title: string, meta: Array<[string, string]>): void {
  const top = l.y;
  const half = l.width / 2 - 8;
  let y = l.drawText(seller.name, l.left, top, half, { size: 14, bold: true, lineHeight: 18 });
  y -= 2;
  for (const line of seller.addressLines.filter(Boolean))
    y = l.drawText(line, l.left, y, half, { color: MUTED });
  const contact = [seller.phone ? `Phone: ${seller.phone}` : '', seller.email].filter(Boolean).join('  |  ');
  if (contact) y = l.drawText(contact, l.left, y, half, { color: MUTED });
  const tax = [seller.gstin ? `GSTIN: ${seller.gstin}` : '', seller.pan ? `PAN: ${seller.pan}` : '']
    .filter(Boolean)
    .join('  |  ');
  if (tax) y = l.drawText(tax, l.left, y - 2, half, { bold: true });

  const rx = l.left + l.width / 2 + 8;
  let ry = l.drawText(title.toUpperCase(), rx, top, half, {
    size: 15,
    bold: true,
    align: 'right',
    lineHeight: 20,
  });
  ry -= 2;
  for (const [label, value] of meta) {
    if (!value) continue;
    l.drawText(label, rx, ry, half - 118, { color: MUTED, align: 'right' });
    ry = l.drawText(value, rx + half - 112, ry, 112, { bold: true, align: 'right' });
  }

  l.y = Math.min(y, ry) - 10;
  l.rule(INK, 1);
  l.y -= 12;
}

function bankBlock(l: PdfLayout, bank: BankInfo, payeeFallback: string, width = l.width): void {
  const rows: Array<[string, string]> = [
    ['Account name', bank.account_name || payeeFallback],
    ['Bank', [bank.bank_name, bank.branch].filter(Boolean).join(', ')],
    ['Account no.', bank.account_number],
    ['IFSC', bank.ifsc],
    ['UPI ID', bank.upi_id],
  ];
  const filled = rows.filter(([, value]) => value);
  if (!bank.account_number && !bank.upi_id) return;
  l.ensure(18 + filled.length * 12.5);
  l.label('Bank details (NEFT / RTGS / IMPS / UPI)', l.left, width);
  for (const [label, value] of filled) {
    l.drawText(label, l.left, l.y, 70, { color: MUTED });
    l.y = l.drawText(value, l.left + 74, l.y, width - 74, { bold: true });
  }
  l.gap(8);
}

/**
 * Totals box on the right with free-form content (amount in words, bank details)
 * to its left – keeps a typical invoice on one page.
 */
function totalsWithAside(
  l: PdfLayout,
  rows: Array<{ label: string; value: string; bold?: boolean }>,
  aside: (width: number) => void,
): void {
  const boxWidth = 240;
  l.ensure(170); // both columns must start on the same page
  const top = l.y;
  l.totals(rows, { width: boxWidth });
  const afterTotals = l.y;
  l.y = top;
  aside(l.width - boxWidth - 24);
  l.y = Math.min(l.y, afterTotals) - 12;
}

function signature(l: PdfLayout, seller: SellerInfo): void {
  l.ensure(48);
  l.gap(8);
  l.drawText(`For ${seller.name}`, l.right - 220, l.y, 220, { bold: true, align: 'right' });
  l.gap(28);
  l.drawText('Authorised signatory', l.right - 220, l.y, 220, { color: MUTED, align: 'right' });
  l.gap(12);
}

function rateSummaryTable(l: PdfLayout, byRate: RateSummary[], interState: boolean): void {
  if (byRate.length === 0) return;
  const rows: TableRow[] = byRate.map((r) => ({
    cells: [
      `${r.rate}%`,
      pdfMoney(r.taxable, false),
      interState ? '-' : pdfMoney(r.cgst, false),
      interState ? '-' : pdfMoney(r.sgst, false),
      interState ? pdfMoney(r.igst, false) : '-',
      pdfMoney(r.cgst + r.sgst + r.igst, false),
    ],
  }));
  const sum = (key: keyof Omit<RateSummary, 'rate'>) => byRate.reduce((s, r) => s + r[key], 0);
  rows.push({
    bold: true,
    cells: [
      'Total',
      pdfMoney(sum('taxable'), false),
      interState ? '-' : pdfMoney(sum('cgst'), false),
      interState ? '-' : pdfMoney(sum('sgst'), false),
      interState ? pdfMoney(sum('igst'), false) : '-',
      pdfMoney(sum('cgst') + sum('sgst') + sum('igst'), false),
    ],
  });
  l.label('Tax summary');
  l.table(
    [
      { header: 'GST rate', width: 85.28 },
      { header: 'Taxable value', width: 100, align: 'right' },
      { header: 'CGST', width: 80, align: 'right' },
      { header: 'SGST', width: 80, align: 'right' },
      { header: 'IGST', width: 80, align: 'right' },
      { header: 'Total tax', width: 90, align: 'right' },
    ],
    rows,
    { size: 8 },
  );
}

/* ============================================================================
   Quotation
   ========================================================================== */

export type QuotePdfData = {
  seller: SellerInfo;
  buyer: PartyInfo;
  bank: BankInfo;
  number: string;
  date: string | Date;
  validUntil: string | null;
  lines: Array<{
    description: string;
    hsn: string | null;
    qty: number;
    rate: number;
    customization: number;
    amount: number;
  }>;
  charges: Array<{ label: string; amount: number }>;
  /** taxable value of goods + extra charges */
  subtotal: number;
  /** taxable freight */
  shipping: number;
  cgst: number;
  sgst: number;
  igst: number;
  gst: number;
  interState: boolean;
  byRate: RateSummary[];
  total: number;
  advancePercent: number;
  advanceAmount: number;
  leadTimeDays: number | null;
  paymentTerms: string;
  terms: string;
};

export async function buildQuotePdf(data: QuotePdfData): Promise<Uint8Array> {
  const l = await PdfLayout.create({
    title: `Quotation ${data.number}`,
    author: data.seller.name,
    runningHeader: `${data.seller.name} - Quotation ${data.number}`,
    footerNote: COMPUTER_GENERATED,
  });

  letterhead(l, data.seller, 'Quotation', [
    ['Quotation no.', data.number],
    ['Date', pdfDate(data.date)],
    ['Valid until', pdfDate(data.validUntil)],
  ]);

  l.columns([
    { title: 'Quotation for', lines: partyLines(data.buyer) },
    {
      title: 'Summary',
      lines: [
        { text: `Total pieces: ${data.lines.reduce((s, line) => s + line.qty, 0)}` },
        { text: data.leadTimeDays ? `Lead time: ${data.leadTimeDays} days from order confirmation` : '' },
        { text: `Advance: ${data.advancePercent}% with the order` },
        { text: data.buyer.state ? `Place of supply: ${stateWithCode(data.buyer.state)}` : '' },
        {
          text: data.interState ? 'Tax: IGST (inter-state supply)' : 'Tax: CGST + SGST (intra-state supply)',
        },
      ],
    },
  ]);
  l.gap(14);

  const rows: TableRow[] = data.lines.map((line, i) => ({
    cells: [
      String(i + 1),
      line.description,
      line.hsn ?? '',
      String(line.qty),
      pdfMoney(line.rate, false),
      line.customization > 0 ? pdfMoney(line.customization, false) : '-',
      pdfMoney(line.amount, false),
    ],
  }));
  for (const charge of data.charges) {
    rows.push({
      cells: ['', charge.label, '', '1', pdfMoney(charge.amount, false), '-', pdfMoney(charge.amount, false)],
    });
  }
  l.table(
    [
      { header: '#', width: 22 },
      { header: 'Description', width: 193.28 },
      { header: 'HSN', width: 50 },
      { header: 'Qty', width: 45, align: 'right' },
      { header: 'Rate / pc', width: 65, align: 'right' },
      { header: 'Custom. / pc', width: 65, align: 'right' },
      { header: 'Amount (Rs.)', width: 75, align: 'right' },
    ],
    rows,
  );
  l.gap(8);

  const balance = round2(data.total - data.advanceAmount);
  const payment = [
    `Advance with order: ${data.advancePercent}% = ${pdfMoney(data.advanceAmount)}`,
    balance > 0 ? `Balance: ${pdfMoney(balance)}${data.paymentTerms ? '' : ' before dispatch'}` : '',
    data.paymentTerms ? `Payment terms: ${data.paymentTerms}` : '',
    data.leadTimeDays
      ? `Lead time: ${data.leadTimeDays} days from order confirmation and advance payment`
      : '',
  ].filter(Boolean);
  totalsWithAside(
    l,
    [
      { label: 'Taxable value', value: pdfMoney(data.subtotal) },
      ...(data.shipping > 0 ? [{ label: 'Shipping / freight', value: pdfMoney(data.shipping) }] : []),
      ...(data.interState
        ? [{ label: 'IGST', value: pdfMoney(data.igst) }]
        : [
            { label: 'CGST', value: pdfMoney(data.cgst) },
            { label: 'SGST', value: pdfMoney(data.sgst) },
          ]),
      { label: 'Grand total', value: pdfMoney(data.total), bold: true },
    ],
    (width) => {
      l.label('Amount in words', l.left, width);
      l.paragraph(amountInWords(data.total), { bold: true, width });
      l.gap(8);
      l.label('Payment and delivery', l.left, width);
      for (const line of payment) l.paragraph(`- ${line}`, { width });
    },
  );

  rateSummaryTable(l, data.byRate, data.interState);
  l.gap(12);

  bankBlock(l, data.bank, data.seller.name);

  if (data.terms.trim()) {
    l.ensure(40);
    l.label('Terms and conditions');
    l.paragraph(data.terms, { size: 8.5, color: MUTED });
    l.gap(8);
  }
  if (data.validUntil) {
    l.paragraph(
      `This quotation is valid until ${pdfDate(data.validUntil)}. Prices are per piece, exclusive of GST unless stated.`,
      { size: 8.5, bold: true },
    );
  }
  signature(l, data.seller);
  return l.finish();
}

/* ============================================================================
   Proforma invoice / Tax invoice
   ========================================================================== */

export type InvoiceOrderAmounts = {
  subtotal: number;
  discount: number;
  shipping_charge: number;
  cod_fee: number;
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  gst_amount: number;
  total: number;
};

export type InvoiceItemInput = {
  name: string;
  variant_label: string | null;
  hsn_code: string | null;
  qty: number;
  /** taxable unit price */
  unit_price: number;
  gst_percent: number;
  /** taxable line value after discount */
  line_total: number;
};

export type InvoiceRow = {
  description: string;
  hsn: string;
  qty: number | null;
  rate: number | null;
  discount: number;
  taxable: number;
  gstPercent: number;
  cgst: number;
  sgst: number;
  igst: number;
  gst: number;
  total: number;
};

function largestRow(rows: InvoiceRow[]): InvoiceRow | undefined {
  return rows.reduce<InvoiceRow | undefined>(
    (best, row) => (!best || row.taxable > best.taxable ? row : best),
    undefined,
  );
}

/**
 * Turn stored order amounts into invoice rows that ADD UP to the stored totals.
 *
 * The order totals (computed once by lib/pricing/gst.ts at checkout) are
 * authoritative. Per-line tax is re-derived as line_total × gst %, shipping /
 * COD fee are taxed at the highest goods rate, and any paise of rounding
 * difference is put on the largest line so the columns sum to the order.
 */
export function deriveInvoiceRows(
  order: InvoiceOrderAmounts,
  items: InvoiceItemInput[],
  interStateHint = false,
): { rows: InvoiceRow[]; byRate: RateSummary[]; interState: boolean; roundOff: number } {
  const n = (value: number) => round2(Number(value) || 0);
  const maxRate = items.reduce((max, item) => Math.max(max, Number(item.gst_percent) || 0), 0);
  const blank = { cgst: 0, sgst: 0, igst: 0, gst: 0, total: 0 };

  const rows: InvoiceRow[] = items.map((item) => {
    const gross = n(item.qty * item.unit_price);
    const taxable = n(item.line_total);
    return {
      description: item.variant_label ? `${item.name}\n${item.variant_label}` : item.name,
      hsn: item.hsn_code ?? '',
      qty: item.qty,
      rate: n(item.unit_price),
      discount: Math.max(0, n(gross - taxable)),
      taxable,
      gstPercent: Number(item.gst_percent) || 0,
      ...blank,
    };
  });
  const fee = (description: string, amount: number) => {
    if (n(amount) <= 0) return;
    rows.push({
      description,
      hsn: '',
      qty: null,
      rate: null,
      discount: 0,
      taxable: n(amount),
      gstPercent: maxRate,
      ...blank,
    });
  };
  fee('Shipping and handling', order.shipping_charge);
  fee('Cash on delivery fee', order.cod_fee);

  // Charges that were not itemised on the order (should not happen) still have to appear.
  const expectedTaxable = n(order.subtotal - order.discount + order.shipping_charge + order.cod_fee);
  const missing = n(expectedTaxable - rows.reduce((s, r) => s + r.taxable, 0));
  if (Math.abs(missing) >= 0.01) {
    rows.push({
      description: 'Other charges / adjustment',
      hsn: '',
      qty: null,
      rate: null,
      discount: 0,
      taxable: missing,
      gstPercent: maxRate,
      ...blank,
    });
  }

  for (const row of rows) row.gst = n((row.taxable * row.gstPercent) / 100);
  const anchor = largestRow(rows);
  if (anchor) anchor.gst = n(anchor.gst + (n(order.gst_amount) - n(rows.reduce((s, r) => s + r.gst, 0))));

  const interState =
    n(order.igst_amount) > 0
      ? true
      : n(order.cgst_amount) > 0 || n(order.sgst_amount) > 0
        ? false
        : interStateHint;
  for (const row of rows) {
    if (interState) row.igst = row.gst;
    else {
      row.cgst = n(row.gst / 2);
      row.sgst = n(row.gst - row.cgst);
    }
    row.total = n(row.taxable + row.gst);
  }
  if (!interState && anchor) {
    // keep each row's total tax, move the odd paisa between CGST and SGST to match the order
    const shift = n(n(order.cgst_amount) - n(rows.reduce((s, r) => s + r.cgst, 0)));
    anchor.cgst = n(anchor.cgst + shift);
    anchor.sgst = n(anchor.sgst - shift);
  }

  const grouped = new Map<number, RateSummary>();
  for (const row of rows) {
    const entry = grouped.get(row.gstPercent) ?? {
      rate: row.gstPercent,
      taxable: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
    };
    entry.taxable = n(entry.taxable + row.taxable);
    entry.cgst = n(entry.cgst + row.cgst);
    entry.sgst = n(entry.sgst + row.sgst);
    entry.igst = n(entry.igst + row.igst);
    grouped.set(row.gstPercent, entry);
  }

  return {
    rows,
    byRate: [...grouped.values()].sort((a, b) => a.rate - b.rate),
    interState,
    roundOff: n(n(order.total) - n(rows.reduce((s, r) => s + r.total, 0))),
  };
}

export type InvoicePdfData = {
  kind: 'proforma' | 'tax';
  seller: SellerInfo;
  billTo: PartyInfo;
  shipTo: PartyInfo;
  bank: BankInfo;
  number: string;
  date: string | Date;
  orderNumber: string;
  orderDate: string | Date;
  placeOfSupply: string | null;
  buyerGstin: string | null;
  amounts: InvoiceOrderAmounts;
  items: InvoiceItemInput[];
  amountPaid: number;
  balanceDue: number;
  advancePercent: number;
  advanceDue: number;
  paymentTerms: string | null;
  creditDueDate: string | null;
  /** extra footer terms (settings.commerce.bulk_terms for B2B) */
  terms: string;
};

export async function buildInvoicePdf(data: InvoicePdfData): Promise<Uint8Array> {
  const proforma = data.kind === 'proforma';
  const title = proforma ? 'Proforma Invoice' : 'Tax Invoice';
  const l = await PdfLayout.create({
    title: `${title} ${data.number}`,
    author: data.seller.name,
    runningHeader: `${data.seller.name} - ${title} ${data.number}`,
    footerNote: COMPUTER_GENERATED,
  });
  const interStateHint = Boolean(
    data.seller.state &&
    data.placeOfSupply &&
    data.seller.state.trim().toLowerCase() !== data.placeOfSupply.trim().toLowerCase(),
  );
  const { rows, byRate, interState, roundOff } = deriveInvoiceRows(data.amounts, data.items, interStateHint);

  letterhead(l, data.seller, title, [
    [proforma ? 'Proforma no.' : 'Invoice no.', data.number],
    ['Date', pdfDate(data.date)],
    ['Order no.', data.orderNumber],
    ['Order date', pdfDate(data.orderDate)],
    ['Place of supply', stateWithCode(data.placeOfSupply)],
  ]);

  const billTo = { ...data.billTo, gstin: data.billTo.gstin || data.buyerGstin };
  l.columns([
    { title: 'Bill to', lines: partyLines(billTo) },
    { title: 'Ship to', lines: partyLines(data.shipTo) },
  ]);
  l.gap(12);

  const money = (value: number | null) => (value === null ? '' : pdfMoney(value, false));
  l.table(
    [
      { header: '#', width: 18 },
      { header: 'Description', width: 116.28 },
      { header: 'HSN', width: 42 },
      { header: 'Qty', width: 30, align: 'right' },
      { header: 'Rate', width: 54, align: 'right' },
      { header: 'Discount', width: 44, align: 'right' },
      { header: 'Taxable', width: 60, align: 'right' },
      { header: 'GST %', width: 36, align: 'right' },
      { header: 'GST', width: 54, align: 'right' },
      { header: 'Total (Rs.)', width: 61, align: 'right' },
    ],
    [
      ...rows.map((row, i) => ({
        cells: [
          String(i + 1),
          row.description,
          row.hsn,
          row.qty === null ? '' : String(row.qty),
          money(row.rate),
          row.discount > 0 ? money(row.discount) : '-',
          money(row.taxable),
          `${row.gstPercent}%`,
          money(row.gst),
          money(row.total),
        ],
      })),
      {
        bold: true,
        cells: [
          '',
          'Total',
          '',
          String(rows.reduce((s, r) => s + (r.qty ?? 0), 0)),
          '',
          '',
          money(rows.reduce((s, r) => s + r.taxable, 0)),
          '',
          money(rows.reduce((s, r) => s + r.gst, 0)),
          money(rows.reduce((s, r) => s + r.total, 0)),
        ],
      },
    ],
    { size: 8 },
  );
  l.gap(8);

  const a = data.amounts;
  const notes = [
    data.paymentTerms ? `Payment terms: ${data.paymentTerms}` : '',
    data.creditDueDate ? `Payment due by: ${pdfDate(data.creditDueDate)}` : '',
  ].filter(Boolean);
  totalsWithAside(
    l,
    [
      { label: 'Taxable value', value: pdfMoney(rows.reduce((s, r) => s + r.taxable, 0)) },
      ...(interState
        ? [{ label: 'IGST', value: pdfMoney(a.igst_amount) }]
        : [
            { label: 'CGST', value: pdfMoney(a.cgst_amount) },
            { label: 'SGST', value: pdfMoney(a.sgst_amount) },
          ]),
      ...(Math.abs(roundOff) >= 0.01 ? [{ label: 'Round off', value: pdfMoney(roundOff) }] : []),
      { label: proforma ? 'Total payable' : 'Invoice total', value: pdfMoney(a.total), bold: true },
      ...(data.amountPaid > 0 ? [{ label: 'Amount received', value: pdfMoney(data.amountPaid) }] : []),
      ...(proforma && data.advanceDue > 0 && data.amountPaid < data.advanceDue
        ? [{ label: `Advance payable now (${data.advancePercent}%)`, value: pdfMoney(data.advanceDue) }]
        : []),
      { label: 'Balance due', value: pdfMoney(data.balanceDue) },
    ],
    (width) => {
      l.label('Amount in words', l.left, width);
      l.paragraph(amountInWords(a.total), { bold: true, width });
      l.gap(8);
      if (notes.length > 0) {
        l.label('Payment', l.left, width);
        for (const note of notes) l.paragraph(note, { width });
        l.gap(8);
      }
      if (proforma || data.balanceDue > 0) bankBlock(l, data.bank, data.seller.name, width);
    },
  );

  rateSummaryTable(l, byRate, interState);
  l.gap(12);

  l.ensure(60);
  l.label('Declaration');
  l.paragraph(
    proforma
      ? 'This is a proforma invoice issued for payment purposes. It is not a tax invoice and cannot be used to claim input tax credit. A GST tax invoice is issued when the goods are dispatched.'
      : 'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.',
    { size: 8.5, color: MUTED },
  );
  if (data.terms.trim()) {
    l.gap(4);
    l.paragraph(data.terms, { size: 8.5, color: MUTED });
  }
  signature(l, data.seller);
  return l.finish();
}

/* ============================================================================
   Packing slip (no prices)
   ========================================================================== */

export type PackingSlipData = {
  seller: SellerInfo;
  shipTo: PartyInfo;
  orderNumber: string;
  orderDate: string | Date;
  invoiceNumber: string | null;
  channel: string;
  notes: string | null;
  items: Array<{ sku: string | null; name: string; variant: string | null; qty: number }>;
};

export async function buildPackingSlipPdf(data: PackingSlipData): Promise<Uint8Array> {
  const l = await PdfLayout.create({
    title: `Packing slip ${data.orderNumber}`,
    author: data.seller.name,
    runningHeader: `${data.seller.name} - Packing slip ${data.orderNumber}`,
    footerNote: 'Packing slip - not an invoice. Prices are not shown.',
  });
  letterhead(l, data.seller, 'Packing Slip', [
    ['Order no.', data.orderNumber],
    ['Order date', pdfDate(data.orderDate)],
    ['Invoice no.', data.invoiceNumber ?? ''],
    ['Channel', data.channel],
  ]);
  l.columns([
    { title: 'Ship to', lines: partyLines(data.shipTo) },
    { title: 'Notes', lines: [{ text: data.notes || '-' }] },
  ]);
  l.gap(14);

  const pieces = data.items.reduce((s, item) => s + item.qty, 0);
  l.table(
    [
      { header: '#', width: 24 },
      { header: 'SKU', width: 100 },
      { header: 'Item', width: 191.28 },
      { header: 'Variant / details', width: 110 },
      { header: 'Qty', width: 45, align: 'right' },
      { header: 'Packed', width: 45, align: 'center', checkbox: true },
    ],
    data.items.map((item, i) => ({
      cells: [String(i + 1), item.sku ?? '', item.name, item.variant ?? '', String(item.qty), ''],
    })),
    { size: 9 },
  );
  l.gap(8);
  l.totals([{ label: 'Total pieces', value: String(pieces), bold: true }], { width: 180 });
  l.gap(26);

  l.ensure(40);
  const third = l.width / 3;
  ['Packed by', 'Checked by', 'No. of cartons'].forEach((label, i) => {
    const x = l.left + i * third;
    l.page.drawLine({ start: { x, y: l.y }, end: { x: x + third - 20, y: l.y }, thickness: 0.6, color: INK });
    l.drawText(label, x, l.y - 4, third - 20, { size: 8, color: MUTED });
  });
  l.gap(24);
  return l.finish();
}

/* ============================================================================
   Credit note (refund)
   ========================================================================== */

export type CreditNoteData = {
  seller: SellerInfo;
  buyer: PartyInfo;
  number: string;
  date: string | Date;
  orderNumber: string;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  placeOfSupply: string | null;
  reason: string | null;
  /** refund amount including GST */
  amount: number;
  /** the order the refund belongs to – used to split the refund into taxable value and tax pro rata */
  orderTotal: number;
  orderCgst: number;
  orderSgst: number;
  orderIgst: number;
};

/** Split a GST-inclusive refund into taxable value + taxes in the same proportion as the original order. */
export function splitCreditAmount(
  data: Pick<CreditNoteData, 'amount' | 'orderTotal' | 'orderCgst' | 'orderSgst' | 'orderIgst'>,
) {
  const ratio = data.orderTotal > 0 ? Math.min(data.amount / data.orderTotal, 1) : 0;
  const igst = round2(data.orderIgst * ratio);
  const cgst = round2(data.orderCgst * ratio);
  const sgst = round2(data.orderSgst * ratio);
  return { taxable: round2(data.amount - igst - cgst - sgst), cgst, sgst, igst };
}

export async function buildCreditNotePdf(data: CreditNoteData): Promise<Uint8Array> {
  const l = await PdfLayout.create({
    title: `Credit note ${data.number}`,
    author: data.seller.name,
    runningHeader: `${data.seller.name} - Credit note ${data.number}`,
    footerNote: COMPUTER_GENERATED,
  });
  letterhead(l, data.seller, 'Credit Note', [
    ['Credit note no.', data.number],
    ['Date', pdfDate(data.date)],
    ['Against invoice', data.invoiceNumber ?? ''],
    ['Invoice date', pdfDate(data.invoiceDate)],
    ['Order no.', data.orderNumber],
    ['Place of supply', stateWithCode(data.placeOfSupply)],
  ]);
  l.columns([
    { title: 'Issued to', lines: partyLines(data.buyer) },
    { title: 'Reason', lines: [{ text: data.reason || 'Refund against the order above.' }] },
  ]);
  l.gap(14);

  const split = splitCreditAmount(data);
  const interState = split.igst > 0;
  l.table(
    [
      { header: 'Particulars', width: 275.28 },
      { header: 'Taxable value', width: 80, align: 'right' },
      { header: interState ? 'IGST' : 'CGST + SGST', width: 80, align: 'right' },
      { header: 'Amount (Rs.)', width: 80, align: 'right' },
    ],
    [
      {
        cells: [
          `Refund against order ${data.orderNumber}${data.invoiceNumber ? ` (invoice ${data.invoiceNumber})` : ''}`,
          pdfMoney(split.taxable, false),
          pdfMoney(split.cgst + split.sgst + split.igst, false),
          pdfMoney(data.amount, false),
        ],
      },
    ],
  );
  l.gap(8);
  l.totals([
    { label: 'Taxable value', value: pdfMoney(split.taxable) },
    ...(interState
      ? [{ label: 'IGST', value: pdfMoney(split.igst) }]
      : [
          { label: 'CGST', value: pdfMoney(split.cgst) },
          { label: 'SGST', value: pdfMoney(split.sgst) },
        ]),
    { label: 'Credit note total', value: pdfMoney(data.amount), bold: true },
  ]);
  l.gap(6);
  l.paragraph(`Amount in words: ${amountInWords(data.amount)}`, { bold: true });
  l.gap(12);
  l.label('Note');
  l.paragraph(
    'The amount above has been refunded / credited to the buyer. Tax is shown in proportion to the original invoice.',
    { size: 8.5, color: MUTED },
  );
  signature(l, data.seller);
  return l.finish();
}
