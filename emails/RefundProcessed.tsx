import { formatINR } from '@/lib/utils';
import { Cta, Facts, Layout, P, defineEmail, greeting, type EmailContext } from './components';

export type RefundProcessedProps = {
  ctx: EmailContext;
  name: string | null;
  orderNumber: string;
  amount: number;
  reason: string | null;
  creditNoteNumber: string | null;
  /** true when the refund went back through the payment gateway (card / UPI / netbanking) */
  viaGateway: boolean;
  orderUrl: string;
};

const copy = {
  en: {
    subject: (n: string, amount: string) => `Refund of ${amount} processed for order ${n}`,
    title: 'Your refund has been processed',
    intro: (amount: string, n: string) => `We have processed a refund of ${amount} for order ${n}.`,
    gateway:
      'The amount goes back to the original payment method. Banks usually take 5–7 working days to show it in your account.',
    manual: 'The amount has been sent by bank transfer / UPI to the account you shared with us.',
    amount: 'Refund amount',
    reason: 'Reason',
    creditNote: 'Credit note no.',
    cta: 'View order',
  },
  hi: {
    subject: (n: string, amount: string) => `ऑर्डर ${n} के लिए ${amount} का रिफ़ंड कर दिया गया`,
    title: 'आपका रिफ़ंड कर दिया गया है',
    intro: (amount: string, n: string) => `हमने ऑर्डर ${n} के लिए ${amount} का रिफ़ंड कर दिया है।`,
    gateway: 'यह राशि उसी भुगतान माध्यम में वापस जाएगी। बैंक आमतौर पर इसे खाते में दिखाने में 5–7 कार्य दिवस लेते हैं।',
    manual: 'यह राशि आपके बताए गए खाते में बैंक ट्रांसफ़र / UPI से भेज दी गई है।',
    amount: 'रिफ़ंड राशि',
    reason: 'कारण',
    creditNote: 'क्रेडिट नोट नंबर',
    cta: 'ऑर्डर देखें',
  },
} as const;

export const RefundProcessed = defineEmail<RefundProcessedProps>(
  (p) => copy[p.ctx.locale].subject(p.orderNumber, formatINR(p.amount, { paise: true })),
  function RefundProcessed(p) {
    const t = copy[p.ctx.locale];
    const amount = formatINR(p.amount, { paise: true });
    return (
      <Layout ctx={p.ctx} title={t.title} preview={t.intro(amount, p.orderNumber)}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{t.intro(amount, p.orderNumber)}</P>
        <Facts
          rows={[
            [t.amount, amount],
            [t.reason, p.reason],
            [t.creditNote, p.creditNoteNumber],
          ]}
        />
        <P>{p.viaGateway ? t.gateway : t.manual}</P>
        <Cta ctx={p.ctx} href={p.orderUrl}>
          {t.cta}
        </Cta>
      </Layout>
    );
  },
);

export default RefundProcessed;
