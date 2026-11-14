import 'server-only';

import QRCode from 'qrcode';

/**
 * UPI deep link + QR for "pay to our account" (bank transfer flow).
 *   upi://pay?pa=<vpa>&pn=<payee>&am=<amount>&cu=INR&tn=<order number>
 * Scanning it in any UPI app pre-fills the payee, amount and note; the buyer then
 * submits the UTR on our site and staff verify it against the bank statement.
 */
export function upiPayLink(input: { vpa: string; payee: string; amount: number; note: string }): string {
  const params = new URLSearchParams({
    pa: input.vpa.trim(),
    pn: input.payee.trim().slice(0, 50),
    am: input.amount.toFixed(2),
    cu: 'INR',
    tn: input.note.slice(0, 50),
  });
  // UPI apps expect %20, not "+", for spaces
  return `upi://pay?${params.toString().replace(/\+/g, '%20')}`;
}

export function isValidVpa(vpa: string): boolean {
  return /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,64}$/.test(vpa.trim());
}

/** Server-rendered QR as an SVG data URL (no client JS, sharp at any size). */
export async function upiQrDataUrl(link: string): Promise<string | null> {
  try {
    const svg = await QRCode.toString(link, {
      type: 'svg',
      errorCorrectionLevel: 'M',
      margin: 1,
      color: { dark: '#14161a', light: '#ffffff' },
    });
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  } catch (error) {
    console.error('[payments] could not render the UPI QR', error);
    return null;
  }
}
