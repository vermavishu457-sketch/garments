import 'server-only';

import { getSessionUser, type SessionUser } from '@/lib/auth/session';
import { signedUrl } from '@/lib/storage/uploads';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import type { Tables } from '@/types/database';
import { parseQuoteFiles, type QuoteFile } from './schema';

export type Quote = Tables<'quotes'>;
export type QuoteMessage = Tables<'quote_messages'>;
export type Sample = Tables<'samples'>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/** How the buyer proved the quote is theirs. */
export type BuyerAccess = { quote: Quote; user: SessionUser | null; via: 'owner' | 'token' };

/**
 * Buyer-side authorisation for quote pages and actions (service role, so it
 * must be exact):
 *   · `token`   → the unguessable quotes.access_token from the guest's private link
 *   · `quoteId` → only for the signed-in user who owns the quote
 */
export async function resolveBuyerQuote(ref: {
  quoteId?: string | null;
  token?: string | null;
}): Promise<BuyerAccess | null> {
  if (!isAdminClientConfigured()) return null;
  const supabase = createAdminClient();
  const user = await getSessionUser().catch(() => null);

  if (ref.token) {
    if (!isUuid(ref.token)) return null;
    const { data } = await supabase.from('quotes').select('*').eq('access_token', ref.token).maybeSingle();
    return data ? { quote: data, user, via: 'token' } : null;
  }
  if (!isUuid(ref.quoteId) || !user) return null;
  const { data } = await supabase.from('quotes').select('*').eq('id', ref.quoteId).maybeSingle();
  return data && data.user_id === user.id ? { quote: data, user, via: 'owner' } : null;
}

export type QuoteFileLink = QuoteFile & { url: string | null };

/** Short-lived links to private files. Call only after `resolveBuyerQuote` succeeded. */
export async function signQuoteFiles(value: unknown): Promise<QuoteFileLink[]> {
  const files = parseQuoteFiles(value);
  return Promise.all(
    files.map(async (file) => ({ ...file, url: await signedUrl('quote-files', file.path, 15 * 60) })),
  );
}

export type QuoteThreadMessage = Pick<QuoteMessage, 'id' | 'sender_role' | 'body' | 'created_at'> & {
  attachments: QuoteFileLink[];
};

/** Everything the buyer's quote page shows besides the quote row itself. */
export async function loadQuoteExtras(quote: Quote): Promise<{
  files: QuoteFileLink[];
  messages: QuoteThreadMessage[];
  samples: Array<Sample & { paymentStatus: 'none' | 'pending' | 'captured' | 'rejected' }>;
  order: Pick<
    Tables<'orders'>,
    'id' | 'order_number' | 'status' | 'advance_due' | 'amount_paid' | 'payment_method'
  > | null;
}> {
  const supabase = createAdminClient();
  const [messageRows, sampleRows, orderRow, files] = await Promise.all([
    supabase.from('quote_messages').select('*').eq('quote_id', quote.id).order('created_at'),
    supabase.from('samples').select('*').eq('quote_id', quote.id).order('created_at', { ascending: false }),
    quote.converted_order_id
      ? supabase
          .from('orders')
          .select('id, order_number, status, advance_due, amount_paid, payment_method')
          .eq('id', quote.converted_order_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    signQuoteFiles(quote.files),
  ]);
  const messages = await Promise.all(
    (messageRows.data ?? []).map(async (row) => ({
      id: row.id,
      sender_role: row.sender_role,
      body: row.body,
      created_at: row.created_at,
      attachments: await signQuoteFiles(row.attachments),
    })),
  );
  return {
    files,
    messages,
    samples: await withPaymentStatus(sampleRows.data ?? []),
    order: orderRow.data,
  };
}

/** Latest payment state per sample (pending = UTR submitted, waiting for staff verification). */
export async function withPaymentStatus(
  samples: Sample[],
): Promise<Array<Sample & { paymentStatus: 'none' | 'pending' | 'captured' | 'rejected' }>> {
  if (samples.length === 0) return [];
  const { data: payments } = await createAdminClient()
    .from('payments')
    .select('sample_id, status, created_at')
    .in(
      'sample_id',
      samples.map((s) => s.id),
    )
    .order('created_at');
  return samples.map((sample) => {
    const own = (payments ?? []).filter((p) => p.sample_id === sample.id);
    const paymentStatus = own.some((p) => p.status === 'captured')
      ? ('captured' as const)
      : own.some((p) => p.status === 'pending')
        ? ('pending' as const)
        : own.some((p) => p.status === 'rejected')
          ? ('rejected' as const)
          : ('none' as const);
    return { ...sample, paymentStatus };
  });
}

/** The signed-in buyer's address book, default first (to prefill delivery / sample addresses). */
export async function loadSavedAddresses(
  userId: string | null | undefined,
): Promise<
  Array<
    Pick<
      Tables<'addresses'>,
      'id' | 'label' | 'name' | 'phone' | 'line1' | 'line2' | 'city' | 'state' | 'pincode'
    >
  >
> {
  if (!userId || !isAdminClientConfigured()) return [];
  const { data } = await createAdminClient()
    .from('addresses')
    .select('id, label, name, phone, line1, line2, city, state, pincode')
    .eq('user_id', userId)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(20);
  return data ?? [];
}
