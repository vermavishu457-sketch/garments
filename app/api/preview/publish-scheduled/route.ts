import { NextResponse } from 'next/server';
import { publishScheduledPages } from '@/lib/pagebuilder/drafts';
import { rejectIfNotCron } from '@/lib/security/cron';

/**
 * Scheduled publishing. Call from a cron job every 5–10 minutes with
 * `Authorization: Bearer $CRON_SECRET`, e.g. in vercel.json:
 *   { "crons": [{ "path": "/api/preview/publish-scheduled", "schedule": "*\/10 * * * *" }] }
 * Publishes every page whose "Schedule publish" time has passed.
 */
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const denied = rejectIfNotCron(request);
  if (denied) return denied;
  const result = await publishScheduledPages();
  return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
