import { Cta, Layout, P, defineEmail, greeting, type EmailContext } from './components';

export type DeliveredProps = {
  ctx: EmailContext;
  name: string | null;
  orderNumber: string;
  channel: 'd2c' | 'b2b';
  /** return / exchange window from settings; 0 → the sentence is left out */
  returnWindowDays: number;
  /** order page: delivery feedback, invoice download, reorder, return request */
  orderUrl: string;
};

const copy = {
  en: {
    subject: (n: string) => `Order ${n} delivered`,
    title: 'Your order has been delivered',
    intro: (n: string) =>
      `Our delivery partner has marked order ${n} as delivered. We hope everything arrived in perfect condition.`,
    feedback:
      'It takes a minute to tell us how we did — your feedback goes straight to our production and quality team.',
    issue: (days: number) =>
      `Something not right? Tell us within ${days} days from the order page (with photos) and we will sort it out.`,
    reorder: 'Need the same again? You can reorder in one click from your order page.',
    cta: 'Give feedback',
  },
  hi: {
    subject: (n: string) => `ऑर्डर ${n} डिलीवर हो गया`,
    title: 'आपका ऑर्डर डिलीवर हो गया है',
    intro: (n: string) =>
      `हमारे डिलीवरी पार्टनर ने ऑर्डर ${n} को डिलीवर के रूप में दर्ज किया है। उम्मीद है कि सब कुछ सही हालत में पहुँचा होगा।`,
    feedback:
      'हमारा काम कैसा रहा, यह बताने में बस एक मिनट लगेगा — आपका फ़ीडबैक सीधे हमारी प्रोडक्शन और क्वालिटी टीम तक पहुँचता है।',
    issue: (days: number) => `कोई समस्या है? ${days} दिनों के अंदर ऑर्डर पेज से (फ़ोटो के साथ) हमें बताएँ, हम समाधान करेंगे।`,
    reorder: 'वही माल दोबारा चाहिए? आप अपने ऑर्डर पेज से एक क्लिक में दोबारा ऑर्डर कर सकते हैं।',
    cta: 'फ़ीडबैक दें',
  },
} as const;

export const Delivered = defineEmail<DeliveredProps>(
  (p) => copy[p.ctx.locale].subject(p.orderNumber),
  function Delivered(p) {
    const t = copy[p.ctx.locale];
    return (
      <Layout ctx={p.ctx} title={t.title} preview={t.intro(p.orderNumber)}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{t.intro(p.orderNumber)}</P>
        <P>{t.feedback}</P>
        <Cta ctx={p.ctx} href={p.orderUrl}>
          {t.cta}
        </Cta>
        {p.returnWindowDays > 0 ? <P muted>{t.issue(p.returnWindowDays)}</P> : null}
        {p.channel === 'b2b' ? <P muted>{t.reorder}</P> : null}
      </Layout>
    );
  },
);

export default Delivered;
