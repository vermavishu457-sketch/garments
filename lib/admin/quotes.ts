import 'server-only';

import { z } from 'zod';
import { ilikeTerm, istRange, param, type SearchParams } from '@/lib/admin/list';
import {
  getNotes,
  profileMap,
  staffList,
  todayIST,
  type NoteView,
  type PersonLite,
  type StaffOption,
} from '@/lib/admin/orders';
import type { QuoteCharge, QuoteLine } from '@/lib/pricing/tiers';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import type { Enums, Json, Tables } from '@/types/database';

/** Read side of the admin quote (RFQ) pipeline. */
export type Quote = Tables<'quotes'>;
export type QuoteStatus = Enums<'quote_status'>;

export const QUOTE_STATUSES: QuoteStatus[] = [
  'new',
  'in_review',
  'quoted',
  'negotiating',
  'accepted',
  'rejected',
  'expired',
  'converted',
];

/* ---- jsonb parsing (never trust the shape of stored JSON) ---------------------- */

const num = z.coerce.number().catch(0);

const requestItemSchema = z.object({
  product_id: z.string().nullish(),
  product_name: z.string().catch('Product'),
  matrix: z.array(z.object({ color: z.string().catch(''), size: z.string().catch(''), qty: num })).catch([]),
  total_qty: num,
  customization: z.record(z.unknown()).nullish().catch(null),
});
export type RequestItem = z.infer<typeof requestItemSchema>;

const fileSchema = z.object({
  path: z.string(),
  name: z.string().catch('File'),
  size: num,
  mime: z.string().catch(''),
});
export type StoredFile = z.infer<typeof fileSchema>;

const lineSchema = z.object({
  product_id: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  description: z.string().catch(''),
  hsn_code: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  qty: num,
  unit_price: num,
  customization_charge: num,
  gst_percent: num,
  overridden: z.boolean().optional(),
  needs_review: z.boolean().optional(),
});
const chargeSchema = z.object({ label: z.string().catch(''), amount: num, gst_percent: num });

function parseList<S extends z.ZodTypeAny>(schema: S, value: Json | null | undefined): Array<z.infer<S>> {
  if (!Array.isArray(value)) return [];
  const out: Array<z.infer<S>> = [];
  for (const entry of value) {
    const parsed = schema.safeParse(entry);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

export const parseRequestItems = (value: Json | null | undefined): RequestItem[] =>
  parseList(requestItemSchema, value);
export const parseFiles = (value: Json | null | undefined): StoredFile[] => parseList(fileSchema, value);
export const parseLines = (value: Json | null | undefined): QuoteLine[] => parseList(lineSchema, value);
export const parseCharges = (value: Json | null | undefined): QuoteCharge[] => parseList(chargeSchema, value);

export function requestedPieces(items: RequestItem[]): number {
  return items.reduce((sum, item) => sum + (item.total_qty || item.matrix.reduce((s, m) => s + m.qty, 0)), 0);
}

/** A sent quotation whose validity date has passed (or that was marked expired). */
export function isExpired(quote: Pick<Quote, 'status' | 'quote_valid_until'>, today: string): boolean {
  if (quote.status === 'expired') return true;
  return (
    (quote.status === 'quoted' || quote.status === 'negotiating') &&
    Boolean(quote.quote_valid_until) &&
    quote.quote_valid_until! < today
  );
}

/** yyyy-mm-dd + n days (calendar arithmetic, no time zone involved). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/* ---- list / board ------------------------------------------------------------ */

export type QuoteFilters = {
  q?: string;
  status?: QuoteStatus;
  assigned?: string;
  from?: string;
  to?: string;
};

export function quoteFilters(searchParams: SearchParams): QuoteFilters {
  const status = param(searchParams, 'status');
  const assigned = param(searchParams, 'assigned');
  return {
    q: param(searchParams, 'q'),
    status: QUOTE_STATUSES.includes(status as QuoteStatus) ? (status as QuoteStatus) : undefined,
    assigned: assigned && (assigned === 'none' || /^[0-9a-f-]{36}$/i.test(assigned)) ? assigned : undefined,
    from: param(searchParams, 'from'),
    to: param(searchParams, 'to'),
  };
}

export type QuoteCard = {
  id: string;
  /** kanban column (expired quotes stay in "Quoted", muted) */
  column: Exclude<QuoteStatus, 'expired'>;
  title: string;
  status: QuoteStatus;
  quoteNumber: string;
  business: string;
  contact: string;
  city: string | null;
  pieces: number;
  amount: number | null;
  createdAt: string;
  ageDays: number;
  validUntil: string | null;
  expired: boolean;
  assigneeId: string | null;
  assigneeName: string | null;
  hasQuotation: boolean;
  wasSent: boolean;
  isDemo: boolean;
};

const LIST_COLUMNS =
  'id, quote_number, status, contact_name, business_name, city, state, items, lines, quoted_amount, quote_valid_until, quoted_at, assigned_to, created_at, updated_at, is_demo';
type QuoteListRow = Pick<
  Quote,
  | 'id'
  | 'quote_number'
  | 'status'
  | 'contact_name'
  | 'business_name'
  | 'city'
  | 'state'
  | 'items'
  | 'lines'
  | 'quoted_amount'
  | 'quote_valid_until'
  | 'quoted_at'
  | 'assigned_to'
  | 'created_at'
  | 'updated_at'
  | 'is_demo'
>;

function toCard(row: QuoteListRow, staffName: Map<string, string>, today: string, now: number): QuoteCard {
  const lines = parseLines(row.lines);
  const pieces =
    lines.length > 0 ? lines.reduce((s, l) => s + l.qty, 0) : requestedPieces(parseRequestItems(row.items));
  return {
    id: row.id,
    column: row.status === 'expired' ? 'quoted' : row.status,
    title: row.quote_number,
    status: row.status,
    quoteNumber: row.quote_number,
    business: row.business_name || row.contact_name,
    contact: row.contact_name,
    city: [row.city, row.state].filter(Boolean).join(', ') || null,
    pieces,
    amount: row.quoted_amount === null ? null : Number(row.quoted_amount),
    createdAt: row.created_at,
    ageDays: Math.max(0, Math.floor((now - new Date(row.created_at).getTime()) / 86_400_000)),
    validUntil: row.quote_valid_until,
    expired: isExpired(row, today),
    assigneeId: row.assigned_to,
    assigneeName: (row.assigned_to && staffName.get(row.assigned_to)) || null,
    hasQuotation: row.quoted_amount !== null && lines.length > 0,
    wasSent: Boolean(row.quoted_at),
    isDemo: row.is_demo,
  };
}

function searchClause(q: string): string {
  const term = ilikeTerm(q);
  return ['quote_number', 'business_name', 'contact_name', 'contact_phone', 'contact_email', 'gst_number']
    .map((column) => `${column}.ilike.${term}`)
    .join(',');
}

/** Closed columns (rejected / converted) only show recent cards so the board stays light. */
export const BOARD_CLOSED_DAYS = 60;

export async function getQuoteBoard(
  filters: QuoteFilters,
): Promise<{ cards: QuoteCard[]; staff: StaffOption[] }> {
  if (!isAdminClientConfigured()) return { cards: [], staff: [] };
  const supabase = createAdminClient();
  const now = Date.now();
  const closedSince = new Date(now - BOARD_CLOSED_DAYS * 86_400_000).toISOString();

  const build = (closed: boolean) => {
    let query = supabase.from('quotes').select(LIST_COLUMNS);
    query = closed
      ? query.in('status', ['rejected', 'converted']).gte('updated_at', closedSince)
      : query.in('status', ['new', 'in_review', 'quoted', 'negotiating', 'accepted', 'expired']);
    if (filters.assigned === 'none') query = query.is('assigned_to', null);
    else if (filters.assigned) query = query.eq('assigned_to', filters.assigned);
    if (filters.q) query = query.or(searchClause(filters.q));
    return query.order('created_at', { ascending: false }).limit(closed ? 100 : 400);
  };
  const [open, closed, staff] = await Promise.all([build(false), build(true), staffList()]);
  const staffName = new Map(staff.map((s) => [s.id, s.name]));
  const today = todayIST();
  return {
    cards: [...(open.data ?? []), ...(closed.data ?? [])].map((row) => toCard(row, staffName, today, now)),
    staff,
  };
}

export async function fetchQuotes(
  filters: QuoteFilters,
  range: { from: number; to: number },
): Promise<{ rows: QuoteCard[]; total: number; staff: StaffOption[] }> {
  if (!isAdminClientConfigured()) return { rows: [], total: 0, staff: [] };
  let query = createAdminClient().from('quotes').select(LIST_COLUMNS, { count: 'exact' });
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.assigned === 'none') query = query.is('assigned_to', null);
  else if (filters.assigned) query = query.eq('assigned_to', filters.assigned);
  const dates = istRange(filters.from, filters.to);
  if (dates.gte) query = query.gte('created_at', dates.gte);
  if (dates.lt) query = query.lt('created_at', dates.lt);
  if (filters.q) query = query.or(searchClause(filters.q));
  const [{ data, count, error }, staff] = await Promise.all([
    query.order('created_at', { ascending: false }).range(range.from, range.to),
    staffList(),
  ]);
  if (error) console.error('[admin/quotes] list failed', error);
  const staffName = new Map(staff.map((s) => [s.id, s.name]));
  const today = todayIST();
  const now = Date.now();
  return { rows: (data ?? []).map((row) => toCard(row, staffName, today, now)), total: count ?? 0, staff };
}

/* ---- detail ------------------------------------------------------------------ */

export type QuoteMessageView = {
  id: string;
  role: 'buyer' | 'staff' | 'system';
  sender: string;
  body: string;
  attachments: StoredFile[];
  created_at: string;
};

export type QuoteDetail = {
  quote: Quote;
  items: RequestItem[];
  files: StoredFile[];
  lines: QuoteLine[];
  charges: QuoteCharge[];
  buyer: PersonLite | null;
  buyerAddress: Tables<'addresses'> | null;
  messages: QuoteMessageView[];
  samples: Array<Pick<Tables<'samples'>, 'id' | 'sample_number' | 'product_name' | 'status' | 'created_at'>>;
  order: Pick<Tables<'orders'>, 'id' | 'order_number' | 'status'> | null;
  staff: StaffOption[];
  notes: NoteView[];
  expired: boolean;
  today: string;
  /** longest product lead time among the requested products (a starting point for the quotation) */
  suggestedLeadTime: number | null;
};

export async function getQuoteDetail(id: string): Promise<QuoteDetail | null> {
  if (!isAdminClientConfigured() || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = createAdminClient();
  const { data: quote } = await supabase.from('quotes').select('*').eq('id', id).maybeSingle();
  if (!quote) return null;

  const [messages, samples, order, address, staff, notes] = await Promise.all([
    supabase.from('quote_messages').select('*').eq('quote_id', id).order('created_at'),
    supabase
      .from('samples')
      .select('id, sample_number, product_name, status, created_at')
      .eq('quote_id', id)
      .order('created_at', { ascending: false }),
    quote.converted_order_id
      ? supabase
          .from('orders')
          .select('id, order_number, status')
          .eq('id', quote.converted_order_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    quote.user_id
      ? supabase
          .from('addresses')
          .select('*')
          .eq('user_id', quote.user_id)
          .order('is_default', { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    staffList(),
    getNotes('quote', id),
  ]);
  const people = await profileMap([quote.user_id, ...(messages.data ?? []).map((m) => m.sender_id)]);
  const today = todayIST();
  const items = parseRequestItems(quote.items);
  const productIds = items
    .map((i) => i.product_id)
    .filter((v): v is string => Boolean(v) && /^[0-9a-f-]{36}$/i.test(v!));
  const { data: products } = productIds.length
    ? await supabase.from('products').select('lead_time_days').in('id', productIds)
    : { data: [] };
  const leadTimes = (products ?? []).map((p) => p.lead_time_days);

  return {
    quote,
    items,
    suggestedLeadTime: leadTimes.length ? Math.max(...leadTimes) : null,
    files: parseFiles(quote.files),
    lines: parseLines(quote.lines),
    charges: parseCharges(quote.charges),
    buyer: (quote.user_id && people.get(quote.user_id)) || null,
    buyerAddress: address.data ?? null,
    messages: (messages.data ?? []).map((m) => {
      const role = m.sender_role === 'staff' || m.sender_role === 'system' ? m.sender_role : 'buyer';
      return {
        id: m.id,
        role,
        sender:
          role === 'system'
            ? 'System'
            : ((m.sender_id && people.get(m.sender_id)?.name) ??
              (role === 'staff' ? 'Sales team' : quote.contact_name)),
        body: m.body,
        attachments: parseFiles(m.attachments),
        created_at: m.created_at,
      };
    }),
    samples: samples.data ?? [],
    order: order.data ?? null,
    staff,
    notes,
    expired: isExpired(quote, today),
    today,
  };
}
