'use client';

import { Printer, Truck } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/misc';
import { toast } from '@/components/ui/toaster';
import type { ReadyOrder } from '@/lib/admin/dispatch';
import { batchLabelsAction, createShipmentsAction, markDispatchedAction } from '@/lib/admin/dispatch-actions';
import { cn, formatDate, formatINR, type ActionResult } from '@/lib/utils';
import { ManualShipmentDialog } from './ManualShipmentDialog';

type Parcel = { weight: string; l: string; b: string; h: string };

/** Editable starting point: a folded garment is roughly 2 cm thick in a 30 × 25 cm carton. */
function defaultParcel(order: ReadyOrder): Parcel {
  return {
    weight: String(Math.max(order.weightGrams, 100)),
    l: '30',
    b: '25',
    h: String(Math.min(60, Math.max(5, order.pieces * 2))),
  };
}

const numberInput =
  'h-8 rounded border border-input bg-card px-1.5 text-right text-xs tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40';

/**
 * "Ready to dispatch" queue with bulk actions:
 *   courier API  → create shipments (weight / box editable) → schedule pickup + labels & manifest
 *   any courier  → print invoices + packing slips in one PDF → mark dispatched
 *   manual / transport → per-order dialog (courier + AWB, or transporter + LR + e-way bill)
 */
export function DispatchQueue({
  orders,
  automated,
  providerName,
}: {
  orders: ReadyOrder[];
  automated: boolean;
  providerName: string;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [parcels, setParcels] = useState<Record<string, Parcel>>({});
  const [docs, setDocs] = useState<{ labelUrl: string | null; manifestUrl: string | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // selection only counts rows that are still in the queue after a refresh
  const chosen = orders.filter((order) => selected.has(order.id));
  const toCreate = chosen.filter((order) => !order.shipment);
  const toShip = chosen.filter((order) => order.shipment);
  const allSelected = orders.length > 0 && chosen.length === orders.length;
  const parcelOf = (order: ReadyOrder) => parcels[order.id] ?? defaultParcel(order);

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const setParcel = (order: ReadyOrder, patch: Partial<Parcel>) =>
    setParcels((current) => ({ ...current, [order.id]: { ...parcelOf(order), ...patch } }));

  function run<T>(key: string, action: () => Promise<ActionResult<T>>, onDone?: (data: T) => void) {
    if (busy) return;
    setBusy(key);
    startTransition(async () => {
      let result: ActionResult<T>;
      try {
        result = await action();
      } catch {
        result = { ok: false, error: 'Something went wrong. Please try again.' };
      }
      setBusy(null);
      if (result.ok) {
        if (result.message) toast.success(result.message);
        onDone?.(result.data);
      } else {
        toast.error(result.error);
      }
      router.refresh();
    });
  }

  const createShipments = () =>
    run('create', () =>
      createShipmentsAction(
        toCreate.map((order) => {
          const parcel = parcelOf(order);
          return {
            orderId: order.id,
            weightGrams: Number(parcel.weight),
            l: Number(parcel.l),
            b: Number(parcel.b),
            h: Number(parcel.h),
          };
        }),
      ),
    );

  const dispatch = (list: ReadyOrder[]) => {
    const unpaid = list.filter((order) => order.balanceDue > 0 && !order.cod);
    const warning = unpaid.length
      ? `\n\nBalance still due on: ${unpaid.map((o) => `${o.orderNumber} (${formatINR(o.balanceDue)})`).join(', ')}.`
      : '';
    if (
      !window.confirm(
        `Mark ${list.length} order${list.length === 1 ? '' : 's'} as dispatched and notify the customer${list.length === 1 ? '' : 's'}?${warning}`,
      )
    )
      return;
    run(
      'dispatch',
      () => markDispatchedAction(list.map((order) => order.shipment!.id)),
      () => setSelected(new Set()),
    );
  };

  const printHref = `/api/admin/print?ids=${chosen.map((order) => order.id).join(',')}&docs=invoice,slip`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3 shadow-soft">
        <p className="mr-auto text-sm font-medium" aria-live="polite">
          {chosen.length === 0 ? 'Select orders to work on them together' : `${chosen.length} selected`}
        </p>
        {automated ? (
          <>
            <Button
              type="button"
              size="sm"
              disabled={toCreate.length === 0}
              loading={busy === 'create'}
              onClick={createShipments}
            >
              <Truck aria-hidden="true" />
              Create shipments{toCreate.length ? ` (${toCreate.length})` : ''}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={toShip.length === 0}
              loading={busy === 'labels'}
              onClick={() =>
                run('labels', () => batchLabelsAction(toShip.map((order) => order.shipment!.id)), setDocs)
              }
            >
              Schedule pickup, labels &amp; manifest{toShip.length ? ` (${toShip.length})` : ''}
            </Button>
          </>
        ) : null}
        {chosen.length > 0 ? (
          <Button asChild size="sm" variant="outline">
            <a href={printHref} target="_blank" rel="noopener">
              <Printer aria-hidden="true" />
              Print invoices + packing slips ({chosen.length})
            </a>
          </Button>
        ) : (
          <Button type="button" size="sm" variant="outline" disabled>
            <Printer aria-hidden="true" />
            Print invoices + packing slips
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="brand"
          disabled={toShip.length === 0}
          loading={busy === 'dispatch'}
          onClick={() => dispatch(toShip)}
        >
          Mark dispatched{toShip.length ? ` (${toShip.length})` : ''}
        </Button>
      </div>

      {docs ? (
        <Alert tone="success" title="Pickup scheduled" role="status">
          <span className="flex flex-wrap gap-x-5 gap-y-1">
            {docs.labelUrl ? (
              <a
                href={docs.labelUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold underline underline-offset-4"
              >
                Print labels
              </a>
            ) : null}
            {docs.manifestUrl ? (
              <a
                href={docs.manifestUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold underline underline-offset-4"
              >
                Print manifest
              </a>
            ) : null}
          </span>
        </Alert>
      ) : null}

      {!automated ? (
        <p className="text-xs text-muted-foreground">
          No courier API is connected (provider: {providerName}). Use “Enter shipment” on each order to record
          the courier and AWB, or the transporter and LR number.
        </p>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-soft">
        <table className="w-full min-w-[60rem] text-sm">
          <caption className="sr-only">Orders ready to dispatch</caption>
          <thead className="border-b border-border text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="w-10 px-3 py-2.5">
                <input
                  type="checkbox"
                  className="size-4 accent-[rgb(var(--ink-900))]"
                  aria-label="Select all orders"
                  checked={allSelected}
                  onChange={() =>
                    setSelected(allSelected ? new Set() : new Set(orders.map((order) => order.id)))
                  }
                />
              </th>
              <th scope="col" className="px-3 py-2.5">
                Order
              </th>
              <th scope="col" className="px-3 py-2.5">
                Ship to
              </th>
              <th scope="col" className="px-3 py-2.5 text-right">
                Pieces
              </th>
              <th scope="col" className="px-3 py-2.5">
                Payment
              </th>
              <th scope="col" className="px-3 py-2.5">
                {automated ? 'Weight (g) · L × B × H (cm)' : 'Weight'}
              </th>
              <th scope="col" className="px-3 py-2.5">
                Shipment
              </th>
              <th scope="col" className="px-3 py-2.5">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => {
              const parcel = parcelOf(order);
              const isSelected = selected.has(order.id);
              return (
                <tr
                  key={order.id}
                  className={cn('border-b border-border last:border-0', isSelected && 'bg-foreground/[0.04]')}
                >
                  <td className="px-3 py-3 align-top">
                    <input
                      type="checkbox"
                      className="size-4 accent-[rgb(var(--ink-900))]"
                      aria-label={`Select ${order.orderNumber}`}
                      checked={isSelected}
                      onChange={() => toggle(order.id)}
                    />
                  </td>
                  <td className="px-3 py-3 align-top">
                    <Link
                      href={`/admin/orders/${order.id}`}
                      className="font-semibold underline-offset-4 hover:underline"
                    >
                      {order.orderNumber}
                    </Link>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                      <Badge variant={order.channel === 'b2b' ? 'default' : 'outline'}>
                        {order.channel === 'b2b' ? 'B2B' : 'D2C'}
                      </Badge>
                      {order.status === 'confirmed' ? 'Ready stock' : 'Packed'}
                    </p>
                    {order.expectedDispatch ? (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Promised {formatDate(order.expectedDispatch, 'en', 'short')}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 align-top">
                    <p className="font-medium">{order.customer}</p>
                    <p className="text-xs text-muted-foreground">
                      {order.destination}
                      {order.pincode ? ` · ${order.pincode}` : ''}
                    </p>
                  </td>
                  <td className="px-3 py-3 text-right align-top tabular-nums">{order.pieces}</td>
                  <td className="px-3 py-3 align-top">
                    <p className="tabular-nums">{formatINR(order.total)}</p>
                    {order.cod ? (
                      <Badge variant="warning">COD · collect {formatINR(order.balanceDue)}</Badge>
                    ) : order.balanceDue > 0 ? (
                      <Badge variant="danger">Balance due {formatINR(order.balanceDue)}</Badge>
                    ) : (
                      <Badge variant="success">Paid</Badge>
                    )}
                  </td>
                  <td className="px-3 py-3 align-top">
                    {automated && !order.shipment ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={10}
                          className={cn(numberInput, 'w-20')}
                          aria-label={`${order.orderNumber} weight in grams`}
                          value={parcel.weight}
                          onChange={(e) => setParcel(order, { weight: e.target.value })}
                        />
                        <span className="text-muted-foreground">·</span>
                        {(['l', 'b', 'h'] as const).map((dim) => (
                          <input
                            key={dim}
                            type="number"
                            min={1}
                            className={cn(numberInput, 'w-12')}
                            aria-label={`${order.orderNumber} ${dim === 'l' ? 'length' : dim === 'b' ? 'breadth' : 'height'} in cm`}
                            value={parcel[dim]}
                            onChange={(e) => setParcel(order, { [dim]: e.target.value })}
                          />
                        ))}
                      </div>
                    ) : (
                      <span className="tabular-nums">{(order.weightGrams / 1000).toFixed(2)} kg</span>
                    )}
                  </td>
                  <td className="px-3 py-3 align-top text-xs">
                    {order.shipment ? (
                      <>
                        <p className="font-medium">
                          {order.shipment.mode === 'transport'
                            ? `${order.shipment.transporter ?? 'Transport'} · LR ${order.shipment.lrNumber ?? '—'}`
                            : `${order.shipment.courier ?? 'Courier'} · ${order.shipment.awb ?? 'AWB pending'}`}
                        </p>
                        <p className="capitalize text-muted-foreground">
                          {order.shipment.status.replace(/_/g, ' ')}
                        </p>
                        {order.shipment.labelUrl ? (
                          <a
                            href={order.shipment.labelUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-brand-strong underline-offset-4 hover:underline"
                          >
                            Print label
                          </a>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-muted-foreground">Not created</span>
                    )}
                  </td>
                  <td className="px-3 py-3 align-top">
                    <div className="flex justify-end">
                      {order.shipment ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={Boolean(busy)}
                          onClick={() => dispatch([order])}
                        >
                          Mark dispatched
                        </Button>
                      ) : (
                        <ManualShipmentDialog
                          order={order}
                          trigger={automated ? 'Manual / transport' : 'Enter shipment'}
                          triggerVariant={automated ? 'ghost' : 'secondary'}
                          defaultMode={order.channel === 'b2b' ? 'transport' : 'courier'}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
