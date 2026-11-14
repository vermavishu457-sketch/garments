import Link from 'next/link';
import { FilterBar, PageHeader, Pagination, Panel } from '@/components/admin/ui';
import { Input } from '@/components/ui/input';
import { Alert, EmptyState } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ilikeTerm, istRange, listParams, param, withParams, type SearchParams } from '@/lib/admin/list';
import { requirePermission } from '@/lib/auth/session';
import { isSupabaseConfigured } from '@/lib/env';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { formatDate } from '@/lib/utils';
import type { Tables } from '@/types/database';

export const metadata = { title: 'Audit log' };

const BASE = '/admin/audit';

/** Suggestions only: any prefix can be typed. */
const ACTION_PREFIXES = [
  'order.',
  'payment.',
  'quote.',
  'enquiry.',
  'customer.',
  'b2b.',
  'product.',
  'page.',
  'settings.',
  'team.',
];

/** Detail pages that exist for an audited entity (everything else just filters this log). */
function entityHref(type: string | null, id: string | null): string | null {
  if (!type || !id) return null;
  if (type === 'order') return `/admin/orders/${id}`;
  if (type === 'quote') return `/admin/quotes/${id}`;
  if (type === 'enquiry') return `/admin/enquiries/${id}`;
  if (type === 'customer' || type === 'profile') return `/admin/customers/${id}`;
  return null;
}

async function loadAudit(searchParams: SearchParams) {
  const list = listParams(searchParams, 50);
  const actor = param(searchParams, 'actor');
  const action = param(searchParams, 'action');
  const entity = param(searchParams, 'entity');
  const entityId = param(searchParams, 'entity_id');
  const range = istRange(param(searchParams, 'from'), param(searchParams, 'to'));

  let query = createAdminClient()
    .from('audit_log')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(list.from, list.to);
  if (list.q) query = query.ilike('summary', ilikeTerm(list.q));
  if (actor) query = query.ilike('actor_email', ilikeTerm(actor));
  if (action) {
    // prefix match: "order." → every order action; `_` is escaped so it is not a LIKE wildcard
    const prefix = action.replace(/[^a-zA-Z0-9._:-]/g, '').replace(/_/g, '\\_');
    if (prefix) query = query.like('action', `${prefix}%`);
  }
  if (entity) query = query.eq('entity_type', entity);
  if (entityId) query = query.eq('entity_id', entityId);
  if (range.gte) query = query.gte('created_at', range.gte);
  if (range.lt) query = query.lt('created_at', range.lt);

  const { data, count, error } = await query;
  if (error) console.error('[audit] failed to load audit log', error.message);
  return { list, rows: data ?? [], total: count ?? 0, failed: Boolean(error) };
}

export default async function AuditLogPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('audit');
  const sp = await searchParams;
  const configured = isSupabaseConfigured && isAdminClientConfigured();
  const result = configured ? await loadAudit(sp) : null;
  const hasFilters = ['q', 'actor', 'action', 'entity', 'entity_id', 'from', 'to'].some((key) =>
    param(sp, key),
  );

  return (
    <>
      <PageHeader
        title="Audit log"
        description="Every change made in the admin: who did it, when, from where and what changed. Entries cannot be edited."
      />

      <FilterBar q={param(sp, 'q')} placeholder="Search summaries…" action={BASE}>
        <Input
          name="actor"
          defaultValue={param(sp, 'actor')}
          placeholder="Actor e-mail"
          aria-label="Actor e-mail"
          className="h-10 w-40"
        />
        <Input
          name="action"
          defaultValue={param(sp, 'action')}
          placeholder="Action prefix, e.g. order."
          aria-label="Action prefix"
          list="audit-action-prefixes"
          className="h-10 w-44"
        />
        <datalist id="audit-action-prefixes">
          {ACTION_PREFIXES.map((prefix) => (
            <option key={prefix} value={prefix} />
          ))}
        </datalist>
        <Input
          name="entity"
          defaultValue={param(sp, 'entity')}
          placeholder="Entity type"
          aria-label="Entity type"
          className="h-10 w-32"
        />
        <Input
          name="entity_id"
          defaultValue={param(sp, 'entity_id')}
          placeholder="Entity ID"
          aria-label="Entity ID"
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
          Add the Supabase keys (including the service role key) to record and view the audit log.
        </Alert>
      ) : result.failed ? (
        <Alert tone="danger" role="alert" title="The audit log could not be loaded">
          Please reload the page. If this keeps happening, check the database connection.
        </Alert>
      ) : result.rows.length === 0 ? (
        <EmptyState
          title={hasFilters ? 'No entries match these filters' : 'Nothing has been logged yet'}
          description={
            hasFilters
              ? 'Try a wider date range or remove a filter.'
              : 'Changes made in the admin will appear here as they happen.'
          }
        />
      ) : (
        <>
          <Panel padded={false}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When (IST)</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Entity</TableHead>
                  <TableHead className="w-[40%]">Summary &amp; changes</TableHead>
                  <TableHead>IP</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.rows.map((row) => (
                  <AuditRow key={row.id} row={row} sp={sp} />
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

function AuditRow({ row, sp }: { row: Tables<'audit_log'>; sp: SearchParams }) {
  const href = entityHref(row.entity_type, row.entity_id);
  const filterLink = (overrides: Record<string, string | undefined>) =>
    `${BASE}${withParams(sp, { ...overrides, page: undefined })}`;

  return (
    <TableRow className="align-top">
      <TableCell className="whitespace-nowrap align-top text-xs tabular-nums text-muted-foreground">
        {formatDate(row.created_at, 'en', 'datetime')}
      </TableCell>
      <TableCell className="align-top">
        {row.actor_email ? (
          <Link href={filterLink({ actor: row.actor_email })} className="break-all hover:underline">
            {row.actor_email}
          </Link>
        ) : (
          <span className="text-muted-foreground">{row.actor_id ? 'Unknown user' : 'System'}</span>
        )}
      </TableCell>
      <TableCell className="align-top">
        <Link
          href={filterLink({ action: row.action })}
          className="whitespace-nowrap font-mono text-xs hover:underline"
        >
          {row.action}
        </Link>
      </TableCell>
      <TableCell className="align-top text-xs">
        {row.entity_type ? (
          <>
            <Link
              href={filterLink({ entity: row.entity_type, entity_id: row.entity_id ?? undefined })}
              className="font-medium capitalize hover:underline"
              title="Show the history of this record"
            >
              {row.entity_type.replace(/_/g, ' ')}
            </Link>
            {row.entity_id ? (
              <span
                className="block max-w-[11rem] truncate font-mono text-muted-foreground"
                title={row.entity_id}
              >
                {row.entity_id}
              </span>
            ) : null}
            {href ? (
              <Link href={href} className="text-brand-strong underline-offset-4 hover:underline">
                Open
              </Link>
            ) : null}
          </>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
      <TableCell className="align-top">
        <p className="break-words">{row.summary || <span className="text-muted-foreground">—</span>}</p>
        {row.diff !== null || row.user_agent ? (
          <details className="mt-1.5">
            <summary className="inline-flex min-h-8 cursor-pointer items-center text-xs font-semibold text-brand-strong underline-offset-4 hover:underline">
              {row.diff !== null ? 'View changes' : 'View details'}
            </summary>
            {row.diff !== null ? (
              <pre className="mt-1.5 max-h-80 max-w-[42rem] overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-paper-200/60 p-3 font-mono text-xs leading-relaxed">
                {JSON.stringify(row.diff, null, 2)}
              </pre>
            ) : null}
            {row.user_agent ? (
              <p className="mt-1.5 max-w-[42rem] break-words text-xs text-muted-foreground">
                Browser: {row.user_agent}
              </p>
            ) : null}
          </details>
        ) : null}
      </TableCell>
      <TableCell className="whitespace-nowrap align-top font-mono text-xs text-muted-foreground">
        {row.ip || '—'}
      </TableCell>
    </TableRow>
  );
}
