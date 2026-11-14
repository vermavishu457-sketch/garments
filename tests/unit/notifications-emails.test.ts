import { render } from '@react-email/components';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { AbandonedCart } from '@/emails/AbandonedCart';
import { AdvanceReceived } from '@/emails/AdvanceReceived';
import { B2BApproval } from '@/emails/B2BApproval';
import type { EmailContext } from '@/emails/components';
import { Delivered } from '@/emails/Delivered';
import { Dispatched } from '@/emails/Dispatched';
import { EnquiryAutoReply } from '@/emails/EnquiryAutoReply';
import { Message } from '@/emails/Message';
import { OrderConfirmation } from '@/emails/OrderConfirmation';
import { Otp } from '@/emails/Otp';
import { OverduePayment } from '@/emails/OverduePayment';
import { PaymentReceived } from '@/emails/PaymentReceived';
import { PaymentRejected } from '@/emails/PaymentRejected';
import { ProductionUpdate } from '@/emails/ProductionUpdate';
import { QuoteAccepted } from '@/emails/QuoteAccepted';
import { QuoteReceived } from '@/emails/QuoteReceived';
import { QuoteSent } from '@/emails/QuoteSent';
import { RefundProcessed } from '@/emails/RefundProcessed';
import { ReturnUpdate } from '@/emails/ReturnUpdate';
import { ReviewRequest } from '@/emails/ReviewRequest';
import { StaffAlert } from '@/emails/StaffAlert';
import { StatusUpdate } from '@/emails/StatusUpdate';

const SITE = 'https://shop.example.in';
const DEVANAGARI = /[ऀ-ॿ]/;

function context(locale: 'en' | 'hi', marketing = false): EmailContext {
  return {
    locale,
    brand: {
      name: 'Test Garments',
      logoUrl: null,
      siteUrl: SITE,
      email: 'support@shop.example.in',
      phone: '+91 98765 43210',
      whatsappUrl: 'https://wa.me/919876543210',
      address: 'Plot 1, Industrial Area, Ludhiana, Punjab, 141001',
    },
    preferencesUrl: `${SITE}/unsubscribe?t=signed`,
    unsubscribeUrl: marketing ? `${SITE}/api/unsubscribe?t=signed&l=${locale}` : null,
  };
}

const items = [
  { name: 'Polo T-Shirt', variant: 'Black / L', qty: 120, amount: 21600 },
  { name: 'Hoodie', variant: 'Grey / M', qty: 40, amount: 18000 },
];
const address = {
  name: 'Asha Verma',
  line1: '12 Mall Road',
  city: 'Ludhiana',
  state: 'Punjab',
  pincode: '141001',
};
const orderUrl = `${SITE}/account/orders/1`;

/** Every template once per language: [name, subject, element]. */
function allTemplates(locale: 'en' | 'hi'): Array<[string, string, ReactElement]> {
  const ctx = context(locale);
  const marketingCtx = context(locale, true);
  const entry = <P>(
    name: string,
    template: ((props: P) => ReactElement) & { subject: (props: P) => string },
    props: P,
  ): [string, string, ReactElement] => [name, template.subject(props), template(props)];

  const payment = {
    ctx,
    name: 'Asha Verma',
    orderNumber: 'ORD-2026-00012',
    amount: 20790,
    method: 'UPI',
    reference: 'UTR123456',
    paidAt: '2026-11-14T06:30:00Z',
    totalPaid: 20790,
    balanceDue: 20790,
    orderTotal: 41580,
    attachment: 'proforma' as const,
    orderUrl,
  };

  return [
    entry('OrderConfirmation', OrderConfirmation, {
      ctx,
      name: 'Asha Verma',
      orderNumber: 'ORD-2026-00012',
      placedAt: '2026-11-14T06:30:00Z',
      channel: 'b2b' as const,
      paymentMethod: 'Bank transfer',
      amountToPay: 20790,
      isCod: false,
      expectedDispatch: '2026-12-01',
      items,
      totals: { subtotal: 39600, igst: 1980, total: 41580 },
      address,
      orderUrl,
    }),
    entry('PaymentReceived', PaymentReceived, {
      ...payment,
      variant: 'full' as const,
      balanceDue: 0,
      attachment: 'tax' as const,
    }),
    entry('AdvanceReceived', AdvanceReceived, payment),
    entry('QuoteReceived', QuoteReceived, {
      ctx,
      name: 'Asha',
      quoteNumber: 'QT-2026-00007',
      businessName: 'Verma Traders',
      requiredBy: '2026-12-20',
      items: [{ name: 'Polo T-Shirt', qty: 500 }],
      quoteUrl: `${SITE}/quote/token`,
    }),
    entry('QuoteSent', QuoteSent, {
      ctx,
      name: 'Asha',
      quoteNumber: 'QT-2026-00007',
      lines: items,
      subtotal: 39600,
      gstAmount: 1980,
      shippingCharge: 0,
      total: 41580,
      advancePercent: 50,
      advanceAmount: 20790,
      leadTimeDays: 15,
      validUntil: '2026-11-21',
      paymentTerms: '50% advance, balance before dispatch',
      pdfAttached: true,
      quoteUrl: `${SITE}/quote/token`,
    }),
    entry('QuoteAccepted', QuoteAccepted, {
      ctx,
      name: 'Asha',
      quoteNumber: 'QT-2026-00007',
      orderNumber: 'ORD-2026-00012',
      total: 41580,
      advanceDue: 20790,
      proformaAttached: true,
      orderUrl,
    }),
    entry('ProductionUpdate', ProductionUpdate, {
      ctx,
      name: 'Asha',
      orderNumber: 'ORD-2026-00012',
      stageLabel: locale === 'hi' ? 'सिलाई' : 'Stitching',
      progress: 45,
      stages: [
        { label: 'Cutting', state: 'done' as const },
        { label: 'Stitching', state: 'current' as const },
        { label: 'Finishing', state: 'upcoming' as const },
      ],
      note: 'Fabric lot approved.',
      expectedDispatch: '2026-12-01',
      orderUrl,
    }),
    entry('Dispatched', Dispatched, {
      ctx,
      name: 'Asha',
      orderNumber: 'ORD-2026-00012',
      mode: 'courier' as const,
      carrier: 'Delhivery',
      trackingNumber: 'AWB123456',
      trackingUrl: 'https://www.delhivery.com/track-v2/package/AWB123456',
      ewayBill: null,
      invoiceAttached: true,
      address,
      orderUrl,
    }),
    entry('Delivered', Delivered, {
      ctx,
      name: 'Asha',
      orderNumber: 'ORD-2026-00012',
      channel: 'd2c' as const,
      returnWindowDays: 7,
      orderUrl,
    }),
    entry('StatusUpdate', StatusUpdate, {
      ctx,
      name: 'Asha',
      orderNumber: 'ORD-2026-00012',
      status: 'packed' as const,
      statusLabel: locale === 'hi' ? 'पैक हो गया' : 'Packed',
      note: null,
      orderUrl,
    }),
    entry('EnquiryAutoReply', EnquiryAutoReply, {
      ctx,
      name: 'Asha',
      message: 'Need 500 polo t-shirts with logo.',
      hours: 'Mon–Sat, 9:30 am – 6:30 pm',
      isBulk: true,
      nextUrl: `${SITE}/bulk-order`,
    }),
    entry('B2BApproval', B2BApproval, {
      ctx,
      name: 'Asha',
      businessName: 'Verma Traders',
      gstNumber: '03ABCDE1234F1Z5',
      decision: 'approved' as const,
      reason: null,
      actionUrl: `${SITE}/bulk-order`,
    }),
    entry('B2BRejection', B2BApproval, {
      ctx,
      name: 'Asha',
      businessName: 'Verma Traders',
      gstNumber: null,
      decision: 'rejected' as const,
      reason: 'GSTIN does not match the business name.',
      actionUrl: `${SITE}/account`,
    }),
    entry('AbandonedCart', AbandonedCart, {
      ctx: marketingCtx,
      name: 'Asha',
      kind: 'retail' as const,
      items: [{ name: 'Polo T-Shirt', variant: 'Black / L', qty: 2 }],
      cartUrl: `${SITE}/cart`,
    }),
    entry('ReviewRequest', ReviewRequest, {
      ctx: marketingCtx,
      name: 'Asha',
      orderNumber: 'ORD-2026-00012',
      products: [{ name: 'Polo T-Shirt', url: `${SITE}/products/polo-t-shirt#reviews` }],
      orderUrl,
    }),
    entry('OverduePayment', OverduePayment, {
      ctx,
      name: 'Asha',
      orderNumber: 'ORD-2026-00012',
      invoiceNumber: 'INV-2026-00031',
      orderTotal: 41580,
      amountPaid: 20790,
      balanceDue: 20790,
      dueDate: '2026-11-01',
      daysOverdue: 13,
      payUrl: orderUrl,
    }),
    entry('PaymentRejected', PaymentRejected, {
      ctx,
      name: 'Asha',
      orderNumber: 'ORD-2026-00012',
      amount: 20790,
      utr: 'UTR000',
      reason: 'No credit with this UTR.',
      payUrl: orderUrl,
    }),
    entry('RefundProcessed', RefundProcessed, {
      ctx,
      name: 'Asha',
      orderNumber: 'ORD-2026-00012',
      amount: 999,
      reason: 'Order cancelled',
      creditNoteNumber: 'CN-2026-00002',
      viaGateway: true,
      orderUrl,
    }),
    entry('ReturnUpdate', ReturnUpdate, {
      ctx,
      name: 'Asha',
      orderNumber: 'ORD-2026-00012',
      type: 'exchange' as const,
      status: 'approved' as const,
      notes: 'Pickup tomorrow.',
      orderUrl,
    }),
    entry('Message', Message, {
      ctx,
      name: 'Asha',
      kind: 'quote_message' as const,
      reference: 'QT-2026-00007',
      statusLabel: null,
      body: 'We can do ₹178 per piece at 1,000 pcs.',
      customSubject: null,
      actionUrl: `${SITE}/quote/token`,
    }),
    entry('Otp', Otp, { ctx, name: 'Asha', code: '482913', orderNumber: 'ORD-2026-00012', minutesValid: 10 }),
    entry('StaffAlert', StaffAlert, {
      ctx: { ...context('en'), preferencesUrl: null },
      title: 'New retail order ORD-2026-00012 – ₹41,580.00',
      intro: 'Asha Verma placed an order.',
      facts: [
        ['Customer', 'Asha Verma'],
        ['Phone', null],
      ],
      body: null,
      actionUrl: `${SITE}/admin/orders/1`,
      actionLabel: 'Open order',
    }),
  ];
}

describe.each(['en', 'hi'] as const)('e-mail templates (%s)', (locale) => {
  const templates = allTemplates(locale);

  it.each(templates)('%s renders HTML and a plain-text alternative', async (name, subject, element) => {
    const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
    expect(subject.trim().length).toBeGreaterThan(5);
    expect(html).toContain('<html');
    expect(html).toContain('Test Garments');
    expect(text.length).toBeGreaterThan(40);
    // every link is absolute – relative URLs are dead in a mail client
    for (const [, href] of html.matchAll(/href="([^"]*)"/g)) {
      expect(href, `${name}: ${href}`).toMatch(/^(https?:|tel:|mailto:)/);
    }
    if (locale === 'hi' && name !== 'StaffAlert') {
      expect(subject, `${name} subject`).toMatch(DEVANAGARI);
      expect(text, `${name} body`).toMatch(DEVANAGARI);
    }
    if (name !== 'StaffAlert') expect(html).toContain(`${SITE}/unsubscribe?t=signed`);
  });

  it('formats money in INR with Indian digit grouping', async () => {
    const order = templates.find(([name]) => name === 'OrderConfirmation');
    const text = await render(order![2], { plainText: true });
    expect(text).toContain('₹41,580.00');
    expect(text).toContain('₹20,790.00');
    expect(text).toContain('IGST');
    expect(text).not.toContain('CGST');
  });

  it('only marketing mails carry the one-click unsubscribe link', async () => {
    for (const [name, , element] of templates) {
      const html = await render(element);
      const isMarketing = name === 'AbandonedCart' || name === 'ReviewRequest';
      expect(html.includes('/api/unsubscribe?t='), name).toBe(isMarketing);
    }
  });

  it('keeps the one-time code out of the subject and the inbox preview', async () => {
    const otp = templates.find(([name]) => name === 'Otp')!;
    expect(otp[1]).not.toContain('482913');
    const html = await render(otp[2]);
    expect(html).toContain('482913');
    const preview = /<div[^>]*data-skip-in-text[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '';
    expect(preview).not.toContain('482913');
  });
});
