import 'server-only';

import { can, type Permission } from '@/lib/auth/permissions';
import { getSessionUser } from '@/lib/auth/session';
import { signToken, verifyToken } from '@/lib/security/tokens';

/**
 * Who may download a generated document (app/api/documents/*):
 *   · staff with one of the permissions for that document
 *   · the customer who owns the order / quote
 *   · anyone holding a signed, expiring token `?t=` (links in e-mails to guests)
 */
export type DocumentKind = 'invoice' | 'quote' | 'packing-slip' | 'credit-note';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: string): boolean => UUID.test(value);

/** Signed token for a document link, e.g. `invoiceUrl(orderId, 'proforma', documentToken('invoice', orderId))`. */
export function documentToken(kind: DocumentKind, id: string, ttlSeconds = 60 * 60 * 24 * 30): string {
  return signToken({ kind, id }, ttlSeconds);
}

export type DocumentViewer = { staff: boolean; userId: string | null; viaToken: boolean };

export async function authorizeDocument(
  request: Request,
  kind: DocumentKind,
  id: string,
  options: { ownerId: string | null; staffPermissions: Permission[]; staffOnly?: boolean },
): Promise<DocumentViewer | null> {
  const user = await getSessionUser().catch(() => null);
  if (user && options.staffPermissions.some((permission) => can(user.profile, permission))) {
    return { staff: true, userId: user.id, viaToken: false };
  }
  if (options.staffOnly) return null;
  if (user && options.ownerId && user.id === options.ownerId) {
    return { staff: false, userId: user.id, viaToken: false };
  }
  const token = verifyToken<{ kind?: string; id?: string; order?: string }>(
    new URL(request.url).searchParams.get('t'),
  );
  if (token && token.kind === kind && token.id === id) {
    return { staff: false, userId: user?.id ?? null, viaToken: true };
  }
  // Guest order links (confirmation / pay pages, see lib/checkout/access.ts) carry an
  // order-access token `{ order: <id> }`; it also unlocks that order's invoices.
  if (token && kind === 'invoice' && token.order === id) {
    return { staff: false, userId: user?.id ?? null, viaToken: true };
  }
  return null;
}

/** Inline PDF response. Documents are personal → never cached by browsers or CDNs. */
export function pdfResponse(bytes: Uint8Array, filename: string): Response {
  const safeName = filename.replace(/[^\w.-]+/g, '_');
  const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${safeName}"`,
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}

export function documentError(status: 400 | 403 | 404 | 409 | 503, message: string): Response {
  return new Response(message, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' },
  });
}
