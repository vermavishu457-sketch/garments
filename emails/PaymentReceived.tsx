import { formatDate, formatINR } from '@/lib/utils';
import { Cta, Facts, Layout, P, Panel, defineEmail, greeting, type EmailContext } from './components';

export type PaymentReceivedProps = {
  ctx: EmailContext;
  name: string | null;
  orderNumber: string;
  /** 'advance' = B2B part payment that starts production (see AdvanceReceived.tsx) */
  variant: 'full' | 'advance' | 'balance';
  amount: number;
  method: string | null;
  reference: string | null;
  paidAt: string | null;
  totalPaid: number;
  balanceDue: number;
  orderTotal: number;
  /** which PDF is attached to this mail, if any */
  attachment: 'tax' | 'proforma' | null;
  orderUrl: string;
};

const copy = {
  en: {
    subject: {
      full: (n: string) => `Payment received for order ${n}`,
      advance: (n: string) => `Advance received – order ${n} is confirmed for production`,
      balance: (n: string) => `Balance payment received for order ${n}`,
    },
    title: { full: 'Payment received', advance: 'Advance received', balance: 'Balance payment received' },
    intro: {
      full: (amount: string, n: string) =>
        `We have received your payment of ${amount} for order ${n}. Your order is confirmed.`,
      advance: (amount: string, n: string) =>
        `We have received your advance of ${amount} for order ${n}. The order is confirmed and has been queued for production.`,
      balance: (amount: string, n: string) =>
        `We have received your payment of ${amount} towards order ${n}. Thank you.`,
    },
    balanceNote: (amount: string) =>
      `Balance of ${amount} is payable before dispatch, as per the agreed terms.`,
    settled: 'This order is now fully paid.',
    amount: 'Amount received',
    method: 'Paid by',
    reference: 'Reference / UTR',
    date: 'Received on',
    total: 'Order total',
    paid: 'Total paid so far',
    balance: 'Balance due',
    attached: {
      tax: 'Your GST tax invoice is attached as a PDF.',
      proforma: 'Your proforma invoice is attached as a PDF.',
    },
    cta: 'View order',
  },
  hi: {
    subject: {
      full: (n: string) => `ऑर्डर ${n} का भुगतान मिल गया`,
      advance: (n: string) => `एडवांस मिल गया – ऑर्डर ${n} प्रोडक्शन के लिए कन्फ़र्म`,
      balance: (n: string) => `ऑर्डर ${n} की बकाया राशि मिल गई`,
    },
    title: { full: 'भुगतान मिल गया', advance: 'एडवांस मिल गया', balance: 'बकाया भुगतान मिल गया' },
    intro: {
      full: (amount: string, n: string) =>
        `हमें ऑर्डर ${n} के लिए ${amount} का भुगतान मिल गया है। आपका ऑर्डर कन्फ़र्म है।`,
      advance: (amount: string, n: string) =>
        `हमें ऑर्डर ${n} के लिए ${amount} का एडवांस मिल गया है। ऑर्डर कन्फ़र्म है और प्रोडक्शन की कतार में लग गया है।`,
      balance: (amount: string, n: string) => `हमें ऑर्डर ${n} के लिए ${amount} का भुगतान मिल गया है। धन्यवाद।`,
    },
    balanceNote: (amount: string) => `तय शर्तों के अनुसार बकाया ${amount} डिस्पैच से पहले देय है।`,
    settled: 'इस ऑर्डर का पूरा भुगतान हो चुका है।',
    amount: 'प्राप्त राशि',
    method: 'भुगतान का तरीका',
    reference: 'रेफ़रेंस / UTR',
    date: 'प्राप्ति की तारीख',
    total: 'ऑर्डर का कुल मूल्य',
    paid: 'अब तक कुल भुगतान',
    balance: 'बकाया राशि',
    attached: { tax: 'आपका GST टैक्स इनवॉइस PDF में संलग्न है।', proforma: 'आपका प्रोफ़ॉर्मा इनवॉइस PDF में संलग्न है।' },
    cta: 'ऑर्डर देखें',
  },
} as const;

export const PaymentReceived = defineEmail<PaymentReceivedProps>(
  (p) => copy[p.ctx.locale].subject[p.variant](p.orderNumber),
  function PaymentReceived(p) {
    const t = copy[p.ctx.locale];
    const money = (value: number) => formatINR(value, { paise: true });
    const intro = t.intro[p.variant](money(p.amount), p.orderNumber);
    return (
      <Layout ctx={p.ctx} title={t.title[p.variant]} preview={intro}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{intro}</P>
        <Facts
          rows={[
            [t.amount, money(p.amount)],
            [t.method, p.method],
            [t.reference, p.reference],
            [t.date, p.paidAt ? formatDate(p.paidAt, p.ctx.locale, 'datetime') : null],
            [t.total, money(p.orderTotal)],
            [t.paid, money(p.totalPaid)],
            [t.balance, p.balanceDue > 0 ? money(p.balanceDue) : null],
          ]}
        />
        <Panel tone={p.balanceDue > 0 ? 'accent' : 'neutral'}>
          <P>{p.balanceDue > 0 ? t.balanceNote(money(p.balanceDue)) : t.settled}</P>
        </Panel>
        {p.attachment ? <P>{t.attached[p.attachment]}</P> : null}
        <Cta ctx={p.ctx} href={p.orderUrl}>
          {t.cta}
        </Cta>
      </Layout>
    );
  },
);

export default PaymentReceived;
