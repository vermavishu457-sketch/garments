import { NextResponse, type NextRequest } from 'next/server';
import { can, type Permission } from '@/lib/auth/permissions';
import { getSessionUser } from '@/lib/auth/session';
import { signedUrl, type Bucket } from '@/lib/storage/uploads';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import type { Json } from '@/types/database';

export const dynamic = 'force-dynamic';

/** A stored file reference is either a bare path or `{ path, name, … }`. */
function pathAt(list: Json | null | undefined, index: number): string | null {
  if (!Array.isArray(list)) return null;
  const entry = list[index];
  if (typeof entry === 'string') return entry;
  if (entry && typeof entry === 'object' && !Array.isArray(entry) && typeof entry.path === 'string')
    return entry.path;
  return null;
}

/**
 * Staff-only gateway to files in the private buckets (payment proofs, RFQ files,
 * negotiation attachments, LR copies, e-way bills, return photos).
 * The storage path always comes from the database row named by `id` — never from
 * the URL — and the response is a redirect to a 2-minute signed URL.
 * Built with privateFileHref() in lib/admin/orders.ts.
 */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user || !isAdminClientConfigured()) return new NextResponse('Forbidden', { status: 403 });
  const allowed = (...areas: Permission[]) => areas.some((area) => can(user.profile, area));

  const params = request.nextUrl.searchParams;
  const kind = params.get('kind');
  const id = params.get('id') ?? '';
  const index = Math.max(0, Number(params.get('i') ?? 0) || 0);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse('Not found', { status: 404 });

  const supabase = createAdminClient();
  let bucket: Exclude<Bucket, 'media'> | null = null;
  let path: string | null = null;

  if (kind === 'proof') {
    const { data } = await supabase
      .from('payments')
      .select('proof_url, sample_id')
      .eq('id', id)
      .maybeSingle();
    if (!allowed('orders', ...(data?.sample_id ? (['quotes'] as const) : [])))
      return new NextResponse('Forbidden', { status: 403 });
    bucket = 'payment-proofs';
    path = data?.proof_url ?? null;
  } else if (kind === 'quote' || kind === 'message') {
    if (!allowed('quotes')) return new NextResponse('Forbidden', { status: 403 });
    bucket = 'quote-files';
    if (kind === 'quote') {
      const { data } = await supabase.from('quotes').select('files').eq('id', id).maybeSingle();
      path = pathAt(data?.files, index);
    } else {
      const { data } = await supabase.from('quote_messages').select('attachments').eq('id', id).maybeSingle();
      path = pathAt(data?.attachments, index);
    }
  } else if (kind === 'lr' || kind === 'eway') {
    if (!allowed('dispatch', 'orders')) return new NextResponse('Forbidden', { status: 403 });
    const { data } = await supabase
      .from('shipments')
      .select('lr_copy_url, eway_bill_url')
      .eq('id', id)
      .maybeSingle();
    bucket = 'documents';
    path = (kind === 'lr' ? data?.lr_copy_url : data?.eway_bill_url) ?? null;
  } else if (kind === 'return') {
    if (!allowed('orders')) return new NextResponse('Forbidden', { status: 403 });
    const { data } = await supabase.from('return_requests').select('photos').eq('id', id).maybeSingle();
    bucket = 'returns';
    path = pathAt(data?.photos, index);
  }

  if (!bucket || !path) return new NextResponse('Not found', { status: 404 });
  const url = await signedUrl(bucket, path, 120);
  if (!url) return new NextResponse('File is not available', { status: 404 });
  return NextResponse.redirect(url, { headers: { 'Cache-Control': 'private, no-store' } });
}
