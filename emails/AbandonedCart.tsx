import {
  Cta,
  ItemsTable,
  Layout,
  P,
  SectionTitle,
  defineEmail,
  greeting,
  type EmailContext,
  type EmailItem,
} from './components';

/** MARKETING mail: sent only with reminder consent, carries the one-click unsubscribe link. */
export type AbandonedCartProps = {
  ctx: EmailContext;
  name: string | null;
  kind: 'retail' | 'bulk';
  items: EmailItem[];
  cartUrl: string;
};

const copy = {
  en: {
    subject: (brand: string) => `You left something in your cart – ${brand}`,
    title: 'Your cart is waiting',
    retail:
      'You added these items to your cart but did not finish checking out. They are still saved for you.',
    bulk: 'You started a bulk order but did not finish it. Your size and quantity selection is still saved.',
    items: 'In your cart',
    note: 'Prices and stock are confirmed at checkout. If you need help choosing sizes or quantities, just reply to this e-mail.',
    cta: 'Return to your cart',
  },
  hi: {
    subject: (brand: string) => `आपकी कार्ट में कुछ सामान रह गया है – ${brand}`,
    title: 'आपकी कार्ट आपका इंतज़ार कर रही है',
    retail: 'आपने ये आइटम कार्ट में जोड़े थे लेकिन ऑर्डर पूरा नहीं किया। ये अब भी आपके लिए सेव हैं।',
    bulk: 'आपने बल्क ऑर्डर शुरू किया था लेकिन पूरा नहीं किया। आपके चुने हुए साइज़ और मात्रा अब भी सेव हैं।',
    items: 'आपकी कार्ट में',
    note: 'क़ीमत और स्टॉक की पुष्टि चेकआउट पर होती है। साइज़ या मात्रा चुनने में मदद चाहिए तो इस ई-मेल का जवाब दें।',
    cta: 'कार्ट पर वापस जाएँ',
  },
} as const;

export const AbandonedCart = defineEmail<AbandonedCartProps>(
  (p) => copy[p.ctx.locale].subject(p.ctx.brand.name),
  function AbandonedCart(p) {
    const t = copy[p.ctx.locale];
    return (
      <Layout ctx={p.ctx} title={t.title} preview={t[p.kind]}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{t[p.kind]}</P>
        <SectionTitle>{t.items}</SectionTitle>
        <ItemsTable ctx={p.ctx} items={p.items} />
        <Cta ctx={p.ctx} href={p.cartUrl}>
          {t.cta}
        </Cta>
        <P muted>{t.note}</P>
      </Layout>
    );
  },
);

export default AbandonedCart;
