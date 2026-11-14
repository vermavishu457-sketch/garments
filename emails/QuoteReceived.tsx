import { formatDate } from '@/lib/utils';
import {
  Cta,
  Facts,
  ItemsTable,
  Layout,
  P,
  SectionTitle,
  defineEmail,
  greeting,
  type EmailContext,
  type EmailItem,
} from './components';

export type QuoteReceivedProps = {
  ctx: EmailContext;
  name: string | null;
  quoteNumber: string;
  businessName: string | null;
  requiredBy: string | null;
  /** what the buyer asked for: product + total quantity */
  items: EmailItem[];
  /** guest-safe link: /quote/<access_token> */
  quoteUrl: string;
};

const copy = {
  en: {
    subject: (n: string) => `We received your quote request ${n}`,
    title: 'Your quote request is with our sales team',
    intro: (n: string) =>
      `Thank you for your bulk enquiry. Your request ${n} has been received and our team is working out the best factory price for you.`,
    next: 'You will receive the quotation by e-mail. You can follow the status, add details or message our team from the link below — no login needed.',
    number: 'Quote request no.',
    business: 'Business',
    requiredBy: 'Required by',
    requested: 'What you asked for',
    cta: 'View your request',
  },
  hi: {
    subject: (n: string) => `आपका कोटेशन अनुरोध ${n} हमें मिल गया`,
    title: 'आपका कोटेशन अनुरोध हमारी सेल्स टीम के पास है',
    intro: (n: string) =>
      `बल्क पूछताछ के लिए धन्यवाद। आपका अनुरोध ${n} हमें मिल गया है और हमारी टीम आपके लिए सबसे अच्छा फ़ैक्टरी रेट तैयार कर रही है।`,
    next: 'कोटेशन आपको ई-मेल से मिलेगा। नीचे दिए लिंक से आप स्थिति देख सकते हैं, जानकारी जोड़ सकते हैं या हमारी टीम को संदेश भेज सकते हैं — लॉगिन की ज़रूरत नहीं।',
    number: 'कोटेशन अनुरोध नंबर',
    business: 'व्यवसाय',
    requiredBy: 'कब तक चाहिए',
    requested: 'आपने क्या माँगा है',
    cta: 'अपना अनुरोध देखें',
  },
} as const;

export const QuoteReceived = defineEmail<QuoteReceivedProps>(
  (p) => copy[p.ctx.locale].subject(p.quoteNumber),
  function QuoteReceived(p) {
    const t = copy[p.ctx.locale];
    return (
      <Layout ctx={p.ctx} title={t.title} preview={t.intro(p.quoteNumber)}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{t.intro(p.quoteNumber)}</P>
        <Facts
          rows={[
            [t.number, p.quoteNumber],
            [t.business, p.businessName],
            [t.requiredBy, p.requiredBy ? formatDate(p.requiredBy, p.ctx.locale, 'long') : null],
          ]}
        />
        {p.items.length > 0 ? <SectionTitle>{t.requested}</SectionTitle> : null}
        <ItemsTable ctx={p.ctx} items={p.items} />
        <Cta ctx={p.ctx} href={p.quoteUrl}>
          {t.cta}
        </Cta>
        <P muted>{t.next}</P>
      </Layout>
    );
  },
);

export default QuoteReceived;
