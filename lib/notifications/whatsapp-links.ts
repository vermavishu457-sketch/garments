/**
 * Click-to-chat links (wa.me) with a prefilled message. Isomorphic — safe in Client Components.
 * These need no API approval: the CUSTOMER starts the conversation, so they work from day one.
 *
 *   <a href={orderWhatsAppLink(settings.contact.whatsapp, { orderNumber, locale })}>WhatsApp us</a>
 */
import { whatsappLink } from '@/lib/utils';
import type { Lang } from './routing';

type Localised = { locale?: Lang };
const say = (locale: Lang | undefined, en: string, hi: string): string => (locale === 'hi' ? hi : en);

/** "I need help with my order ORD-2026-00012" */
export function orderWhatsAppLink(
  businessNumber: string,
  { orderNumber, locale }: Localised & { orderNumber: string },
): string {
  return whatsappLink(
    businessNumber,
    say(
      locale,
      `Hi, I need help with my order ${orderNumber}.`,
      `नमस्ते, मुझे अपने ऑर्डर ${orderNumber} के बारे में मदद चाहिए।`,
    ),
  );
}

/** "I have paid for order … (UTR …)" – used next to the bank-transfer instructions. */
export function paymentWhatsAppLink(
  businessNumber: string,
  { orderNumber, utr, locale }: Localised & { orderNumber: string; utr?: string | null },
): string {
  const ref = utr ? ` (UTR ${utr})` : '';
  return whatsappLink(
    businessNumber,
    say(
      locale,
      `Hi, I have made the payment for order ${orderNumber}${ref}. Please confirm.`,
      `नमस्ते, मैंने ऑर्डर ${orderNumber} का भुगतान कर दिया है${ref}। कृपया कन्फ़र्म करें।`,
    ),
  );
}

/** "I would like to discuss my quote QT-2026-00007" */
export function quoteWhatsAppLink(
  businessNumber: string,
  { quoteNumber, locale }: Localised & { quoteNumber: string },
): string {
  return whatsappLink(
    businessNumber,
    say(
      locale,
      `Hi, I would like to discuss my quote request ${quoteNumber}.`,
      `नमस्ते, मैं अपने कोटेशन ${quoteNumber} के बारे में बात करना चाहता/चाहती हूँ।`,
    ),
  );
}

/** Product / bulk enquiry from a product page. */
export function productWhatsAppLink(
  businessNumber: string,
  {
    productName,
    url,
    quantity,
    locale,
  }: Localised & { productName: string; url?: string; quantity?: number | null },
): string {
  const qtyEn = quantity ? ` Quantity: ${quantity} pcs.` : '';
  const qtyHi = quantity ? ` मात्रा: ${quantity} पीस।` : '';
  const link = url ? `\n${url}` : '';
  return whatsappLink(
    businessNumber,
    say(
      locale,
      `Hi, I am interested in ${productName}.${qtyEn} Please share price and details.${link}`,
      `नमस्ते, मुझे ${productName} में रुचि है।${qtyHi} कृपया रेट और जानकारी भेजें।${link}`,
    ),
  );
}

/** General / bulk enquiry (header, footer, floating button). */
export function enquiryWhatsAppLink(
  businessNumber: string,
  { topic, locale }: Localised & { topic?: string } = {},
): string {
  return whatsappLink(
    businessNumber,
    topic
      ? say(locale, `Hi, I have a question about ${topic}.`, `नमस्ते, मुझे ${topic} के बारे में जानकारी चाहिए।`)
      : say(
          locale,
          'Hi, I would like to know more about bulk orders.',
          'नमस्ते, मुझे बल्क ऑर्डर के बारे में जानकारी चाहिए।',
        ),
  );
}

/** Staff → customer: open a chat with the customer's own number (admin order / quote / enquiry screens). */
export function customerWhatsAppLink(customerPhone: string, text?: string): string {
  return whatsappLink(customerPhone, text);
}
