import 'server-only';

import { ilikeTerm, param, type SearchParams } from '@/lib/admin/list';
import { getNotes, profileMap, type NoteView, type PersonLite } from '@/lib/admin/orders';
import type { StatusTone } from '@/lib/orders/state-machine';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import type { Enums, Tables } from '@/types/database';

/** Read side of the admin sample screens (paid samples before a bulk order). */
export type Sample = Tables<'samples'>;
export type SampleStatus = Enums<'sample_status'>;

export const SAMPLE_STATUSES: SampleStatus[] = ['requested', 'paid', 'dispatched', 'approved', 'rejected'];
export const SAMPLE_STATUS_LABELS: Record<SampleStatus, string> = {
  requested: 'Requested',
  paid: 'Paid',
  dispatched: 'Dispatched',
  approved: 'Approved by buyer',
  rejected: 'Rejected',
};
export const SAMPLE_STATUS_TONE: Record<SampleStatus, StatusTone> = {
  requested: 'warning',
  paid: 'info',
  dispatched: 'info',
  approved: 'success',
  rejected: 'danger',
};

type QuoteLite = Pick<
  Tables<'quotes'>,
  'id' | 'quote_number' | 'contact_name' | 'contact_phone' | 'contact_email' | 'business_name'
>;

export type SampleRow = Sample & { buyer: PersonLite | null; quote: QuoteLite | null };

export function sampleBuyer(row: SampleRow): { name: string; phone: string | null; email: string | null } {
  return {
    name:
      row.buyer?.business_name ??
      row.quote?.business_name ??
      row.buyer?.name ??
      row.quote?.contact_name ??
      'Buyer',
    phone: row.buyer?.phone ?? row.quote?.contact_phone ?? null,
    email: row.buyer?.email ?? row.quote?.contact_email ?? null,
  };
}

async function attach(samples: Sample[]): Promise<SampleRow[]> {
  const quoteIds = samples.map((s) => s.quote_id).filter((v): v is string => Boolean(v));
  const [people, quotes] = await Promise.all([
    profileMap(samples.map((s) => s.user_id)),
    quoteIds.length
      ? createAdminClient()
          .from('quotes')
          .select('id, quote_number, contact_name, contact_phone, contact_email, business_name')
          .in('id', quoteIds)
      : Promise.resolve({ data: [] as QuoteLite[] }),
  ]);
  const quoteById = new Map((quotes.data ?? []).map((q) => [q.id, q]));
  return samples.map((sample) => ({
    ...sample,
    buyer: (sample.user_id && people.get(sample.user_id)) || null,
    quote: (sample.quote_id && quoteById.get(sample.quote_id)) || null,
  }));
}

export type SampleFilters = { q?: string; status?: SampleStatus };

export function sampleFilters(searchParams: SearchParams): SampleFilters {
  const status = param(searchParams, 'status');
  return {
    q: param(searchParams, 'q'),
    status: SAMPLE_STATUSES.includes(status as SampleStatus) ? (status as SampleStatus) : undefined,
  };
}

export async function fetchSamples(
  filters: SampleFilters,
  range: { from: number; to: number },
): Promise<{ rows: SampleRow[]; total: number }> {
  if (!isAdminClientConfigured()) return { rows: [], total: 0 };
  let query = createAdminClient().from('samples').select('*', { count: 'exact' });
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.q) {
    const term = ilikeTerm(filters.q);
    query = query.or(`sample_number.ilike.${term},product_name.ilike.${term},awb.ilike.${term}`);
  }
  const { data, count, error } = await query
    .order('created_at', { ascending: false })
    .range(range.from, range.to);
  if (error) console.error('[admin/samples] list failed', error);
  return { rows: await attach(data ?? []), total: count ?? 0 };
}

export type SampleDetail = {
  sample: SampleRow;
  payments: Tables<'payments'>[];
  notes: NoteView[];
};

export async function getSampleDetail(id: string): Promise<SampleDetail | null> {
  if (!isAdminClientConfigured() || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = createAdminClient();
  const { data: sample } = await supabase.from('samples').select('*').eq('id', id).maybeSingle();
  if (!sample) return null;
  const [rows, payments, notes] = await Promise.all([
    attach([sample]),
    supabase.from('payments').select('*').eq('sample_id', id).order('created_at', { ascending: false }),
    getNotes('sample', id),
  ]);
  return { sample: rows[0]!, payments: payments.data ?? [], notes };
}
