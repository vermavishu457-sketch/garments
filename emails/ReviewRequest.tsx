import { Link } from '@react-email/components';
import { Cta, Layout, P, SectionTitle, color, defineEmail, greeting, type EmailContext } from './components';

/** MARKETING mail: sent only to customers who opted in; carries the one-click unsubscribe link. */
export type ReviewRequestProps = {
  ctx: EmailContext;
  name: string | null;
  orderNumber: string;
  /** purchased products with absolute links to their pages (the review form lives there) */
  products: Array<{ name: string; url: string }>;
  orderUrl: string;
};

const copy = {
  en: {
    subject: (n: string) => `How was your order ${n}?`,
    title: 'How did we do?',
    intro: (n: string) =>
      `You have had your order ${n} for a few days now. Would you take a minute to review what you bought? Honest reviews — good or bad — help other buyers and our factory team.`,
    products: 'Review a product',
    write: 'Write a review',
    note: 'Only verified buyers can review. Reviews appear on the site after a quick moderation check.',
    cta: 'Rate your order',
  },
  hi: {
    subject: (n: string) => `आपका ऑर्डर ${n} कैसा रहा?`,
    title: 'हमारा काम कैसा रहा?',
    intro: (n: string) =>
      `आपका ऑर्डर ${n} आपको मिले कुछ दिन हो गए हैं। क्या आप एक मिनट निकालकर ख़रीदे हुए प्रोडक्ट का रिव्यू देंगे? सच्चे रिव्यू — अच्छे हों या बुरे — दूसरे ख़रीदारों और हमारी फ़ैक्टरी टीम की मदद करते हैं।`,
    products: 'प्रोडक्ट का रिव्यू दें',
    write: 'रिव्यू लिखें',
    note: 'केवल वेरिफ़ाइड ख़रीदार ही रिव्यू दे सकते हैं। रिव्यू एक छोटी जाँच के बाद साइट पर दिखते हैं।',
    cta: 'अपने ऑर्डर को रेट करें',
  },
} as const;

export const ReviewRequest = defineEmail<ReviewRequestProps>(
  (p) => copy[p.ctx.locale].subject(p.orderNumber),
  function ReviewRequest(p) {
    const t = copy[p.ctx.locale];
    return (
      <Layout ctx={p.ctx} title={t.title} preview={t.intro(p.orderNumber)}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{t.intro(p.orderNumber)}</P>
        {p.products.length > 0 ? <SectionTitle>{t.products}</SectionTitle> : null}
        {p.products.map((product) => (
          <P key={product.url}>
            <span style={{ fontWeight: 600 }}>{product.name}</span>
            {' — '}
            <Link href={product.url} style={{ color: color.brandStrong, fontWeight: 600 }}>
              {t.write}
            </Link>
          </P>
        ))}
        <Cta ctx={p.ctx} href={p.products[0]?.url ?? p.orderUrl}>
          {p.products.length > 0 ? t.write : t.cta}
        </Cta>
        <P muted>{t.note}</P>
      </Layout>
    );
  },
);

export default ReviewRequest;
