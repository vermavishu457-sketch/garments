import {
  AddressBlock,
  Cta,
  Facts,
  Layout,
  P,
  Panel,
  defineEmail,
  greeting,
  type EmailAddress,
  type EmailContext,
} from './components';

export type DispatchedProps = {
  ctx: EmailContext;
  name: string | null;
  orderNumber: string;
  /** courier parcel (AWB) or transport / lorry (LR number) */
  mode: 'courier' | 'transport';
  carrier: string | null;
  trackingNumber: string | null;
  /** courier's public tracking page, when known */
  trackingUrl: string | null;
  ewayBill: string | null;
  invoiceAttached: boolean;
  address: EmailAddress | null;
  /** our own order / tracking page (always present) */
  orderUrl: string;
};

const copy = {
  en: {
    subject: (n: string) => `Your order ${n} has been dispatched`,
    title: 'Your order is on its way',
    intro: (n: string) => `Good news — order ${n} has left our factory.`,
    courier: 'Courier',
    transporter: 'Transporter',
    awb: 'Tracking number (AWB)',
    lr: 'LR number',
    eway: 'E-way bill no.',
    track: 'Tracking link',
    trackHint: 'Tracking usually starts updating within 24 hours of dispatch.',
    lrHint: 'Please share the LR number with the transporter’s local office to collect or schedule delivery.',
    invoice: 'Your GST tax invoice is attached as a PDF.',
    shipTo: 'Shipping to',
    cta: 'Track your shipment',
    ctaOrder: 'View order',
  },
  hi: {
    subject: (n: string) => `आपका ऑर्डर ${n} भेज दिया गया है`,
    title: 'आपका ऑर्डर रास्ते में है',
    intro: (n: string) => `अच्छी ख़बर — ऑर्डर ${n} हमारी फ़ैक्टरी से निकल चुका है।`,
    courier: 'कूरियर',
    transporter: 'ट्रांसपोर्टर',
    awb: 'ट्रैकिंग नंबर (AWB)',
    lr: 'LR नंबर',
    eway: 'ई-वे बिल नंबर',
    track: 'ट्रैकिंग लिंक',
    trackHint: 'डिस्पैच के 24 घंटे के अंदर ट्रैकिंग अपडेट दिखने लगते हैं।',
    lrHint: 'माल लेने या डिलीवरी तय करने के लिए ट्रांसपोर्टर के स्थानीय ऑफ़िस को LR नंबर बताएँ।',
    invoice: 'आपका GST टैक्स इनवॉइस PDF में संलग्न है।',
    shipTo: 'डिलीवरी का पता',
    cta: 'शिपमेंट ट्रैक करें',
    ctaOrder: 'ऑर्डर देखें',
  },
} as const;

export const Dispatched = defineEmail<DispatchedProps>(
  (p) => copy[p.ctx.locale].subject(p.orderNumber),
  function Dispatched(p) {
    const t = copy[p.ctx.locale];
    const transport = p.mode === 'transport';
    return (
      <Layout ctx={p.ctx} title={t.title} preview={t.intro(p.orderNumber)}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{t.intro(p.orderNumber)}</P>
        <Panel tone="accent">
          <Facts
            rows={[
              [transport ? t.transporter : t.courier, p.carrier],
              [transport ? t.lr : t.awb, p.trackingNumber],
              [t.eway, p.ewayBill],
            ]}
          />
          <P muted>{transport ? t.lrHint : t.trackHint}</P>
        </Panel>
        {p.invoiceAttached ? <P>{t.invoice}</P> : null}
        <Cta ctx={p.ctx} href={p.trackingUrl ?? p.orderUrl}>
          {p.trackingUrl || !transport ? t.cta : t.ctaOrder}
        </Cta>
        <AddressBlock ctx={p.ctx} title={t.shipTo} address={p.address} />
      </Layout>
    );
  },
);

export default Dispatched;
