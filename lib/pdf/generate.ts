import 'server-only';

import type { InvoiceKind } from '@/lib/documents/urls';

/** CONTRACT (implemented by the B2B/documents module). Each returns PDF bytes, or null when the record does not exist. */
export async function generateInvoicePdf(_orderId: string, _kind: InvoiceKind): Promise<Uint8Array | null> {
  return null;
}

export async function generateQuotePdf(_quoteId: string): Promise<Uint8Array | null> {
  return null;
}

export async function generatePackingSlipPdf(_orderId: string): Promise<Uint8Array | null> {
  return null;
}

export async function generateCreditNotePdf(_refundId: string): Promise<Uint8Array | null> {
  return null;
}

/** Concatenate several PDFs into one (batch printing of invoices / packing slips). */
export async function mergePdfs(_documents: Uint8Array[]): Promise<Uint8Array> {
  return new Uint8Array();
}
