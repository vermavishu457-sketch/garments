import Link from 'next/link';
import type { ReactNode } from 'react';
import { RankedBars } from '@/components/admin/charts/RankedBars';
import { SalesChart } from '@/components/admin/charts/SalesChart';
import { ChannelSplit } from '@/components/admin/dashboard/ChannelSplit';
import { PeriodSwitcher } from '@/components/admin/dashboard/PeriodSwitcher';
import { PageHeader, Panel, StatCard } from '@/components/admin/ui';
import { Badge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { dashboardAccess, getDashboard, resolvePeriod } from '@/lib/admin/dashboard';
import { param, type SearchParams } from '@/lib/admin/list';
import { PERMISSIONS, PERMISSION_LABELS, can, type Permission } from '@/lib/auth/permissions';
import { requirePermission } from '@/lib/auth/session';
import { getSiteSettings } from '@/lib/data/settings';
import { isSupabaseConfigured } from '@/lib/env';
import { isAdminClientConfigured } from '@/lib/supabase/admin';
import { formatINR, formatNumber } from '@/lib/utils';

export const metadata = { title: 'Dashboard' };

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="mb-8">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
        <h2 className="font-sans text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          {title}
        </h2>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
    </section>
  );
}

function NoData({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

export default async function AdminDashboardPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await requirePermission('dashboard');
  const sp = await searchParams;
  const period = resolvePeriod(sp);
  const access = dashboardAccess(user.profile);
  const denied = param(sp, 'denied');
  const deniedLabel = PERMISSIONS.includes(denied as Permission)
    ? PERMISSION_LABELS[denied as Permission]
    : null;

  const deniedAlert = deniedLabel ? (
    <Alert tone="warning" role="status" className="mb-6" title="No access to that area">
      Your account does not have the “{deniedLabel}” permission. Ask an admin to enable it in Team &amp;
      roles.
    </Alert>
  ) : null;

  if (!isSupabaseConfigured || !isAdminClientConfigured()) {
    return (
      <>
        <PageHeader title="Dashboard" />
        {deniedAlert}
        <Alert tone="warning" title="Supabase is not connected">
          The dashboard shows live numbers from your database. Add the Supabase keys (including the service
          role key) to see enquiries, orders and revenue here.
        </Alert>
      </>
    );
  }

  const settings = await getSiteSettings();
  const data = await getDashboard(period, access, settings.commerce.low_stock_threshold);
  const { summary, today, snapshot, charts, enquirySources, lowStock } = data;

  // links only where the staff member may actually open the target list
  const href = (permission: Permission, path: string) => (can(user.profile, permission) ? path : undefined);
  const range = `from=${period.from}&to=${period.to}`;
  const todayHint = (value: number | undefined, format: (n: number) => string = formatNumber) =>
    today && value !== undefined ? `${format(value)} today` : undefined;
  const nothingVisible = !access.enquiries && !access.quotes && !access.orders && !access.money;

  return (
    <>
      <PageHeader title="Dashboard" description={`${period.label} · all dates in India time (IST)`} />
      {deniedAlert}
      <PeriodSwitcher period={period} />

      {data.demoOrders > 0 ? (
        <Alert tone="info" className="mb-6">
          {data.demoOrders} demo order{data.demoOrders === 1 ? ' is' : 's are'} left out of every figure on
          this page.
        </Alert>
      ) : null}

      {nothingVisible ? (
        <Alert tone="neutral" className="mb-6" title="Nothing to show yet">
          Your account has no sales or operations areas enabled. Use the menu to open the areas you work on.
        </Alert>
      ) : null}

      {access.enquiries || access.quotes || access.orders || access.money ? (
        <Section title="In this period" hint={period.label}>
          {access.enquiries ? (
            <StatCard
              label="New enquiries"
              value={formatNumber(summary.enquiries)}
              hint={todayHint(today?.enquiries)}
              href={`/admin/enquiries?${range}`}
            />
          ) : null}
          {access.quotes ? (
            <StatCard
              label="New quotes (RFQ)"
              value={formatNumber(summary.quotes)}
              hint={todayHint(today?.quotes)}
              href={`/admin/quotes?view=table&${range}`}
            />
          ) : null}
          {access.orders ? (
            <>
              <StatCard
                label="Orders · D2C"
                value={formatNumber(summary.ordersD2c)}
                hint={todayHint(today?.ordersD2c) ?? 'Placed, excluding cancelled'}
                href={href('orders', `/admin/orders?channel=d2c&${range}`)}
              />
              <StatCard
                label="Orders · B2B"
                value={formatNumber(summary.ordersB2b)}
                hint={todayHint(today?.ordersB2b) ?? 'Placed, excluding cancelled'}
                href={href('orders', `/admin/orders?channel=b2b&${range}`)}
              />
            </>
          ) : null}
          {access.money ? (
            <StatCard
              label="Revenue (paid)"
              value={formatINR(summary.revenue)}
              hint={
                todayHint(today?.revenue, formatINR) ??
                `${summary.paymentsCaptured} payment${summary.paymentsCaptured === 1 ? '' : 's'} received`
              }
              href={href('reports', `/admin/reports?tab=payments&${range}`)}
              tone="success"
            />
          ) : null}
          {access.orders ? (
            <>
              <StatCard
                label="Dispatched"
                value={formatNumber(summary.dispatched)}
                hint={todayHint(today?.dispatched)}
                href={href('orders', '/admin/orders?status=dispatched')}
              />
              <StatCard
                label="Delivered"
                value={formatNumber(summary.delivered)}
                hint={todayHint(today?.delivered)}
                href={href('orders', '/admin/orders?status=delivered')}
              />
              <StatCard
                label="Returns requested"
                value={formatNumber(summary.returns)}
                hint={todayHint(today?.returns)}
                href={href('orders', '/admin/returns')}
              />
            </>
          ) : null}
        </Section>
      ) : null}

      {access.enquiries || access.quotes || access.orders || access.money || access.customers ? (
        <Section title="Right now" hint="Waiting for someone, whatever the period">
          {access.enquiries ? (
            <StatCard
              label="Enquiries to answer"
              value={formatNumber(snapshot.enquiriesOpen)}
              href="/admin/enquiries?status=new"
              tone={snapshot.enquiriesOpen > 0 ? 'warning' : 'neutral'}
            />
          ) : null}
          {access.quotes ? (
            <StatCard
              label="Quotes pending reply"
              value={formatNumber(snapshot.quotesPending)}
              hint="New, in review or negotiating"
              href="/admin/quotes"
              tone={snapshot.quotesPending > 0 ? 'warning' : 'neutral'}
            />
          ) : null}
          {access.money ? (
            <>
              <StatCard
                label="Pending payments"
                value={formatINR(snapshot.pendingPayments.amount)}
                hint={`${snapshot.pendingPayments.count} awaiting verification`}
                href={href('orders', '/admin/payments')}
                tone={snapshot.pendingPayments.count > 0 ? 'warning' : 'neutral'}
              />
              <StatCard
                label="Balance due (B2B)"
                value={formatINR(snapshot.balanceDue.amount)}
                hint={`Across ${snapshot.balanceDue.count} open order${snapshot.balanceDue.count === 1 ? '' : 's'}`}
                href={href('reports', '/admin/reports?tab=balances')}
              />
            </>
          ) : null}
          {access.orders ? (
            <>
              <StatCard
                label="In production"
                value={formatNumber(snapshot.inProduction)}
                hint="Production and quality check"
                href={
                  href('production', '/admin/production') ??
                  href('orders', '/admin/orders?status=in_production')
                }
              />
              <StatCard
                label="Ready to dispatch"
                value={formatNumber(snapshot.readyToDispatch)}
                hint="Packed, waiting for pickup"
                href={href('orders', '/admin/orders?status=packed') ?? href('dispatch', '/admin/dispatch')}
                tone={snapshot.readyToDispatch > 0 ? 'info' : 'neutral'}
              />
              <StatCard
                label="In transit"
                value={formatNumber(snapshot.inTransit)}
                hint="Dispatched, not yet delivered"
                href={href('orders', '/admin/orders?status=dispatched')}
              />
              <StatCard
                label="Open returns"
                value={formatNumber(snapshot.returnsOpen)}
                href={href('orders', '/admin/returns')}
                tone={snapshot.returnsOpen > 0 ? 'warning' : 'neutral'}
              />
            </>
          ) : null}
          {access.customers ? (
            <StatCard
              label="B2B applications"
              value={formatNumber(snapshot.b2bPending)}
              hint="Waiting for approval"
              href="/admin/customers/b2b"
              tone={snapshot.b2bPending > 0 ? 'warning' : 'neutral'}
            />
          ) : null}
        </Section>
      ) : null}

      {charts ? (
        <>
          {charts.truncated ? (
            <Alert tone="warning" className="mb-4">
              This period has more orders than the dashboard loads at once, so the charts are incomplete. Pick
              a shorter period or use Reports for exact figures.
            </Alert>
          ) : null}
          <div className="mb-4 grid gap-4 lg:grid-cols-3">
            <Panel
              className="lg:col-span-2"
              title={charts.granularity === 'day' ? 'Sales by day' : 'Sales by month'}
              description={`Order value incl. GST of confirmed orders · ${formatINR(charts.salesTotal)} in total`}
            >
              {charts.salesTotal > 0 ? (
                <SalesChart
                  data={charts.sales}
                  summary={`Sales ${charts.granularity === 'day' ? 'by day' : 'by month'} for ${period.label}: ${formatINR(charts.salesTotal)} in total, B2B ${formatINR(charts.channels.b2b.amount)}, D2C ${formatINR(charts.channels.d2c.amount)}.`}
                />
              ) : (
                <NoData>No confirmed orders in this period.</NoData>
              )}
            </Panel>
            <Panel title="B2B vs D2C" description="Share of sales in this period">
              {charts.salesTotal > 0 ? (
                <ChannelSplit split={charts.channels} />
              ) : (
                <NoData>Nothing to split yet.</NoData>
              )}
            </Panel>
          </div>
        </>
      ) : null}

      {charts || enquirySources ? (
        <div className="mb-4 grid gap-4 lg:grid-cols-3">
          {charts ? (
            <>
              <Panel title="Top products" description="By revenue (taxable value)">
                {charts.topProducts.length > 0 ? (
                  <RankedBars
                    items={charts.topProducts}
                    format="inr"
                    secondaryUnit="pcs"
                    summary={`Top products by revenue: ${charts.topProducts
                      .map((p) => `${p.label} ${formatINR(p.value)}`)
                      .join(', ')}.`}
                  />
                ) : (
                  <NoData>No products sold in this period.</NoData>
                )}
              </Panel>
              <Panel title="Top states" description="By order value, from the shipping address">
                {charts.topStates.length > 0 ? (
                  <RankedBars
                    items={charts.topStates}
                    format="inr"
                    secondaryUnit="orders"
                    summary={`Top states by order value: ${charts.topStates
                      .map((s) => `${s.label} ${formatINR(s.value)}`)
                      .join(', ')}.`}
                  />
                ) : (
                  <NoData>No deliveries to show yet.</NoData>
                )}
              </Panel>
            </>
          ) : null}
          {enquirySources ? (
            <Panel title="Enquiry sources" description="UTM source, or the form / page when untagged">
              {enquirySources.length > 0 ? (
                <RankedBars
                  items={enquirySources}
                  format="count"
                  summary={`Enquiries by source: ${enquirySources.map((s) => `${s.label} ${s.value}`).join(', ')}.`}
                />
              ) : (
                <NoData>No enquiries in this period.</NoData>
              )}
            </Panel>
          ) : null}
        </div>
      ) : null}

      {lowStock ? (
        <Panel
          title="Low-stock alerts"
          description={`Ready-stock variants with ${lowStock.threshold} or fewer pieces (made-to-order products are skipped)`}
          actions={
            lowStock.total > 0 ? (
              <Link
                href="/admin/inventory?stock=low"
                className="text-sm font-semibold text-brand-strong hover:underline"
              >
                View all {lowStock.total}
              </Link>
            ) : null
          }
          padded={lowStock.rows.length === 0}
        >
          {lowStock.rows.length === 0 ? (
            <NoData>All ready-stock variants are above the threshold.</NoData>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Variant</TableHead>
                  <TableHead>SKU</TableHead>
                  <TableHead className="text-right">In stock</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lowStock.rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <Link href={`/admin/products/${row.productId}`} className="font-medium hover:underline">
                        {row.productName}
                      </Link>
                    </TableCell>
                    <TableCell>{row.variant}</TableCell>
                    <TableCell className="font-mono text-xs">{row.sku}</TableCell>
                    <TableCell className="text-right">
                      <Badge variant={row.stock === 0 ? 'danger' : 'warning'}>
                        {row.stock === 0 ? 'Out of stock' : `${row.stock} left`}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>
      ) : null}
    </>
  );
}
