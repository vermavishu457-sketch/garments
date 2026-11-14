/**
 * WhatsApp Business (Cloud API) message templates — the single place that names them.
 *
 * ⚠️  Business-initiated WhatsApp messages may ONLY use templates that were created and APPROVED in
 * WhatsApp Manager (Meta Business Suite → WhatsApp Manager → Message templates). Create every
 * template below with EXACTLY the same name, in BOTH languages (English `en` and Hindi `hi`), with
 * the body variables in the order listed in `params` ({{1}}, {{2}}, …). Until that is done — and the
 * API is switched on in Admin → Settings → Notifications — every WhatsApp send is logged as "skipped"
 * and customers still get e-mail plus the click-to-chat links (./whatsapp-links.ts).
 *
 * Category "Utility" for the five update templates; `otp_code` is an "Authentication" template
 * (copy-code button) and stays disabled until you create it.
 *
 * Suggested bodies (edit the wording in WhatsApp Manager, keep the variable order):
 *
 *  order_update      en: "Hi {{1}}, an update on your order {{2}}: {{3}}. Track it here: {{4}}"
 *                    hi: "नमस्ते {{1}}, आपके ऑर्डर {{2}} की जानकारी: {{3}}। यहाँ ट्रैक करें: {{4}}"
 *  payment_update    en: "Hi {{1}}, payment update for order {{2}}: {{3}} – {{4}}. Details: {{5}}"
 *                    hi: "नमस्ते {{1}}, ऑर्डर {{2}} का भुगतान: {{3}} – {{4}}। विवरण: {{5}}"
 *  dispatch_update   en: "Hi {{1}}, your order {{2}} has been dispatched via {{3}}. Tracking / LR no.: {{4}}. Track: {{5}}"
 *                    hi: "नमस्ते {{1}}, आपका ऑर्डर {{2}} {{3}} से भेज दिया गया है। ट्रैकिंग / LR नंबर: {{4}}। ट्रैक करें: {{5}}"
 *  quote_update      en: "Hi {{1}}, an update on your quote request {{2}}: {{3}}. View it here: {{4}}"
 *                    hi: "नमस्ते {{1}}, आपके कोटेशन {{2}} की जानकारी: {{3}}। यहाँ देखें: {{4}}"
 *  account_update    en: "Hi {{1}}, an update on your business account: {{2}}. Open your account: {{3}}"
 *                    hi: "नमस्ते {{1}}, आपके बिज़नेस अकाउंट की जानकारी: {{2}}। अकाउंट खोलें: {{3}}"
 *  otp_code          (Authentication template) "{{1}} is your verification code."
 */
import type { Lang } from './routing';
import { toWhatsAppNumber } from './routing';

type TemplateDefinition = {
  /** template name in WhatsApp Manager */
  name: string;
  /** body variables, in order */
  params: readonly string[];
  kind: 'utility' | 'authentication';
  /** flip to true only after the template is approved in WhatsApp Manager */
  enabled: boolean;
};

export const WHATSAPP_TEMPLATES = {
  order_update: {
    name: 'order_update',
    params: ['customer_name', 'order_number', 'status_text', 'link'],
    kind: 'utility',
    enabled: true,
  },
  payment_update: {
    name: 'payment_update',
    params: ['customer_name', 'order_number', 'amount', 'status_text', 'link'],
    kind: 'utility',
    enabled: true,
  },
  dispatch_update: {
    name: 'dispatch_update',
    params: ['customer_name', 'order_number', 'carrier', 'tracking_number', 'tracking_link'],
    kind: 'utility',
    enabled: true,
  },
  quote_update: {
    name: 'quote_update',
    params: ['customer_name', 'quote_number', 'status_text', 'link'],
    kind: 'utility',
    enabled: true,
  },
  account_update: {
    name: 'account_update',
    params: ['customer_name', 'status_text', 'link'],
    kind: 'utility',
    enabled: true,
  },
  otp_code: {
    name: 'otp_code',
    params: ['code'],
    kind: 'authentication',
    enabled: false,
  },
} as const satisfies Record<string, TemplateDefinition>;

export type WhatsAppTemplateKey = keyof typeof WHATSAPP_TEMPLATES;

/** Language codes exactly as chosen when the template was created in WhatsApp Manager. */
export const WHATSAPP_LANGUAGE_CODES: Record<Lang, string> = { en: 'en', hi: 'hi' };

export function isTemplateEnabled(key: WhatsAppTemplateKey): boolean {
  return WHATSAPP_TEMPLATES[key].enabled;
}

type TextParameter = { type: 'text'; text: string };
type TemplateComponent =
  | { type: 'body'; parameters: TextParameter[] }
  | { type: 'button'; sub_type: 'url'; index: '0'; parameters: TextParameter[] };

export type WhatsAppTemplatePayload = {
  messaging_product: 'whatsapp';
  recipient_type: 'individual';
  to: string;
  type: 'template';
  template: { name: string; language: { code: string }; components: TemplateComponent[] };
};

/** Template variables may not be empty or contain new lines / tabs / runs of spaces (Cloud API error 132018). */
export function cleanTemplateParam(value: string | number | null | undefined): string {
  const text = String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
  return text === '' ? '-' : text.slice(0, 900);
}

/**
 * Build the Cloud API request body for `POST /<phone-number-id>/messages`.
 * `values` are keyed by the names in the template's `params` list so a missing or
 * misspelled variable is a compile error, not a rejected message.
 */
export function buildTemplatePayload<K extends WhatsAppTemplateKey>(
  key: K,
  to: string,
  lang: Lang,
  values: Record<(typeof WHATSAPP_TEMPLATES)[K]['params'][number], string | number | null | undefined>,
): WhatsAppTemplatePayload | null {
  const number = toWhatsAppNumber(to);
  if (!number) return null;
  const definition: TemplateDefinition = WHATSAPP_TEMPLATES[key];
  const lookup = values as Record<string, string | number | null | undefined>;
  const parameters: TextParameter[] = definition.params.map((name) => ({
    type: 'text',
    text: cleanTemplateParam(lookup[name]),
  }));
  const components: TemplateComponent[] = [{ type: 'body', parameters }];
  // Authentication templates repeat the code as the parameter of their copy-code / one-tap button.
  if (definition.kind === 'authentication' && parameters[0]) {
    components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [parameters[0]] });
  }
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: number,
    type: 'template',
    template: { name: definition.name, language: { code: WHATSAPP_LANGUAGE_CODES[lang] }, components },
  };
}
