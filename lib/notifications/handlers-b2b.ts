import 'server-only';

import { z } from 'zod';
import { B2BApproval } from '@/emails/B2BApproval';
import type { EmailItem } from '@/emails/components';
import { EnquiryAutoReply } from '@/emails/EnquiryAutoReply';
import { Message } from '@/emails/Message';
import { QuoteAccepted } from '@/emails/QuoteAccepted';
import { QuoteReceived } from '@/emails/QuoteReceived';
import { QuoteSent } from '@/emails/QuoteSent';
import { pick } from '@/lib/i18n/routing';
import { generateQuotePdf } from '@/lib/pdf/generate';
import { advanceAmount } from '@/lib/pricing/tiers';
import { formatDate } from '@/lib/utils';
import type { Enums } from '@/types/database';
import { alreadyLogged, loadOrder, loadProfile, loadQuote, type Quote } from './context';
import { alertStaff, deliverToCustomer, mail, wa } from './deliver';
import { excerpt, invoiceAttachment, money, plainText, say, type Handler } from './handler-utils';
import { absoluteUrl } from './links';
import { adminPaths, customerPaths } from './paths';
import { buildRecipient, formConsent } from './routing';

/* ---- quote jsonb → e-mail rows -------------------------------------------------------- */

const requestedItemsSchema = z
  .array(
    z.object({
      product_name: z.string().catch('Item'),
      total_qty: z.coerce.number().catch(0),
      matrix: z.array(z.object({ qty: z.coerce.number().catch(0) })).catch([]),
    }),
  )
  .catch([]);

const quotationLinesSchema = z
  .array(
    z.object({
      description: z.string().catch('Item'),
      qty: z.coerce.number().catch(0),
      unit_price: z.coerce.number().catch(0),
      customization_charge: z.coerce.number().catch(0),
    }),
  )
  .catch([]);

const chargesSchema = z.array(z.object({ label: z.string(), amount: z.coerce.number() })).catch([]);

/** What the buyer asked for: product + total pieces. */
function requestedItems(quote: Quote): EmailItem[] {
  return requestedItemsSchema.parse(quote.items).map((item) => ({
    name: item.product_name,
    qty: item.total_qty || item.matrix.reduce((sum, cell) => sum + cell.qty, 0),
  }));
}

/** The seller's quotation: priced lines + extra charges, amounts before GST. */
function quotationLines(quote: Quote): EmailItem[] {
  return [
    ...quotationLinesSchema.parse(quote.lines).map((line) => ({
      name: line.description,
      qty: line.qty,
      amount: line.qty * (line.unit_price + line.customization_charge),
    })),
    ...chargesSchema
      .parse(quote.charges)
      .map((charge) => ({ name: charge.label, qty: 1, amount: charge.amount })),
  ];
}

/* ---- quotes ---------------------------------------------------------------------------- */

export const quoteReceived: Handler<'quote.received'> = async (base, { quoteId }) => {
  const loaded = await loadQuote(base.db, quoteId);
  if (!loaded) return;
  const { quote, customer } = loaded;
  const L = customer.locale;
  const path = customerPaths.quote(quote.access_token);
  const items = requestedItems(quote);
  const pieces = items.reduce((sum, item) => sum + item.qty, 0);

  await Promise.all([
    deliverToCustomer(base, customer, {
      template: 'quote_received',
      related: { type: 'quote', id: quote.id },
      email: (ctx) =>
        mail(QuoteReceived, {
          ctx,
          name: customer.name,
          quoteNumber: quote.quote_number,
          businessName: quote.business_name,
          requiredBy: quote.required_by_date,
          items,
          quoteUrl: absoluteUrl(L, path),
        }),
      whatsapp: wa('quote_update', {
        customer_name: customer.name,
        quote_number: quote.quote_number,
        status_text: say(
          L,
          'Request received, our team is preparing your quotation',
          'अनुरोध मिल गया, हमारी टीम आपका कोटेशन तैयार कर रही है',
        ),
        link: absoluteUrl(L, path),
      }),
      inApp: {
        type: 'quote',
        title: say(
          L,
          `Quote request ${quote.quote_number} received`,
          `कोटेशन अनुरोध ${quote.quote_number} मिल गया`,
        ),
        body: say(L, 'We will send your quotation shortly.', 'हम जल्द ही आपका कोटेशन भेजेंगे।'),
        href: path,
      },
    }),
    alertStaff(base, {
      template: 'staff_new_quote',
      related: { type: 'quote', id: quote.id },
      type: 'quote',
      title: `New quote request ${quote.quote_number}${pieces ? ` – ${pieces} pcs` : ''}`,
      intro: `${quote.contact_name}${quote.business_name ? ` (${quote.business_name})` : ''} asked for a quotation.`,
      facts: [
        ['Contact', quote.contact_name],
        ['Phone', quote.contact_phone],
        ['E-mail', quote.contact_email],
        ['City', [quote.city, quote.state].filter(Boolean).join(', ')],
        ['GSTIN', quote.gst_number],
        ['Items', items.map((item) => `${item.qty} × ${item.name}`).join(', ')],
        ['Target price', quote.target_price ? `${money(quote.target_price)} / pc` : null],
        ['Required by', quote.required_by_date ? formatDate(quote.required_by_date, 'en') : null],
      ],
      body: quote.customer_notes,
      href: adminPaths.quote(quote.id),
      actionLabel: 'Open quote request',
    }),
  ]);
};

export const quoteSent: Handler<'quote.sent'> = async (base, { quoteId }) => {
  const loaded = await loadQuote(base.db, quoteId);
  if (!loaded) return;
  const { quote, customer } = loaded;
  const L = customer.locale;
  const path = customerPaths.quote(quote.access_token);
  const total = Number(quote.quoted_amount ?? 0);
  const advancePercent = Number(quote.advance_percent);

  await deliverToCustomer(base, customer, {
    template: 'quote_sent',
    related: { type: 'quote', id: quote.id },
    attachments: async () => {
      const bytes = await generateQuotePdf(quote.id);
      return bytes && bytes.byteLength > 0
        ? [
            {
              filename: `Quotation-${quote.quote_number.replace(/[^A-Za-z0-9._-]+/g, '-')}.pdf`,
              content: bytes,
            },
          ]
        : [];
    },
    email: (ctx, attachments) =>
      mail(QuoteSent, {
        ctx,
        name: customer.name,
        quoteNumber: quote.quote_number,
        lines: quotationLines(quote),
        subtotal: quote.subtotal === null ? null : Number(quote.subtotal),
        gstAmount: quote.gst_amount === null ? null : Number(quote.gst_amount),
        shippingCharge: quote.shipping_charge === null ? null : Number(quote.shipping_charge),
        total,
        advancePercent,
        advanceAmount: advanceAmount(total, advancePercent),
        leadTimeDays: quote.lead_time_days,
        validUntil: quote.quote_valid_until,
        paymentTerms: quote.payment_terms,
        pdfAttached: attachments.length > 0,
        quoteUrl: absoluteUrl(L, path),
      }),
    whatsapp: wa('quote_update', {
      customer_name: customer.name,
      quote_number: quote.quote_number,
      status_text: say(
        L,
        `Quotation ready: ${money(total)} incl. GST`,
        `कोटेशन तैयार है: ${money(total)} (GST सहित)`,
      ),
      link: absoluteUrl(L, path),
    }),
    inApp: {
      type: 'quote',
      title: say(L, `Quotation ${quote.quote_number} is ready`, `कोटेशन ${quote.quote_number} तैयार है`),
      body: say(
        L,
        `Total ${money(total)} incl. GST. Review and accept.`,
        `कुल ${money(total)} (GST सहित)। देखें और स्वीकार करें।`,
      ),
      href: path,
    },
  });
};

/** Fired as `quote.accepted`, and also reached from `order.placed` when the order came from a quote. */
export const quoteAccepted: Handler<'quote.accepted'> = async (base, { quoteId, orderId }) => {
  // Both events may be fired for the same conversion: announce it once.
  if (await alreadyLogged(base.db, ['quote_accepted', 'staff_quote_accepted'], orderId)) return;
  const [loadedQuote, loadedOrder] = await Promise.all([
    loadQuote(base.db, quoteId),
    loadOrder(base.db, orderId),
  ]);
  if (!loadedQuote || !loadedOrder) return;
  const { quote } = loadedQuote;
  const { order, customer } = loadedOrder;
  const L = customer.locale;
  const path = customerPaths.order(order);
  const advanceDue =
    order.status === 'pending_payment' && order.payment_method !== 'credit'
      ? Math.max(Number(order.advance_due) - Number(order.amount_paid), 0)
      : 0;

  await Promise.all([
    deliverToCustomer(base, customer, {
      template: 'quote_accepted',
      related: { type: 'order', id: order.id },
      attachments: () => invoiceAttachment(order, 'proforma'),
      email: (ctx, attachments) =>
        mail(QuoteAccepted, {
          ctx,
          name: customer.name,
          quoteNumber: quote.quote_number,
          orderNumber: order.order_number,
          total: Number(order.total),
          advanceDue,
          proformaAttached: attachments.length > 0,
          orderUrl: absoluteUrl(L, path),
        }),
      whatsapp: wa('quote_update', {
        customer_name: customer.name,
        quote_number: quote.quote_number,
        status_text:
          say(
            L,
            `Accepted, order ${order.order_number} created`,
            `स्वीकार हुआ, ऑर्डर ${order.order_number} बन गया`,
          ) +
          (advanceDue > 0
            ? say(L, ` – advance ${money(advanceDue)} payable`, ` – एडवांस ${money(advanceDue)} देय`)
            : ''),
        link: absoluteUrl(L, path),
      }),
      inApp: {
        type: 'order',
        title: say(
          L,
          `Order ${order.order_number} created from your quotation`,
          `आपके कोटेशन से ऑर्डर ${order.order_number} बन गया`,
        ),
        body:
          advanceDue > 0
            ? say(
                L,
                `Pay the advance of ${money(advanceDue)} to start production.`,
                `प्रोडक्शन शुरू करने के लिए ${money(advanceDue)} का एडवांस भरें।`,
              )
            : null,
        href: path,
      },
    }),
    alertStaff(base, {
      template: 'staff_quote_accepted',
      related: { type: 'order', id: order.id },
      type: 'order',
      title: `Quote ${quote.quote_number} accepted → order ${order.order_number} (${money(order.total)})`,
      intro: `${quote.contact_name}${quote.business_name ? ` (${quote.business_name})` : ''} accepted the quotation.`,
      facts: [
        ['Order', order.order_number],
        ['Order total', money(order.total)],
        ['Advance due', advanceDue > 0 ? money(advanceDue) : 'None'],
        ['Phone', quote.contact_phone],
      ],
      href: adminPaths.order(order.id),
      actionLabel: 'Open order',
    }),
  ]);
};

export const quoteRejected: Handler<'quote.rejected'> = async (base, { quoteId }) => {
  const loaded = await loadQuote(base.db, quoteId);
  if (!loaded) return;
  const { quote } = loaded;
  await alertStaff(base, {
    template: 'staff_quote_rejected',
    related: { type: 'quote', id: quote.id },
    type: 'quote',
    title: `Quote ${quote.quote_number} was declined by the buyer`,
    intro: `${quote.contact_name}${quote.business_name ? ` (${quote.business_name})` : ''} declined the quotation. A follow-up call may recover the order.`,
    facts: [
      ['Quoted amount', quote.quoted_amount ? money(quote.quoted_amount) : null],
      ['Phone', quote.contact_phone],
      ['E-mail', quote.contact_email],
    ],
    href: adminPaths.quote(quote.id),
    actionLabel: 'Open quote',
  });
};

/** Negotiation thread: a message is announced to the OTHER side. */
export const quoteMessage: Handler<'quote.message'> = async (base, { quoteId, messageId, from }) => {
  const [loaded, { data: message }] = await Promise.all([
    loadQuote(base.db, quoteId),
    base.db.from('quote_messages').select('*').eq('id', messageId).maybeSingle(),
  ]);
  if (!loaded || !message) return;
  const { quote, customer } = loaded;
  const body = plainText(message.body);
  const attachmentCount = Array.isArray(message.attachments) ? message.attachments.length : 0;

  if (from === 'buyer') {
    await alertStaff(base, {
      template: 'staff_quote_message',
      related: { type: 'quote', id: quote.id },
      type: 'quote',
      title: `New message on quote ${quote.quote_number}`,
      intro: `${quote.contact_name} wrote in the negotiation thread.`,
      facts: [
        ['Phone', quote.contact_phone],
        ['Attachments', attachmentCount ? String(attachmentCount) : null],
      ],
      body,
      href: adminPaths.quote(quote.id),
      actionLabel: 'Reply in the thread',
    });
    return;
  }

  const L = customer.locale;
  const path = customerPaths.quote(quote.access_token);
  await deliverToCustomer(base, customer, {
    template: 'quote_message',
    related: { type: 'quote', id: quote.id },
    email: (ctx) =>
      mail(Message, {
        ctx,
        name: customer.name,
        kind: 'quote_message',
        reference: quote.quote_number,
        statusLabel: null,
        body,
        customSubject: null,
        actionUrl: absoluteUrl(L, path),
      }),
    whatsapp: wa('quote_update', {
      customer_name: customer.name,
      quote_number: quote.quote_number,
      status_text: say(L, 'New message from our sales team', 'हमारी सेल्स टीम का नया संदेश'),
      link: absoluteUrl(L, path),
    }),
    inApp: {
      type: 'quote',
      title: say(L, `New message on quote ${quote.quote_number}`, `कोटेशन ${quote.quote_number} पर नया संदेश`),
      body: excerpt(body),
      href: path,
    },
  });
};

/* ---- samples ---------------------------------------------------------------------------- */

const SAMPLE_STATUS_LABELS: Record<Enums<'sample_status'>, { en: string; hi: string }> = {
  requested: { en: 'Request received', hi: 'अनुरोध प्राप्त हुआ' },
  paid: { en: 'Payment received, sample being prepared', hi: 'भुगतान मिल गया, सैंपल तैयार हो रहा है' },
  dispatched: { en: 'Dispatched', hi: 'भेज दिया गया' },
  approved: { en: 'Approved', hi: 'स्वीकृत' },
  rejected: { en: 'Not approved', hi: 'अस्वीकृत' },
};

export const sampleStatus: Handler<'sample.status'> = async (base, { sampleId }) => {
  const { data: sample } = await base.db.from('samples').select('*').eq('id', sampleId).maybeSingle();
  if (!sample) return;
  const [profile, loadedQuote] = await Promise.all([
    loadProfile(base.db, sample.user_id),
    sample.quote_id ? loadQuote(base.db, sample.quote_id) : null,
  ]);
  const quote = loadedQuote?.quote ?? null;
  const customer = buildRecipient({
    profile,
    name: quote?.contact_name,
    email: quote?.contact_email,
    phone: quote?.contact_phone,
    languages: [quote?.language],
    formWhatsappConsent: formConsent(quote?.utm, 'whatsapp'),
  });
  const L = customer.locale;
  // members follow samples in their account; guests only have the quote link
  const path = profile || !quote ? customerPaths.samples : customerPaths.quote(quote.access_token);
  const label = SAMPLE_STATUS_LABELS[sample.status];
  const product = [sample.product_name, sample.variant_label].filter(Boolean).join(' · ');
  const tracking = [sample.courier, sample.awb ? `AWB ${sample.awb}` : null].filter(Boolean).join(' · ');

  // The customer hears about our steps (received / paid / dispatched); the team hears about theirs
  // (new request, payment, and the buyer's verdict on the sample).
  const tellCustomer =
    sample.status === 'requested' || sample.status === 'paid' || sample.status === 'dispatched';
  const tellStaff = sample.status !== 'dispatched';

  await Promise.all([
    tellCustomer
      ? deliverToCustomer(base, customer, {
          template: `sample_${sample.status}`,
          related: { type: 'sample', id: sample.id },
          email: (ctx) =>
            mail(Message, {
              ctx,
              name: customer.name,
              kind: 'sample_update',
              reference: sample.sample_number,
              statusLabel: label[L],
              body: [`${sample.qty} × ${product}`, sample.status === 'dispatched' ? tracking : null]
                .filter(Boolean)
                .join('\n'),
              customSubject: null,
              actionUrl: absoluteUrl(L, path),
            }),
          whatsapp: quote
            ? wa('quote_update', {
                customer_name: customer.name,
                quote_number: quote.quote_number,
                status_text:
                  say(
                    L,
                    `Sample ${sample.sample_number}: ${label.en}`,
                    `सैंपल ${sample.sample_number}: ${label.hi}`,
                  ) + (sample.status === 'dispatched' && tracking ? ` (${tracking})` : ''),
                link: absoluteUrl(L, path),
              })
            : undefined,
          inApp: {
            type: 'sample',
            title: say(
              L,
              `Sample ${sample.sample_number}: ${label.en}`,
              `सैंपल ${sample.sample_number}: ${label.hi}`,
            ),
            body: sample.status === 'dispatched' && tracking ? tracking : product,
            href: path,
          },
        })
      : null,
    tellStaff
      ? alertStaff(base, {
          template: `staff_sample_${sample.status}`,
          related: { type: 'sample', id: sample.id },
          type: 'sample',
          title:
            sample.status === 'requested'
              ? `New sample request ${sample.sample_number}`
              : sample.status === 'paid'
                ? `Sample ${sample.sample_number} is paid – prepare and dispatch`
                : `Sample ${sample.sample_number} ${sample.status} by the buyer`,
          intro: `${customer.name ?? 'A buyer'} · ${sample.qty} × ${product}`,
          facts: [
            ['Quote', quote?.quote_number],
            ['Phone', customer.phone],
            ['Sample charge', money(Number(sample.sample_charge) + Number(sample.shipping_charge))],
          ],
          body: sample.feedback,
          href: adminPaths.sample(sample.id),
          actionLabel: 'Open sample',
        })
      : null,
  ]);
};

/* ---- enquiries --------------------------------------------------------------------------- */

const BULK_ENQUIRY_TYPES: ReadonlyArray<Enums<'enquiry_type'>> = ['bulk', 'custom', 'dealership', 'catalog'];

export const enquiryReceived: Handler<'enquiry.received'> = async (base, { enquiryId }) => {
  const { data: enquiry } = await base.db.from('enquiries').select('*').eq('id', enquiryId).maybeSingle();
  if (!enquiry || enquiry.status === 'spam') return;
  const customer = buildRecipient({
    profile: await loadProfile(base.db, enquiry.user_id),
    name: enquiry.name,
    email: enquiry.email,
    phone: enquiry.phone,
    languages: [enquiry.language],
    formWhatsappConsent: formConsent(enquiry.meta, 'whatsapp'),
  });
  const L = customer.locale;
  const isBulk = BULK_ENQUIRY_TYPES.includes(enquiry.type);

  await Promise.all([
    deliverToCustomer(base, customer, {
      template: 'enquiry_auto_reply',
      related: { type: 'enquiry', id: enquiry.id },
      email: (ctx) =>
        mail(EnquiryAutoReply, {
          ctx,
          name: customer.name,
          message: enquiry.message,
          hours: pick(L, base.settings.contact.hours_en, base.settings.contact.hours_hi) || null,
          isBulk,
          nextUrl: absoluteUrl(L, isBulk ? customerPaths.bulkOrder : customerPaths.products),
        }),
    }),
    alertStaff(base, {
      template: 'staff_new_enquiry',
      related: { type: 'enquiry', id: enquiry.id },
      type: 'enquiry',
      title: `New ${enquiry.type} enquiry from ${enquiry.name}`,
      intro: excerpt(enquiry.message, 160),
      facts: [
        ['Name', enquiry.name],
        ['Phone', enquiry.phone],
        ['E-mail', enquiry.email],
        ['Type', enquiry.type],
        ['Page', enquiry.source],
        [
          'Campaign',
          [enquiry.utm_source, enquiry.utm_medium, enquiry.utm_campaign].filter(Boolean).join(' / '),
        ],
      ],
      body: enquiry.message,
      href: adminPaths.enquiry(enquiry.id),
      actionLabel: 'Open enquiry',
    }),
  ]);
};

/** Sends the staff reply saved in `enquiry_replies` and stamps `sent_at` once it has gone out. */
export const enquiryReply: Handler<'enquiry.reply'> = async (base, { enquiryId, replyId }) => {
  const [{ data: enquiry }, { data: reply }] = await Promise.all([
    base.db.from('enquiries').select('*').eq('id', enquiryId).maybeSingle(),
    base.db.from('enquiry_replies').select('*').eq('id', replyId).eq('enquiry_id', enquiryId).maybeSingle(),
  ]);
  // `sent_at` makes the event idempotent; WhatsApp / phone replies are made by staff in their own app.
  if (!enquiry || !reply || reply.sent_at || reply.channel !== 'email') return;
  const customer = buildRecipient({
    profile: await loadProfile(base.db, enquiry.user_id),
    name: enquiry.name,
    email: enquiry.email,
    phone: enquiry.phone,
    languages: [enquiry.language],
  });
  const report = await deliverToCustomer(base, customer, {
    template: 'enquiry_reply',
    related: { type: 'enquiry', id: enquiry.id },
    email: (ctx) =>
      mail(Message, {
        ctx,
        name: customer.name,
        kind: 'enquiry_reply',
        reference: null,
        statusLabel: null,
        body: plainText(reply.body),
        customSubject: reply.subject,
        actionUrl: null,
      }),
    inApp: {
      type: 'enquiry',
      title: say(customer.locale, 'We replied to your enquiry', 'हमने आपकी पूछताछ का जवाब दिया है'),
      body: excerpt(plainText(reply.body)),
      href: null,
    },
  });
  if (report.email === 'sent') {
    await base.db.from('enquiry_replies').update({ sent_at: new Date().toISOString() }).eq('id', reply.id);
  }
};

/* ---- business accounts --------------------------------------------------------------------- */

export const b2bApplied: Handler<'b2b.applied'> = async (base, { userId }) => {
  const profile = await loadProfile(base.db, userId);
  if (!profile) return;
  await alertStaff(base, {
    template: 'staff_b2b_applied',
    related: { type: 'profile', id: profile.id },
    type: 'b2b',
    title: `Business account application: ${profile.business_name ?? profile.full_name ?? 'New buyer'}`,
    intro: 'Check the GSTIN on the GST portal, then approve or reject the account.',
    facts: [
      ['Business', profile.business_name],
      ['Contact', profile.full_name],
      ['GSTIN', profile.gst_number],
      ['Type', profile.business_type],
      ['City', [profile.city, profile.state].filter(Boolean).join(', ')],
      ['Monthly volume', profile.expected_monthly_volume],
      ['Phone', profile.phone],
      ['E-mail', profile.email],
    ],
    href: adminPaths.b2bApprovals,
    actionLabel: 'Review application',
  });
};

async function b2bDecision(
  base: Parameters<Handler<'b2b.approved'>>[0],
  userId: string,
  decision: 'approved' | 'rejected',
  reason: string | null,
): Promise<void> {
  const profile = await loadProfile(base.db, userId);
  if (!profile) return;
  const customer = buildRecipient({ profile });
  const L = customer.locale;
  const approved = decision === 'approved';
  const path = approved ? customerPaths.bulkOrder : customerPaths.account;
  await deliverToCustomer(base, customer, {
    template: `b2b_${decision}`,
    related: { type: 'profile', id: profile.id },
    email: (ctx) =>
      mail(B2BApproval, {
        ctx,
        name: customer.name,
        businessName: profile.business_name,
        gstNumber: profile.gst_number,
        decision,
        reason,
        actionUrl: absoluteUrl(L, path),
      }),
    whatsapp: wa('account_update', {
      customer_name: customer.name,
      status_text: approved
        ? say(
            L,
            'Approved. Wholesale prices and bulk ordering are now open to you',
            'स्वीकृत। होलसेल रेट और बल्क ऑर्डर अब आपके लिए उपलब्ध हैं',
          )
        : say(
            L,
            'Not approved yet. Please check your e-mail for details',
            'अभी स्वीकृत नहीं हुआ। जानकारी के लिए अपना ई-मेल देखें',
          ),
      link: absoluteUrl(L, path),
    }),
    inApp: {
      type: 'b2b',
      title: approved
        ? say(L, 'Your business account is approved', 'आपका बिज़नेस अकाउंट स्वीकृत हो गया है')
        : say(L, 'Business account not approved yet', 'बिज़नेस अकाउंट अभी स्वीकृत नहीं हुआ'),
      body: approved
        ? say(L, 'Wholesale prices and bulk ordering are now available.', 'होलसेल रेट और बल्क ऑर्डर अब उपलब्ध हैं।')
        : excerpt(reason),
      href: path,
    },
  });
}

export const b2bApproved: Handler<'b2b.approved'> = (base, { userId }) =>
  b2bDecision(base, userId, 'approved', null);
export const b2bRejected: Handler<'b2b.rejected'> = (base, { userId, reason }) =>
  b2bDecision(base, userId, 'rejected', reason ?? null);
