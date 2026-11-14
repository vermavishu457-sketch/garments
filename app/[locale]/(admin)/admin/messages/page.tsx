import Link from 'next/link';
import { FilterBar, PageHeader, Pagination, Panel, StatCard, ToneBadge } from '@/components/admin/ui';
import { Badge } from '@/components/ui/badge';
import { Input, NativeSelect } from '@/components/ui/input';
import { Alert, EmptyState } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ilikeTerm, istRange, listParams, param, withParams, type SearchParams } from '@/lib/admin/list';
import { requirePermission } from '@/lib/auth/session';
import { isSupabaseConfigured } from '@/lib/env';
import type { StatusTone } from '@/lib/orders/state-machine';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { formatDate, formatNumber } from '@/lib/utils';
import type { Enums, Tables } from '@/types/database';

export const metadata = { title: 'Message log' };

const BASE = '/admin/messages';

type Channel = Enums<'message_channel'>;
type Status = Enums<'message_status'>;

const CHANNELS: Record<Channel, string> = {
  email: 'E-mail',
  whatsapp: 'WhatsApp',
  sms: 'SMS',
  in_app: 'In-app',
};

const STATUSES: Record<Status, { label: string; tone: StatusTone; hint: string }> = {
  sent: { label: 'Sent', tone: 'success', hint: 'Accepted by the provider' },
  failed: { label: 'Failed', tone: 'danger', hint: 'Provider returned an error' },
  skipped: { label: 'Skipped', tone: 'neutral', hint: 'Not configured, no consent or suppressed' },
  queued: { label: 'Queued', tone: 'info', hint: 'Waiting to be sent' },
};

const isChannel = (value: string | undefined): value is Channel => Boolean(value && value in CHANNELS);
const isStatus = (value: string | undefined): value is Status => Boolean(value && value in STATUSES);

function relatedHref(type: string | null, id: string | null): string | null {
  if (!type || !id) return null;
  if (type === 'order') return `/admin/orders/${id}`;
  if (type === 'quote') return `/admin/quotes/${id}`;
  if (type === 'enquiry') return `/admin/enquiries/${id}`;
  if (type === 'customer' || type === 'profile' || type === 'user') return `/admin/customers/${id}`;
  return null;
}

async function loadMessages(searchParams: SearchParams) {
  const list = listParams(searchParams, 50);
  const channel = param(searchParams, 'channel');
  const status = param(searchParams, 'status');
  const template = param(searchParams, 'template');
  const range = istRange(param(searchParams, 'from'), param(searchParams, 'to'));
  const supabase = createAdminClient();

  // Every filter except status, so the summary tiles can count each status in the same slice.
  const scoped = (head: boolean) => {
    let query = supabase.from('message_log').select('*', { count: 'exact', head });
    if (isChannel(channel)) query = query.eq('channel', channel);
    if (template) query = query.ilike('template', ilikeTerm(template));
    if (list.q) {
      const term = ilikeTerm(list.q);
      query = query.or(`recipient.ilike.${term},subject.ilike.${term}`);
    }
    if (range.gte) query = query.gte('created_at', range.gte);
    if (range.lt) query = query.lt('created_at', range.lt);
    return query;
  };

  let rowsQuery = scoped(false).order('created_at', { ascending: false }).range(list.from, list.to);
  if (isStatus(status)) rowsQuery = rowsQuery.eq('status', status);

  const [rows, sent, failed, skipped] = await Promise.all([
    rowsQuery,
    scoped(true).eq('status', 'sent'),
    scoped(true).eq('status', 'failed'),
    scoped(true).eq('status', 'skipped'),
  ]);
  if (rows.error) console.error('[messages] failed to load message log', rows.error.message);
  return {
    list,
    rows: rows.data ?? [],
    total: rows.count ?? 0,
    failed: Boolean(rows.error),
    counts: { sent: sent.count ?? 0, failed: failed.count ?? 0, skipped: skipped.count ?? 0 },
  };
}

export default async function MessageLogPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('settings');
  const sp = await searchParams;
  const configured = isSupabaseConfigured && isAdminClientConfigured();
  const result = configured ? await loadMessages(sp) : null;
  const activeStatus = param(sp, 'status');
  const hasFilters = ['q', 'channel', 'status', 'template', 'from', 'to'].some((key) => param(sp, key));
  const statusLink = (status: Status) =>
    `${BASE}${withParams(sp, { status: activeStatus === status ? undefined : status, page: undefined })}`;

  return (
    <>
      <PageHeader
        title="Message log"
        description="Every e-mail, WhatsApp, SMS and in-app message the site tried to send, with the provider result. Use it to check whether a customer was actually notified."
      />

      {result && !result.failed ? (
        <div className="mb-5 grid gap-3 sm:grid-cols-3">
          {(['sent', 'failed', 'skipped'] as const).map((status) => (
            <StatCard
              key={status}
              label={`${STATUSES[status].label}${activeStatus === status ? ' · filtered' : ''}`}
              value={formatNumber(result.counts[status])}
              hint={STATUSES[status].hint}
              href={statusLink(status)}
              tone={status === 'failed' && result.counts.failed > 0 ? 'danger' : 'neutral'}
            />
          ))}
        </div>
      ) : null}

      <FilterBar q={param(sp, 'q')} placeholder="Search recipient or subject…" action={BASE}>
        <NativeSelect
          name="channel"
          defaultValue={param(sp, 'channel') ?? ''}
          aria-label="Channel"
          className="h-10 w-36"
        >
          <option value="">All channels</option>
          {(Object.keys(CHANNELS) as Channel[]).map((channel) => (
            <option key={channel} value={channel}>
              {CHANNELS[channel]}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          name="status"
          defaultValue={activeStatus ?? ''}
          aria-label="Status"
          className="h-10 w-36"
        >
          <option value="">All statuses</option>
          {(Object.keys(STATUSES) as Status[]).map((status) => (
            <option key={status} value={status}>
              {STATUSES[status].label}
            </option>
          ))}
        </NativeSelect>
        <Input
          name="template"
          defaultValue={param(sp, 'template')}
          placeholder="Template"
          aria-label="Template"
          className="h-10 w-40"
        />
        <Input
          type="date"
          name="from"
          defaultValue={param(sp, 'from')}
          aria-label="From date"
          className="h-10 w-auto"
        />
        <Input
          type="date"
          name="to"
          defaultValue={param(sp, 'to')}
          aria-label="To date"
          className="h-10 w-auto"
        />
        {hasFilters ? (
          <Link
            href={BASE}
            className="inline-flex h-10 items-center px-2 text-sm text-muted-foreground hover:text-foreground"
          >
            Reset
          </Link>
        ) : null}
      </FilterBar>

      {!result ? (
        <Alert tone="warning" title="Supabase is not connected">
          Add the Supabase keys (including the service role key) to record and view sent messages.
        </Alert>
      ) : result.failed ? (
        <Alert tone="danger" role="alert" title="The message log could not be loaded">
          Please reload the page. If this keeps happening, check the database connection.
        </Alert>
      ) : result.rows.length === 0 ? (
        <EmptyState
          title={hasFilters ? 'No messages match these filters' : 'No messages have been sent yet'}
          description={
            hasFilters
              ? 'Try a wider date range or remove a filter.'
              : 'Order, quote and enquiry notifications will be listed here as they go out.'
          }
        />
      ) : (
        <>
          <Panel padded={false}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When (IST)</TableHead>
                  <TableHead>Channel</TableHead>
                  <TableHead>Template</TableHead>
                  <TableHead>Recipient</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Related</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.rows.map((row) => (
                  <MessageRow key={row.id} row={row} sp={sp} />
                ))}
              </TableBody>
            </Table>
          </Panel>
          <Pagination
            page={result.list.page}
            pageSize={result.list.pageSize}
            total={result.total}
            searchParams={sp}
            basePath={BASE}
          />
        </>
      )}
    </>
  );
}

function MessageRow({ row, sp }: { row: Tables<'message_log'>; sp: SearchParams }) {
  const status = STATUSES[row.status];
  const href = relatedHref(row.related_type, row.related_id);
  return (
    <TableRow>
      <TableCell className="whitespace-nowrap align-top text-xs tabular-nums text-muted-foreground">
        {formatDate(row.created_at, 'en', 'datetime')}
      </TableCell>
      <TableCell className="align-top">
        <Badge variant="outline">{CHANNELS[row.channel]}</Badge>
      </TableCell>
      <TableCell className="align-top">
        <Link
          href={`${BASE}${withParams(sp, { template: row.template, page: undefined })}`}
          className="whitespace-nowrap font-mono text-xs hover:underline"
        >
          {row.template}
        </Link>
      </TableCell>
      <TableCell className="max-w-[14rem] break-all align-top">{row.recipient}</TableCell>
      <TableCell className="max-w-[18rem] align-top">
        <span className="line-clamp-2 break-words" title={row.subject ?? undefined}>
          {row.subject || <span className="text-muted-foreground">—</span>}
        </span>
      </TableCell>
      <TableCell className="max-w-[20rem] align-top">
        <ToneBadge tone={status.tone}>{status.label}</ToneBadge>
        {row.error ? (
          row.error.length > 90 ? (
            <details className="mt-1.5 text-xs text-red-900">
              <summary className="cursor-pointer break-words">{row.error.slice(0, 90)}…</summary>
              <p className="mt-1 whitespace-pre-wrap break-words">{row.error}</p>
            </details>
          ) : (
            <p className="mt-1.5 break-words text-xs text-red-900">{row.error}</p>
          )
        ) : null}
        {row.provider_id ? (
          <p
            className="mt-1 max-w-[16rem] truncate font-mono text-[0.6875rem] text-muted-foreground"
            title={`Provider ID: ${row.provider_id}`}
          >
            {row.provider_id}
          </p>
        ) : null}
      </TableCell>
      <TableCell className="align-top text-xs">
        {row.related_type ? (
          href ? (
            <Link href={href} className="capitalize text-brand-strong underline-offset-4 hover:underline">
              {row.related_type.replace(/_/g, ' ')}
            </Link>
          ) : (
            <span className="capitalize">{row.related_type.replace(/_/g, ' ')}</span>
          )
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
    </TableRow>
  );
}
