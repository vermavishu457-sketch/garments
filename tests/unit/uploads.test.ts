import { describe, expect, it } from 'vitest';
import { sniffKind, UPLOAD_RULES, validateUpload, type Bucket } from '@/lib/storage/uploads';

const MB = 1024 * 1024;
const text = (value: string) => new TextEncoder().encode(value);
const bytes = (...parts: Array<number[] | string | Uint8Array>) => {
  const chunks = parts.map((p) => (typeof p === 'string' ? text(p) : Uint8Array.from(p)));
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
};
const pad = (head: Uint8Array, length = 64) =>
  bytes(head, new Array<number>(Math.max(0, length - head.length)).fill(0));

/** Real file signatures (first bytes), padded like the start of an actual file. */
const SAMPLES = {
  jpeg: pad(bytes([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], 'JFIF', [0x00, 0x01])),
  jpegExif: pad(bytes([0xff, 0xd8, 0xff, 0xe1, 0x12, 0x34], 'Exif', [0x00, 0x00])),
  png: pad(bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d], 'IHDR')),
  webp: pad(bytes('RIFF', [0x24, 0x00, 0x00, 0x00], 'WEBP', 'VP8 ')),
  avif: pad(bytes([0x00, 0x00, 0x00, 0x20], 'ftyp', 'avif', [0, 0, 0, 0], 'avifmif1')),
  mp4: pad(bytes([0x00, 0x00, 0x00, 0x18], 'ftyp', 'isom', [0, 0, 2, 0], 'isomiso2')),
  webm: pad(bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81])),
  pdf: pad(bytes('%PDF-1.7\n%', [0xe2, 0xe3, 0xcf, 0xd3], '\n')),
  ai: pad(bytes('%!PS-Adobe-3.0 EPSF-3.0\n')),
  zip: pad(bytes('PK', [0x03, 0x04, 0x14, 0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00])),
  svg: text(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
  ),
  svgXml: text(
    '<?xml version="1.0" encoding="UTF-8"?>\n<!-- logo -->\n<svg xmlns="http://www.w3.org/2000/svg"></svg>',
  ),
  svgIndented: text('\n\n   <SVG xmlns="http://www.w3.org/2000/svg"></SVG>      '),
};

describe('sniffKind – magic bytes', () => {
  it.each([
    ['jpeg', SAMPLES.jpeg],
    ['jpeg', SAMPLES.jpegExif],
    ['png', SAMPLES.png],
    ['webp', SAMPLES.webp],
    ['avif', SAMPLES.avif],
    ['mp4', SAMPLES.mp4],
    ['webm', SAMPLES.webm],
    ['pdf', SAMPLES.pdf],
    ['ai', SAMPLES.ai],
    ['zip', SAMPLES.zip],
    ['svg', SAMPLES.svg],
    ['svg', SAMPLES.svgXml],
    ['svg', SAMPLES.svgIndented],
  ] as const)('recognises %s', (kind, sample) => {
    expect(sniffKind(sample)).toBe(kind);
  });

  it.each([
    ['empty file', new Uint8Array(0)],
    ['too short to identify', bytes([0xff, 0xd8, 0xff])],
    ['zero bytes', new Uint8Array(64)],
    ['plain text', pad(text('just some notes about the order'))],
    ['HTML page', pad(text('<!doctype html><html><body><script>alert(1)</script></body></html>'))],
    [
      'HTML that mentions svg later',
      pad(text('<html><body><svg onload="alert(1)"></svg></body></html>'), 128),
    ],
    ['XML that is not SVG', pad(text('<?xml version="1.0"?><note><to>x</to></note>'))],
    ['Windows executable', pad(bytes('MZ', [0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00]))],
    ['ELF binary', pad(bytes([0x7f], 'ELF', [0x02, 0x01, 0x01, 0x00]))],
    ['shell script', pad(text('#!/bin/sh\nrm -rf /\n'))],
    ['GIF (not an accepted format)', pad(text('GIF89a'))],
    ['BMP', pad(bytes('BM', [0x36, 0x00, 0x0c, 0x00]))],
    ['RIFF that is not WebP (WAV)', pad(bytes('RIFF', [0x24, 0x00, 0x00, 0x00], 'WAVE', 'fmt '))],
    ['PNG magic in the wrong place', pad(bytes([0x00, 0x89], 'PNG'))],
    ['almost a PDF', pad(text('%PDX-1.7 not really'))],
    ['JSON', pad(text('{"type":"image/png"}'))],
  ] as Array<[string, Uint8Array]>)('unknown → null: %s', (_label, sample) => {
    expect(sniffKind(sample)).toBeNull();
  });

  it('looks at the content, not at what the file claims to be', () => {
    // An executable renamed to .jpg with an image MIME type is still not a JPEG.
    const exe = pad(bytes('MZ', [0x90, 0x00, 0x03, 0x00]));
    expect(sniffKind(exe)).toBeNull();
    // …and a real PDF is a PDF whatever the extension says.
    expect(sniffKind(SAMPLES.pdf)).toBe('pdf');
  });
});

describe('UPLOAD_RULES', () => {
  it('match the bucket limits created in the storage migration', () => {
    expect(UPLOAD_RULES['payment-proofs']).toEqual({
      maxBytes: 5 * MB,
      kinds: ['jpeg', 'png', 'webp', 'pdf'],
    });
    expect(UPLOAD_RULES.returns).toEqual({ maxBytes: 10 * MB, kinds: ['jpeg', 'png', 'webp'] });
    expect(UPLOAD_RULES['quote-files'].maxBytes).toBe(20 * MB);
    expect(UPLOAD_RULES.documents.maxBytes).toBe(20 * MB);
    expect(UPLOAD_RULES.media.maxBytes).toBe(50 * MB);
  });

  it('customer-facing private buckets never accept SVG, video or archives as payment proof / return photo', () => {
    for (const bucket of ['payment-proofs', 'returns', 'documents'] as Bucket[]) {
      for (const risky of ['svg', 'zip', 'ai', 'mp4', 'webm'] as const) {
        expect(UPLOAD_RULES[bucket].kinds, `${bucket} / ${risky}`).not.toContain(risky);
      }
    }
  });
});

describe('validateUpload', () => {
  // (the cast only bridges TS 5.9's Uint8Array<ArrayBufferLike> vs BlobPart typing)
  const file = (content: Uint8Array, name: string, type: string) =>
    new File([content as BlobPart], name, { type });

  it('accepts a real PNG and reports the sniffed type, not the claimed one', async () => {
    const result = await validateUpload(file(SAMPLES.png, 'proof.jpg', 'image/jpeg'), 'payment-proofs');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.file).toMatchObject({
        kind: 'png',
        mime: 'image/png',
        ext: 'png',
        size: SAMPLES.png.length,
      });
    }
  });

  it('rejects an empty file', async () => {
    expect(await validateUpload(file(new Uint8Array(0), 'a.png', 'image/png'), 'media')).toEqual({
      ok: false,
      error: 'No file was uploaded.',
    });
  });

  it('rejects a disguised executable', async () => {
    const exe = pad(bytes('MZ', [0x90, 0x00, 0x03, 0x00]));
    expect(await validateUpload(file(exe, 'payment.png', 'image/png'), 'payment-proofs')).toEqual({
      ok: false,
      error: 'This file type is not allowed.',
    });
  });

  it('rejects a valid type the bucket does not accept', async () => {
    expect((await validateUpload(file(SAMPLES.pdf, 'photo.pdf', 'application/pdf'), 'returns')).ok).toBe(
      false,
    );
    expect((await validateUpload(file(SAMPLES.zip, 'a.zip', 'application/zip'), 'payment-proofs')).ok).toBe(
      false,
    );
    expect((await validateUpload(file(SAMPLES.zip, 'art.zip', 'application/zip'), 'quote-files')).ok).toBe(
      true,
    );
  });

  it('enforces the size limit before reading the file', async () => {
    const big = pad(SAMPLES.png, 5 * MB + 1);
    expect(await validateUpload(file(big, 'big.png', 'image/png'), 'payment-proofs')).toEqual({
      ok: false,
      error: 'File is too large (max 5 MB).',
    });
    const justRight = pad(SAMPLES.png, 5 * MB);
    expect((await validateUpload(file(justRight, 'ok.png', 'image/png'), 'payment-proofs')).ok).toBe(true);
  });

  it.each([
    ['inline script', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
    ['event handler', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'],
    [
      'javascript: link',
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><text>x</text></a></svg>',
    ],
    ['foreignObject', '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><body/></foreignObject></svg>'],
    [
      'script hidden past the first 512 bytes',
      `<svg xmlns="http://www.w3.org/2000/svg">${' '.repeat(2000)}<script>1</script></svg>`,
    ],
  ])('rejects an SVG with %s', async (_label, svg) => {
    expect(await validateUpload(file(text(svg), 'logo.svg', 'image/svg+xml'), 'quote-files')).toEqual({
      ok: false,
      error: 'This SVG contains scripts and cannot be uploaded.',
    });
  });

  it('accepts a clean SVG logo for a quote', async () => {
    const result = await validateUpload(file(SAMPLES.svg, 'logo.svg', 'image/svg+xml'), 'quote-files');
    expect(result.ok).toBe(true);
  });

  it('cleans the original file name (kept only as a label; storage uses a random name)', async () => {
    const result = await validateUpload(
      file(SAMPLES.jpeg, '../../<img src=x>/दस्तावेज़ "final".jpg', 'image/jpeg'),
      'media',
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.file.originalName).not.toMatch(/[<>"/\\]/);
      expect(result.file.originalName.length).toBeLessThanOrEqual(120);
      expect(result.file.ext).toBe('jpg');
    }
  });
});
