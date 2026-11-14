import { NextResponse } from 'next/server';
import { Resend } from 'resend';
import {
  getPeriodSummary,
  getSnapshot,
  todayPeriod,
  yesterdayPeriod,
  type PeriodSummary,
  type Snapshot,
} from '@/lib/admin/dashboard';
import { getPrivateSetting, getSiteSettings } from '@/lib/data/settings';
import { SITE_URL, serverEnv } from '@/lib/env';
import { fromAddress } from '@/lib/notifications/email';
import { logMessage } from '@/lib/notifications/log';
import { staffRecipients } from '@/lib/notifications/routing';
import { rejectIfNotCron } from '@/lib/security/cron';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { formatINR } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const TEMPLATE = 'staff_daily_summary';

const escapeHtml = (text: string): string =>
  text.replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch,
  );

type Line = [label: string, value: string];

function summaryLines(s: PeriodSummary): Line[] {
  return [
    ['New enquiries', String(s.enquiries)],
    ['New quote requests (RFQ)', String(s.quotes)],
    ['Orders placed: D2C', String(s.ordersD2c)],
    ['Orders placed: B2B', String(s.ordersB2b)],
    ['Payments received', `${formatINR(s.revenue)} (${s.paymentsCaptured})`],
    ['Orders dispatched', String(s.dispatched)],
    ['Orders delivered', String(s.delivered)],
    ['Returns requested', String(s.returns)],
  ];
}

function waitingLines(s: Snapshot): Line[] {
  return [
    ['Enquiries to answer', String(s.enquiriesOpen)],
    ['Quotes pending reply', String(s.quotesPending)],
    ['Payments to verify', `${s.pendingPayments.count} (${formatINR(s.pendingPayments.amount)})`],
    ['B2B balance due', `${formatINR(s.balanceDue.amount)} across ${s.balanceDue.count} orders`],
    ['Orders in production', String(s.inProduction)],
    ['Ready to dispatch', String(s.readyToDispatch)],
    ['Open returns', String(s.returnsOpen)],
    ['B2B applications to review', String(s.b2bPending)],
  ];
}

/** Plain HTML table with inline styles: renders the same in Gmail, Outlook and on a phone. */
function renderHtml(brand: string, dateLabel: string, yesterday: Line[], waiting: Line[]): string {
  const cell = 'padding:10px 14px;border-bottom:1px solid #e7e2d6;font-size:14px;line-height:20px;';
  const rows = (lines: Line[]) =>
    lines
      .map(
        ([label, value]) =>
          `<tr><td style="${cell}color:#3d424b;">${escapeHtml(label)}</td><td align="right" style="${cell}color:#14161a;font-weight:600;white-space:nowrap;">${escapeHtml(value)}</td></tr>`,
      )
      .join('');
  const section = (title: string, lines: Line[]) =>
    `<h2 style="margin:28px 0 8px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#5a606b;">${escapeHtml(title)}</h2>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #e7e2d6;border-radius:8px;background:#fffdf8;">${rows(lines)}</table>`;
  return (
    `<!doctype html><html lang="en"><body style="margin:0;padding:24px 12px;background:#f6f2ea;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#14161a;">` +
    `<div style="max-width:560px;margin:0 auto;">` +
    `<p style="margin:0;font-size:13px;color:#5a606b;">${escapeHtml(brand)} · daily summary</p>` +
    `<h1 style="margin:4px 0 0;font-size:22px;line-height:28px;">${escapeHtml(dateLabel)}</h1>` +
    section('Yesterday', yesterday) +
    section('Waiting for your team now', waiting) +
    `<p style="margin:24px 0 0;"><a href="${SITE_URL}/admin" style="display:inline-block;padding:11px 18px;border-radius:6px;background:#14161a;color:#f6f2ea;font-size:14px;font-weight:600;text-decoration:none;">Open the dashboard</a></p>` +
    `<p style="margin:20px 0 0;font-size:12px;line-height:18px;color:#5a606b;">Dates are in India time. Demo orders are not counted. Turn this e-mail off in Admin → Settings → Notifications.</p>` +
    `</div></body></html>`
  );
}

function renderText(brand: string, dateLabel: string, yesterday: Line[], waiting: Line[]): string {
  const block = (lines: Line[]) => lines.map(([label, value]) => `- ${label}: ${value}`).join('\n');
  return `${brand}: daily summary for ${dateLabel}\n\nYESTERDAY\n${block(yesterday)}\n\nWAITING NOW\n${block(waiting)}\n\nDashboard: ${SITE_URL}/admin\n`;
}

/**
 * GET /api/cron/daily-summary (Vercel Cron, `Authorization: Bearer CRON_SECRET`).
 * E-mails yesterday's numbers (IST) to the staff alert list. Sends at most once
 * per day (a retried cron does not mail twice) unless `?force=1`.
 */
export async function GET(request: Request) {
  const rejected = rejectIfNotCron(request);
  if (rejected) return rejected;
  if (!isAdminClientConfigured()) return NextResponse.json({ ok: true, skipped: 'supabase_not_configured' });

  const env = serverEnv();
  const [prefs, settings] = await Promise.all([getPrivateSetting('notifications'), getSiteSettings()]);
  if (!prefs.daily_summary) return NextResponse.json({ ok: true, skipped: 'disabled' });
  const recipients = staffRecipients(env.STAFF_ALERT_EMAILS, prefs.staff_emails);
  if (recipients.length === 0) return NextResponse.json({ ok: true, skipped: 'no_recipients' });

  const supabase = createAdminClient();
  const force = new URL(request.url).searchParams.get('force') === '1';
  if (!force) {
    const { count } = await supabase
      .from('message_log')
      .select('id', { count: 'exact', head: true })
      .eq('template', TEMPLATE)
      .eq('status', 'sent')
      .gte('created_at', todayPeriod().gte);
    if ((count ?? 0) > 0) return NextResponse.json({ ok: true, skipped: 'already_sent_today' });
  }

  const period = yesterdayPeriod();
  const [summary, snapshot] = await Promise.all([getPeriodSummary(period), getSnapshot()]);
  const yesterday = summaryLines(summary);
  const waiting = waitingLines(snapshot);
  const brand = settings.brand.name;
  const subject = `Daily summary, ${period.label}: ${summary.ordersD2c + summary.ordersB2b} orders, ${formatINR(summary.revenue)} received`;
  const log = {
    channel: 'email' as const,
    template: TEMPLATE,
    recipient: recipients.join(', '),
    subject,
    payload: { date: period.from, summary },
  };

  if (!env.RESEND_API_KEY) {
    await logMessage({ ...log, status: 'skipped', error: 'RESEND_API_KEY is not set' });
    return NextResponse.json({ ok: true, skipped: 'email_not_configured', date: period.from });
  }

  try {
    const { data, error } = await new Resend(env.RESEND_API_KEY).emails.send({
      from: fromAddress(brand),
      to: recipients,
      subject,
      html: renderHtml(brand, period.label, yesterday, waiting),
      text: renderText(brand, period.label, yesterday, waiting),
    });
    if (error) {
      await logMessage({ ...log, status: 'failed', error: `${error.name}: ${error.message}` });
      return NextResponse.json({ ok: false, error: 'send_failed' }, { status: 502 });
    }
    await logMessage({ ...log, status: 'sent', providerId: data?.id ?? null });
    return NextResponse.json({ ok: true, sent: recipients.length, date: period.from });
  } catch (error) {
    await logMessage({
      ...log,
      status: 'failed',
      error: error instanceof Error ? error.message : 'Unknown e-mail error',
    });
    return NextResponse.json({ ok: false, error: 'send_failed' }, { status: 502 });
  }
}
