import { formatDate, formatINR } from '@/lib/utils';
import {
  AddressBlock,
  Cta,
  Facts,
  ItemsTable,
  Layout,
  P,
  Panel,
  SectionTitle,
  Totals,
  defineEmail,
  greeting,
  type EmailAddress,
  type EmailContext,
  type EmailItem,
  type EmailTotals,
} from './components';

export type OrderConfirmationProps = {
  ctx: EmailContext;
  name: string | null;
  orderNumber: string;
  placedAt: string;
  channel: 'd2c' | 'b2b';
  paymentMethod: string | null;
  /** amount the customer still has to pay to confirm the order (0 when paid / COD) */
  amountToPay: number;
  isCod: boolean;
  expectedDispatch: string | null;
  items: EmailItem[];
  totals: EmailTotals;
  address: EmailAddress | null;
  /** account order page for members, public tracking page for guests */
  orderUrl: string;
};

const copy = {
  en: {
    subject: (n: string, brand: string) => `Order ${n} received – ${brand}`,
    title: 'Thank you — we have your order',
    intro: (n: string) => `We have received your order ${n}. Here is a copy of the details for your records.`,
    payNow: (amount: string) =>
      `Payment pending: ${amount}. Your order is confirmed as soon as the payment is received.`,
    advance: (amount: string) =>
      `Advance payable: ${amount}. Production is scheduled once the advance is received and verified.`,
    cod: (amount: string) => `Cash on delivery: please keep ${amount} ready when the parcel arrives.`,
    orderNo: 'Order number',
    date: 'Order date',
    payment: 'Payment method',
    dispatch: 'Expected dispatch',
    items: 'Items',
    shipTo: 'Delivery address',
    cta: 'View your order',
    ctaPay: 'View order & pay',
    outro: 'We will e-mail you again when the order is dispatched.',
  },
  hi: {
    subject: (n: string, brand: string) => `ऑर्डर ${n} मिल गया – ${brand}`,
    title: 'धन्यवाद — आपका ऑर्डर हमें मिल गया है',
    intro: (n: string) => `हमें आपका ऑर्डर ${n} मिल गया है। आपके रिकॉर्ड के लिए पूरी जानकारी नीचे दी गई है।`,
    payNow: (amount: string) => `भुगतान बाकी: ${amount}। भुगतान मिलते ही आपका ऑर्डर कन्फ़र्म हो जाएगा।`,
    advance: (amount: string) => `एडवांस राशि: ${amount}। एडवांस मिलने और जाँच के बाद प्रोडक्शन शुरू किया जाएगा।`,
    cod: (amount: string) => `कैश ऑन डिलीवरी: पार्सल आने पर कृपया ${amount} तैयार रखें।`,
    orderNo: 'ऑर्डर नंबर',
    date: 'ऑर्डर की तारीख',
    payment: 'भुगतान का तरीका',
    dispatch: 'अनुमानित डिस्पैच',
    items: 'आइटम',
    shipTo: 'डिलीवरी का पता',
    cta: 'अपना ऑर्डर देखें',
    ctaPay: 'ऑर्डर देखें और भुगतान करें',
    outro: 'ऑर्डर भेजे जाने पर हम आपको फिर से ई-मेल करेंगे।',
  },
} as const;

export const OrderConfirmation = defineEmail<OrderConfirmationProps>(
  (p) => copy[p.ctx.locale].subject(p.orderNumber, p.ctx.brand.name),
  function OrderConfirmation(p) {
    const t = copy[p.ctx.locale];
    const due = formatINR(p.amountToPay, { paise: true });
    return (
      <Layout ctx={p.ctx} title={t.title} preview={t.intro(p.orderNumber)}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{t.intro(p.orderNumber)}</P>
        {p.isCod ? (
          <Panel>
            <P>{t.cod(formatINR(p.totals.total, { paise: true }))}</P>
          </Panel>
        ) : p.amountToPay > 0 ? (
          <Panel tone="accent">
            <P>{p.channel === 'b2b' ? t.advance(due) : t.payNow(due)}</P>
          </Panel>
        ) : null}
        <Facts
          rows={[
            [t.orderNo, p.orderNumber],
            [t.date, formatDate(p.placedAt, p.ctx.locale, 'long')],
            [t.payment, p.paymentMethod],
            [t.dispatch, p.expectedDispatch ? formatDate(p.expectedDispatch, p.ctx.locale, 'long') : null],
          ]}
        />
        <SectionTitle>{t.items}</SectionTitle>
        <ItemsTable ctx={p.ctx} items={p.items} />
        <Totals ctx={p.ctx} totals={p.totals} />
        <AddressBlock ctx={p.ctx} title={t.shipTo} address={p.address} />
        <Cta ctx={p.ctx} href={p.orderUrl}>
          {p.amountToPay > 0 && !p.isCod ? t.ctaPay : t.cta}
        </Cta>
        <P muted>{t.outro}</P>
      </Layout>
    );
  },
);

export default OrderConfirmation;
