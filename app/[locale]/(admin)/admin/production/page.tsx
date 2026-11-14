import Link from 'next/link';
import { ProductionBoard } from '@/components/admin/production/ProductionBoard';
import { OrderStatusBadge, PageHeader, Panel, StatCard } from '@/components/admin/ui';
import { ActionButton } from '@/components/forms/ActionForm';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/misc';
import { param, type SearchParams } from '@/lib/admin/list';
import { getProductionBoard } from '@/lib/admin/production';
import { createJobAction } from '@/lib/admin/production-actions';
import { requirePermission } from '@/lib/auth/session';
import { formatDate } from '@/lib/utils';

export const metadata = { title: 'Production board' };

export default async function ProductionPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('production');
  const sp = await searchParams;
  const { jobs, withoutJob, staff } = await getProductionBoard();
  const late = jobs.filter((job) => job.late && job.column !== 'ready').length;
  const inWork = jobs.filter((job) => job.column !== 'queued' && job.column !== 'ready').length;

  return (
    <>
      <PageHeader
        title="Production board"
        description="Drag a card to the next stage (or use “Move to” on the card). The order status and the buyer's progress bar update with it, and the buyer is notified."
      />

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Queued" value={jobs.filter((job) => job.column === 'queued').length} />
        <StatCard label="In work" value={inWork} tone="info" />
        <StatCard
          label="Ready to dispatch"
          value={jobs.filter((job) => job.column === 'ready').length}
          href="/admin/dispatch"
          tone="success"
        />
        <StatCard
          label="Behind plan"
          value={late}
          tone={late > 0 ? 'danger' : 'neutral'}
          hint="Planned end date has passed"
        />
      </div>

      {jobs.length === 0 ? (
        <EmptyState
          title="No production jobs"
          description="A job is queued automatically when a bulk order's advance is received. Confirmed orders without a job are listed below."
          className="mb-5"
        />
      ) : (
        <ProductionBoard jobs={jobs} staff={staff} initialJobId={param(sp, 'job')} />
      )}

      {withoutJob.length > 0 ? (
        <Panel
          className="mt-5"
          title={`Confirmed orders without a production job (${withoutJob.length})`}
          description="Ready-stock retail orders do not need one — they go straight to Dispatch. Queue the orders that have to be made."
          padded={false}
        >
          <ul className="divide-y divide-border">
            {withoutJob.map((order) => (
              <li
                key={order.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
              >
                <div className="min-w-0">
                  <Link
                    href={`/admin/orders/${order.id}`}
                    className="font-semibold underline-offset-4 hover:underline"
                  >
                    {order.orderNumber}
                  </Link>
                  <span className="ml-2 text-muted-foreground">
                    {order.customer} · {order.pieces} pcs · {formatDate(order.createdAt)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={order.channel === 'b2b' ? 'default' : 'outline'}>
                    {order.channel === 'b2b' ? 'B2B' : 'D2C'}
                  </Badge>
                  <OrderStatusBadge status={order.status} />
                  <ActionButton action={createJobAction.bind(null, order.id)} size="sm" variant="secondary">
                    Queue for production
                  </ActionButton>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </>
  );
}
