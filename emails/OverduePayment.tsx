import { formatDate, formatINR } from '@/lib/utils';
import { Cta, Facts, Layout, P, Panel, defineEmail, greeting, type EmailContext } from './components';

export type OverduePaymentProps = {
  ctx: EmailContext;
  name: string | null;
  orderNumber: string;
  invoiceNumber: string | null;
  orderTotal: number;
  amountPaid: number;
  balanceDue: number;
  /** credit due date (yyyy-mm-dd) when the order is on credit terms */
  dueDate: string | null;
  daysOverdue: number | null;
  /** order page with Razorpay / UPI / bank-transfer options */
  payUrl: string;
};

const copy = {
  en: {
    subject: (n: string, amount: string) => `Payment reminder: ${amount} due on order ${n}`,
    title: 'Payment reminder',
    intro: (n: string) => `This is a friendly reminder that a balance is outstanding on your order ${n}.`,
    overdue: (amount: string, days: number) => `${amount} is overdue by ${days} day${days === 1 ? '' : 's'}.`,
    due: (amount: string) => `${amount} is due now.`,
    order: 'Order number',
    invoice: 'Invoice number',
    total: 'Order total',
    paid: 'Paid so far',
    balance: 'Balance due',
    dueDate: 'Due date',
    how: 'You can pay online, by UPI or by bank transfer from the order page. If you paid by bank transfer, submit the UTR there so we can verify it.',
    ignore:
      'If you have already paid, please ignore this reminder — it can take a working day for a transfer to be verified.',
    cta: 'Pay balance',
  },
  hi: {
    subject: (n: string, amount: string) => `भुगतान रिमाइंडर: ऑर्डर ${n} पर ${amount} बकाया`,
    title: 'भुगतान रिमाइंडर',
    intro: (n: string) => `यह एक विनम्र रिमाइंडर है कि आपके ऑर्डर ${n} पर कुछ राशि बकाया है।`,
    overdue: (amount: string, days: number) => `${amount} का भुगतान ${days} दिन से लंबित है।`,
    due: (amount: string) => `${amount} अभी देय है।`,
    order: 'ऑर्डर नंबर',
    invoice: 'इनवॉइस नंबर',
    total: 'ऑर्डर का कुल मूल्य',
    paid: 'अब तक भुगतान',
    balance: 'बकाया राशि',
    dueDate: 'देय तारीख',
    how: 'आप ऑर्डर पेज से ऑनलाइन, UPI या बैंक ट्रांसफ़र से भुगतान कर सकते हैं। बैंक ट्रांसफ़र किया है तो वहीं UTR नंबर भरें ताकि हम जाँच कर सकें।',
    ignore: 'अगर आपने भुगतान कर दिया है तो इस रिमाइंडर को अनदेखा करें — ट्रांसफ़र की जाँच में एक कार्य दिवस लग सकता है।',
    cta: 'बकाया भुगतान करें',
  },
} as const;

export const OverduePayment = defineEmail<OverduePaymentProps>(
  (p) => copy[p.ctx.locale].subject(p.orderNumber, formatINR(p.balanceDue, { paise: true })),
  function OverduePayment(p) {
    const t = copy[p.ctx.locale];
    const money = (value: number) => formatINR(value, { paise: true });
    return (
      <Layout ctx={p.ctx} title={t.title} preview={t.intro(p.orderNumber)}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{t.intro(p.orderNumber)}</P>
        <Panel tone="accent">
          <P>
            {p.daysOverdue && p.daysOverdue > 0
              ? t.overdue(money(p.balanceDue), p.daysOverdue)
              : t.due(money(p.balanceDue))}
          </P>
        </Panel>
        <Facts
          rows={[
            [t.order, p.orderNumber],
            [t.invoice, p.invoiceNumber],
            [t.total, money(p.orderTotal)],
            [t.paid, money(p.amountPaid)],
            [t.balance, money(p.balanceDue)],
            [t.dueDate, p.dueDate ? formatDate(p.dueDate, p.ctx.locale, 'long') : null],
          ]}
        />
        <P>{t.how}</P>
        <Cta ctx={p.ctx} href={p.payUrl}>
          {t.cta}
        </Cta>
        <P muted>{t.ignore}</P>
      </Layout>
    );
  },
);

export default OverduePayment;
