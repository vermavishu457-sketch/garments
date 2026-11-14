/**
 * URLs of generated PDF documents (served by app/api/documents/*).
 * Access is checked on the server: the owner of the order/quote, staff, or a
 * signed token `?t=` (used in e-mails to guests).
 */
export type InvoiceKind = 'proforma' | 'tax';

export function invoiceUrl(orderId: string, kind: InvoiceKind, token?: string): string {
  return `/api/documents/invoice/${orderId}?type=${kind}${token ? `&t=${encodeURIComponent(token)}` : ''}`;
}

export function quotePdfUrl(quoteId: string, token?: string): string {
  return `/api/documents/quote/${quoteId}${token ? `?t=${encodeURIComponent(token)}` : ''}`;
}

export function packingSlipUrl(orderId: string): string {
  return `/api/documents/packing-slip/${orderId}`;
}

export function creditNoteUrl(refundId: string): string {
  return `/api/documents/credit-note/${refundId}`;
}
