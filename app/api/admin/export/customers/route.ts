import { z } from 'zod';
import { customersForExport, CUSTOMER_EXPORT_LIMIT } from '@/lib/admin/customers';
import { audit } from '@/lib/audit';
import { AuthError, assertPermission, type SessionUser } from '@/lib/auth/session';
import { csvResponse, toCsv } from '@/lib/csv';
import { isSupabaseConfigured } from '@/lib/env';
import { isAdminClientConfigured } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const querySchema = z.object({
  q: z.string().trim().max(120).optional(),
  role: z.enum(['customer', 'b2b']).optional(),
  b2b: z.enum(['none', 'pending', 'approved', 'rejected']).optional(),
  state: z.string().trim().max(60).optional(),
  orders: z.enum(['yes', 'no']).optional(),
});

/**
 * GET /api/admin/export/customers?<the customer list filters>
 * CSV of customers / B2B accounts (personal data: the export is audited).
 * The session and the `customers` permission are checked here, not by a layout.
 */
export async function GET(request: Request) {
  if (!isSupabaseConfigured || !isAdminClientConfigured()) {
    return new Response('Demo mode: connect Supabase to export customers.', { status: 503 });
  }
  let user: SessionUser;
  try {
    user = await assertPermission('customers');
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
    const { headers, rows } = await customersForExport(query.data);
    await audit(user, 'customer.export', {
      entityType: 'profile',
      summary: `Exported ${rows.length} customers as CSV`,
      diff: { filters: query.data, rows: rows.length, truncated: rows.length >= CUSTOMER_EXPORT_LIMIT },
    });
    const stamp = new Date().toISOString().slice(0, 10);
    return csvResponse(`customers-${stamp}.csv`, toCsv(headers, rows));
  } catch (error) {
    console.error('[export] customers failed', error);
    return new Response('Could not build the export. Please try again.', { status: 500 });
  }
}
