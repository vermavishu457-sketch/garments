import { ensureInvoiceNumber } from '@/lib/documents/numbers';
import { authorizeDocument, documentError, isUuid, pdfResponse } from '@/lib/pdf/access';
import { generateInvoicePdf } from '@/lib/pdf/generate';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/documents/invoice/<orderId>?type=proforma|tax[&t=<signed token>][&issue=1]
 *   · proforma: its number is issued lazily the first time it is opened.
 *   · tax: available once the GST invoice number exists. Issuing one is a staff
 *     decision (it starts a gap-free series), so only staff may pass `issue=1`.
 */
export async function GET(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isUuid(orderId)) return documentError(404, 'Not found');
  if (!isAdminClientConfigured()) return documentError(503, 'Documents are not available in demo mode.');

  const { data: order } = await createAdminClient()
    .from('orders')
    .select('id, user_id, order_number, proforma_number, gst_invoice_number')
    .eq('id', orderId)
    .maybeSingle();
  if (!order) return documentError(404, 'Not found');

  const viewer = await authorizeDocument(request, 'invoice', orderId, {
    ownerId: order.user_id,
    staffPermissions: ['orders', 'dispatch', 'reports'],
  });
  if (!viewer) return documentError(403, 'You do not have access to this document.');

  const url = new URL(request.url);
  const kind = url.searchParams.get('type') === 'tax' ? 'tax' : 'proforma';
  let number = kind === 'tax' ? order.gst_invoice_number : order.proforma_number;
  if (kind === 'tax' && !number) {
    if (!viewer.staff || url.searchParams.get('issue') !== '1') {
      return documentError(
        409,
        'The tax invoice has not been issued yet. It is issued when the order is dispatched.',
      );
    }
    number = await ensureInvoiceNumber(orderId);
  }

  const pdf = await generateInvoicePdf(orderId, kind);
  if (!pdf) return documentError(404, 'This document is not available.');
  return pdfResponse(pdf, `${number ?? `${kind}-${order.order_number}`}.pdf`);
}
