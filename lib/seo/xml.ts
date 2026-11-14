/** Minimal XML helpers for the feeds and the image sitemap. */

/** XML 1.0 only allows tab, LF, CR and code points from U+0020 (minus surrogates / FFFE / FFFF). */
function stripInvalidChars(text: string): string {
  let out = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const valid =
      code === 9 ||
      code === 10 ||
      code === 13 ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd) ||
      code >= 0x10000;
    if (valid) out += char;
  }
  return out;
}

/** Escape text for an XML node / attribute and drop characters XML 1.0 does not allow. */
export function xmlEscape(value: string | number | null | undefined): string {
  return stripInvalidChars(String(value ?? ''))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** `<name>value</name>` – or nothing when the value is empty, so feeds only carry facts we have. */
export function xmlTag(name: string, value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  return `<${name}>${xmlEscape(value)}</${name}>`;
}

export function xmlResponse(body: string, maxAgeSeconds = 3600): Response {
  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': `public, max-age=0, s-maxage=${maxAgeSeconds}, stale-while-revalidate=86400`,
    },
  });
}
