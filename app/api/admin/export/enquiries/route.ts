import { z } from 'zod';
import { enquiriesForExport, ENQUIRY_EXPORT_LIMIT } from '@/lib/admin/enquiries';
import { audit } from '@/lib/audit';
import { AuthError, assertPermission, type SessionUser } from '@/lib/auth/session';
import { csvResponse, toCsv } from '@/lib/csv';
import { isSupabaseConfigured } from '@/lib/env';
import { isAdminClientConfigured } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional();
const querySchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.enum(['new', 'replied', 'closed', 'spam']).optional(),
  type: z.enum(['general', 'bulk', 'custom', 'complaint', 'dealership', 'catalog']).optional(),
  assigned: z.union([z.enum(['me', 'none']), z.string().uuid()]).optional(),
  from: day,
  to: day,
});

/**
 * GET /api/admin/export/enquiries?<the inbox filters>
 * CSV of the enquiries inbox. Route handlers sit outside the admin layout guard,
 * so the session and the `enquiries` permission are checked here.
 */
export async function GET(request: Request) {
  if (!isSupabaseConfigured || !isAdminClientConfigured()) {
    return new Response('Demo mode: connect Supabase to export enquiries.', { status: 503 });
  }
  let user: SessionUser;
  try {
    user = await assertPermission('enquiries');
  } catch (error) {
    if (error instanceof AuthError) {
      return new Response(error.message, { status: error.code === 'UNAUTHENTICATED' ? 401 : 403 });
    }
    throw error;
  }

  const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) {
    return new Response(`Invalid parameters: ${Object.keys(query.error.flatten().fieldErrors).join(', ')}`, {
      status: 400,
    });
  }

  try {
    const { headers, rows } = await enquiriesForExport(query.data, user.id);
    await audit(user, 'enquiry.export', {
      entityType: 'enquiry',
      summary: `Exported ${rows.length} enquiries as CSV`,
      diff: { filters: query.data, rows: rows.length, truncated: rows.length >= ENQUIRY_EXPORT_LIMIT },
    });
    const stamp = new Date().toISOString().slice(0, 10);
    return csvResponse(`enquiries-${stamp}.csv`, toCsv(headers, rows));
  } catch (error) {
    console.error('[export] enquiries failed', error);
    return new Response('Could not build the export. Please try again.', { status: 500 });
  }
}
