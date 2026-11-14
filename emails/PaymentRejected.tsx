import { formatINR } from '@/lib/utils';
import { Cta, Facts, Layout, P, Quote, defineEmail, greeting, type EmailContext } from './components';

export type PaymentRejectedProps = {
  ctx: EmailContext;
  name: string | null;
  orderNumber: string;
  amount: number;
  utr: string | null;
  reason: string | null;
  /** order page where the customer can re-submit the UTR or pay another way */
  payUrl: string;
};

const copy = {
  en: {
    subject: (n: string) => `We could not verify your payment for order ${n}`,
    title: 'We could not verify your payment',
    intro: (n: string) =>
      `We checked our bank account but could not match the payment you submitted for order ${n}. No money has been recorded against the order yet.`,
    amount: 'Amount submitted',
    utr: 'UTR / reference',
    reason: 'What we found',
    next: 'Please check the UTR / reference number and submit it again, or pay using another method. If the money has left your account, reply with a screenshot and we will trace it.',
    cta: 'Submit payment again',
  },
  hi: {
    subject: (n: string) => `ऑर्डर ${n} के भुगतान की पुष्टि नहीं हो सकी`,
    title: 'हम आपके भुगतान की पुष्टि नहीं कर सके',
    intro: (n: string) =>
      `हमने अपना बैंक खाता जाँचा, लेकिन ऑर्डर ${n} के लिए आपने जो भुगतान दर्ज किया था वह हमें नहीं मिला। अभी तक ऑर्डर पर कोई राशि दर्ज नहीं हुई है।`,
    amount: 'दर्ज की गई राशि',
    utr: 'UTR / रेफ़रेंस',
    reason: 'हमें क्या मिला',
    next: 'कृपया UTR / रेफ़रेंस नंबर जाँचकर दोबारा भरें, या किसी दूसरे तरीके से भुगतान करें। अगर पैसा आपके खाते से कट गया है, तो स्क्रीनशॉट के साथ जवाब दें — हम पता लगाएँगे।',
    cta: 'भुगतान दोबारा दर्ज करें',
  },
} as const;

export const PaymentRejected = defineEmail<PaymentRejectedProps>(
  (p) => copy[p.ctx.locale].subject(p.orderNumber),
  function PaymentRejected(p) {
    const t = copy[p.ctx.locale];
    return (
      <Layout ctx={p.ctx} title={t.title} preview={t.intro(p.orderNumber)}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{t.intro(p.orderNumber)}</P>
        <Facts
          rows={[
            [t.amount, formatINR(p.amount, { paise: true })],
            [t.utr, p.utr],
          ]}
        />
        {p.reason ? (
          <>
            <P muted>{t.reason}</P>
            <Quote>{p.reason}</Quote>
          </>
        ) : null}
        <P>{t.next}</P>
        <Cta ctx={p.ctx} href={p.payUrl}>
          {t.cta}
        </Cta>
      </Layout>
    );
  },
);

export default PaymentRejected;
