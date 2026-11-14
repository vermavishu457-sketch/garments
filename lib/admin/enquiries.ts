import 'server-only';

import { ilikeTerm, istRange, listParams, param, type ListParams, type SearchParams } from '@/lib/admin/list';
import type { StatusTone } from '@/lib/orders/state-machine';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Enums, Tables } from '@/types/database';

/** Reads for the enquiries inbox. Callers authorise first (`requirePermission('enquiries')`). */

export type Enquiry = Tables<'enquiries'>;
export type EnquiryStatus = Enums<'enquiry_status'>;
export type EnquiryType = Enums<'enquiry_type'>;

export const ENQUIRY_STATUSES: readonly EnquiryStatus[] = ['new', 'replied', 'closed', 'spam'];
export const ENQUIRY_TYPES: readonly EnquiryType[] = [
  'general',
  'bulk',
  'custom',
  'complaint',
  'dealership',
  'catalog',
];

export const ENQUIRY_STATUS_LABELS: Record<EnquiryStatus, string> = {
  new: 'New',
  replied: 'Replied',
  closed: 'Closed',
  spam: 'Spam',
};
export const ENQUIRY_STATUS_TONE: Record<EnquiryStatus, StatusTone> = {
  new: 'warning',
  replied: 'info',
  closed: 'neutral',
  spam: 'danger',
};
export const ENQUIRY_TYPE_LABELS: Record<EnquiryType, string> = {
  general: 'General',
  bulk: 'Bulk order',
  custom: 'Custom / private label',
  complaint: 'Complaint',
  dealership: 'Dealership',
  catalog: 'Catalogue request',
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (value: string | undefined | null): value is string =>
  Boolean(value && UUID_RE.test(value));

/* ---- staff directory (assignment, author names) ---------------------------------- */

export type StaffOption = { id: string; name: string };

const staffName = (p: { full_name: string | null; email: string | null }): string =>
  p.full_name?.trim() || p.email || 'Staff';

/** Admins + staff who may work the given area (used for "assign to"). */
export async function listAssignableStaff(permission: 'enquiries' | 'quotes'): Promise<StaffOption[]> {
  const { data, error } = await createAdminClient()
    .from('profiles')
    .select('id, full_name, email, role, staff_permissions')
    .in('role', ['admin', 'staff'])
    .order('full_name', { ascending: true })
    .limit(200);
  if (error) console.error('[enquiries] staff list:', error.message);
  return (data ?? [])
    .filter((p) => p.role === 'admin' || p.staff_permissions.includes(permission))
    .map((p) => ({ id: p.id, name: staffName(p) }));
}

async function namesOf(ids: Array<string | null>): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(isUuid))];
  if (unique.length === 0) return new Map();
  const { data } = await createAdminClient().from('profiles').select('id, full_name, email').in('id', unique);
  return new Map((data ?? []).map((p) => [p.id, staffName(p)]));
}

/* ---- list ------------------------------------------------------------------------ */

export type EnquiryFilters = {
  q?: string;
  status?: EnquiryStatus;
  type?: EnquiryType;
  /** 'me' | 'none' | staff uuid */
  assigned?: string;
  from?: string;
  to?: string;
};

export function enquiryFilters(searchParams: SearchParams): EnquiryFilters {
  const status = param(searchParams, 'status');
  const type = param(searchParams, 'type');
  const assigned = param(searchParams, 'assigned');
  return {
    q: param(searchParams, 'q'),
    status: ENQUIRY_STATUSES.includes(status as EnquiryStatus) ? (status as EnquiryStatus) : undefined,
    type: ENQUIRY_TYPES.includes(type as EnquiryType) ? (type as EnquiryType) : undefined,
    assigned: assigned === 'me' || assigned === 'none' || isUuid(assigned) ? assigned : undefined,
    from: param(searchParams, 'from'),
    to: param(searchParams, 'to'),
  };
}

const LIST_COLUMNS =
  'id, name, email, phone, message, type, status, source, utm_source, utm_medium, utm_campaign, utm_term, utm_content, assigned_to, language, created_at';
export type EnquiryListRow = Pick<
  Enquiry,
  | 'id'
  | 'name'
  | 'email'
  | 'phone'
  | 'message'
  | 'type'
  | 'status'
  | 'source'
  | 'utm_source'
  | 'utm_medium'
  | 'utm_campaign'
  | 'utm_term'
  | 'utm_content'
  | 'assigned_to'
  | 'language'
  | 'created_at'
>;

function filteredQuery(filters: EnquiryFilters, currentUserId: string, withCount: boolean) {
  let query = createAdminClient()
    .from('enquiries')
    .select(LIST_COLUMNS, withCount ? { count: 'exact' } : undefined)
    .order('created_at', { ascending: false });
  // spam stays out of the default inbox; it is one click away in the status filter
  if (filters.status) query = query.eq('status', filters.status);
  else query = query.neq('status', 'spam');
  if (filters.type) query = query.eq('type', filters.type);
  if (filters.assigned === 'none') query = query.is('assigned_to', null);
  else if (filters.assigned)
    query = query.eq('assigned_to', filters.assigned === 'me' ? currentUserId : filters.assigned);
  const range = istRange(filters.from, filters.to);
  if (range.gte) query = query.gte('created_at', range.gte);
  if (range.lt) query = query.lt('created_at', range.lt);
  if (filters.q) {
    const term = ilikeTerm(filters.q);
    query = query.or(`name.ilike.${term},email.ilike.${term},phone.ilike.${term},message.ilike.${term}`);
  }
  return query;
}

export async function listEnquiries(
  searchParams: SearchParams,
  currentUserId: string,
): Promise<{
  rows: EnquiryListRow[];
  total: number;
  params: ListParams;
  filters: EnquiryFilters;
  assignees: Map<string, string>;
}> {
  const params = listParams(searchParams);
  const filters = enquiryFilters(searchParams);
  const { data, count, error } = await filteredQuery(filters, currentUserId, true).range(
    params.from,
    params.to,
  );
  if (error) console.error('[enquiries] list:', error.message);
  const rows = data ?? [];
  return {
    rows,
    total: count ?? 0,
    params,
    filters,
    assignees: await namesOf(rows.map((r) => r.assigned_to)),
  };
}

export const ENQUIRY_EXPORT_LIMIT = 5000;

/** Rows for the CSV export: same filters as the list, newest first, capped. */
export async function enquiriesForExport(
  searchParams: SearchParams,
  currentUserId: string,
): Promise<{ headers: string[]; rows: Array<Array<string | null>> }> {
  const { data, error } = await filteredQuery(enquiryFilters(searchParams), currentUserId, false).limit(
    ENQUIRY_EXPORT_LIMIT,
  );
  if (error) throw new Error(error.message);
  const assignees = await namesOf(data.map((r) => r.assigned_to));
  return {
    headers: [
      'Received (IST)',
      'Name',
      'E-mail',
      'Phone',
      'Type',
      'Status',
      'Assigned to',
      'Message',
      'Source',
      'UTM source',
      'UTM medium',
      'UTM campaign',
      'UTM term',
      'UTM content',
      'Language',
    ],
    rows: data.map((r) => [
      new Date(r.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false }),
      r.name,
      r.email,
      r.phone,
      ENQUIRY_TYPE_LABELS[r.type],
      ENQUIRY_STATUS_LABELS[r.status],
      r.assigned_to ? (assignees.get(r.assigned_to) ?? '') : '',
      r.message,
      r.source,
      r.utm_source,
      r.utm_medium,
      r.utm_campaign,
      r.utm_term,
      r.utm_content,
      r.language,
    ]),
  };
}

/** Counts per status for the inbox tabs. */
export async function enquiryStatusCounts(): Promise<Record<EnquiryStatus, number>> {
  const supabase = createAdminClient();
  const counts = await Promise.all(
    ENQUIRY_STATUSES.map((status) =>
      supabase.from('enquiries').select('id', { count: 'exact', head: true }).eq('status', status),
    ),
  );
  return Object.fromEntries(ENQUIRY_STATUSES.map((status, i) => [status, counts[i]?.count ?? 0])) as Record<
    EnquiryStatus,
    number
  >;
}

/* ---- detail ---------------------------------------------------------------------- */

export type ThreadEntry =
  | {
      kind: 'reply';
      id: string;
      at: string;
      author: string;
      subject: string | null;
      body: string;
      channel: string;
      sentAt: string | null;
    }
  | { kind: 'note'; id: string; at: string; author: string; body: string };

export type EnquiryDetail = {
  enquiry: Enquiry;
  thread: ThreadEntry[];
  assigneeName: string | null;
  /** other enquiries from the same e-mail / phone */
  related: Array<Pick<Enquiry, 'id' | 'type' | 'status' | 'created_at' | 'message'>>;
};

export async function getEnquiry(id: string): Promise<EnquiryDetail | null> {
  if (!isUuid(id)) return null;
  const supabase = createAdminClient();
  const { data: enquiry } = await supabase.from('enquiries').select('*').eq('id', id).maybeSingle();
  if (!enquiry) return null;

  const contactFilters = [
    enquiry.email ? `email.eq.${JSON.stringify(enquiry.email)}` : null,
    enquiry.phone ? `phone.eq.${JSON.stringify(enquiry.phone)}` : null,
  ].filter(Boolean);

  const [replies, notes, related] = await Promise.all([
    supabase
      .from('enquiry_replies')
      .select('id, author_id, channel, subject, body, sent_at, created_at')
      .eq('enquiry_id', id)
      .order('created_at', { ascending: true })
      .limit(200),
    supabase
      .from('internal_notes')
      .select('id, author_id, body, created_at')
      .eq('entity_type', 'enquiry')
      .eq('entity_id', id)
      .order('created_at', { ascending: true })
      .limit(200),
    contactFilters.length
      ? supabase
          .from('enquiries')
          .select('id, type, status, created_at, message')
          .or(contactFilters.join(','))
          .neq('id', id)
          .order('created_at', { ascending: false })
          .limit(5)
      : Promise.resolve({ data: [] }),
  ]);

  const names = await namesOf([
    enquiry.assigned_to,
    ...(replies.data ?? []).map((r) => r.author_id),
    ...(notes.data ?? []).map((n) => n.author_id),
  ]);
  const author = (authorId: string | null) => (authorId ? (names.get(authorId) ?? 'Staff') : 'System');

  const thread: ThreadEntry[] = [
    ...(replies.data ?? []).map((r): ThreadEntry => ({
      kind: 'reply',
      id: r.id,
      at: r.created_at,
      author: author(r.author_id),
      subject: r.subject,
      body: r.body,
      channel: r.channel,
      sentAt: r.sent_at,
    })),
    ...(notes.data ?? []).map((n): ThreadEntry => ({
      kind: 'note',
      id: n.id,
      at: n.created_at,
      author: author(n.author_id),
      body: n.body,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return {
    enquiry,
    thread,
    assigneeName: enquiry.assigned_to ? (names.get(enquiry.assigned_to) ?? null) : null,
    related: related.data ?? [],
  };
}

/* ---- canned replies ------------------------------------------------------------- */

export type CannedReply = {
  id: string;
  label: string;
  /** enquiry types this template suits best (shown first) */
  types: EnquiryType[];
  en: { subject: string; body: string };
  hi: { subject: string; body: string };
};

/**
 * Starting points for e-mail replies, in English and Hindi. `{name}`, `{brand}`,
 * `{phone}`, `{whatsapp}`, `{email}` and `{site}` are filled in by `fillCannedReplies`.
 * They deliberately contain NO prices, MOQ, lead times or policies: those are
 * business decisions that live in site settings / quotes, so staff add them per reply.
 */
const CANNED_REPLIES: CannedReply[] = [
  {
    id: 'thanks',
    label: 'Thank you, we are on it',
    types: ['general'],
    en: {
      subject: 'Thank you for contacting {brand}',
      body: 'Hello {name},\n\nThank you for writing to {brand}. We have received your message and our team is looking into it. We will get back to you shortly with the details.\n\nIf it is urgent, please call or WhatsApp us on {phone}.\n\nRegards,\n{brand}',
    },
    hi: {
      subject: '{brand} से संपर्क करने के लिए धन्यवाद',
      body: 'नमस्ते {name} जी,\n\n{brand} को लिखने के लिए धन्यवाद। आपका संदेश हमें मिल गया है और हमारी टीम इसे देख रही है। हम जल्द ही पूरी जानकारी के साथ आपसे संपर्क करेंगे।\n\nअगर ज़रूरी हो तो कृपया {phone} पर कॉल या WhatsApp करें।\n\nधन्यवाद,\n{brand}',
    },
  },
  {
    id: 'bulk-details',
    label: 'Bulk order: ask for requirements',
    types: ['bulk', 'custom'],
    en: {
      subject: 'Your bulk order enquiry: a few details needed',
      body: 'Hello {name},\n\nThank you for your bulk order enquiry. To prepare an accurate quotation, please share:\n\n1. Product(s) and fabric / GSM you need\n2. Quantity per size and colour\n3. Customisation: logo print or embroidery, labels, packaging (please attach your artwork)\n4. Delivery city and PIN code\n5. The date you need the goods by\n\nYou can also fill in the bulk order form on our website: {site}/bulk-order\n\nOnce we have these details we will send you a quotation with pricing and delivery time.\n\nRegards,\n{brand}\n{phone}',
    },
    hi: {
      subject: 'आपकी बल्क ऑर्डर पूछताछ: कुछ जानकारी चाहिए',
      body: 'नमस्ते {name} जी,\n\nबल्क ऑर्डर की पूछताछ के लिए धन्यवाद। सही कोटेशन बनाने के लिए कृपया यह जानकारी भेजें:\n\n1. कौन-सा प्रोडक्ट और कपड़ा / GSM चाहिए\n2. हर साइज़ और रंग की मात्रा\n3. कस्टमाइज़ेशन: लोगो प्रिंट या एम्ब्रॉयडरी, लेबल, पैकेजिंग (अपना आर्टवर्क साथ भेजें)\n4. डिलीवरी का शहर और PIN कोड\n5. माल किस तारीख तक चाहिए\n\nआप हमारी वेबसाइट पर बल्क ऑर्डर फ़ॉर्म भी भर सकते हैं: {site}/hi/bulk-order\n\nयह जानकारी मिलते ही हम आपको रेट और डिलीवरी समय के साथ कोटेशन भेज देंगे।\n\nधन्यवाद,\n{brand}\n{phone}',
    },
  },
  {
    id: 'catalogue',
    label: 'Catalogue and prices',
    types: ['catalog', 'general'],
    en: {
      subject: 'Our product catalogue',
      body: 'Hello {name},\n\nThank you for your interest in {brand}. You can see our full range, with fabrics, sizes and colours, here: {site}/products\n\nWe are a manufacturer, so wholesale prices depend on the quantity and customisation. Tell us which products and quantities you are looking at and we will send you a quotation.\n\nRegards,\n{brand}\n{phone}',
    },
    hi: {
      subject: 'हमारा प्रोडक्ट कैटलॉग',
      body: 'नमस्ते {name} जी,\n\n{brand} में रुचि दिखाने के लिए धन्यवाद। हमारी पूरी रेंज (कपड़ा, साइज़ और रंग के साथ) आप यहाँ देख सकते हैं: {site}/hi/products\n\nहम खुद निर्माता हैं, इसलिए होलसेल रेट मात्रा और कस्टमाइज़ेशन पर निर्भर करते हैं। आप कौन-से प्रोडक्ट और कितनी मात्रा लेना चाहते हैं, यह बता दें, हम आपको कोटेशन भेज देंगे।\n\nधन्यवाद,\n{brand}\n{phone}',
    },
  },
  {
    id: 'sample',
    label: 'Sample before bulk order',
    types: ['bulk', 'custom'],
    en: {
      subject: 'Samples from {brand}',
      body: 'Hello {name},\n\nYes, we can arrange a sample before you place a bulk order. Please confirm the product, colour and size you want to check, along with your delivery address and PIN code.\n\nWe will then confirm the sample charge and the dispatch date.\n\nRegards,\n{brand}\n{phone}',
    },
    hi: {
      subject: '{brand} से सैंपल',
      body: 'नमस्ते {name} जी,\n\nजी हाँ, बल्क ऑर्डर से पहले हम सैंपल भेज सकते हैं। कृपया बताएँ कि आपको कौन-सा प्रोडक्ट, रंग और साइज़ देखना है, साथ ही अपना डिलीवरी पता और PIN कोड भेजें।\n\nइसके बाद हम सैंपल चार्ज और भेजने की तारीख कन्फ़र्म कर देंगे।\n\nधन्यवाद,\n{brand}\n{phone}',
    },
  },
  {
    id: 'complaint',
    label: 'Complaint: acknowledge and ask for proof',
    types: ['complaint'],
    en: {
      subject: 'We are sorry: help us resolve this quickly',
      body: 'Hello {name},\n\nWe are sorry for the trouble you have faced. We want to put this right.\n\nPlease reply with your order number and a few clear photos of the issue (and of the packing label, if you have it). Our quality team will review it on priority and come back to you with a resolution.\n\nRegards,\n{brand}\n{phone}',
    },
    hi: {
      subject: 'असुविधा के लिए खेद है: इसे जल्दी हल करने में मदद करें',
      body: 'नमस्ते {name} जी,\n\nआपको हुई परेशानी के लिए हमें खेद है। हम इसे ठीक करना चाहते हैं।\n\nकृपया अपना ऑर्डर नंबर और समस्या की कुछ साफ़ फ़ोटो भेजें (पैकिंग लेबल की फ़ोटो भी, अगर हो)। हमारी क्वालिटी टीम इसे प्राथमिकता से देखेगी और समाधान के साथ आपसे संपर्क करेगी।\n\nधन्यवाद,\n{brand}\n{phone}',
    },
  },
  {
    id: 'dealership',
    label: 'Dealership: ask for business details',
    types: ['dealership'],
    en: {
      subject: 'Dealership enquiry with {brand}',
      body: 'Hello {name},\n\nThank you for your interest in working with {brand} as a dealer / distributor.\n\nTo take this forward, please share your firm name, GSTIN, city and the area you cover, the products you are interested in, and your expected monthly volume. Our sales team will then call you to discuss the terms.\n\nRegards,\n{brand}\n{phone}',
    },
    hi: {
      subject: '{brand} के साथ डीलरशिप की पूछताछ',
      body: 'नमस्ते {name} जी,\n\n{brand} के साथ डीलर / डिस्ट्रीब्यूटर के रूप में जुड़ने में रुचि दिखाने के लिए धन्यवाद।\n\nआगे बढ़ने के लिए कृपया अपनी फ़र्म का नाम, GSTIN, शहर और आपका एरिया, जिन प्रोडक्ट में रुचि है, और हर महीने की अनुमानित मात्रा बताएँ। इसके बाद हमारी सेल्स टीम शर्तों पर बात करने के लिए आपको कॉल करेगी।\n\nधन्यवाद,\n{brand}\n{phone}',
    },
  },
];

/** Templates with the tokens replaced, ordered so the ones matching the enquiry type come first. */
export function fillCannedReplies(
  tokens: { name: string; brand: string; phone: string; whatsapp: string; email: string; site: string },
  type: EnquiryType,
): CannedReply[] {
  const fill = (text: string) =>
    text.replace(/\{(name|brand|phone|whatsapp|email|site)\}/g, (_, key: keyof typeof tokens) => tokens[key]);
  return [...CANNED_REPLIES]
    .sort((a, b) => Number(b.types.includes(type)) - Number(a.types.includes(type)))
    .map((t) => ({
      ...t,
      en: { subject: fill(t.en.subject), body: fill(t.en.body) },
      hi: { subject: fill(t.hi.subject), body: fill(t.hi.body) },
    }));
}
