import 'server-only';

import { randomUUID } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * Validated uploads. Never trust the browser's file name or MIME type: we check
 * size, extension AND the file's magic bytes, then store under a random name.
 *
 *   media (public)                         → product / page images, videos
 *   quote-files, payment-proofs,
 *   documents, returns (private)           → served only through short-lived signed URLs
 */
export type Bucket = 'media' | 'quote-files' | 'payment-proofs' | 'documents' | 'returns';

type Kind = 'jpeg' | 'png' | 'webp' | 'avif' | 'pdf' | 'svg' | 'mp4' | 'webm' | 'zip' | 'ai';

const KIND_MIME: Record<Kind, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  pdf: 'application/pdf',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  webm: 'video/webm',
  zip: 'application/zip',
  ai: 'application/postscript',
};

const KIND_EXT: Record<Kind, string> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  avif: 'avif',
  pdf: 'pdf',
  svg: 'svg',
  mp4: 'mp4',
  webm: 'webm',
  zip: 'zip',
  ai: 'ai',
};

export const UPLOAD_RULES: Record<Bucket, { maxBytes: number; kinds: Kind[] }> = {
  media: { maxBytes: 50 * 1024 * 1024, kinds: ['jpeg', 'png', 'webp', 'avif', 'svg', 'mp4', 'webm', 'pdf'] },
  'quote-files': { maxBytes: 20 * 1024 * 1024, kinds: ['jpeg', 'png', 'webp', 'pdf', 'svg', 'ai', 'zip'] },
  'payment-proofs': { maxBytes: 5 * 1024 * 1024, kinds: ['jpeg', 'png', 'webp', 'pdf'] },
  documents: { maxBytes: 20 * 1024 * 1024, kinds: ['pdf', 'jpeg', 'png', 'webp'] },
  returns: { maxBytes: 10 * 1024 * 1024, kinds: ['jpeg', 'png', 'webp'] },
};

/** Identify a file from its first bytes (magic numbers). Returns null for anything unknown. */
export function sniffKind(bytes: Uint8Array): Kind | null {
  const b = bytes;
  const ascii = (start: number, end: number) => String.fromCharCode(...b.slice(start, end));
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b[0] === 0x89 && ascii(1, 4) === 'PNG') return 'png';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12);
    if (brand === 'avif' || brand === 'avis') return 'avif';
    return 'mp4';
  }
  if (ascii(0, 5) === '%PDF-') return 'pdf';
  if (ascii(0, 4) === '%!PS') return 'ai';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  if (b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05)) return 'zip';
  const head = new TextDecoder().decode(b.slice(0, 512)).trimStart().toLowerCase();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'svg';
  return null;
}

/** SVGs can carry scripts. Only allow them when they contain nothing executable. */
function isSafeSvg(bytes: Uint8Array): boolean {
  const text = new TextDecoder().decode(bytes).toLowerCase();
  return !/<script|on[a-z]+\s*=|javascript:|<foreignobject|<iframe|<embed|<object/.test(text);
}

export type ValidatedFile = {
  bytes: Uint8Array;
  kind: Kind;
  mime: string;
  ext: string;
  size: number;
  originalName: string;
};

export async function validateUpload(
  file: File,
  bucket: Bucket,
): Promise<{ ok: true; file: ValidatedFile } | { ok: false; error: string }> {
  const rules = UPLOAD_RULES[bucket];
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: 'No file was uploaded.' };
  if (file.size > rules.maxBytes) {
    return { ok: false, error: `File is too large (max ${Math.round(rules.maxBytes / (1024 * 1024))} MB).` };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffKind(bytes);
  if (!kind || !rules.kinds.includes(kind)) {
    return { ok: false, error: 'This file type is not allowed.' };
  }
  if (kind === 'svg' && !isSafeSvg(bytes))
    return { ok: false, error: 'This SVG contains scripts and cannot be uploaded.' };
  return {
    ok: true,
    file: {
      bytes,
      kind,
      mime: KIND_MIME[kind],
      ext: KIND_EXT[kind],
      size: file.size,
      originalName: file.name.replace(/[^\w.\- ]+/g, '_').slice(0, 120),
    },
  };
}

/** Store a validated file. `folder` should start with the owner (user id / quote id) for traceability. */
export async function storeFile(
  bucket: Bucket,
  folder: string,
  file: ValidatedFile,
): Promise<{ path: string }> {
  const cleanFolder = folder.replace(/[^a-zA-Z0-9/_-]+/g, '').replace(/^\/+|\/+$/g, '');
  const path = `${cleanFolder}/${randomUUID()}.${file.ext}`;
  const { error } = await createAdminClient()
    .storage.from(bucket)
    .upload(path, file.bytes, {
      contentType: file.mime,
      upsert: false,
      cacheControl: bucket === 'media' ? '31536000' : '0',
    });
  if (error) throw new Error(`Upload failed: ${error.message}`);
  return { path };
}

export function publicUrl(path: string): string {
  return createAdminClient().storage.from('media').getPublicUrl(path).data.publicUrl;
}

/** Short-lived link to a private file. Authorise the viewer BEFORE calling this. */
export async function signedUrl(
  bucket: Exclude<Bucket, 'media'>,
  path: string,
  expiresInSeconds = 300,
): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .storage.from(bucket)
    .createSignedUrl(path, expiresInSeconds);
  if (error) return null;
  return data.signedUrl;
}

export async function storeBytes(
  bucket: Bucket,
  path: string,
  bytes: Uint8Array,
  contentType: string,
  options: { upsert?: boolean } = {},
): Promise<{ path: string }> {
  const { error } = await createAdminClient()
    .storage.from(bucket)
    .upload(path, bytes, {
      contentType,
      upsert: options.upsert ?? true,
    });
  if (error) throw new Error(`Upload failed: ${error.message}`);
  return { path };
}
