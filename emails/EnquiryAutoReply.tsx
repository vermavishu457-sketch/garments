import { Cta, Layout, P, Quote, defineEmail, greeting, type EmailContext } from './components';

export type EnquiryAutoReplyProps = {
  ctx: EmailContext;
  name: string | null;
  /** the visitor's own message, echoed back so they know what we received */
  message: string;
  /** working hours from settings, e.g. "Mon–Sat, 9:30 am – 6:30 pm" */
  hours: string | null;
  /** bulk / custom / dealership enquiries point to the quote form, others to the catalogue */
  isBulk: boolean;
  /** absolute URL of the next useful page (quote form or products) */
  nextUrl: string;
};

const copy = {
  en: {
    subject: (brand: string) => `We have received your enquiry – ${brand}`,
    title: 'Thank you for getting in touch',
    intro: 'We have received your enquiry and a member of our team will reply to you personally.',
    hours: (hours: string) => `Our working hours: ${hours}.`,
    yours: 'Your message',
    bulk: 'Looking for bulk or custom manufacturing? Share sizes, quantities and your logo in the quote form and we will send a factory price.',
    retail: 'Meanwhile, you can browse our full range online.',
    ctaBulk: 'Request a quote',
    ctaRetail: 'Browse products',
  },
  hi: {
    subject: (brand: string) => `आपकी पूछताछ हमें मिल गई है – ${brand}`,
    title: 'संपर्क करने के लिए धन्यवाद',
    intro: 'आपकी पूछताछ हमें मिल गई है और हमारी टीम का एक सदस्य आपको स्वयं जवाब देगा।',
    hours: (hours: string) => `हमारा कार्य समय: ${hours}।`,
    yours: 'आपका संदेश',
    bulk: 'बल्क या कस्टम मैन्युफ़ैक्चरिंग चाहिए? कोटेशन फ़ॉर्म में साइज़, मात्रा और अपना लोगो भेजें, हम आपको फ़ैक्टरी रेट भेजेंगे।',
    retail: 'तब तक आप हमारी पूरी रेंज ऑनलाइन देख सकते हैं।',
    ctaBulk: 'कोटेशन माँगें',
    ctaRetail: 'प्रोडक्ट देखें',
  },
} as const;

export const EnquiryAutoReply = defineEmail<EnquiryAutoReplyProps>(
  (p) => copy[p.ctx.locale].subject(p.ctx.brand.name),
  function EnquiryAutoReply(p) {
    const t = copy[p.ctx.locale];
    return (
      <Layout ctx={p.ctx} title={t.title} preview={t.intro}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>
          {t.intro} {p.hours ? t.hours(p.hours) : ''}
        </P>
        <P muted>{t.yours}</P>
        <Quote>{p.message}</Quote>
        <P>{p.isBulk ? t.bulk : t.retail}</P>
        <Cta ctx={p.ctx} href={p.nextUrl}>
          {p.isBulk ? t.ctaBulk : t.ctaRetail}
        </Cta>
      </Layout>
    );
  },
);

export default EnquiryAutoReply;
