import { NextResponse, type NextRequest } from 'next/server';
import { audit } from '@/lib/audit';
import { can } from '@/lib/auth/permissions';
import { getSessionUser } from '@/lib/auth/session';
import { ensureInvoiceNumber } from '@/lib/documents/numbers';
import { isPaidStatus } from '@/lib/orders/state-machine';
import { generateInvoicePdf, generatePackingSlipPdf, mergePdfs } from '@/lib/pdf/generate';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const MAX_ORDERS = 50;
const DOCS = ['invoice', 'proforma', 'slip'] as const;
type Doc = (typeof DOCS)[number];

/**
 * Batch printing for the dispatch desk: one PDF with the tax invoice and / or
 * packing slip of every selected order, in the order they were selected.
 *
 *   GET /api/admin/print?ids=<uuid>,<uuid>&docs=invoice,slip     (docs: invoice | proforma | slip)
 *
 * Tax invoice numbers are issued first (gap-free series, idempotent per order).
 * Orders that are not confirmed yet get no tax invoice — only their packing slip.
 */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user || !(can(user.profile, 'dispatch') || can(user.profile, 'orders')))
    return new NextResponse('Forbidden', { status: 403 });
  if (!isAdminClientConfigured()) return new NextResponse('Not available in demo mode', { status: 503 });

  const params = request.nextUrl.searchParams;
  const ids = [...new Set((params.get('ids') ?? '').split(',').map((v) => v.trim()))].filter((v) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v),
  );
  const docs = (params.get('docs') ?? 'invoice,slip')
    .split(',')
    .map((v) => v.trim())
    .filter((v): v is Doc => (DOCS as readonly string[]).includes(v));
  if (ids.length === 0 || docs.length === 0)
    return new NextResponse('Nothing selected to print', { status: 400 });
  if (ids.length > MAX_ORDERS)
    return new NextResponse(`Select at most ${MAX_ORDERS} orders per batch`, { status: 400 });

  const { data: orders } = await createAdminClient()
    .from('orders')
    .select('id, order_number, status')
    .in('id', ids);
  const byId = new Map((orders ?? []).map((order) => [order.id, order]));

  const pages: Uint8Array[] = [];
  const skipped: string[] = [];
  for (const id of ids) {
    const order = byId.get(id);
    if (!order) continue;
    for (const doc of docs) {
      let pdf: Uint8Array | null = null;
      if (doc === 'invoice') {
        if (!isPaidStatus(order.status)) {
          skipped.push(`${order.order_number} (not confirmed)`);
          continue;
        }
        if (!(await ensureInvoiceNumber(order.id))) {
          skipped.push(`${order.order_number} (no invoice number)`);
          continue;
        }
        pdf = await generateInvoicePdf(order.id, 'tax');
      } else if (doc === 'proforma') {
        pdf = await generateInvoicePdf(order.id, 'proforma');
      } else {
        pdf = await generatePackingSlipPdf(order.id);
      }
      if (pdf && pdf.byteLength > 0) pages.push(pdf);
      else skipped.push(`${order.order_number} (${doc})`);
    }
  }
  if (pages.length === 0)
    return new NextResponse(
      `No documents could be generated.${skipped.length ? ` Skipped: ${skipped.join(', ')}` : ''}`,
      {
        status: 404,
      },
    );

  const merged = pages.length === 1 ? pages[0]! : await mergePdfs(pages);
  await audit(user, 'dispatch.print', {
    entityType: 'order',
    summary: `Printed ${docs.join(' + ')} for ${byId.size} order${byId.size === 1 ? '' : 's'}`,
    diff: { order_ids: ids, docs, skipped },
  });
  const date = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  return new NextResponse(Buffer.from(merged), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="dispatch-${date}.pdf"`,
      'Cache-Control': 'private, no-store',
      // tells the operator which documents are missing from the batch
      'X-Print-Skipped': encodeURIComponent(skipped.join(', ')),
    },
  });
}
