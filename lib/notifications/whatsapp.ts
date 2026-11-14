import 'server-only';

import { serverEnv } from '@/lib/env';
import type { SendResult } from './log';
import type { WhatsAppTemplatePayload } from './whatsapp-templates';

// Click-to-chat helpers (no API needed) are re-exported so callers have one import for WhatsApp.
export {
  customerWhatsAppLink,
  enquiryWhatsAppLink,
  orderWhatsAppLink,
  paymentWhatsAppLink,
  productWhatsAppLink,
  quoteWhatsAppLink,
} from './whatsapp-links';
export { WHATSAPP_TEMPLATES, buildTemplatePayload, type WhatsAppTemplateKey } from './whatsapp-templates';

const GRAPH_URL = 'https://graph.facebook.com/v20.0';

/** True when the Cloud API credentials exist. The admin toggle (`whatsapp_api_enabled`) is checked separately. */
export function isWhatsAppApiConfigured(): boolean {
  const env = serverEnv();
  return Boolean(env.WHATSAPP_CLOUD_API_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);
}

type GraphResponse = {
  messages?: Array<{ id?: string }>;
  error?: { message?: string; code?: number; error_data?: { details?: string } };
};

/**
 * Send an APPROVED template message through the WhatsApp Cloud API.
 * Only templates can start a conversation with a customer; free-form text is rejected by Meta
 * outside the 24-hour service window, so this module does not offer it.
 * Never throws.
 */
export async function sendWhatsAppTemplate(payload: WhatsAppTemplatePayload): Promise<SendResult> {
  const env = serverEnv();
  if (!env.WHATSAPP_CLOUD_API_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) {
    return { status: 'skipped', error: 'WhatsApp Cloud API is not configured' };
  }
  try {
    const response = await fetch(`${GRAPH_URL}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_CLOUD_API_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    });
    const body = (await response.json().catch(() => ({}))) as GraphResponse;
    if (!response.ok || body.error) {
      const detail = body.error?.error_data?.details ?? body.error?.message ?? `HTTP ${response.status}`;
      return { status: 'failed', error: `WhatsApp API: ${detail}` };
    }
    return { status: 'sent', providerId: body.messages?.[0]?.id ?? null };
  } catch (error) {
    return { status: 'failed', error: error instanceof Error ? error.message : 'Unknown WhatsApp error' };
  }
}
