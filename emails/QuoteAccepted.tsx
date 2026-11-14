import { formatINR } from '@/lib/utils';
import { Cta, Facts, Layout, P, Panel, defineEmail, greeting, type EmailContext } from './components';

export type QuoteAcceptedProps = {
  ctx: EmailContext;
  name: string | null;
  quoteNumber: string;
  orderNumber: string;
  total: number;
  advanceDue: number;
  proformaAttached: boolean;
  /** order page with the advance-payment options */
  orderUrl: string;
};

const copy = {
  en: {
    subject: (q: string, o: string) => `Quotation ${q} accepted – your order ${o}`,
    title: 'Quotation accepted — order created',
    intro: (q: string, o: string) =>
      `Thank you for accepting quotation ${q}. We have created your bulk order ${o}.`,
    advance: (amount: string) =>
      `Next step: pay the advance of ${amount} online, by UPI or by bank transfer. Production is scheduled as soon as the advance is verified.`,
    noAdvance: 'No advance is due on this order. Our team will confirm the production schedule shortly.',
    quote: 'Quotation',
    order: 'Order number',
    total: 'Order total (incl. GST)',
    due: 'Advance payable now',
    proforma: 'Your proforma invoice is attached as a PDF.',
    cta: 'Pay advance',
    ctaView: 'View order',
  },
  hi: {
    subject: (q: string, o: string) => `कोटेशन ${q} स्वीकार – आपका ऑर्डर ${o}`,
    title: 'कोटेशन स्वीकार हुआ — ऑर्डर बन गया',
    intro: (q: string, o: string) => `कोटेशन ${q} स्वीकार करने के लिए धन्यवाद। हमने आपका बल्क ऑर्डर ${o} बना दिया है।`,
    advance: (amount: string) =>
      `अगला कदम: ${amount} का एडवांस ऑनलाइन, UPI या बैंक ट्रांसफ़र से भरें। एडवांस की जाँच होते ही प्रोडक्शन शुरू किया जाएगा।`,
    noAdvance: 'इस ऑर्डर पर कोई एडवांस देय नहीं है। हमारी टीम जल्द ही प्रोडक्शन का समय बताएगी।',
    quote: 'कोटेशन',
    order: 'ऑर्डर नंबर',
    total: 'ऑर्डर का कुल मूल्य (GST सहित)',
    due: 'अभी देय एडवांस',
    proforma: 'आपका प्रोफ़ॉर्मा इनवॉइस PDF में संलग्न है।',
    cta: 'एडवांस का भुगतान करें',
    ctaView: 'ऑर्डर देखें',
  },
} as const;

export const QuoteAccepted = defineEmail<QuoteAcceptedProps>(
  (p) => copy[p.ctx.locale].subject(p.quoteNumber, p.orderNumber),
  function QuoteAccepted(p) {
    const t = copy[p.ctx.locale];
    const money = (value: number) => formatINR(value, { paise: true });
    return (
      <Layout ctx={p.ctx} title={t.title} preview={t.intro(p.quoteNumber, p.orderNumber)}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{t.intro(p.quoteNumber, p.orderNumber)}</P>
        <Facts
          rows={[
            [t.quote, p.quoteNumber],
            [t.order, p.orderNumber],
            [t.total, money(p.total)],
            [t.due, p.advanceDue > 0 ? money(p.advanceDue) : null],
          ]}
        />
        <Panel tone={p.advanceDue > 0 ? 'accent' : 'neutral'}>
          <P>{p.advanceDue > 0 ? t.advance(money(p.advanceDue)) : t.noAdvance}</P>
        </Panel>
        {p.proformaAttached ? <P>{t.proforma}</P> : null}
        <Cta ctx={p.ctx} href={p.orderUrl}>
          {p.advanceDue > 0 ? t.cta : t.ctaView}
        </Cta>
      </Layout>
    );
  },
);

export default QuoteAccepted;
