import { authorizeDocument, documentError, isUuid, pdfResponse } from '@/lib/pdf/access';
import { generateQuotePdf } from '@/lib/pdf/generate';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/documents/quote/<quoteId>[?t=<signed token>]
 *   · buyers get the quotation exactly as it was sent (stored in the private `documents` bucket)
 *   · staff get a fresh render of what is currently saved (preview before sending)
 */
export async function GET(request: Request, { params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  if (!isUuid(quoteId)) return documentError(404, 'Not found');
  if (!isAdminClientConfigured()) return documentError(503, 'Documents are not available in demo mode.');

  const supabase = createAdminClient();
  const { data: quote } = await supabase
    .from('quotes')
    .select('id, user_id, quote_number, quoted_at, quote_pdf_url')
    .eq('id', quoteId)
    .maybeSingle();
  if (!quote) return documentError(404, 'Not found');

  const viewer = await authorizeDocument(request, 'quote', quoteId, {
    ownerId: quote.user_id,
    staffPermissions: ['quotes', 'orders'],
  });
  if (!viewer) return documentError(403, 'You do not have access to this document.');
  if (!viewer.staff && !quote.quoted_at) return documentError(404, 'The quotation has not been sent yet.');

  const filename = `${quote.quote_number}.pdf`;
  if (!viewer.staff && quote.quote_pdf_url) {
    const { data: stored } = await supabase.storage.from('documents').download(quote.quote_pdf_url);
    if (stored) return pdfResponse(new Uint8Array(await stored.arrayBuffer()), filename);
  }
  const pdf = await generateQuotePdf(quoteId);
  if (!pdf) return documentError(404, 'This quotation has no prices yet.');
  return pdfResponse(pdf, filename);
}
