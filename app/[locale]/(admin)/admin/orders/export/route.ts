import { NextResponse, type NextRequest } from 'next/server';
import {
  PAYMENT_STATE_LABELS,
  customerOf,
  fetchOrders,
  orderFilters,
  parseAddress,
  paymentStateOf,
  profileMap,
} from '@/lib/admin/orders';
import { audit } from '@/lib/audit';
import { can } from '@/lib/auth/permissions';
import { getSessionUser } from '@/lib/auth/session';
import { csvResponse, toCsv } from '@/lib/csv';
import { ORDER_STATUS_LABELS } from '@/lib/orders/state-machine';
import { formatDate } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const PAGE = 500;
const MAX_ROWS = 20_000;

/** CSV of the orders matching the current list filters (same query as the table). */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user || !can(user.profile, 'orders')) return new NextResponse('Forbidden', { status: 403 });

  const filters = orderFilters(Object.fromEntries(request.nextUrl.searchParams));
  const lines: Array<Array<string | number | null>> = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { rows } = await fetchOrders(filters, { from, to: from + PAGE - 1 });
    const people = await profileMap(rows.map((o) => o.user_id));
    for (const order of rows) {
      const customer = customerOf(order, people);
      const address = parseAddress(order.shipping_address);
      lines.push([
        order.order_number,
        formatDate(order.created_at, 'en', 'datetime'),
        order.channel.toUpperCase(),
        ORDER_STATUS_LABELS[order.status].en,
        customer.name,
        customer.business,
        customer.phone,
        customer.email,
        address?.city ?? null,
        address?.state ?? order.place_of_supply,
        address?.pincode ?? null,
        order.buyer_gst_number,
        Number(order.subtotal),
        Number(order.discount),
        Number(order.shipping_charge),
        Number(order.cod_fee),
        Number(order.cgst_amount),
        Number(order.sgst_amount),
        Number(order.igst_amount),
        Number(order.total),
        Number(order.amount_paid),
        Number(order.amount_refunded),
        Number(order.balance_due),
        PAYMENT_STATE_LABELS[paymentStateOf(order)],
        order.payment_method,
        order.gst_invoice_number,
        order.invoice_date,
        order.coupon_code,
      ]);
    }
    if (rows.length < PAGE) break;
  }

  await audit(user, 'order.export', {
    entityType: 'order',
    summary: `Exported ${lines.length} orders`,
    diff: filters,
  });
  const csv = toCsv(
    [
      'Order number',
      'Placed (IST)',
      'Channel',
      'Status',
      'Customer',
      'Business',
      'Phone',
      'Email',
      'City',
      'State',
      'PIN code',
      'Buyer GSTIN',
      'Taxable value',
      'Discount',
      'Shipping',
      'COD fee',
      'CGST',
      'SGST',
      'IGST',
      'Total',
      'Paid',
      'Refunded',
      'Balance due',
      'Payment state',
      'Payment method',
      'Invoice number',
      'Invoice date',
      'Coupon',
    ],
    lines,
  );
  return csvResponse(
    `orders-${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}.csv`,
    csv,
  );
}
