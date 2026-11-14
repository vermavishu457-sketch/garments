import { Cta, Facts, Layout, P, Quote, defineEmail, greeting, type EmailContext } from './components';

export type ReturnStatus =
  'requested' | 'approved' | 'rejected' | 'received' | 'refunded' | 'exchanged' | 'closed';
export type ReturnType = 'return' | 'exchange' | 'defect_claim';

export type ReturnUpdateProps = {
  ctx: EmailContext;
  name: string | null;
  orderNumber: string;
  type: ReturnType;
  status: ReturnStatus;
  /** staff's resolution notes (shown to the customer) */
  notes: string | null;
  orderUrl: string;
};

export const RETURN_TYPE_LABELS: Record<ReturnType, { en: string; hi: string }> = {
  return: { en: 'Return', hi: 'रिटर्न' },
  exchange: { en: 'Exchange', hi: 'एक्सचेंज' },
  defect_claim: { en: 'Defect claim', hi: 'ख़राबी की शिकायत' },
};

export const RETURN_STATUS_LABELS: Record<ReturnStatus, { en: string; hi: string }> = {
  requested: { en: 'Request received', hi: 'अनुरोध प्राप्त हुआ' },
  approved: { en: 'Approved', hi: 'स्वीकृत' },
  rejected: { en: 'Not approved', hi: 'स्वीकृत नहीं हुआ' },
  received: { en: 'Items received by us', hi: 'सामान हमें मिल गया' },
  refunded: { en: 'Refunded', hi: 'रिफ़ंड हो गया' },
  exchanged: { en: 'Exchange dispatched', hi: 'एक्सचेंज भेज दिया गया' },
  closed: { en: 'Closed', hi: 'बंद' },
};

const copy: Record<
  'en' | 'hi',
  {
    subject: (type: string, n: string, status: string) => string;
    title: (type: string) => string;
    order: string;
    request: string;
    status: string;
    notes: string;
    cta: string;
    body: Record<ReturnStatus, string>;
  }
> = {
  en: {
    subject: (type, n, status) => `${type} request for order ${n}: ${status}`,
    title: (type) => `Update on your ${type.toLowerCase()} request`,
    order: 'Order number',
    request: 'Request type',
    status: 'Status',
    notes: 'Message from our team',
    cta: 'View request',
    body: {
      requested:
        'We have received your request and our team is reviewing it. We will get back to you shortly.',
      approved:
        'Your request has been approved. Please keep the items packed with their tags; our team will share the pickup / return details.',
      rejected: 'After reviewing your request against our policy, we are unable to approve it.',
      received:
        'The items have reached us and are being inspected. We will complete the refund or exchange next.',
      refunded:
        'Your refund for this request has been initiated. You will get a separate e-mail with the refund details.',
      exchanged: 'Your replacement has been dispatched. Tracking details follow in a separate e-mail.',
      closed: 'This request has been closed. Reply to this e-mail if anything is still pending.',
    },
  },
  hi: {
    subject: (type, n, status) => `ऑर्डर ${n} का ${type} अनुरोध: ${status}`,
    title: (type) => `आपके ${type} अनुरोध की जानकारी`,
    order: 'ऑर्डर नंबर',
    request: 'अनुरोध का प्रकार',
    status: 'स्थिति',
    notes: 'हमारी टीम का संदेश',
    cta: 'अनुरोध देखें',
    body: {
      requested: 'आपका अनुरोध हमें मिल गया है और हमारी टीम इसकी जाँच कर रही है। हम जल्द ही आपको जवाब देंगे।',
      approved:
        'आपका अनुरोध स्वीकृत हो गया है। कृपया सामान टैग के साथ पैक रखें; हमारी टीम पिकअप / वापसी की जानकारी भेजेगी।',
      rejected: 'हमारी पॉलिसी के अनुसार जाँच करने के बाद हम यह अनुरोध स्वीकृत नहीं कर पा रहे हैं।',
      received: 'सामान हम तक पहुँच गया है और उसकी जाँच हो रही है। इसके बाद हम रिफ़ंड या एक्सचेंज पूरा करेंगे।',
      refunded: 'इस अनुरोध का रिफ़ंड शुरू कर दिया गया है। रिफ़ंड की जानकारी आपको अलग ई-मेल में मिलेगी।',
      exchanged: 'आपका बदला हुआ सामान भेज दिया गया है। ट्रैकिंग की जानकारी अलग ई-मेल में मिलेगी।',
      closed: 'यह अनुरोध बंद कर दिया गया है। अगर कुछ बाकी है तो इस ई-मेल का जवाब दें।',
    },
  },
};

export const ReturnUpdate = defineEmail<ReturnUpdateProps>(
  (p) =>
    copy[p.ctx.locale].subject(
      RETURN_TYPE_LABELS[p.type][p.ctx.locale],
      p.orderNumber,
      RETURN_STATUS_LABELS[p.status][p.ctx.locale],
    ),
  function ReturnUpdate(p) {
    const t = copy[p.ctx.locale];
    const type = RETURN_TYPE_LABELS[p.type][p.ctx.locale];
    return (
      <Layout ctx={p.ctx} title={t.title(type)} preview={t.body[p.status]}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{t.body[p.status]}</P>
        <Facts
          rows={[
            [t.order, p.orderNumber],
            [t.request, type],
            [t.status, RETURN_STATUS_LABELS[p.status][p.ctx.locale]],
          ]}
        />
        {p.notes ? (
          <>
            <P muted>{t.notes}</P>
            <Quote>{p.notes}</Quote>
          </>
        ) : null}
        <Cta ctx={p.ctx} href={p.orderUrl}>
          {t.cta}
        </Cta>
      </Layout>
    );
  },
);

export default ReturnUpdate;
