import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  buildCreditNotePdf,
  buildInvoicePdf,
  buildPackingSlipPdf,
  buildQuotePdf,
  deriveInvoiceRows,
  splitCreditAmount,
  type BankInfo,
  type SellerInfo,
} from '@/lib/pdf/documents';
import { PdfLayout, mergePdfDocuments, pdfMoney, pdfSafe } from '@/lib/pdf/layout';
import { computeTotals } from '@/lib/pricing/gst';

const header = (bytes: Uint8Array) => new TextDecoder().decode(bytes.slice(0, 5));
const pageCount = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPageCount();
const sum = (values: number[]) => Math.round(values.reduce((s, v) => s + v, 0) * 100) / 100;

const seller: SellerInfo = {
  name: 'Example Garments Pvt. Ltd.',
  addressLines: ['Plot 1, Industrial Area', 'Ludhiana, Punjab, 141001'],
  phone: '+91 00000 00000',
  email: 'sales@example.com',
  gstin: '',
  pan: '',
  state: 'Punjab',
};
const bank: BankInfo = {
  account_name: 'Example Garments',
  account_number: '000000000000',
  ifsc: 'TEST0000000',
  bank_name: 'Test Bank',
  branch: 'Main',
  upi_id: 'example@upi',
};
const buyer = {
  name: 'रमेश कुमार',
  business: 'Test Traders',
  addressLines: ['12 Market Road', 'Jaipur - 302001'],
  phone: '9876543210',
  state: 'Rajasthan',
};

describe('pdf layout helper', () => {
  it('writes Rs. instead of the rupee sign and drops characters the standard fonts cannot encode', () => {
    expect(pdfSafe('₹1,200 – “quoted”')).toBe('Rs. 1,200 – “quoted”');
    expect(pdfSafe('टी-शर्ट 180 GSM')).toBe('?-? 180 GSM');
    expect(pdfMoney(123456.5)).toBe('Rs. 1,23,456.50');
  });

  it('wraps text to the given width', async () => {
    const layout = await PdfLayout.create({ title: 'Wrap' });
    const lines = layout.wrap('one two three four five six seven eight nine ten', 60, { size: 9 });
    expect(lines.length).toBeGreaterThan(2);
    for (const line of lines) expect(layout.textWidth(line, { size: 9 })).toBeLessThanOrEqual(60);
    expect(layout.wrap('Supercalifragilisticexpialidocious', 40).length).toBeGreaterThan(1);
  });

  it('produces a valid PDF and breaks long tables across pages', async () => {
    const layout = await PdfLayout.create({
      title: 'Test',
      runningHeader: 'Test document',
      footerNote: 'Footer',
    });
    layout.table(
      [
        { header: 'Item', width: layout.width - 80 },
        { header: 'Qty', width: 80, align: 'right' },
      ],
      Array.from({ length: 120 }, (_, i) => ({ cells: [`Row ${i + 1} with a description`, String(i)] })),
    );
    const bytes = await layout.finish();
    expect(header(bytes)).toBe('%PDF-');
    expect(await pageCount(bytes)).toBeGreaterThan(2);
  });

  it('merges documents and skips unreadable input', async () => {
    const one = await (await PdfLayout.create({ title: 'A' })).finish();
    const two = await (await PdfLayout.create({ title: 'B' })).finish();
    const merged = await mergePdfDocuments([one, new Uint8Array([1, 2, 3]), two]);
    expect(header(merged)).toBe('%PDF-');
    expect(await pageCount(merged)).toBe(2);
  });
});

describe('invoice rows', () => {
  it('add up to the stored order totals (intra-state, GST-inclusive retail prices, discount, shipping)', () => {
    const totals = computeTotals({
      pricesIncludeGst: true,
      lines: [
        { key: 'a', qty: 3, unitPrice: 499, gstPercent: 5 },
        { key: 'b', qty: 1, unitPrice: 1299, gstPercent: 12 },
      ],
      discount: 150,
      shipping: 80,
      sellerState: 'Punjab',
      buyerState: 'Punjab',
    });
    const order = {
      subtotal: totals.subtotal,
      discount: totals.discount,
      shipping_charge: totals.shippingCharge,
      cod_fee: totals.codFee,
      cgst_amount: totals.cgst,
      sgst_amount: totals.sgst,
      igst_amount: totals.igst,
      gst_amount: totals.gstAmount,
      total: totals.total,
    };
    const items = totals.lines.map((line) => ({
      name: line.key,
      variant_label: null,
      hsn_code: '6109',
      qty: line.qty,
      unit_price: line.unitTaxable,
      gst_percent: line.gstPercent,
      line_total: line.taxable,
    }));
    const { rows, byRate, interState, roundOff } = deriveInvoiceRows(order, items);
    expect(interState).toBe(false);
    expect(sum(rows.map((r) => r.gst))).toBe(order.gst_amount);
    expect(sum(rows.map((r) => r.cgst))).toBe(order.cgst_amount);
    expect(sum(rows.map((r) => r.sgst))).toBe(order.sgst_amount);
    expect(sum(rows.map((r) => r.total))).toBe(order.total);
    expect(sum(byRate.map((r) => r.cgst + r.sgst + r.igst))).toBe(order.gst_amount);
    expect(roundOff).toBe(0);
  });

  it('uses IGST for inter-state B2B orders', () => {
    const totals = computeTotals({
      pricesIncludeGst: false,
      lines: [{ key: 'a', qty: 500, unitPrice: 187.35, gstPercent: 5 }],
      charges: [{ label: 'Screen setup', amount: 1500, gstPercent: 18 }],
      shipping: 2400,
      sellerState: 'Punjab',
      buyerState: 'Rajasthan',
    });
    const { rows, interState } = deriveInvoiceRows(
      {
        subtotal: totals.subtotal,
        discount: 0,
        shipping_charge: totals.shippingCharge,
        cod_fee: 0,
        cgst_amount: 0,
        sgst_amount: 0,
        igst_amount: totals.igst,
        gst_amount: totals.gstAmount,
        total: totals.total,
      },
      [
        {
          name: 'T-shirt',
          variant_label: null,
          hsn_code: '6109',
          qty: 500,
          unit_price: 187.35,
          gst_percent: 5,
          line_total: 93675,
        },
        {
          name: 'Screen setup',
          variant_label: null,
          hsn_code: null,
          qty: 1,
          unit_price: 1500,
          gst_percent: 18,
          line_total: 1500,
        },
      ],
    );
    expect(interState).toBe(true);
    expect(rows).toHaveLength(3);
    expect(sum(rows.map((r) => r.igst))).toBe(totals.igst);
    expect(sum(rows.map((r) => r.total))).toBe(totals.total);
  });

  it('splits a refund into taxable value and tax pro rata', () => {
    const split = splitCreditAmount({
      amount: 525,
      orderTotal: 1050,
      orderCgst: 25,
      orderSgst: 25,
      orderIgst: 0,
    });
    expect(split).toEqual({ taxable: 500, cgst: 12.5, sgst: 12.5, igst: 0 });
  });
});

describe('documents', () => {
  it('builds quote, invoice, packing slip and credit note PDFs', async () => {
    const quote = await buildQuotePdf({
      seller,
      buyer,
      bank,
      number: 'QT-2026-00001',
      date: '2026-01-10T10:00:00Z',
      validUntil: '2026-01-17',
      lines: [
        {
          description: 'Round neck t-shirt 180 GSM',
          hsn: '6109',
          qty: 500,
          rate: 100,
          customization: 12,
          amount: 56000,
        },
      ],
      charges: [{ label: 'Logo printing (screen) – one-time setup', amount: 1500 }],
      subtotal: 57500,
      shipping: 2000,
      cgst: 0,
      sgst: 0,
      igst: 3170,
      gst: 3170,
      interState: true,
      byRate: [
        { rate: 5, taxable: 58000, cgst: 0, sgst: 0, igst: 2900 },
        { rate: 18, taxable: 1500, cgst: 0, sgst: 0, igst: 270 },
      ],
      total: 62670,
      advancePercent: 40,
      advanceAmount: 25068,
      leadTimeDays: 15,
      paymentTerms: 'Balance before dispatch',
      terms: 'Made to order. ₹ prices exclude GST.',
    });
    expect(header(quote)).toBe('%PDF-');

    const amounts = {
      subtotal: 57500,
      discount: 0,
      shipping_charge: 2000,
      cod_fee: 0,
      cgst_amount: 0,
      sgst_amount: 0,
      igst_amount: 3170,
      gst_amount: 3170,
      total: 62670,
    };
    for (const kind of ['proforma', 'tax'] as const) {
      const invoice = await buildInvoicePdf({
        kind,
        seller,
        billTo: buyer,
        shipTo: buyer,
        bank,
        number: kind === 'tax' ? 'INV-2026-00001' : 'PI-2026-00001',
        date: '2026-01-12',
        orderNumber: 'ORD-2026-00001',
        orderDate: '2026-01-11T09:00:00Z',
        placeOfSupply: 'Rajasthan',
        buyerGstin: null,
        amounts,
        items: [
          {
            name: 'Round neck t-shirt 180 GSM',
            variant_label: null,
            hsn_code: '6109',
            qty: 500,
            unit_price: 112,
            gst_percent: 5,
            line_total: 56000,
          },
          {
            name: 'Logo printing setup',
            variant_label: null,
            hsn_code: null,
            qty: 1,
            unit_price: 1500,
            gst_percent: 18,
            line_total: 1500,
          },
        ],
        amountPaid: 25068,
        balanceDue: 37602,
        advancePercent: 40,
        advanceDue: 25068,
        paymentTerms: 'Balance before dispatch',
        creditDueDate: null,
        terms: '',
      });
      expect(header(invoice)).toBe('%PDF-');
      expect(await pageCount(invoice)).toBe(1);
    }

    const slip = await buildPackingSlipPdf({
      seller,
      shipTo: buyer,
      orderNumber: 'ORD-2026-00001',
      orderDate: '2026-01-11',
      invoiceNumber: null,
      channel: 'Bulk (B2B)',
      notes: null,
      items: Array.from({ length: 60 }, (_, i) => ({
        sku: `SKU-${i}`,
        name: 'T-shirt',
        variant: 'Black / L',
        qty: 10,
      })),
    });
    expect(await pageCount(slip)).toBeGreaterThan(1);

    const credit = await buildCreditNotePdf({
      seller,
      buyer,
      number: 'CN-2026-00001',
      date: '2026-02-01',
      orderNumber: 'ORD-2026-00001',
      invoiceNumber: 'INV-2026-00001',
      invoiceDate: '2026-01-20',
      placeOfSupply: 'Rajasthan',
      reason: 'Short shipment',
      amount: 1050,
      orderTotal: 62670,
      orderCgst: 0,
      orderSgst: 0,
      orderIgst: 3170,
    });
    expect(header(credit)).toBe('%PDF-');
  });
});
