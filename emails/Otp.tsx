import { Text } from '@react-email/components';
import { Layout, P, Panel, color, defineEmail, greeting, type EmailContext } from './components';

/** One-time code (COD confirmation). The code exists only in this mail — it is never written to the message log. */
export type OtpProps = {
  ctx: EmailContext;
  name: string | null;
  code: string;
  orderNumber: string;
  minutesValid: number;
};

const copy = {
  en: {
    // The code is deliberately NOT in the subject: subjects are stored in the message log.
    subject: (n: string) => `Your verification code for order ${n}`,
    title: 'Confirm your cash-on-delivery order',
    intro: (n: string) => `Enter this code on the order page to confirm your cash-on-delivery order ${n}.`,
    valid: (minutes: number) => `The code is valid for ${minutes} minutes and can be used once.`,
    safety:
      'We will never call you to ask for this code. If you did not place this order, ignore this e-mail and the order will not be confirmed.',
  },
  hi: {
    subject: (n: string) => `ऑर्डर ${n} के लिए आपका वेरिफ़िकेशन कोड`,
    title: 'अपना कैश-ऑन-डिलीवरी ऑर्डर कन्फ़र्म करें',
    intro: (n: string) => `अपना कैश-ऑन-डिलीवरी ऑर्डर ${n} कन्फ़र्म करने के लिए यह कोड ऑर्डर पेज पर भरें।`,
    valid: (minutes: number) => `यह कोड ${minutes} मिनट तक मान्य है और केवल एक बार इस्तेमाल हो सकता है।`,
    safety:
      'हम यह कोड पूछने के लिए आपको कभी कॉल नहीं करेंगे। अगर यह ऑर्डर आपने नहीं किया है तो इस ई-मेल को अनदेखा करें — ऑर्डर कन्फ़र्म नहीं होगा।',
  },
} as const;

export const Otp = defineEmail<OtpProps>(
  (p) => copy[p.ctx.locale].subject(p.orderNumber),
  function Otp(p) {
    const t = copy[p.ctx.locale];
    return (
      // The preview line is shown in inbox lists and on lock screens: keep the code out of it.
      <Layout ctx={p.ctx} title={t.title} preview={t.intro(p.orderNumber)}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{t.intro(p.orderNumber)}</P>
        <Panel tone="accent">
          <Text
            style={{
              margin: '0 0 14px',
              fontSize: 32,
              lineHeight: '40px',
              fontWeight: 700,
              letterSpacing: '0.3em',
              fontFamily: "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace",
              color: color.ink,
            }}
          >
            {p.code}
          </Text>
        </Panel>
        <P>{t.valid(p.minutesValid)}</P>
        <P muted>{t.safety}</P>
      </Layout>
    );
  },
);

export default Otp;
