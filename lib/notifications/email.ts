import 'server-only';

import { render } from '@react-email/components';
import type { ReactElement } from 'react';
import { Resend } from 'resend';
import { serverEnv } from '@/lib/env';
import type { SendResult } from './log';

export type EmailAttachment = { filename: string; content: Uint8Array };

export type EmailMessage = {
  to: string | string[];
  subject: string;
  react: ReactElement;
  /** shown as the sender name when EMAIL_FROM is not set */
  brandName: string;
  /** used when EMAIL_REPLY_TO is not set (the public support address) */
  fallbackReplyTo?: string | null;
  headers?: Record<string, string>;
  attachments?: EmailAttachment[];
};

let client: Resend | null = null;

export function isEmailConfigured(): boolean {
  return Boolean(serverEnv().RESEND_API_KEY);
}

/**
 * Sender address. Production must set EMAIL_FROM to an address on a domain verified in Resend
 * (SPF + DKIM). The `onboarding@resend.dev` fallback only delivers to the Resend account owner,
 * which is enough to test templates before the domain is verified.
 */
export function fromAddress(brandName: string): string {
  const configured = serverEnv().EMAIL_FROM;
  if (configured) return configured;
  const name = brandName.replace(/["<>\r\n]/g, '').trim() || 'Store';
  return `${name} <onboarding@resend.dev>`;
}

/**
 * Render a React Email template to HTML + a plain-text alternative and send it with Resend.
 * Never throws: the result says sent / failed / skipped and the caller logs it.
 */
export async function sendEmail(message: EmailMessage): Promise<SendResult> {
  const env = serverEnv();
  if (!env.RESEND_API_KEY) return { status: 'skipped', error: 'RESEND_API_KEY is not set' };
  try {
    const [html, text] = await Promise.all([
      render(message.react),
      render(message.react, { plainText: true }),
    ]);
    client ??= new Resend(env.RESEND_API_KEY);
    const replyTo = env.EMAIL_REPLY_TO ?? message.fallbackReplyTo ?? undefined;
    const { data, error } = await client.emails.send({
      from: fromAddress(message.brandName),
      to: message.to,
      subject: message.subject,
      html,
      text,
      replyTo,
      headers: message.headers,
      attachments: message.attachments?.map((file) => ({
        filename: file.filename,
        content: Buffer.from(file.content),
        contentType: 'application/pdf',
      })),
    });
    if (error) return { status: 'failed', error: `${error.name}: ${error.message}` };
    return { status: 'sent', providerId: data?.id ?? null };
  } catch (error) {
    return { status: 'failed', error: error instanceof Error ? error.message : 'Unknown e-mail error' };
  }
}
