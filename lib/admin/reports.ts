import 'server-only';

import { z } from 'zod';
import { istRange } from '@/lib/admin/list';
import { isSupabaseConfigured } from '@/lib/env';
import { ORDER_STATUSES, ORDER_STATUS_LABELS, isPaidStatus } from '@/lib/orders/state-machine';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { formatDate, formatINR, formatNumber, isRecord, round2 } from '@/lib/utils';
import type { Enums, Json } from '@/types/database';

/**
 * Admin → Reports. Every report is computed on the server with the service-role
 * client (callers authorise first: `requirePermission('reports')` on the page,
 * `assertPermission('reports')` in the CSV route) and returned in ONE generic
 * shape (`Report` = sections of columns + rows), so the page, the print view and
 * the CSV export always show exactly the same numbers.
 *
 * Queries are bounded: an IST date range (clamped) plus a hard row limit; when a
 * limit is hit the report says so (`truncated`) instead of silently under-counting.
 */

/* ---- query ------------------------------------------------------------------- */

export const REPORT_KEYS = ['sales', 'gst', 'payments', 'balances', 'products'] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];
export const reportKeySchema = z.enum(REPORT_KEYS);

export const REPORT_TITLES: Record<ReportKey, string> = {
  sales: 'Sales',
  gst: 'GST summary',
  payments: 'Payments',
  balances: 'Pending balances',
  products: 'Product performance',
};

const emptyToUndefined = (value: unknown) => (value === '' || value === null ? undefined : value);
const isoDate = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use yyyy-mm-dd')
    .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Invalid date')
    .optional(),
);

/** URL params shared by the page and the CSV export (dates are IST calendar days, inclusive). */
export const reportQuerySchema = z.object({
  from: isoDate,
  to: isoDate,
  group: z.preprocess(emptyToUndefined, z.enum(['day', 'month']).default('day')),
  sort: z.preprocess(emptyToUndefined, z.enum(['revenue', 'qty']).default('revenue')),
  limit: z.preprocess(emptyToUndefined, z.coerce.number().int().min(5).max(500).default(50)),
});
export type ReportQuery = z.infer<typeof reportQuerySchema>;

/** For the page: an invalid param is ignored (falls back to its default) instead of erroring. */
export function lenientReportQuery(input: Record<string, string | undefined>): ReportQuery {
  const parsed = reportQuerySchema.safeParse(input);
  if (parsed.success) return parsed.data;
  const bad = new Set(parsed.error.issues.map((issue) => String(issue.path[0])));
  return reportQuerySchema.parse(Object.fromEntries(Object.entries(input).filter(([key]) => !bad.has(key))));
}

/* ---- result shape ------------------------------------------------------------ */

export type ReportCell = string | number | null;
export type ReportColumn = {
  key: string;
  label: string;
  /** date = yyyy-mm-dd, month = yyyy-mm (raw in CSV, formatted in the UI); flag = warning badge when non-empty */
  kind: 'text' | 'money' | 'int' | 'date' | 'month' | 'percent' | 'flag';
};
export type ReportRow = { cells: Record<string, ReportCell>; href?: string };
export type ReportSection = {
  title: string;
  description?: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  totals?: Record<string, ReportCell>;
  empty: string;
};
export type Report = {
  key: ReportKey;
  title: string;
  /** human-readable period, e.g. "1 Nov 2026 – 14 Nov 2026" or "As of 14 Nov 2026" */
  period: string;
  /** resolved IST range (null for snapshot reports) */
  range: { from: string; to: string } | null;
  summary: Array<{ label: string; value: string; hint?: string }>;
  sections: ReportSection[];
  notes: string[];
  /** a hard row limit was hit – figures are incomplete */
  truncated: boolean;
};

/* ---- IST helpers (kept local on purpose: no dependency on other admin modules) - */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

/** IST calendar day (yyyy-mm-dd) of an instant. India has no DST, so a fixed offset is exact. */
function istDay(value: string | Date): string {
  return new Date(new Date(value).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}
function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}
function monthStart(day: string, shiftMonths = 0): string {
  const date = new Date(`${day.slice(0, 7)}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + shiftMonths);
  return date.toISOString().slice(0, 10);
}
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}
const monthFormat = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
export function monthLabel(month: string): string {
  const date = new Date(`${month.slice(0, 7)}-01T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? month : monthFormat.format(date);
}

type Range = { from: string; to: string; clamped: boolean };

/** Defaults: this month (IST) for day views, the last 12 months for month views. Span is clamped. */
function resolveRange(query: ReportQuery, monthly: boolean): Range {
  let to = query.to ?? istDay(new Date());
  let from = query.from ?? (monthly ? monthStart(to, -11) : monthStart(to));
  if (from > to) [from, to] = [to, from];
  const maxDays = monthly ? 1830 : 366;
  const clamped = daysBetween(from, to) > maxDays;
  if (clamped) from = shiftDay(to, -maxDays);
  return { from, to, clamped };
}
function bounds(range: Range): { gte: string; lt: string } {
  const { gte, lt } = istRange(range.from, range.to);
  if (!gte || !lt) throw new Error('Invalid report date range');
  return { gte, lt };
}
function periodLabel(range: Range): string {
  return `${formatDate(range.from)} – ${formatDate(range.to)}`;
}
function rangeNotes(range: Range, monthly: boolean): string[] {
  return range.clamped
    ? [`The date range was shortened to the maximum of ${monthly ? '5 years' : '12 months'} for this view.`]
    : [];
}

/** One-click ranges for the filter bar (IST). The Indian financial year runs 1 April – 31 March. */
export function rangePresets(): Array<{ label: string; from: string; to: string }> {
  const today = istDay(new Date());
  const thisMonth = monthStart(today);
  const year = Number(today.slice(0, 4));
  const fyStart = today.slice(5, 7) >= '04' ? year : year - 1;
  return [
    { label: 'This month', from: thisMonth, to: today },
    { label: 'Last month', from: monthStart(today, -1), to: shiftDay(thisMonth, -1) },
    { label: 'Last 12 months', from: monthStart(today, -11), to: today },
    { label: `FY ${fyStart}–${String(fyStart + 1).slice(2)}`, from: `${fyStart}-04-01`, to: today },
    {
      label: `FY ${fyStart - 1}–${String(fyStart).slice(2)}`,
      from: `${fyStart - 1}-04-01`,
      to: `${fyStart}-03-31`,
    },
  ];
}

/* ---- bounded fetching -------------------------------------------------------- */

const PAGE_SIZE = 1000; // PostgREST / Supabase default max rows per request
const ORDER_LIMIT = 10_000;
const ITEM_LIMIT = 20_000;
const PAYMENT_LIMIT = 10_000;
const BALANCE_LIMIT = 500;

type PageResult<T> = { data: T[] | null; error: { message: string } | null; count: number | null };

/** Page through a query (`count: 'exact'` tells us when to stop) up to a hard limit. */
async function fetchPaged<T>(
  run: (from: number, to: number) => PromiseLike<PageResult<T>>,
  hardLimit: number,
): Promise<{ rows: T[]; truncated: boolean }> {
  const rows: T[] = [];
  let total = Infinity;
  while (rows.length < Math.min(total, hardLimit)) {
    const { data, error, count } = await run(rows.length, Math.min(rows.length + PAGE_SIZE, hardLimit) - 1);
    if (error) throw new Error(error.message);
    if (count !== null) total = count;
    if (!data || data.length === 0) break;
    rows.push(...data);
  }
  return { rows, truncated: total !== Infinity && total > rows.length };
}

/** Orders that count as sales: paid / confirmed onwards (not awaiting payment, not cancelled). */
const SALE_STATUSES: Enums<'order_status'>[] = ORDER_STATUSES.filter(isPaidStatus);
const SALES_BASIS =
  'Counts orders that are confirmed or later (awaiting-payment and cancelled orders are excluded). Demo orders are excluded.';

const sum = (values: Iterable<number>): number => {
  let total = 0;
  for (const value of values) total += value;
  return total;
};
const money = (value: number) => formatINR(value, { paise: true });

/* ---- 1. Sales ---------------------------------------------------------------- */

type Measure = { orders: number; taxable: number; gst: number; total: number };
const emptyMeasure = (): Measure => ({ orders: 0, taxable: 0, gst: 0, total: 0 });

async function salesReport(query: ReportQuery): Promise<Report> {
  const monthly = query.group === 'month';
  const range = resolveRange(query, monthly);
  const { gte, lt } = bounds(range);
  const supabase = createAdminClient();
  const { rows, truncated } = await fetchPaged(
    (from, to) =>
      supabase
        .from('orders')
        .select('created_at, channel, subtotal, discount, shipping_charge, cod_fee, gst_amount, total', {
          count: 'exact',
        })
        .in('status', SALE_STATUSES)
        .eq('is_demo', false)
        .gte('created_at', gte)
        .lt('created_at', lt)
        .order('created_at')
        .order('id')
        .range(from, to),
    ORDER_LIMIT,
  );

  const buckets = new Map<string, Record<'d2c' | 'b2b', Measure>>();
  const channels: Record<'d2c' | 'b2b', Measure> = { d2c: emptyMeasure(), b2b: emptyMeasure() };
  for (const order of rows) {
    const key = istDay(order.created_at).slice(0, monthly ? 7 : 10);
    const bucket = buckets.get(key) ?? { d2c: emptyMeasure(), b2b: emptyMeasure() };
    buckets.set(key, bucket);
    // taxable value of the order = goods − discount + taxable shipping / COD fee
    const taxable =
      Number(order.subtotal) - Number(order.discount) + Number(order.shipping_charge) + Number(order.cod_fee);
    for (const measure of [bucket[order.channel], channels[order.channel]]) {
      measure.orders += 1;
      measure.taxable += taxable;
      measure.gst += Number(order.gst_amount);
      measure.total += Number(order.total);
    }
  }

  const all: Measure = {
    orders: channels.d2c.orders + channels.b2b.orders,
    taxable: round2(channels.d2c.taxable + channels.b2b.taxable),
    gst: round2(channels.d2c.gst + channels.b2b.gst),
    total: round2(channels.d2c.total + channels.b2b.total),
  };

  return {
    key: 'sales',
    title: REPORT_TITLES.sales,
    period: periodLabel(range),
    range,
    truncated,
    summary: [
      { label: 'Orders', value: formatNumber(all.orders) },
      { label: 'Taxable value', value: money(all.taxable) },
      { label: 'GST', value: money(all.gst) },
      { label: 'Total (incl. GST)', value: money(all.total) },
    ],
    sections: [
      {
        title: monthly ? 'Sales by month' : 'Sales by day',
        description: 'Grouped by order date (IST).',
        columns: [
          { key: 'period', label: monthly ? 'Month' : 'Date', kind: monthly ? 'month' : 'date' },
          { key: 'd2c_orders', label: 'D2C orders', kind: 'int' },
          { key: 'd2c_total', label: 'D2C total', kind: 'money' },
          { key: 'b2b_orders', label: 'B2B orders', kind: 'int' },
          { key: 'b2b_total', label: 'B2B total', kind: 'money' },
          { key: 'orders', label: 'Orders', kind: 'int' },
          { key: 'taxable', label: 'Taxable value', kind: 'money' },
          { key: 'gst', label: 'GST', kind: 'money' },
          { key: 'total', label: 'Total', kind: 'money' },
        ],
        rows: [...buckets.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([period, b]) => ({
            cells: {
              period,
              d2c_orders: b.d2c.orders,
              d2c_total: round2(b.d2c.total),
              b2b_orders: b.b2b.orders,
              b2b_total: round2(b.b2b.total),
              orders: b.d2c.orders + b.b2b.orders,
              taxable: round2(b.d2c.taxable + b.b2b.taxable),
              gst: round2(b.d2c.gst + b.b2b.gst),
              total: round2(b.d2c.total + b.b2b.total),
            },
          })),
        totals: {
          d2c_orders: channels.d2c.orders,
          d2c_total: round2(channels.d2c.total),
          b2b_orders: channels.b2b.orders,
          b2b_total: round2(channels.b2b.total),
          ...all,
        },
        empty: 'No sales in this period.',
      },
      {
        title: 'Sales by channel',
        columns: [
          { key: 'channel', label: 'Channel', kind: 'text' },
          { key: 'orders', label: 'Orders', kind: 'int' },
          { key: 'taxable', label: 'Taxable value', kind: 'money' },
          { key: 'gst', label: 'GST', kind: 'money' },
          { key: 'total', label: 'Total', kind: 'money' },
          { key: 'average', label: 'Average order', kind: 'money' },
        ],
        rows: (['d2c', 'b2b'] as const)
          .filter((channel) => channels[channel].orders > 0)
          .map((channel) => {
            const m = channels[channel];
            return {
              cells: {
                channel: channel === 'd2c' ? 'D2C (retail)' : 'B2B (bulk)',
                orders: m.orders,
                taxable: round2(m.taxable),
                gst: round2(m.gst),
                total: round2(m.total),
                average: round2(m.total / m.orders),
              },
            };
          }),
        totals: { ...all, average: all.orders ? round2(all.total / all.orders) : 0 },
        empty: 'No sales in this period.',
      },
    ],
    notes: [SALES_BASIS, ...rangeNotes(range, monthly)],
  };
}

/* ---- 2. GST summary ---------------------------------------------------------- */

export type GstRateSlice = { rate: number; taxable: number; cgst: number; sgst: number; igst: number };

/**
 * Split one invoiced order into GST-rate slabs.
 *
 * `orders` stores order-level tax (CGST / SGST / IGST) and `order_items` stores each
 * line's taxable value before discount with its rate. A rate-wise summary therefore
 * has to be derived; this mirrors lib/pricing/gst.ts (`computeTotals`):
 *   1. goods are grouped by `gst_percent`; the order discount is spread across the
 *      slabs in proportion to goods value (exactly how the invoice discounts lines);
 *   2. shipping + COD fee – and any charge that is not an item line (e.g. quote
 *      set-up charges) – go to the HIGHEST rate on the order (composite supply), so
 *      the slabs always add up to the order's taxable value;
 *   3. the tax amounts stored on the order are authoritative: they are divided
 *      between the slabs in proportion to taxable × rate, the last slab taking the
 *      rounding remainder, so every column reconciles with the invoices to the paisa.
 */
export function allocateGstByRate(order: {
  subtotal: number;
  discount: number;
  shipping_charge: number;
  cod_fee: number;
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  items: Array<{ gst_percent: number; line_total: number }>;
}): GstRateSlice[] {
  const goods = new Map<number, number>();
  for (const item of order.items) {
    goods.set(item.gst_percent, (goods.get(item.gst_percent) ?? 0) + item.line_total);
  }
  const rates = [...goods.keys()].sort((a, b) => a - b);
  const maxRate = rates.at(-1) ?? 0;
  if (rates.length === 0) rates.push(maxRate);
  const goodsTotal = sum(goods.values());
  const taxableTotal = round2(order.subtotal - order.discount + order.shipping_charge + order.cod_fee);

  const taxable = new Map<number, number>();
  let allocated = 0;
  for (const rate of rates) {
    if (rate === maxRate) continue;
    const value = goods.get(rate) ?? 0;
    const slab = round2(value - (goodsTotal > 0 ? (order.discount * value) / goodsTotal : 0));
    taxable.set(rate, slab);
    allocated += slab;
  }
  taxable.set(maxRate, round2(taxableTotal - allocated));

  const weights = rates.map((rate) => Math.max(taxable.get(rate) ?? 0, 0) * rate);
  const weightTotal = sum(weights);
  // the last slab that carries tax takes the remainder (the highest rate when nothing is taxable)
  const lastWeighted = weights.reduce((last, weight, index) => (weight > 0 ? index : last), rates.length - 1);
  const split = (amount: number): number[] => {
    let left = round2(amount);
    return rates.map((_, index) => {
      if (index > lastWeighted) return 0;
      if (index === lastWeighted) return left;
      const share = weightTotal > 0 ? round2((amount * (weights[index] ?? 0)) / weightTotal) : 0;
      left = round2(left - share);
      return share;
    });
  };
  const cgst = split(order.cgst_amount);
  const sgst = split(order.sgst_amount);
  const igst = split(order.igst_amount);

  return rates.map((rate, index) => ({
    rate,
    taxable: taxable.get(rate) ?? 0,
    cgst: cgst[index] ?? 0,
    sgst: sgst[index] ?? 0,
    igst: igst[index] ?? 0,
  }));
}

type GstMeasure = { invoices: Set<string>; taxable: number; cgst: number; sgst: number; igst: number };
const emptyGst = (): GstMeasure => ({ invoices: new Set(), taxable: 0, cgst: 0, sgst: 0, igst: 0 });
function gstCells(m: GstMeasure): Record<string, ReportCell> {
  const tax = round2(m.cgst + m.sgst + m.igst);
  return {
    invoices: m.invoices.size,
    taxable: round2(m.taxable),
    cgst: round2(m.cgst),
    sgst: round2(m.sgst),
    igst: round2(m.igst),
    tax,
    value: round2(m.taxable + tax),
  };
}
const GST_MEASURE_COLUMNS: ReportColumn[] = [
  { key: 'invoices', label: 'Invoices', kind: 'int' },
  { key: 'taxable', label: 'Taxable value', kind: 'money' },
  { key: 'cgst', label: 'CGST', kind: 'money' },
  { key: 'sgst', label: 'SGST', kind: 'money' },
  { key: 'igst', label: 'IGST', kind: 'money' },
  { key: 'tax', label: 'Total tax', kind: 'money' },
  { key: 'value', label: 'Invoice value', kind: 'money' },
];

async function gstReport(query: ReportQuery): Promise<Report> {
  const range = resolveRange(query, true);
  const supabase = createAdminClient();
  const { gte, lt } = bounds(range);

  const [invoiced, creditNotes] = await Promise.all([
    fetchPaged(
      (from, to) =>
        supabase
          .from('orders')
          .select(
            'id, invoice_date, buyer_gst_number, subtotal, discount, shipping_charge, cod_fee, cgst_amount, sgst_amount, igst_amount, order_items(gst_percent, line_total)',
            { count: 'exact' },
          )
          .not('gst_invoice_number', 'is', null)
          .eq('is_demo', false)
          .gte('invoice_date', range.from)
          .lte('invoice_date', range.to)
          .order('invoice_date')
          .order('id')
          .range(from, to),
      ORDER_LIMIT,
    ),
    fetchPaged(
      (from, to) =>
        supabase
          .from('refunds')
          .select('id, amount, processed_at, orders!inner(is_demo)', { count: 'exact' })
          .eq('status', 'processed')
          .not('credit_note_number', 'is', null)
          .eq('orders.is_demo', false)
          .gte('processed_at', gte)
          .lt('processed_at', lt)
          .order('processed_at')
          .order('id')
          .range(from, to),
      ORDER_LIMIT,
    ),
  ]);

  // month | supply type | rate → measures
  const detail = new Map<string, GstMeasure & { month: string; supply: 'B2B' | 'B2C'; rate: number }>();
  const months = new Map<string, GstMeasure>();
  const grand = emptyGst();
  for (const order of invoiced.rows) {
    if (!order.invoice_date) continue;
    const month = order.invoice_date.slice(0, 7);
    const supply = order.buyer_gst_number ? 'B2B' : 'B2C';
    const slices = allocateGstByRate({
      subtotal: Number(order.subtotal),
      discount: Number(order.discount),
      shipping_charge: Number(order.shipping_charge),
      cod_fee: Number(order.cod_fee),
      cgst_amount: Number(order.cgst_amount),
      sgst_amount: Number(order.sgst_amount),
      igst_amount: Number(order.igst_amount),
      items: order.order_items.map((item) => ({
        gst_percent: Number(item.gst_percent),
        line_total: Number(item.line_total),
      })),
    });
    for (const slice of slices) {
      const key = `${month}|${supply}|${slice.rate}`;
      const row = detail.get(key) ?? { ...emptyGst(), month, supply, rate: slice.rate };
      detail.set(key, row);
      const monthRow = months.get(month) ?? emptyGst();
      months.set(month, monthRow);
      for (const target of [row, monthRow, grand]) {
        target.invoices.add(order.id);
        target.taxable += slice.taxable;
        target.cgst += slice.cgst;
        target.sgst += slice.sgst;
        target.igst += slice.igst;
      }
    }
  }

  const creditByMonth = new Map<string, { count: number; amount: number }>();
  for (const refund of creditNotes.rows) {
    if (!refund.processed_at) continue;
    const month = istDay(refund.processed_at).slice(0, 7);
    const row = creditByMonth.get(month) ?? { count: 0, amount: 0 };
    row.count += 1;
    row.amount += Number(refund.amount);
    creditByMonth.set(month, row);
  }
  const creditTotal = round2(sum([...creditByMonth.values()].map((row) => row.amount)));

  const totals = gstCells(grand);
  const sections: ReportSection[] = [
    {
      title: 'By month, supply type and GST rate',
      description:
        'B2B = invoices issued to a buyer with a GSTIN; B2C = all other invoices. Grouped by invoice date.',
      columns: [
        { key: 'month', label: 'Month', kind: 'month' },
        { key: 'supply', label: 'Supply', kind: 'text' },
        { key: 'rate', label: 'GST rate', kind: 'percent' },
        ...GST_MEASURE_COLUMNS,
      ],
      rows: [...detail.values()]
        .sort((a, b) => a.month.localeCompare(b.month) || a.supply.localeCompare(b.supply) || a.rate - b.rate)
        .map((row) => ({
          cells: { month: row.month, supply: row.supply, rate: row.rate, ...gstCells(row) },
        })),
      totals,
      empty: 'No GST invoices were issued in this period.',
    },
    {
      title: 'Monthly totals',
      columns: [{ key: 'month', label: 'Month', kind: 'month' }, ...GST_MEASURE_COLUMNS],
      rows: [...months.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, row]) => ({ cells: { month, ...gstCells(row) } })),
      totals,
      empty: 'No GST invoices were issued in this period.',
    },
  ];
  if (creditByMonth.size > 0) {
    sections.push({
      title: 'Credit notes issued (refunds)',
      description: 'Not deducted from the figures above. Amounts include GST.',
      columns: [
        { key: 'month', label: 'Month', kind: 'month' },
        { key: 'count', label: 'Credit notes', kind: 'int' },
        { key: 'amount', label: 'Amount (incl. GST)', kind: 'money' },
      ],
      rows: [...creditByMonth.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, row]) => ({ cells: { month, count: row.count, amount: round2(row.amount) } })),
      totals: { count: creditNotes.rows.length, amount: creditTotal },
      empty: 'No credit notes in this period.',
    });
  }

  return {
    key: 'gst',
    title: REPORT_TITLES.gst,
    period: periodLabel(range),
    range,
    truncated: invoiced.truncated || creditNotes.truncated,
    summary: [
      { label: 'Invoices', value: formatNumber(grand.invoices.size) },
      { label: 'Taxable value', value: money(Number(totals.taxable)) },
      {
        label: 'CGST + SGST',
        value: money(round2(grand.cgst + grand.sgst)),
        hint: `CGST ${money(round2(grand.cgst))} · SGST ${money(round2(grand.sgst))}`,
      },
      { label: 'IGST', value: money(round2(grand.igst)) },
    ],
    sections,
    notes: [
      'Covers orders with a GST tax invoice, by invoice date. Demo orders are excluded.',
      'Rate-wise split: goods are grouped by their GST rate with the order discount spread in proportion; shipping, COD fee and other non-item charges are added to the highest rate on the invoice. Tax columns use the amounts printed on the invoices, so totals reconcile exactly.',
      creditByMonth.size > 0
        ? 'Credit notes (refunds) are listed separately and are not netted off – adjust them in your return.'
        : 'No credit notes were issued in this period.',
      'This is a working summary for your CA, not a GSTR filing. Verify against the invoices before filing.',
      ...rangeNotes(range, true),
    ],
  };
}

/* ---- 3. Payments ------------------------------------------------------------- */

export const PAYMENT_METHOD_LABELS: Record<Enums<'payment_method'>, string> = {
  razorpay: 'Razorpay (online)',
  upi: 'UPI (manual)',
  bank_transfer: 'Bank transfer (NEFT / RTGS)',
  cod: 'Cash on delivery',
  cheque: 'Cheque',
  cash: 'Cash',
  credit: 'Credit',
};
export const PAYMENT_STATUS_LABELS: Record<Enums<'payment_status'>, string> = {
  captured: 'Received',
  pending: 'Awaiting verification',
  created: 'Started, not completed',
  failed: 'Failed',
  rejected: 'Rejected',
  refunded: 'Refunded',
};
const PAYMENT_STATUS_ORDER = Object.keys(PAYMENT_STATUS_LABELS) as Enums<'payment_status'>[];
const PAYMENT_METHOD_ORDER = Object.keys(PAYMENT_METHOD_LABELS) as Enums<'payment_method'>[];

async function paymentsReport(query: ReportQuery): Promise<Report> {
  const range = resolveRange(query, false);
  const { gte, lt } = bounds(range);
  const supabase = createAdminClient();
  // Effective date = paid_at when the payment has one, otherwise the day it was recorded.
  const inRange = `and(paid_at.gte.${gte},paid_at.lt.${lt}),and(paid_at.is.null,created_at.gte.${gte},created_at.lt.${lt})`;
  const { rows, truncated } = await fetchPaged(
    (from, to) =>
      supabase
        .from('payments')
        .select('method, status, amount, orders(is_demo)', { count: 'exact' })
        .or(inRange)
        .order('created_at')
        .order('id')
        .range(from, to),
    PAYMENT_LIMIT,
  );

  type Tally = { count: number; amount: number };
  const byPair = new Map<string, Tally>();
  const byStatus = new Map<Enums<'payment_status'>, Tally>();
  const add = <K>(map: Map<K, Tally>, key: K, amount: number) => {
    const tally = map.get(key) ?? { count: 0, amount: 0 };
    tally.count += 1;
    tally.amount += amount;
    map.set(key, tally);
  };
  for (const payment of rows) {
    if (payment.orders?.is_demo) continue;
    add(byPair, `${payment.method}|${payment.status}`, Number(payment.amount));
    add(byStatus, payment.status, Number(payment.amount));
  }
  const tally = (status: Enums<'payment_status'>): Tally => byStatus.get(status) ?? { count: 0, amount: 0 };

  const pairRows: ReportRow[] = [];
  for (const method of PAYMENT_METHOD_ORDER) {
    for (const status of PAYMENT_STATUS_ORDER) {
      const row = byPair.get(`${method}|${status}`);
      if (!row) continue;
      pairRows.push({
        cells: {
          method: PAYMENT_METHOD_LABELS[method],
          status: PAYMENT_STATUS_LABELS[status],
          count: row.count,
          amount: round2(row.amount),
        },
      });
    }
  }

  return {
    key: 'payments',
    title: REPORT_TITLES.payments,
    period: periodLabel(range),
    range,
    truncated,
    summary: [
      {
        label: 'Received',
        value: money(round2(tally('captured').amount)),
        hint: `${formatNumber(tally('captured').count)} payments`,
      },
      {
        label: 'Awaiting verification',
        value: money(round2(tally('pending').amount)),
        hint: `${formatNumber(tally('pending').count)} payments`,
      },
      {
        label: 'Failed / rejected',
        value: formatNumber(tally('failed').count + tally('rejected').count),
        hint: money(round2(tally('failed').amount + tally('rejected').amount)),
      },
      {
        label: 'Refunded',
        value: money(round2(tally('refunded').amount)),
        hint: `${formatNumber(tally('refunded').count)} payments`,
      },
    ],
    sections: [
      {
        title: 'By method and status',
        columns: [
          { key: 'method', label: 'Method', kind: 'text' },
          { key: 'status', label: 'Status', kind: 'text' },
          { key: 'count', label: 'Payments', kind: 'int' },
          { key: 'amount', label: 'Amount', kind: 'money' },
        ],
        rows: pairRows,
        empty: 'No payments in this period.',
      },
      {
        title: 'Totals by status',
        columns: [
          { key: 'status', label: 'Status', kind: 'text' },
          { key: 'count', label: 'Payments', kind: 'int' },
          { key: 'amount', label: 'Amount', kind: 'money' },
        ],
        rows: PAYMENT_STATUS_ORDER.filter((status) => byStatus.has(status)).map((status) => ({
          cells: {
            status: PAYMENT_STATUS_LABELS[status],
            count: tally(status).count,
            amount: round2(tally(status).amount),
          },
        })),
        empty: 'No payments in this period.',
      },
    ],
    notes: [
      'Dated by when the payment was received (paid date); payments without a paid date use the day they were recorded. Includes sample payments; payments on demo orders are excluded.',
      'Only "Received" amounts are money in the bank. "Awaiting verification" are bank transfers / UPI proofs that staff have not verified yet.',
      ...rangeNotes(range, false),
    ],
  };
}

/* ---- 4. Pending balances (B2B receivables, snapshot) ------------------------- */

const AGE_BUCKETS = ['0–30 days', '31–60 days', '61–90 days', '90+ days'] as const;
function ageBucket(days: number): (typeof AGE_BUCKETS)[number] {
  if (days <= 30) return AGE_BUCKETS[0];
  if (days <= 60) return AGE_BUCKETS[1];
  if (days <= 90) return AGE_BUCKETS[2];
  return AGE_BUCKETS[3];
}
function addressText(address: Json | null, key: string): string | null {
  if (!isRecord(address)) return null;
  const value = address[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

async function balancesReport(): Promise<Report> {
  const supabase = createAdminClient();
  const today = istDay(new Date());
  const { data, error } = await supabase
    .from('orders')
    .select(
      'id, order_number, user_id, guest_name, status, total, amount_paid, balance_due, credit_due_date, invoice_date, created_at, shipping_address, billing_address',
    )
    .eq('channel', 'b2b')
    .eq('is_demo', false)
    .gt('balance_due', 0)
    .not('status', 'in', '(cancelled,refunded)')
    .order('balance_due', { ascending: false })
    .limit(BALANCE_LIMIT + 1);
  if (error) throw new Error(error.message);
  const truncated = data.length > BALANCE_LIMIT;
  const orders = data.slice(0, BALANCE_LIMIT);

  // orders.user_id points at auth.users, so buyer names are looked up separately (in id chunks).
  const userIds = [
    ...new Set(orders.map((order) => order.user_id).filter((id): id is string => Boolean(id))),
  ];
  const buyers = new Map<string, { full_name: string | null; business_name: string | null }>();
  for (let i = 0; i < userIds.length; i += 100) {
    const { data: profiles, error: profileError } = await supabase
      .from('profiles')
      .select('id, full_name, business_name')
      .in('id', userIds.slice(i, i + 100));
    if (profileError) throw new Error(profileError.message);
    for (const profile of profiles) buyers.set(profile.id, profile);
  }

  const buckets = new Map<string, { orders: number; balance: number; overdue: number }>(
    AGE_BUCKETS.map((bucket) => [bucket, { orders: 0, balance: 0, overdue: 0 }]),
  );
  const totals = { total: 0, paid: 0, balance: 0, overdue: 0, overdueOrders: 0 };
  const rows: ReportRow[] = orders.map((order) => {
    const buyer = order.user_id ? buyers.get(order.user_id) : undefined;
    const customer =
      buyer?.business_name ||
      addressText(order.billing_address, 'business_name') ||
      addressText(order.shipping_address, 'business_name') ||
      buyer?.full_name ||
      order.guest_name ||
      addressText(order.shipping_address, 'name') ||
      '—';
    const billedOn = order.invoice_date ?? istDay(order.created_at);
    const age = Math.max(0, daysBetween(billedOn, today));
    const bucket = ageBucket(age);
    const balance = Number(order.balance_due);
    const overdueDays = order.credit_due_date ? daysBetween(order.credit_due_date, today) : 0;
    const isOverdue = overdueDays > 0;

    const tally = buckets.get(bucket);
    if (tally) {
      tally.orders += 1;
      tally.balance += balance;
      if (isOverdue) tally.overdue += balance;
    }
    totals.total += Number(order.total);
    totals.paid += Number(order.amount_paid);
    totals.balance += balance;
    if (isOverdue) {
      totals.overdue += balance;
      totals.overdueOrders += 1;
    }

    return {
      href: `/admin/orders/${order.id}`,
      cells: {
        order: order.order_number,
        customer,
        status: ORDER_STATUS_LABELS[order.status].en,
        billed_on: billedOn,
        age,
        bucket,
        total: round2(Number(order.total)),
        paid: round2(Number(order.amount_paid)),
        balance: round2(balance),
        credit_due: order.credit_due_date,
        overdue: isOverdue ? `Overdue ${overdueDays} d` : '',
      },
    };
  });

  return {
    key: 'balances',
    title: REPORT_TITLES.balances,
    period: `As of ${formatDate(today)}`,
    range: null,
    truncated,
    summary: [
      {
        label: 'Balance due',
        value: money(round2(totals.balance)),
        hint: `${formatNumber(orders.length)} B2B orders`,
      },
      {
        label: 'Overdue',
        value: money(round2(totals.overdue)),
        hint: `${formatNumber(totals.overdueOrders)} orders past the credit due date`,
      },
      { label: 'Older than 90 days', value: money(round2(buckets.get(AGE_BUCKETS[3])?.balance ?? 0)) },
    ],
    sections: [
      {
        title: 'Ageing summary',
        description: 'Age is counted from the invoice date, or the order date when no invoice exists yet.',
        columns: [
          { key: 'bucket', label: 'Age', kind: 'text' },
          { key: 'orders', label: 'Orders', kind: 'int' },
          { key: 'balance', label: 'Balance due', kind: 'money' },
          { key: 'overdue', label: 'Of which overdue', kind: 'money' },
        ],
        rows:
          orders.length === 0
            ? []
            : AGE_BUCKETS.map((bucket) => {
                const tally = buckets.get(bucket) ?? { orders: 0, balance: 0, overdue: 0 };
                return {
                  cells: {
                    bucket,
                    orders: tally.orders,
                    balance: round2(tally.balance),
                    overdue: round2(tally.overdue),
                  },
                };
              }),
        totals: { orders: orders.length, balance: round2(totals.balance), overdue: round2(totals.overdue) },
        empty: 'No B2B order has a balance due.',
      },
      {
        title: 'Orders with a balance due',
        description: 'Largest balance first.',
        columns: [
          { key: 'order', label: 'Order', kind: 'text' },
          { key: 'customer', label: 'Customer', kind: 'text' },
          { key: 'status', label: 'Status', kind: 'text' },
          { key: 'billed_on', label: 'Billed on', kind: 'date' },
          { key: 'age', label: 'Age (days)', kind: 'int' },
          { key: 'bucket', label: 'Age bucket', kind: 'text' },
          { key: 'total', label: 'Total', kind: 'money' },
          { key: 'paid', label: 'Paid', kind: 'money' },
          { key: 'balance', label: 'Balance', kind: 'money' },
          { key: 'credit_due', label: 'Credit due', kind: 'date' },
          { key: 'overdue', label: 'Overdue', kind: 'flag' },
        ],
        rows,
        totals: {
          total: round2(totals.total),
          paid: round2(totals.paid),
          balance: round2(totals.balance),
        },
        empty: 'No B2B order has a balance due.',
      },
    ],
    notes: [
      'Current snapshot of B2B orders with money still to collect (cancelled and refunded orders are excluded; orders still awaiting their advance are included – see the Status column). Demo orders are excluded.',
      'Overdue = the credit due date has passed. Orders without a credit due date are never flagged.',
    ],
  };
}

/* ---- 5. Product performance -------------------------------------------------- */

async function productsReport(query: ReportQuery): Promise<Report> {
  const range = resolveRange(query, false);
  const { gte, lt } = bounds(range);
  const supabase = createAdminClient();
  const { rows, truncated } = await fetchPaged(
    (from, to) =>
      supabase
        .from('order_items')
        .select('product_id, name, qty, line_total, order_id, orders!inner(channel)', { count: 'exact' })
        .in('orders.status', SALE_STATUSES)
        .eq('orders.is_demo', false)
        .gte('orders.created_at', gte)
        .lt('orders.created_at', lt)
        .order('id')
        .range(from, to),
    ITEM_LIMIT,
  );

  type ProductTally = {
    name: string;
    qty: number;
    revenue: number;
    d2cQty: number;
    b2bQty: number;
    orders: Set<string>;
  };
  // Deleted products (product_id null) are grouped by the name snapshot on the order line.
  const products = new Map<string, ProductTally>();
  for (const item of rows) {
    const key = item.product_id ?? `name:${item.name}`;
    const tally = products.get(key) ?? {
      name: item.name,
      qty: 0,
      revenue: 0,
      d2cQty: 0,
      b2bQty: 0,
      orders: new Set<string>(),
    };
    products.set(key, tally);
    tally.qty += item.qty;
    tally.revenue += Number(item.line_total);
    if (item.orders.channel === 'b2b') tally.b2bQty += item.qty;
    else tally.d2cQty += item.qty;
    tally.orders.add(item.order_id);
  }

  const ranked = [...products.values()].sort((a, b) =>
    query.sort === 'qty' ? b.qty - a.qty || b.revenue - a.revenue : b.revenue - a.revenue || b.qty - a.qty,
  );
  const totalQty = sum(ranked.map((p) => p.qty));
  const totalRevenue = round2(sum(ranked.map((p) => p.revenue)));
  const top = ranked.slice(0, query.limit);

  return {
    key: 'products',
    title: REPORT_TITLES.products,
    period: periodLabel(range),
    range,
    truncated,
    summary: [
      { label: 'Products sold', value: formatNumber(ranked.length) },
      { label: 'Pieces sold', value: formatNumber(totalQty) },
      { label: 'Revenue (taxable)', value: money(totalRevenue) },
    ],
    sections: [
      {
        title:
          ranked.length > top.length
            ? `Top ${top.length} of ${ranked.length} products by ${query.sort === 'qty' ? 'quantity' : 'revenue'}`
            : `Products by ${query.sort === 'qty' ? 'quantity' : 'revenue'}`,
        description: 'Revenue is the taxable line value (before GST and order-level discounts).',
        columns: [
          { key: 'rank', label: '#', kind: 'int' },
          { key: 'product', label: 'Product', kind: 'text' },
          { key: 'qty', label: 'Pieces', kind: 'int' },
          { key: 'd2c_qty', label: 'D2C pieces', kind: 'int' },
          { key: 'b2b_qty', label: 'B2B pieces', kind: 'int' },
          { key: 'orders', label: 'Orders', kind: 'int' },
          { key: 'revenue', label: 'Revenue', kind: 'money' },
          { key: 'average', label: 'Avg. price / piece', kind: 'money' },
          { key: 'share', label: 'Revenue share', kind: 'percent' },
        ],
        rows: top.map((product, index) => ({
          cells: {
            rank: index + 1,
            product: product.name,
            qty: product.qty,
            d2c_qty: product.d2cQty,
            b2b_qty: product.b2bQty,
            orders: product.orders.size,
            revenue: round2(product.revenue),
            average: product.qty ? round2(product.revenue / product.qty) : 0,
            share: totalRevenue > 0 ? round2((product.revenue / totalRevenue) * 100) : 0,
          },
        })),
        // totals cover every product sold in the period, not only the rows shown
        totals: {
          product: ranked.length > top.length ? `All ${ranked.length} products` : 'Total',
          qty: totalQty,
          d2c_qty: sum(ranked.map((p) => p.d2cQty)),
          b2b_qty: sum(ranked.map((p) => p.b2bQty)),
          revenue: totalRevenue,
        },
        empty: 'No products were sold in this period.',
      },
    ],
    notes: [SALES_BASIS, 'Grouped by order date (IST).', ...rangeNotes(range, false)],
  };
}

/* ---- entry points ------------------------------------------------------------ */

/** False in demo mode / without the service-role key: callers show a notice instead of querying. */
export function reportsAvailable(): boolean {
  return isSupabaseConfigured && isAdminClientConfigured();
}

/** Compute one report. Throws on a database error (callers render / return a friendly failure). */
export async function getReport(key: ReportKey, query: ReportQuery): Promise<Report> {
  switch (key) {
    case 'sales':
      return salesReport(query);
    case 'gst':
      return gstReport(query);
    case 'payments':
      return paymentsReport(query);
    case 'balances':
      return balancesReport();
    case 'products':
      return productsReport(query);
  }
}

/**
 * Flatten a report for `toCsv()`: the first section's header row comes first (so the
 * file opens as a normal table); further sections follow, each after a blank row
 * and a title row. Cells are raw values (numbers unformatted, dates as yyyy-mm-dd).
 */
export function reportToCsv(report: Report): { filename: string; headers: string[]; rows: ReportCell[][] } {
  const sectionRows = (section: ReportSection): ReportCell[][] => {
    const body = section.rows.map((row) => section.columns.map((column) => row.cells[column.key] ?? null));
    if (section.totals && section.rows.length > 0) {
      const totals = section.totals;
      body.push(section.columns.map((column, index) => totals[column.key] ?? (index === 0 ? 'Total' : null)));
    }
    return body;
  };
  const [first, ...rest] = report.sections;
  const rows: ReportCell[][] = first ? sectionRows(first) : [];
  for (const section of rest) {
    rows.push(
      [],
      [section.title],
      section.columns.map((column) => column.label),
      ...sectionRows(section),
    );
  }
  rows.push([], [`${report.title} · ${report.period}`]);
  if (report.truncated) rows.push(['Row limit reached: figures are incomplete. Narrow the date range.']);
  const span = report.range ? `${report.range.from}_to_${report.range.to}` : istDay(new Date());
  return {
    filename: `${report.key}-report_${span}.csv`,
    headers: first ? first.columns.map((column) => column.label) : [report.title],
    rows,
  };
}
