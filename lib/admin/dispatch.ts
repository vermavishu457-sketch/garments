import 'server-only';

import { ilikeTerm } from '@/lib/admin/list';
import { customerOf, parseAddress, profileMap } from '@/lib/admin/orders';
import type { OrderStatus } from '@/lib/orders/state-machine';
import { getShippingProvider, type TrackingEvent } from '@/lib/shipping/provider';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import type { Enums, Json, Tables } from '@/types/database';

/** Read side of the dispatch screen: ready queue, in transit, delivery failures / RTO. */
type ShipmentStatus = Enums<'shipment_status'>;

/** Shipment created but not yet handed to the courier / transporter. */
export const OPEN_SHIPMENT: ShipmentStatus[] = ['pending', 'label_created', 'pickup_scheduled'];
export const TRANSIT_SHIPMENT: ShipmentStatus[] = ['in_transit', 'out_for_delivery'];
export const EXCEPTION_SHIPMENT: ShipmentStatus[] = ['delivery_failed', 'rto_initiated', 'rto_delivered'];

/** Variants default to 250 g in the schema; used when a line has no variant (custom B2B lines). */
const FALLBACK_PIECE_GRAMS = 250;

export type ShipmentLite = {
  id: string;
  mode: Enums<'shipment_mode'>;
  status: ShipmentStatus;
  courier: string | null;
  awb: string | null;
  transporter: string | null;
  lrNumber: string | null;
  labelUrl: string | null;
  trackingUrl: string | null;
  provider: string | null;
};

export type ReadyOrder = {
  id: string;
  orderNumber: string;
  channel: Enums<'sales_channel'>;
  status: OrderStatus;
  customer: string;
  phone: string | null;
  destination: string;
  pincode: string | null;
  address: ReturnType<typeof parseAddress>;
  pieces: number;
  weightGrams: number;
  total: number;
  balanceDue: number;
  cod: boolean;
  invoiceNumber: string | null;
  expectedDispatch: string | null;
  createdAt: string;
  /** shipment waiting for hand-over, if one was already created */
  shipment: ShipmentLite | null;
};

export type ShipmentRow = {
  shipment: Tables<'shipments'>;
  orderId: string;
  orderNumber: string;
  orderStatus: OrderStatus;
  customer: string;
  phone: string | null;
  destination: string;
  address: ReturnType<typeof parseAddress>;
  total: number;
  weightGrams: number;
  lastEvent: TrackingEvent | null;
  /** a new shipment created for re-dispatch after RTO, waiting for hand-over */
  redispatch: ShipmentLite | null;
};

export type DispatchData = {
  provider: { name: string; automated: boolean };
  ready: ReadyOrder[];
  transit: ShipmentRow[];
  exceptions: ShipmentRow[];
};

const ORDER_COLUMNS =
  'id, order_number, channel, status, total, balance_due, payment_method, gst_invoice_number, expected_dispatch_date, created_at, user_id, guest_name, guest_email, guest_phone, shipping_address';

function lite(s: Tables<'shipments'>): ShipmentLite {
  return {
    id: s.id,
    mode: s.mode,
    status: s.status,
    courier: s.courier,
    awb: s.awb,
    transporter: s.transporter_name,
    lrNumber: s.lr_number,
    labelUrl: s.label_url,
    trackingUrl: s.tracking_url,
    provider: s.provider,
  };
}

function lastEvent(events: Json): TrackingEvent | null {
  if (!Array.isArray(events) || events.length === 0) return null;
  const parsed = events
    .filter(
      (e): e is { [key: string]: Json | undefined } =>
        typeof e === 'object' && e !== null && !Array.isArray(e),
    )
    .map((e) => ({
      at: typeof e.at === 'string' ? e.at : '',
      status: typeof e.status === 'string' ? e.status : '',
      location: typeof e.location === 'string' ? e.location : null,
      description: typeof e.description === 'string' ? e.description : null,
    }))
    .filter((e) => e.at);
  return parsed.sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
}

function destinationOf(address: ReturnType<typeof parseAddress>): string {
  return [address?.city, address?.state].filter(Boolean).join(', ') || '—';
}

/** Pieces + packed weight per order, from the variants' weights. */
async function loadFor(orderIds: string[]) {
  const pieces = new Map<string, number>();
  const weight = new Map<string, number>();
  const madeToOrder = new Set<string>();
  if (orderIds.length === 0) return { pieces, weight, madeToOrder };
  const supabase = createAdminClient();
  const { data: items } = await supabase
    .from('order_items')
    .select('order_id, qty, variant_id, product_id')
    .in('order_id', orderIds);
  const variantIds = [
    ...new Set((items ?? []).map((i) => i.variant_id).filter((v): v is string => Boolean(v))),
  ];
  const productIds = [
    ...new Set((items ?? []).map((i) => i.product_id).filter((v): v is string => Boolean(v))),
  ];
  const [variants, products] = await Promise.all([
    variantIds.length
      ? supabase.from('product_variants').select('id, weight_grams').in('id', variantIds)
      : Promise.resolve({ data: [] as Array<{ id: string; weight_grams: number }> }),
    productIds.length
      ? supabase.from('products').select('id, made_to_order').in('id', productIds)
      : Promise.resolve({ data: [] as Array<{ id: string; made_to_order: boolean }> }),
  ]);
  const grams = new Map((variants.data ?? []).map((v) => [v.id, v.weight_grams]));
  const mto = new Set((products.data ?? []).filter((p) => p.made_to_order).map((p) => p.id));
  for (const item of items ?? []) {
    pieces.set(item.order_id, (pieces.get(item.order_id) ?? 0) + item.qty);
    const each = (item.variant_id && grams.get(item.variant_id)) || FALLBACK_PIECE_GRAMS;
    weight.set(item.order_id, (weight.get(item.order_id) ?? 0) + each * item.qty);
    if (item.product_id && mto.has(item.product_id)) madeToOrder.add(item.order_id);
  }
  return { pieces, weight, madeToOrder };
}

export async function getDispatchData(q?: string): Promise<DispatchData> {
  const provider = await getShippingProvider();
  const empty: DispatchData = {
    provider: { name: provider.name, automated: provider.automated },
    ready: [],
    transit: [],
    exceptions: [],
  };
  if (!isAdminClientConfigured()) return empty;
  const supabase = createAdminClient();
  const term = q ? ilikeTerm(q) : null;

  // "Ready": packed orders, plus confirmed retail orders of ready stock (nothing to manufacture).
  let packedQuery = supabase.from('orders').select(ORDER_COLUMNS).eq('status', 'packed');
  let confirmedQuery = supabase
    .from('orders')
    .select(ORDER_COLUMNS)
    .eq('status', 'confirmed')
    .eq('channel', 'd2c');
  if (term) {
    packedQuery = packedQuery.ilike('order_number', term);
    confirmedQuery = confirmedQuery.ilike('order_number', term);
  }
  let movingQuery = supabase
    .from('shipments')
    .select(`*, orders!inner(${ORDER_COLUMNS})`)
    .in('status', [...TRANSIT_SHIPMENT, ...EXCEPTION_SHIPMENT])
    .not('orders.status', 'in', '(delivered,cancelled,refunded)');
  if (term) movingQuery = movingQuery.ilike('orders.order_number', term);

  const [packed, confirmed, moving] = await Promise.all([
    packedQuery.order('created_at').limit(300),
    confirmedQuery.order('created_at').limit(300),
    movingQuery.order('shipped_at', { ascending: true, nullsFirst: false }).limit(400),
  ]);
  if (moving.error) console.error('[admin/dispatch] shipments failed', moving.error);

  const candidates = [...(packed.data ?? []), ...(confirmed.data ?? [])];
  const movingRows = moving.data ?? [];
  const allOrderIds = [...new Set([...candidates.map((o) => o.id), ...movingRows.map((s) => s.order_id)])];

  const [{ pieces, weight, madeToOrder }, jobs, shipments, people] = await Promise.all([
    loadFor(allOrderIds),
    allOrderIds.length
      ? supabase.from('production_jobs').select('order_id').in('order_id', allOrderIds)
      : Promise.resolve({ data: [] as Array<{ order_id: string }> }),
    allOrderIds.length
      ? supabase
          .from('shipments')
          .select('*')
          .in('order_id', allOrderIds)
          .neq('status', 'cancelled')
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [] as Tables<'shipments'>[] }),
    profileMap([...candidates.map((o) => o.user_id), ...movingRows.map((s) => s.orders.user_id)]),
  ]);
  const hasJob = new Set((jobs.data ?? []).map((j) => j.order_id));
  /** newest first */
  const byOrder = new Map<string, Tables<'shipments'>[]>();
  for (const s of shipments.data ?? []) byOrder.set(s.order_id, [...(byOrder.get(s.order_id) ?? []), s]);

  const ready: ReadyOrder[] = candidates
    .filter((order) => order.status === 'packed' || (!madeToOrder.has(order.id) && !hasJob.has(order.id)))
    .map((order) => {
      const customer = customerOf(order, people);
      const address = parseAddress(order.shipping_address);
      const open = (byOrder.get(order.id) ?? []).find((s) => OPEN_SHIPMENT.includes(s.status));
      return {
        id: order.id,
        orderNumber: order.order_number,
        channel: order.channel,
        status: order.status,
        customer: customer.business ?? customer.name,
        phone: address?.phone ?? customer.phone,
        destination: destinationOf(address),
        pincode: address?.pincode ?? null,
        address,
        pieces: pieces.get(order.id) ?? 0,
        weightGrams: weight.get(order.id) ?? 0,
        total: Number(order.total),
        balanceDue: Number(order.balance_due),
        cod: order.payment_method === 'cod',
        invoiceNumber: order.gst_invoice_number,
        expectedDispatch: order.expected_dispatch_date,
        createdAt: order.created_at,
        shipment: open ? lite(open) : null,
      };
    });

  const toRow = (s: (typeof movingRows)[number], redispatch: ShipmentLite | null): ShipmentRow => {
    const { orders: order, ...shipment } = s;
    const customer = customerOf(order, people);
    const address = parseAddress(order.shipping_address);
    return {
      shipment,
      orderId: order.id,
      orderNumber: order.order_number,
      orderStatus: order.status,
      customer: customer.business ?? customer.name,
      phone: address?.phone ?? customer.phone,
      destination: destinationOf(address),
      address,
      total: Number(order.total),
      weightGrams: weight.get(order.id) ?? shipment.weight_grams ?? 0,
      lastEvent: lastEvent(shipment.tracking_events),
      redispatch,
    };
  };

  const transit: ShipmentRow[] = [];
  const exceptions: ShipmentRow[] = [];
  for (const s of movingRows) {
    if (TRANSIT_SHIPMENT.includes(s.status)) {
      transit.push(toRow(s, null));
      continue;
    }
    // An exception is "live" while it is the order's latest shipment, or the only newer one is a
    // re-dispatch that has not left yet. Once the re-dispatch is on its way, the old RTO is history.
    const [latest, previous] = byOrder.get(s.order_id) ?? [];
    if (latest?.id === s.id) exceptions.push(toRow(s, null));
    else if (latest && OPEN_SHIPMENT.includes(latest.status) && previous?.id === s.id)
      exceptions.push(toRow(s, lite(latest)));
  }

  return { ...empty, ready, transit, exceptions };
}
