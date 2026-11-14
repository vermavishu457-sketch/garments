import { authorizeDocument, documentError, isUuid, pdfResponse } from '@/lib/pdf/access';
import { generatePackingSlipPdf } from '@/lib/pdf/generate';
import { isAdminClientConfigured } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/documents/packing-slip/<orderId> — staff only (warehouse document, no prices). */
export async function GET(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isUuid(orderId)) return documentError(404, 'Not found');
  if (!isAdminClientConfigured()) return documentError(503, 'Documents are not available in demo mode.');

  const viewer = await authorizeDocument(request, 'packing-slip', orderId, {
    ownerId: null,
    staffPermissions: ['orders', 'dispatch', 'production'],
    staffOnly: true,
  });
  if (!viewer) return documentError(403, 'Staff only.');

  const pdf = await generatePackingSlipPdf(orderId);
  if (!pdf) return documentError(404, 'Not found');
  return pdfResponse(pdf, `packing-slip-${orderId.slice(0, 8)}.pdf`);
}
