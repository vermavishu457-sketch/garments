import { Cta, Facts, Layout, P, Quote, defineEmail, greeting, type EmailContext } from './components';

/** Statuses announced with this generic template (dispatched / delivered / refunded have their own). */
export type StatusUpdateKind =
  'confirmed' | 'in_production' | 'packed' | 'out_for_delivery' | 'cancelled' | 'returned' | 'on_hold';

export type StatusUpdateProps = {
  ctx: EmailContext;
  name: string | null;
  orderNumber: string;
  status: StatusUpdateKind;
  /** localised status label, e.g. "Packed" / "पैक हो गया" */
  statusLabel: string;
  /** reason / note recorded with the status change */
  note: string | null;
  orderUrl: string;
};

type Wording = { title: string; body: (n: string) => string };

const copy: Record<
  'en' | 'hi',
  {
    subject: (n: string, label: string) => string;
    order: string;
    status: string;
    note: string;
    cta: string;
    wording: Record<StatusUpdateKind, Wording>;
  }
> = {
  en: {
    subject: (n, label) => `Order ${n}: ${label}`,
    order: 'Order number',
    status: 'Status',
    note: 'Note',
    cta: 'View order',
    wording: {
      confirmed: {
        title: 'Your order is confirmed',
        body: (n) =>
          `Order ${n} is confirmed. We are getting it ready and will let you know when it is dispatched.`,
      },
      in_production: {
        title: 'Your order is in production',
        body: (n) =>
          `Order ${n} is now being made in our factory. We will update you as it moves through quality check and packing.`,
      },
      packed: {
        title: 'Your order is packed',
        body: (n) =>
          `Order ${n} has passed quality check and is packed. It will be handed to the courier / transporter shortly.`,
      },
      out_for_delivery: {
        title: 'Out for delivery today',
        body: (n) =>
          `Order ${n} is out for delivery. Please keep your phone reachable so the delivery partner can contact you.`,
      },
      cancelled: {
        title: 'Your order has been cancelled',
        body: (n) =>
          `Order ${n} has been cancelled. If you have already paid, the refund is processed to the original payment method and we will confirm it by e-mail.`,
      },
      returned: {
        title: 'Your order was returned to us',
        body: (n) =>
          `Order ${n} has come back to our warehouse. Our team will contact you about the next step.`,
      },
      on_hold: {
        title: 'Your order is on hold',
        body: (n) =>
          `Order ${n} has been put on hold. Our team will get in touch with you; you can also reply to this e-mail.`,
      },
    },
  },
  hi: {
    subject: (n, label) => `ऑर्डर ${n}: ${label}`,
    order: 'ऑर्डर नंबर',
    status: 'स्थिति',
    note: 'टिप्पणी',
    cta: 'ऑर्डर देखें',
    wording: {
      confirmed: {
        title: 'आपका ऑर्डर कन्फ़र्म हो गया है',
        body: (n) => `ऑर्डर ${n} कन्फ़र्म हो गया है। हम इसे तैयार कर रहे हैं और भेजते ही आपको सूचित करेंगे।`,
      },
      in_production: {
        title: 'आपका ऑर्डर प्रोडक्शन में है',
        body: (n) =>
          `ऑर्डर ${n} अब हमारी फ़ैक्टरी में बन रहा है। क्वालिटी चेक और पैकिंग के हर चरण पर हम आपको जानकारी देंगे।`,
      },
      packed: {
        title: 'आपका ऑर्डर पैक हो गया है',
        body: (n) => `ऑर्डर ${n} क्वालिटी चेक के बाद पैक हो गया है। यह जल्द ही कूरियर / ट्रांसपोर्टर को सौंप दिया जाएगा।`,
      },
      out_for_delivery: {
        title: 'आज डिलीवरी के लिए निकला है',
        body: (n) =>
          `ऑर्डर ${n} डिलीवरी के लिए निकल चुका है। कृपया अपना फ़ोन चालू रखें ताकि डिलीवरी पार्टनर आपसे संपर्क कर सके।`,
      },
      cancelled: {
        title: 'आपका ऑर्डर रद्द कर दिया गया है',
        body: (n) =>
          `ऑर्डर ${n} रद्द कर दिया गया है। अगर आपने भुगतान कर दिया था, तो रिफ़ंड उसी भुगतान माध्यम में किया जाएगा और हम ई-मेल से इसकी पुष्टि करेंगे।`,
      },
      returned: {
        title: 'आपका ऑर्डर हमारे पास वापस आ गया है',
        body: (n) => `ऑर्डर ${n} हमारे वेयरहाउस में वापस आ गया है। अगले कदम के लिए हमारी टीम आपसे संपर्क करेगी।`,
      },
      on_hold: {
        title: 'आपका ऑर्डर होल्ड पर है',
        body: (n) =>
          `ऑर्डर ${n} को होल्ड पर रखा गया है। हमारी टीम आपसे संपर्क करेगी; आप इस ई-मेल का जवाब भी दे सकते हैं।`,
      },
    },
  },
};

export const StatusUpdate = defineEmail<StatusUpdateProps>(
  (p) => copy[p.ctx.locale].subject(p.orderNumber, p.statusLabel),
  function StatusUpdate(p) {
    const t = copy[p.ctx.locale];
    const wording = t.wording[p.status];
    return (
      <Layout ctx={p.ctx} title={wording.title} preview={wording.body(p.orderNumber)}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{wording.body(p.orderNumber)}</P>
        <Facts
          rows={[
            [t.order, p.orderNumber],
            [t.status, p.statusLabel],
          ]}
        />
        {p.note ? (
          <>
            <P muted>{t.note}</P>
            <Quote>{p.note}</Quote>
          </>
        ) : null}
        <Cta ctx={p.ctx} href={p.orderUrl}>
          {t.cta}
        </Cta>
      </Layout>
    );
  },
);

export default StatusUpdate;
