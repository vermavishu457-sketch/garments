import {
  getReport,
  reportKeySchema,
  reportQuerySchema,
  reportToCsv,
  reportsAvailable,
} from '@/lib/admin/reports';
import { audit } from '@/lib/audit';
import { AuthError, assertPermission, type SessionUser } from '@/lib/auth/session';
import { csvResponse, toCsv } from '@/lib/csv';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/export/<sales|gst|payments|balances|products>?from=&to=&group=&sort=&limit=
 *
 * CSV download of an admin report. Not covered by the admin layout guard, so the
 * route verifies the session and the `reports` permission itself, validates every
 * input and records the export in the audit log. Uses the same functions as the
 * Reports page, so the file always matches what is on screen.
 */
export async function GET(request: Request, context: { params: Promise<{ report: string }> }) {
  if (!reportsAvailable()) {
    return new Response('Demo mode: connect Supabase to export reports.', { status: 503 });
  }

  let user: SessionUser;
  try {
    user = await assertPermission('reports');
  } catch (error) {
    if (error instanceof AuthError) {
      return new Response(error.message, { status: error.code === 'UNAUTHENTICATED' ? 401 : 403 });
    }
    throw error;
  }

  const { report: rawKey } = await context.params;
  const key = reportKeySchema.safeParse(rawKey);
  if (!key.success) return new Response('Unknown report.', { status: 404 });

  const query = reportQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) {
    const fields = Object.keys(query.error.flatten().fieldErrors).join(', ');
    return new Response(`Invalid parameters: ${fields}`, { status: 400 });
  }

  try {
    const report = await getReport(key.data, query.data);
    const { filename, headers, rows } = reportToCsv(report);
    await audit(user, 'report.export', {
      entityType: 'report',
      entityId: key.data,
      summary: `Exported ${report.title} (${report.period}) as CSV`,
      diff: { report: key.data, ...report.range, truncated: report.truncated },
    });
    return csvResponse(filename, toCsv(headers, rows));
  } catch (error) {
    console.error('[export] report failed', key.data, error);
    return new Response('Could not build the report. Please try again.', { status: 500 });
  }
}
