import { ExternalLink, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { DispatchQueue } from '@/components/admin/dispatch/DispatchQueue';
import { ManualShipmentDialog } from '@/components/admin/dispatch/ManualShipmentDialog';
import { DialogForm } from '@/components/admin/orders/DialogForm';
import { AddressFields, SelectField, TextareaField } from '@/components/admin/orders/fields';
import { FilterBar, OrderStatusBadge, PageHeader, Panel, ToneBadge } from '@/components/admin/ui';
import { ActionButton, ActionForm, SubmitButton } from '@/components/forms/ActionForm';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getDispatchData, type ShipmentRow } from '@/lib/admin/dispatch';
import {
  createShipmentsAction,
  markDispatchedAction,
  syncAllTrackingAction,
  syncTrackingAction,
  trackingUpdateAction,
} from '@/lib/admin/dispatch-actions';
import { param, withParams, type SearchParams } from '@/lib/admin/list';
import { correctAddressAction } from '@/lib/admin/orders-actions';
import { requirePermission } from '@/lib/auth/session';
import type { StatusTone } from '@/lib/orders/state-machine';
import { fallbackTrackingUrl } from '@/lib/shipping/provider';
import { cn, formatDate } from '@/lib/utils';
import { formatAddress } from '@/lib/validation/india';
import type { Enums } from '@/types/database';

export const metadata = { title: 'Dispatch' };

const TABS = ['ready', 'transit', 'exceptions'] as const;
type Tab = (typeof TABS)[number];

const SHIPMENT_TONE: Partial<Record<Enums<'shipment_status'>, StatusTone>> = {
  in_transit: 'info',
  out_for_delivery: 'info',
  delivery_failed: 'danger',
  rto_initiated: 'danger',
  rto_delivered: 'danger',
};
const SHIPMENT_LABEL: Partial<Record<Enums<'shipment_status'>, string>> = {
  in_transit: 'In transit',
  out_for_delivery: 'Out for delivery',
  delivery_failed: 'Delivery failed',
  rto_initiated: 'RTO in progress',
  rto_delivered: 'Returned to us',
};

function Carrier({ row }: { row: ShipmentRow }) {
  const s = row.shipment;
  const url = s.tracking_url ?? fallbackTrackingUrl(s.courier, s.awb);
  const label =
    s.mode === 'transport'
      ? `${s.transporter_name ?? 'Transport'} · LR ${s.lr_number ?? '—'}`
      : `${s.courier ?? 'Courier'} · ${s.awb ?? '—'}`;
  return (
    <>
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-medium underline-offset-4 hover:underline"
        >
          {label}
          <ExternalLink className="size-3" aria-hidden="true" />
        </a>
      ) : (
        <span className="font-medium">{label}</span>
      )}
      <p className="text-xs text-muted-foreground">
        {s.shipped_at ? `Shipped ${formatDate(s.shipped_at, 'en', 'short')}` : 'Not shipped'}
        {s.eway_bill_number ? ` · EWB ${s.eway_bill_number}` : ''}
      </p>
    </>
  );
}

function OrderCell({ row }: { row: ShipmentRow }) {
  return (
    <>
      <Link
        href={`/admin/orders/${row.orderId}`}
        className="font-semibold underline-offset-4 hover:underline"
      >
        {row.orderNumber}
      </Link>
      <p className="text-xs text-muted-foreground">
        {row.customer} · {row.destination}
      </p>
    </>
  );
}

/** One-click manual tracking update (with an optional reason dialog for failures). */
function Update({
  row,
  status,
  label,
  confirm,
  variant = 'outline',
}: {
  row: ShipmentRow;
  status: string;
  label: string;
  confirm: string;
  variant?: 'outline' | 'secondary' | 'ghost';
}) {
  return (
    <ActionForm action={trackingUpdateAction} confirm={confirm}>
      <input type="hidden" name="shipment_id" value={row.shipment.id} />
      <input type="hidden" name="status" value={status} />
      <SubmitButton size="sm" variant={variant}>
        {label}
      </SubmitButton>
    </ActionForm>
  );
}

function AddressDialog({ row }: { row: ShipmentRow }) {
  return (
    <DialogForm
      trigger="Correct address"
      triggerVariant="ghost"
      title={`Correct the address of ${row.orderNumber}`}
      description={row.address ? `Current: ${row.address.name}, ${formatAddress(row.address)}` : undefined}
      action={correctAddressAction}
      submitLabel="Save address"
      wide
    >
      <input type="hidden" name="order_id" value={row.orderId} />
      <input type="hidden" name="area" value="dispatch" />
      <AddressFields defaults={row.address} />
    </DialogForm>
  );
}

export default async function DispatchPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('dispatch');
  const sp = await searchParams;
  const q = param(sp, 'q');
  const requested = param(sp, 'tab');
  const tab: Tab = TABS.includes(requested as Tab) ? (requested as Tab) : 'ready';
  const { provider, ready, transit, exceptions } = await getDispatchData(q);

  const tabs: Array<{ id: Tab; label: string; count: number }> = [
    { id: 'ready', label: 'Ready to dispatch', count: ready.length },
    { id: 'transit', label: 'In transit', count: transit.length },
    { id: 'exceptions', label: 'Failed delivery & RTO', count: exceptions.length },
  ];

  return (
    <>
      <PageHeader
        title="Dispatch"
        description={
          provider.automated
            ? `Courier API connected: ${provider.name}. Create shipments in bulk, print labels and invoices together, then mark the orders dispatched.`
            : 'Record the courier and AWB (or the transporter and LR number) for each order, print invoices and packing slips together, then mark the orders dispatched.'
        }
        actions={
          tab === 'transit' && provider.automated ? (
            <ActionButton action={syncAllTrackingAction} variant="outline" size="sm">
              <RefreshCw aria-hidden="true" />
              Sync all tracking
            </ActionButton>
          ) : null
        }
      />

      <nav
        aria-label="Dispatch views"
        className="mb-4 flex flex-wrap gap-1 rounded-lg bg-foreground/[0.06] p-1"
      >
        {tabs.map((item) => (
          <Link
            key={item.id}
            href={`/admin/dispatch${withParams(sp, { tab: item.id === 'ready' ? undefined : item.id })}`}
            aria-current={tab === item.id ? 'page' : undefined}
            className={cn(
              'inline-flex min-h-10 items-center gap-2 rounded-md px-4 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground',
              tab === item.id && 'bg-card text-foreground shadow-soft',
            )}
          >
            {item.label}
            <span
              className={cn(
                'rounded-full px-2 text-xs tabular-nums',
                item.id === 'exceptions' && item.count > 0 ? 'bg-red-100 text-red-900' : 'bg-foreground/10',
              )}
            >
              {item.count}
            </span>
          </Link>
        ))}
      </nav>

      <FilterBar q={q} placeholder="Order number">
        {tab !== 'ready' ? <input type="hidden" name="tab" value={tab} /> : null}
        {q ? (
          <Button asChild variant="ghost" size="sm" className="h-10">
            <Link href={`/admin/dispatch${tab === 'ready' ? '' : `?tab=${tab}`}`}>Clear</Link>
          </Button>
        ) : null}
      </FilterBar>

      {tab === 'ready' ? (
        ready.length === 0 ? (
          <EmptyState
            title={q ? 'No ready order matches' : 'Nothing is waiting to be dispatched'}
            description="Packed orders and confirmed ready-stock retail orders appear here."
          />
        ) : (
          <DispatchQueue orders={ready} automated={provider.automated} providerName={provider.name} />
        )
      ) : null}

      {tab === 'transit' ? (
        transit.length === 0 ? (
          <EmptyState title="Nothing in transit" />
        ) : (
          <Panel padded={false}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Order</TableHead>
                  <TableHead>Carrier</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last update</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {transit.map((row) => (
                  <TableRow key={row.shipment.id}>
                    <TableCell>
                      <OrderCell row={row} />
                    </TableCell>
                    <TableCell>
                      <Carrier row={row} />
                    </TableCell>
                    <TableCell>
                      <ToneBadge tone={SHIPMENT_TONE[row.shipment.status] ?? 'neutral'}>
                        {SHIPMENT_LABEL[row.shipment.status] ?? row.shipment.status}
                      </ToneBadge>
                    </TableCell>
                    <TableCell className="max-w-[16rem] text-xs">
                      {row.lastEvent ? (
                        <>
                          <p>{[row.lastEvent.status, row.lastEvent.location].filter(Boolean).join(' · ')}</p>
                          <p className="text-muted-foreground">
                            {formatDate(row.lastEvent.at, 'en', 'datetime')}
                          </p>
                        </>
                      ) : (
                        <span className="text-muted-foreground">No tracking events yet</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {provider.automated && row.shipment.awb && row.shipment.provider === provider.name ? (
                          <ActionButton
                            action={syncTrackingAction.bind(null, row.shipment.id)}
                            variant="ghost"
                            size="sm"
                          >
                            <RefreshCw aria-hidden="true" />
                            Sync
                          </ActionButton>
                        ) : null}
                        <Update
                          row={row}
                          status="delivered"
                          label="Delivered"
                          variant="secondary"
                          confirm={`Mark ${row.orderNumber} as delivered? The customer is notified.`}
                        />
                        <DialogForm
                          trigger="Problem"
                          triggerVariant="ghost"
                          title={`Delivery problem · ${row.orderNumber}`}
                          description="Record what the courier reported. The order moves to “Failed delivery & RTO”."
                          action={trackingUpdateAction}
                          submitLabel="Save"
                        >
                          <input type="hidden" name="shipment_id" value={row.shipment.id} />
                          <SelectField
                            name="status"
                            label="What happened"
                            required
                            options={[
                              { value: 'delivery_failed', label: 'Delivery attempt failed' },
                              { value: 'rto_initiated', label: 'Courier is returning it (RTO initiated)' },
                            ]}
                          />
                          <TextareaField
                            name="reason"
                            label="Reason from the courier"
                            required
                            placeholder="e.g. Customer not reachable, wrong address, refused"
                          />
                        </DialogForm>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>
        )
      ) : null}

      {tab === 'exceptions' ? (
        exceptions.length === 0 ? (
          <EmptyState title="No failed deliveries or returns to origin" />
        ) : (
          <ul className="space-y-3">
            {exceptions.map((row) => {
              const status = row.shipment.status;
              const order = {
                id: row.orderId,
                orderNumber: row.orderNumber,
                total: row.total,
                weightGrams: row.weightGrams,
                destination: row.destination,
              };
              return (
                <li key={row.shipment.id} className="rounded-xl border border-border bg-card p-4 shadow-soft">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 text-sm">
                      <OrderCell row={row} />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <OrderStatusBadge status={row.orderStatus} />
                      <ToneBadge tone="danger">{SHIPMENT_LABEL[status] ?? status}</ToneBadge>
                    </div>
                  </div>
                  <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <Carrier row={row} />
                    </div>
                    <div>
                      <p className="font-medium text-destructive">
                        {row.shipment.rto_reason ?? row.shipment.failure_reason ?? 'No reason recorded'}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {row.address
                          ? `${row.address.name}, ${formatAddress(row.address)} · ${row.address.phone}`
                          : 'No address'}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
                    {status === 'delivery_failed' ? (
                      <>
                        <AddressDialog row={row} />
                        <Update
                          row={row}
                          status="in_transit"
                          label="Re-attempt requested"
                          confirm="Have you asked the courier to attempt delivery again? The shipment goes back to In transit."
                        />
                        <DialogForm
                          trigger="RTO initiated"
                          title={`Return to origin · ${row.orderNumber}`}
                          description="The courier is bringing the parcel back to the factory."
                          action={trackingUpdateAction}
                          submitLabel="Mark RTO initiated"
                        >
                          <input type="hidden" name="shipment_id" value={row.shipment.id} />
                          <input type="hidden" name="status" value="rto_initiated" />
                          <TextareaField
                            name="reason"
                            label="Reason"
                            required
                            defaultValue={row.shipment.failure_reason ?? ''}
                          />
                        </DialogForm>
                        <Update
                          row={row}
                          status="delivered"
                          label="Delivered after all"
                          variant="ghost"
                          confirm={`Mark ${row.orderNumber} as delivered?`}
                        />
                      </>
                    ) : null}
                    {status === 'rto_initiated' ? (
                      <>
                        <Update
                          row={row}
                          status="rto_delivered"
                          label="Parcel received back"
                          variant="secondary"
                          confirm="Has the parcel physically come back to the factory?"
                        />
                        <Update
                          row={row}
                          status="delivered"
                          label="Delivered after all"
                          variant="ghost"
                          confirm={`Mark ${row.orderNumber} as delivered?`}
                        />
                      </>
                    ) : null}
                    {status === 'rto_delivered' ? (
                      row.redispatch ? (
                        <>
                          <p className="mr-2 text-sm">
                            New shipment:{' '}
                            <span className="font-medium">
                              {row.redispatch.mode === 'transport'
                                ? `${row.redispatch.transporter ?? 'Transport'} · LR ${row.redispatch.lrNumber ?? '—'}`
                                : `${row.redispatch.courier ?? 'Courier'} · ${row.redispatch.awb ?? 'AWB pending'}`}
                            </span>
                          </p>
                          <ActionButton
                            action={markDispatchedAction.bind(null, [row.redispatch.id])}
                            size="sm"
                            variant="brand"
                            confirm={`Mark ${row.orderNumber} as dispatched again and notify the customer?`}
                          >
                            Mark dispatched
                          </ActionButton>
                        </>
                      ) : (
                        <>
                          <AddressDialog row={row} />
                          <ManualShipmentDialog
                            order={order}
                            trigger="Re-dispatch (enter shipment)"
                            triggerVariant="secondary"
                            defaultMode={row.shipment.mode}
                          />
                          {provider.automated ? (
                            <ActionButton
                              action={createShipmentsAction.bind(null, [
                                {
                                  orderId: row.orderId,
                                  weightGrams: Math.max(row.weightGrams, 100),
                                  // same box as the returned parcel when the courier recorded it
                                  ...boxOf(row),
                                },
                              ])}
                              size="sm"
                              variant="outline"
                              confirm={`Create a new ${provider.name} shipment for ${row.orderNumber}?`}
                            >
                              Re-dispatch with {provider.name}
                            </ActionButton>
                          ) : null}
                          <Button asChild variant="ghost" size="sm">
                            <Link href={`/admin/orders/${row.orderId}`}>Cancel / refund on the order</Link>
                          </Button>
                        </>
                      )
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )
      ) : null}
    </>
  );
}

function boxOf(row: ShipmentRow): { l: number; b: number; h: number } {
  const d = row.shipment.dimensions;
  const side = (key: 'l' | 'b' | 'h', fallback: number) => {
    const value = d && typeof d === 'object' && !Array.isArray(d) ? Number(d[key]) : NaN;
    return Number.isFinite(value) && value > 0 ? value : fallback;
  };
  return { l: side('l', 30), b: side('b', 25), h: side('h', 10) };
}
