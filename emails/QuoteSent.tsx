import { formatDate, formatINR } from '@/lib/utils';
import {
  Cta,
  Facts,
  ItemsTable,
  Layout,
  P,
  Panel,
  SectionTitle,
  defineEmail,
  greeting,
  type EmailContext,
  type EmailItem,
} from './components';

export type QuoteSentProps = {
  ctx: EmailContext;
  name: string | null;
  quoteNumber: string;
  /** quotation lines + extra charges (amounts before GST) */
  lines: EmailItem[];
  subtotal: number | null;
  gstAmount: number | null;
  shippingCharge: number | null;
  total: number;
  advancePercent: number;
  advanceAmount: number;
  leadTimeDays: number | null;
  validUntil: string | null;
  paymentTerms: string | null;
  pdfAttached: boolean;
  quoteUrl: string;
};

const copy = {
  en: {
    subject: (n: string, brand: string) => `Your quotation ${n} from ${brand}`,
    title: 'Your quotation is ready',
    intro: (n: string) => `Thank you for waiting. Here is our quotation ${n} for your requirement.`,
    lines: 'Quotation summary',
    subtotal: 'Subtotal (before GST)',
    gst: 'GST',
    shipping: 'Freight',
    total: 'Grand total (incl. GST)',
    advance: (percent: number, amount: string) => `Advance to start production: ${percent}% (${amount})`,
    lead: 'Production lead time',
    days: (n: number) => `${n} days from advance`,
    valid: 'Quotation valid until',
    terms: 'Payment terms',
    pdf: 'The detailed quotation with GST break-up, bank details and terms is attached as a PDF.',
    next: 'To go ahead, accept the quotation from the link below — you can also ask for changes or message our sales team there.',
    cta: 'View & accept quotation',
  },
  hi: {
    subject: (n: string, brand: string) => `${brand} की ओर से आपका कोटेशन ${n}`,
    title: 'आपका कोटेशन तैयार है',
    intro: (n: string) => `इंतज़ार के लिए धन्यवाद। आपकी ज़रूरत के लिए हमारा कोटेशन ${n} नीचे दिया गया है।`,
    lines: 'कोटेशन का सार',
    subtotal: 'उप-योग (GST से पहले)',
    gst: 'GST',
    shipping: 'भाड़ा',
    total: 'कुल राशि (GST सहित)',
    advance: (percent: number, amount: string) => `प्रोडक्शन शुरू करने के लिए एडवांस: ${percent}% (${amount})`,
    lead: 'प्रोडक्शन का समय',
    days: (n: number) => `एडवांस मिलने के बाद ${n} दिन`,
    valid: 'कोटेशन कब तक मान्य है',
    terms: 'भुगतान की शर्तें',
    pdf: 'GST विवरण, बैंक डिटेल और शर्तों के साथ पूरा कोटेशन PDF में संलग्न है।',
    next: 'आगे बढ़ने के लिए नीचे दिए लिंक से कोटेशन स्वीकार करें — वहीं से आप बदलाव माँग सकते हैं या हमारी सेल्स टीम को संदेश भेज सकते हैं।',
    cta: 'कोटेशन देखें और स्वीकार करें',
  },
} as const;

export const QuoteSent = defineEmail<QuoteSentProps>(
  (p) => copy[p.ctx.locale].subject(p.quoteNumber, p.ctx.brand.name),
  function QuoteSent(p) {
    const t = copy[p.ctx.locale];
    const money = (value: number) => formatINR(value, { paise: true });
    return (
      <Layout ctx={p.ctx} title={t.title} preview={t.intro(p.quoteNumber)}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{t.intro(p.quoteNumber)}</P>
        <SectionTitle>{t.lines}</SectionTitle>
        <ItemsTable ctx={p.ctx} items={p.lines} />
        <Facts
          rows={[
            [t.subtotal, p.subtotal !== null ? money(p.subtotal) : null],
            [t.gst, p.gstAmount ? money(p.gstAmount) : null],
            [t.shipping, p.shippingCharge ? money(p.shippingCharge) : null],
            [t.total, money(p.total)],
            [t.lead, p.leadTimeDays ? t.days(p.leadTimeDays) : null],
            [t.valid, p.validUntil ? formatDate(p.validUntil, p.ctx.locale, 'long') : null],
            [t.terms, p.paymentTerms],
          ]}
        />
        {p.advanceAmount > 0 ? (
          <Panel tone="accent">
            <P>{t.advance(p.advancePercent, money(p.advanceAmount))}</P>
          </Panel>
        ) : null}
        {p.pdfAttached ? <P>{t.pdf}</P> : null}
        <Cta ctx={p.ctx} href={p.quoteUrl}>
          {t.cta}
        </Cta>
        <P muted>{t.next}</P>
      </Layout>
    );
  },
);

export default QuoteSent;
