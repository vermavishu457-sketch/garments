import { authorizeDocument, documentError, isUuid, pdfResponse } from '@/lib/pdf/access';
import { generateCreditNotePdf } from '@/lib/pdf/generate';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/documents/credit-note/<refundId>[?t=<signed token>] — staff or the customer who owns the order. */
export async function GET(request: Request, { params }: { params: Promise<{ refundId: string }> }) {
  const { refundId } = await params;
  if (!isUuid(refundId)) return documentError(404, 'Not found');
  if (!isAdminClientConfigured()) return documentError(503, 'Documents are not available in demo mode.');

  const supabase = createAdminClient();
  const { data: refund } = await supabase
    .from('refunds')
    .select('id, order_id, credit_note_number, status')
    .eq('id', refundId)
    .maybeSingle();
  if (!refund) return documentError(404, 'Not found');
  const { data: order } = await supabase
    .from('orders')
    .select('user_id')
    .eq('id', refund.order_id)
    .maybeSingle();

  const viewer = await authorizeDocument(request, 'credit-note', refundId, {
    ownerId: order?.user_id ?? null,
    staffPermissions: ['orders', 'reports'],
  });
  if (!viewer) return documentError(403, 'You do not have access to this document.');
  if (refund.status !== 'processed') {
    return documentError(409, 'The credit note is issued once the refund has been processed.');
  }

  const pdf = await generateCreditNotePdf(refundId);
  if (!pdf) return documentError(404, 'This document is not available.');
  return pdfResponse(pdf, `${refund.credit_note_number ?? `credit-note-${refundId.slice(0, 8)}`}.pdf`);
}
