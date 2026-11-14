import 'server-only';

import { AbandonedCart } from '@/emails/AbandonedCart';
import { AdvanceReceived } from '@/emails/AdvanceReceived';
import { Delivered } from '@/emails/Delivered';
import { Dispatched } from '@/emails/Dispatched';
import { OrderConfirmation } from '@/emails/OrderConfirmation';
import { Otp } from '@/emails/Otp';
import { OverduePayment } from '@/emails/OverduePayment';
import { PaymentReceived } from '@/emails/PaymentReceived';
import { PaymentRejected } from '@/emails/PaymentRejected';
import { ProductionUpdate } from '@/emails/ProductionUpdate';
import { RefundProcessed } from '@/emails/RefundProcessed';
import { RETURN_STATUS_LABELS, RETURN_TYPE_LABELS, ReturnUpdate } from '@/emails/ReturnUpdate';
import { ReviewRequest } from '@/emails/ReviewRequest';
import { StatusUpdate, type StatusUpdateKind } from '@/emails/StatusUpdate';
import { pick } from '@/lib/i18n/routing';
import {
  ORDER_STATUS_LABELS,
  PRODUCTION_LABELS,
  PRODUCTION_PROGRESS,
  PRODUCTION_STAGES,
} from '@/lib/orders/state-machine';
import { fallbackTrackingUrl } from '@/lib/shipping/provider';
import { loadOrder, loadProfile } from './context';
import { alertStaff, deliverToCustomer, mail, wa } from './deliver';
import {
  excerpt,
  invoiceAttachment,
  invoiceKindFor,
  money,
  orderItems,
  orderTotals,
  paymentMethodLabel,
  say,
  toEmailAddress,
  type Handler,
} from './handler-utils';
import { quoteAccepted } from './handlers-b2b';
import { absoluteUrl } from './links';
import { adminPaths, customerPaths } from './paths';
import { buildRecipient, statusNeedsMessage } from './routing';

/* ---- order.placed ----------------------------------------------------------------- */

export const orderPlaced: Handler<'order.placed'> = async (base, { orderId }) => {
  const loaded = await loadOrder(base.db, orderId);
  if (!loaded) return;
  const { order, customer } = loaded;
  // An order created from an accepted quotation is announced as "quote accepted" (one message, not two).
  if (order.quote_id)
    return quoteAccepted(base, { type: 'quote.accepted', quoteId: order.quote_id, orderId });

  const L = customer.locale;
  const items = await orderItems(base.db, orderId);
  const path = customerPaths.order(order);
  const isCod = order.payment_method === 'cod';
  const required =
    isCod || order.payment_method === 'credit'
      ? 0
      : order.channel === 'b2b'
        ? Number(order.advance_due)
        : Number(order.total);
  const amountToPay =
    order.status === 'pending_payment' ? Math.max(required - Number(order.amount_paid), 0) : 0;
  const pending =
    amountToPay > 0
      ? say(L, ` – payment of ${money(amountToPay)} pending`, ` – ${money(amountToPay)} का भुगतान बाकी`)
      : '';

  await Promise.all([
    deliverToCustomer(base, customer, {
      template: 'order_confirmation',
      related: { type: 'order', id: order.id },
      email: (ctx) =>
        mail(OrderConfirmation, {
          ctx,
          name: customer.name,
          orderNumber: order.order_number,
          placedAt: order.created_at,
          channel: order.channel,
          paymentMethod: paymentMethodLabel(order.payment_method, L),
          amountToPay,
          isCod,
          expectedDispatch: order.expected_dispatch_date,
          items,
          totals: orderTotals(order),
          address: toEmailAddress(order.shipping_address),
          orderUrl: absoluteUrl(L, path),
        }),
      whatsapp: wa('order_update', {
        customer_name: customer.name,
        order_number: order.order_number,
        status_text: say(L, 'Order received', 'ऑर्डर मिल गया') + pending,
        link: absoluteUrl(L, path),
      }),
      inApp: {
        type: 'order',
        title: say(L, `Order ${order.order_number} placed`, `ऑर्डर ${order.order_number} दर्ज हो गया`),
        body: say(L, `Total ${money(order.total)}`, `कुल ${money(order.total)}`) + pending,
        href: path,
      },
    }),
    alertStaff(base, {
      template: 'staff_new_order',
      related: { type: 'order', id: order.id },
      type: 'order',
      title: `New ${order.channel === 'b2b' ? 'B2B' : 'retail'} order ${order.order_number} – ${money(order.total)}`,
      intro: `${customer.name ?? 'A customer'} placed an order.`,
      facts: [
        ['Customer', customer.name],
        ['Phone', customer.phone],
        ['E-mail', customer.email],
        ['Payment', paymentMethodLabel(order.payment_method, 'en')],
        ['Status', ORDER_STATUS_LABELS[order.status].en],
        ['Items', items.map((item) => `${item.qty} × ${item.name}`).join(', ')],
      ],
      body: order.customer_notes,
      href: adminPaths.order(order.id),
      actionLabel: 'Open order',
    }),
  ]);
};

/* ---- payments ---------------------------------------------------------------------- */

export const paymentReceived: Handler<'payment.received'> = async (base, { orderId, paymentId }) => {
  const [loaded, { data: payment }] = await Promise.all([
    loadOrder(base.db, orderId),
    base.db.from('payments').select('*').eq('id', paymentId).maybeSingle(),
  ]);
  if (!loaded || !payment) return;
  const { order, customer } = loaded;
  const L = customer.locale;
  const path = customerPaths.order(order);
  const balanceDue = Number(order.balance_due);
  // B2B part payment that starts production → "advance received"; later instalments → neutral wording.
  const variant =
    payment.kind === 'advance' || (payment.kind === 'full' && order.channel === 'b2b' && balanceDue > 0)
      ? 'advance'
      : payment.kind === 'full'
        ? 'full'
        : 'balance';
  const template = variant === 'advance' ? AdvanceReceived : PaymentReceived;
  const statusText =
    variant === 'advance'
      ? say(L, 'Advance received, order confirmed for production', 'एडवांस मिल गया, ऑर्डर प्रोडक्शन के लिए कन्फ़र्म')
      : say(L, 'Payment received', 'भुगतान मिल गया');
  const invoiceKind = invoiceKindFor(order);

  await deliverToCustomer(base, customer, {
    template: variant === 'advance' ? 'advance_received' : 'payment_received',
    related: { type: 'order', id: order.id },
    attachments: () => invoiceAttachment(order, invoiceKind),
    email: (ctx, attachments) =>
      mail(template, {
        ctx,
        name: customer.name,
        orderNumber: order.order_number,
        variant,
        amount: Number(payment.amount),
        method: paymentMethodLabel(payment.method, L),
        reference: payment.utr_number ?? payment.provider_payment_id,
        paidAt: payment.paid_at ?? payment.verified_at ?? payment.created_at,
        totalPaid: Number(order.amount_paid),
        balanceDue,
        orderTotal: Number(order.total),
        attachment: attachments.length > 0 ? invoiceKind : null,
        orderUrl: absoluteUrl(L, path),
      }),
    whatsapp: wa('payment_update', {
      customer_name: customer.name,
      order_number: order.order_number,
      amount: money(payment.amount),
      status_text: statusText,
      link: absoluteUrl(L, path),
    }),
    inApp: {
      type: 'payment',
      title: say(
        L,
        `Payment of ${money(payment.amount)} received`,
        `${money(payment.amount)} का भुगतान मिल गया`,
      ),
      body:
        say(L, `Order ${order.order_number}`, `ऑर्डर ${order.order_number}`) +
        (balanceDue > 0 ? say(L, ` · balance ${money(balanceDue)}`, ` · बकाया ${money(balanceDue)}`) : ''),
      href: path,
    },
  });
};

export const paymentSubmitted: Handler<'payment.submitted'> = async (base, { orderId, paymentId }) => {
  const [loaded, { data: payment }] = await Promise.all([
    loadOrder(base.db, orderId),
    base.db.from('payments').select('*').eq('id', paymentId).maybeSingle(),
  ]);
  if (!loaded || !payment) return;
  const { order, customer } = loaded;
  await alertStaff(base, {
    template: 'staff_verify_payment',
    related: { type: 'order', id: order.id },
    type: 'payment',
    title: `Verify payment: ${money(payment.amount)} for order ${order.order_number}`,
    intro: `${customer.name ?? 'The customer'} says they paid by ${paymentMethodLabel(payment.method, 'en') ?? 'bank transfer'}. Check the bank statement, then verify or reject it.`,
    facts: [
      ['Order', order.order_number],
      ['Amount', money(payment.amount)],
      ['UTR / reference', payment.utr_number],
      ['Screenshot', payment.proof_url ? 'Uploaded (open the payment to view)' : 'Not uploaded'],
      ['Customer', customer.name],
      ['Phone', customer.phone],
    ],
    body: payment.notes,
    href: adminPaths.payments,
    actionLabel: 'Open payments to verify',
  });
};

export const paymentRejected: Handler<'payment.rejected'> = async (base, { orderId, paymentId, reason }) => {
  const [loaded, { data: payment }] = await Promise.all([
    loadOrder(base.db, orderId),
    base.db.from('payments').select('*').eq('id', paymentId).maybeSingle(),
  ]);
  if (!loaded || !payment) return;
  const { order, customer } = loaded;
  const L = customer.locale;
  const path = customerPaths.order(order);
  await deliverToCustomer(base, customer, {
    template: 'payment_rejected',
    related: { type: 'order', id: order.id },
    email: (ctx) =>
      mail(PaymentRejected, {
        ctx,
        name: customer.name,
        orderNumber: order.order_number,
        amount: Number(payment.amount),
        utr: payment.utr_number,
        reason: reason ?? null,
        payUrl: absoluteUrl(L, path),
      }),
    whatsapp: wa('payment_update', {
      customer_name: customer.name,
      order_number: order.order_number,
      amount: money(payment.amount),
      status_text: say(
        L,
        'Payment could not be verified, please submit it again',
        'भुगतान की पुष्टि नहीं हो सकी, कृपया दोबारा दर्ज करें',
      ),
      link: absoluteUrl(L, path),
    }),
    inApp: {
      type: 'payment',
      title: say(L, 'We could not verify your payment', 'आपके भुगतान की पुष्टि नहीं हो सकी'),
      body: say(
        L,
        `Order ${order.order_number}: please check the UTR and submit again.`,
        `ऑर्डर ${order.order_number}: कृपया UTR जाँचकर दोबारा भरें।`,
      ),
      href: path,
    },
  });
};

export const paymentOverdue: Handler<'payment.overdue'> = async (base, { orderId }) => {
  const loaded = await loadOrder(base.db, orderId);
  if (!loaded) return;
  const { order, customer } = loaded;
  const balanceDue = Number(order.balance_due);
  if (balanceDue <= 0 || ['cancelled', 'refunded'].includes(order.status)) return;
  const L = customer.locale;
  const path = customerPaths.order(order);
  const daysOverdue = order.credit_due_date
    ? Math.floor((Date.now() - new Date(`${order.credit_due_date}T23:59:59+05:30`).getTime()) / 86_400_000) +
      1
    : null;
  await deliverToCustomer(base, customer, {
    template: 'payment_overdue',
    related: { type: 'order', id: order.id },
    email: (ctx) =>
      mail(OverduePayment, {
        ctx,
        name: customer.name,
        orderNumber: order.order_number,
        invoiceNumber: order.gst_invoice_number ?? order.proforma_number,
        orderTotal: Number(order.total),
        amountPaid: Number(order.amount_paid),
        balanceDue,
        dueDate: order.credit_due_date,
        daysOverdue: daysOverdue !== null && daysOverdue > 0 ? daysOverdue : null,
        payUrl: absoluteUrl(L, path),
      }),
    whatsapp: wa('payment_update', {
      customer_name: customer.name,
      order_number: order.order_number,
      amount: money(balanceDue),
      status_text: say(L, 'Balance payment is due', 'बकाया भुगतान देय है'),
      link: absoluteUrl(L, path),
    }),
    inApp: {
      type: 'payment',
      title: say(
        L,
        `Payment reminder: ${money(balanceDue)} due`,
        `भुगतान रिमाइंडर: ${money(balanceDue)} बकाया`,
      ),
      body: say(L, `Order ${order.order_number}`, `ऑर्डर ${order.order_number}`),
      href: path,
    },
  });
};

export const refundProcessed: Handler<'refund.processed'> = async (base, { orderId, refundId }) => {
  const [loaded, { data: refund }] = await Promise.all([
    loadOrder(base.db, orderId),
    base.db.from('refunds').select('*').eq('id', refundId).maybeSingle(),
  ]);
  if (!loaded || !refund) return;
  const { order, customer } = loaded;
  const L = customer.locale;
  const path = customerPaths.order(order);
  await deliverToCustomer(base, customer, {
    template: 'refund_processed',
    related: { type: 'order', id: order.id },
    email: (ctx) =>
      mail(RefundProcessed, {
        ctx,
        name: customer.name,
        orderNumber: order.order_number,
        amount: Number(refund.amount),
        reason: refund.reason,
        creditNoteNumber: refund.credit_note_number,
        viaGateway: Boolean(refund.provider_refund_id),
        orderUrl: absoluteUrl(L, path),
      }),
    whatsapp: wa('payment_update', {
      customer_name: customer.name,
      order_number: order.order_number,
      amount: money(refund.amount),
      status_text: say(L, 'Refund processed', 'रिफ़ंड कर दिया गया'),
      link: absoluteUrl(L, path),
    }),
    inApp: {
      type: 'payment',
      title: say(
        L,
        `Refund of ${money(refund.amount)} processed`,
        `${money(refund.amount)} का रिफ़ंड कर दिया गया`,
      ),
      body: say(L, `Order ${order.order_number}`, `ऑर्डर ${order.order_number}`),
      href: path,
    },
  });
};

/* ---- status, production, dispatch -------------------------------------------------- */

const GENERIC_STATUSES: readonly StatusUpdateKind[] = [
  'confirmed',
  'in_production',
  'packed',
  'out_for_delivery',
  'cancelled',
  'returned',
  'on_hold',
];
const isGenericStatus = (status: string): status is StatusUpdateKind =>
  (GENERIC_STATUSES as readonly string[]).includes(status);

export const orderStatus: Handler<'order.status'> = async (base, { orderId, status, note }) => {
  let hasProductionJob = false;
  if (status === 'in_production') {
    const { count } = await base.db
      .from('production_jobs')
      .select('id', { count: 'exact', head: true })
      .eq('order_id', orderId);
    hasProductionJob = Boolean(count);
  }
  if (!statusNeedsMessage(status, { hasProductionJob })) return;
  const loaded = await loadOrder(base.db, orderId);
  if (!loaded) return;
  const { order, customer } = loaded;
  const L = customer.locale;
  const path = customerPaths.order(order);
  const orderUrl = absoluteUrl(L, path);
  const label = ORDER_STATUS_LABELS[status][L];

  await deliverToCustomer(base, customer, {
    template: `order_${status}`,
    related: { type: 'order', id: order.id },
    email: (ctx) =>
      status === 'delivered' || !isGenericStatus(status)
        ? mail(Delivered, {
            ctx,
            name: customer.name,
            orderNumber: order.order_number,
            channel: order.channel,
            returnWindowDays: base.settings.commerce.return_window_days,
            orderUrl,
          })
        : mail(StatusUpdate, {
            ctx,
            name: customer.name,
            orderNumber: order.order_number,
            status,
            statusLabel: label,
            note: note ?? (status === 'cancelled' ? order.cancelled_reason : null),
            orderUrl,
          }),
    whatsapp: wa('order_update', {
      customer_name: customer.name,
      order_number: order.order_number,
      status_text: label,
      link: orderUrl,
    }),
    inApp: {
      type: 'order',
      title: say(L, `Order ${order.order_number}: ${label}`, `ऑर्डर ${order.order_number}: ${label}`),
      body: excerpt(note),
      href: path,
    },
  });
};

export const orderProduction: Handler<'order.production'> = async (base, { orderId, stage }) => {
  // "Queued" is already covered by the advance-received mail; start with the first real stage.
  if (stage === 'queued') return;
  const [loaded, { data: job }] = await Promise.all([
    loadOrder(base.db, orderId),
    base.db.from('production_jobs').select('*').eq('order_id', orderId).maybeSingle(),
  ]);
  if (!loaded) return;
  const { order, customer } = loaded;
  const L = customer.locale;
  const path = customerPaths.order(order);
  const stageLabel = PRODUCTION_LABELS[stage][L];
  const current = PRODUCTION_STAGES.indexOf(stage);
  const progress = job && job.status === stage ? job.progress_percent : PRODUCTION_PROGRESS[stage];

  await deliverToCustomer(base, customer, {
    template: 'production_update',
    related: { type: 'order', id: order.id },
    email: (ctx) =>
      mail(ProductionUpdate, {
        ctx,
        name: customer.name,
        orderNumber: order.order_number,
        stageLabel,
        progress,
        stages: PRODUCTION_STAGES.filter((s) => s !== 'queued').map((s) => {
          const index = PRODUCTION_STAGES.indexOf(s);
          return {
            label: PRODUCTION_LABELS[s][L],
            state:
              index < current
                ? ('done' as const)
                : index === current
                  ? ('current' as const)
                  : ('upcoming' as const),
          };
        }),
        note: job?.notes ?? null,
        expectedDispatch: order.expected_dispatch_date ?? job?.planned_end ?? null,
        orderUrl: absoluteUrl(L, path),
      }),
    whatsapp: wa('order_update', {
      customer_name: customer.name,
      order_number: order.order_number,
      status_text: say(
        L,
        `Production: ${stageLabel} (${progress}%)`,
        `प्रोडक्शन: ${stageLabel} (${progress}%)`,
      ),
      link: absoluteUrl(L, path),
    }),
    inApp: {
      type: 'order',
      title: say(
        L,
        `Order ${order.order_number}: ${stageLabel}`,
        `ऑर्डर ${order.order_number}: ${stageLabel}`,
      ),
      body: say(L, `Production is ${progress}% complete.`, `प्रोडक्शन ${progress}% पूरा हो गया है।`),
      href: path,
    },
  });
};

export const orderDispatched: Handler<'order.dispatched'> = async (base, { orderId, shipmentId }) => {
  const [loaded, { data: shipment }] = await Promise.all([
    loadOrder(base.db, orderId),
    base.db.from('shipments').select('*').eq('id', shipmentId).maybeSingle(),
  ]);
  if (!loaded || !shipment) return;
  const { order, customer } = loaded;
  const L = customer.locale;
  const path = customerPaths.order(order);
  const transport = shipment.mode === 'transport';
  const carrier = transport ? shipment.transporter_name : shipment.courier;
  const trackingNumber = transport ? shipment.lr_number : shipment.awb;
  const trackingUrl =
    shipment.tracking_url ?? (transport ? null : fallbackTrackingUrl(shipment.courier, shipment.awb));

  await deliverToCustomer(base, customer, {
    template: 'order_dispatched',
    related: { type: 'order', id: order.id },
    attachments: () => invoiceAttachment(order, order.gst_invoice_number ? 'tax' : null),
    email: (ctx, attachments) =>
      mail(Dispatched, {
        ctx,
        name: customer.name,
        orderNumber: order.order_number,
        mode: shipment.mode,
        carrier,
        trackingNumber,
        trackingUrl,
        ewayBill: shipment.eway_bill_number,
        invoiceAttached: attachments.length > 0,
        address: toEmailAddress(order.shipping_address),
        orderUrl: absoluteUrl(L, path),
      }),
    whatsapp: wa('dispatch_update', {
      customer_name: customer.name,
      order_number: order.order_number,
      carrier,
      tracking_number: trackingNumber,
      tracking_link: trackingUrl ?? absoluteUrl(L, path),
    }),
    inApp: {
      type: 'order',
      title: say(L, `Order ${order.order_number} dispatched`, `ऑर्डर ${order.order_number} भेज दिया गया`),
      body: [carrier, trackingNumber].filter(Boolean).join(' · ') || null,
      href: path,
    },
  });
};

/* ---- returns & reviews -------------------------------------------------------------- */

export const returnRequested: Handler<'return.requested'> = async (base, { returnId }) => {
  const { data: request } = await base.db
    .from('return_requests')
    .select('*')
    .eq('id', returnId)
    .maybeSingle();
  if (!request) return;
  const loaded = await loadOrder(base.db, request.order_id);
  if (!loaded) return;
  const { order, customer } = loaded;
  const type = RETURN_TYPE_LABELS[request.type].en;
  await alertStaff(base, {
    template: 'staff_return_requested',
    related: { type: 'return', id: request.id },
    type: 'return',
    title: `${type} request for order ${order.order_number}`,
    intro: `${customer.name ?? 'The customer'} asked for a ${type.toLowerCase()}. Review the reason and photos, then approve or reject.`,
    facts: [
      ['Order', order.order_number],
      ['Customer', customer.name],
      ['Phone', customer.phone],
      ['Photos', Array.isArray(request.photos) ? String(request.photos.length) : '0'],
    ],
    body: request.reason,
    href: adminPaths.returnRequest(request.id),
    actionLabel: 'Open request',
  });
};

export const returnStatus: Handler<'return.status'> = async (base, { returnId }) => {
  const { data: request } = await base.db
    .from('return_requests')
    .select('*')
    .eq('id', returnId)
    .maybeSingle();
  if (!request) return;
  const loaded = await loadOrder(base.db, request.order_id);
  if (!loaded) return;
  const { order, customer } = loaded;
  const L = customer.locale;
  const path = customerPaths.order(order);
  const status = RETURN_STATUS_LABELS[request.status][L];
  const type = RETURN_TYPE_LABELS[request.type][L];
  await deliverToCustomer(base, customer, {
    template: `return_${request.status}`,
    related: { type: 'return', id: request.id },
    email: (ctx) =>
      mail(ReturnUpdate, {
        ctx,
        name: customer.name,
        orderNumber: order.order_number,
        type: request.type,
        status: request.status,
        notes: request.resolution_notes,
        orderUrl: absoluteUrl(L, path),
      }),
    whatsapp: wa('order_update', {
      customer_name: customer.name,
      order_number: order.order_number,
      status_text: `${type}: ${status}`,
      link: absoluteUrl(L, path),
    }),
    inApp: {
      type: 'return',
      title: say(L, `${type} request: ${status}`, `${type} अनुरोध: ${status}`),
      body: say(L, `Order ${order.order_number}`, `ऑर्डर ${order.order_number}`),
      href: path,
    },
  });
};

export const reviewRequest: Handler<'review.request'> = async (base, { orderId }) => {
  const loaded = await loadOrder(base.db, orderId);
  if (!loaded) return;
  const { order, customer } = loaded;
  const L = customer.locale;
  const { data: rows } = await base.db
    .from('order_items')
    .select('product_id, products(slug, name_en, name_hi, status)')
    .eq('order_id', orderId)
    .not('product_id', 'is', null);
  // one link per product that is still on sale; the review form sits on the product page
  const products = new Map<string, { name: string; url: string }>();
  for (const row of rows ?? []) {
    const product = row.products;
    if (!product || product.status !== 'published') continue;
    products.set(product.slug, {
      name: pick(L, product.name_en, product.name_hi),
      url: `${absoluteUrl(L, customerPaths.product(product.slug))}#reviews`,
    });
  }
  const path = customerPaths.order(order);
  await deliverToCustomer(base, customer, {
    template: 'review_request',
    related: { type: 'order', id: order.id },
    email: (ctx) =>
      mail(ReviewRequest, {
        ctx,
        name: customer.name,
        orderNumber: order.order_number,
        products: [...products.values()].slice(0, 6),
        orderUrl: absoluteUrl(L, path),
      }),
    // No in-app / WhatsApp: a review request is promotional and only goes out by opted-in e-mail.
  });
};

/* ---- one-time code ------------------------------------------------------------------ */

export const orderOtp: Handler<'order.otp'> = async (base, { orderId, code, purpose }) => {
  const [loaded, { data: otp }] = await Promise.all([
    loadOrder(base.db, orderId),
    base.db
      .from('order_otps')
      .select('expires_at')
      .eq('order_id', orderId)
      .eq('purpose', purpose)
      .is('consumed_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (!loaded) return;
  const { order, customer } = loaded;
  const minutesLeft = otp ? Math.ceil((new Date(otp.expires_at).getTime() - Date.now()) / 60_000) : 10;
  // The code goes ONLY into the message body. `deliverToCustomer` logs the event through
  // redactedEventPayload(), and neither the subject nor the template name contains it.
  await deliverToCustomer(base, customer, {
    template: 'order_otp',
    related: { type: 'order', id: order.id },
    email: (ctx) =>
      mail(Otp, {
        ctx,
        name: customer.name,
        code,
        orderNumber: order.order_number,
        minutesValid: Math.max(minutesLeft, 1),
      }),
    // Sent only once an "Authentication" template is approved and enabled (see whatsapp-templates.ts).
    whatsapp: wa('otp_code', { code }, { requiresOptIn: false }),
  });
};

/* ---- abandoned cart (marketing: consent + suppression list) --------------------------- */

export const cartAbandoned: Handler<'cart.abandoned'> = async (base, { cartId }) => {
  const { data: cart } = await base.db.from('carts').select('*').eq('id', cartId).maybeSingle();
  if (!cart || cart.converted_order_id) return;
  const [profile, { data: lines }] = await Promise.all([
    loadProfile(base.db, cart.user_id),
    base.db
      .from('cart_items')
      .select('qty, products(name_en, name_hi), product_variants(color, size)')
      .eq('cart_id', cartId)
      .order('created_at'),
  ]);
  if (!lines || lines.length === 0) return;
  const customer = buildRecipient({
    profile,
    email: cart.contact_email,
    phone: cart.contact_phone,
    // consent ticked at checkout step 1 for this cart, or the account-wide marketing opt-in
    formMarketingConsent: cart.reminder_consent,
  });
  const L = customer.locale;
  const report = await deliverToCustomer(base, customer, {
    template: 'abandoned_cart',
    related: { type: 'cart', id: cart.id },
    email: (ctx) =>
      mail(AbandonedCart, {
        ctx,
        name: customer.name,
        kind: cart.kind,
        items: lines.map((line) => ({
          name: line.products
            ? pick(L, line.products.name_en, line.products.name_hi)
            : say(L, 'Item', 'आइटम'),
          variant: line.product_variants
            ? `${line.product_variants.color} / ${line.product_variants.size}`
            : null,
          qty: line.qty,
        })),
        cartUrl: absoluteUrl(L, customerPaths.cart),
      }),
  });
  // One reminder per cart: stamp it so the abandoned-cart job never picks this cart again.
  if (report.email === 'sent' && !cart.reminder_sent_at) {
    await base.db.from('carts').update({ reminder_sent_at: new Date().toISOString() }).eq('id', cart.id);
  }
};
