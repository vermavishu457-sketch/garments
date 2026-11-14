import { ImageResponse } from 'next/og';
import { z } from 'zod';
import { getSiteSettings } from '@/lib/data/settings';
import { SITE_URL } from '@/lib/env';
import { configuredLocation } from '@/lib/seo/catalog-facts';

/**
 * Dynamic Open Graph image (1200×630): /api/og?title=…&subtitle=…&kind=product|category|page
 * The metadata builder points here whenever a page has no image of its own.
 *
 * The bundled font is Latin only, so a Hindi title falls back to the English
 * brand line instead of rendering empty boxes.
 */
const INK = '#14161a';
const PAPER = '#f6f2ea';
const MUTED = '#b5b9c0';
const BRAND = '#e8522a';

const kindSchema = z.enum(['product', 'category', 'page']).catch('page');
const KIND_LABEL: Record<z.infer<typeof kindSchema>, string> = {
  product: 'Product',
  category: 'Category',
  page: '',
};

/** Characters the bundled font can draw: Latin, Latin Extended and common punctuation. */
function isLatin(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x024f || (code >= 0x2010 && code <= 0x2027)) continue;
    return false;
  }
  return true;
}

/** Query input is untrusted: collapse whitespace, drop control characters, hard length limit. */
function clean(raw: string | null, max: number): string {
  let out = '';
  for (const char of (raw ?? '').normalize('NFKC').replace(/\s+/g, ' ')) {
    if ((char.codePointAt(0) ?? 0) >= 32) out += char;
  }
  out = out.trim();
  if (!isLatin(out)) return '';
  return out.length > max ? `${out.slice(0, max - 1).trimEnd()}…` : out;
}

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const settings = await getSiteSettings();
  const brand = clean(settings.brand.name, 60) || 'Garment Manufacturer';
  const location = configuredLocation(settings);
  const fallbackTitle = clean(settings.brand.tagline_en, 110) || 'Garment manufacturer';

  const title = clean(params.get('title'), 110) || fallbackTitle;
  const subtitle =
    clean(params.get('subtitle'), 140) ||
    (location && isLatin(location)
      ? `Garment manufacturer in ${location}`
      : 'Factory-direct garment manufacturer');
  const kind = KIND_LABEL[kindSchema.parse(params.get('kind') ?? 'page')];
  const host = SITE_URL.replace(/^https?:\/\//, '');
  const titleSize = title.length <= 28 ? 92 : title.length <= 56 ? 72 : 56;

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        backgroundColor: INK,
        color: PAPER,
        padding: '64px 72px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <div style={{ display: 'flex', width: 18, height: 18, backgroundColor: BRAND, marginRight: 18 }} />
          <div style={{ display: 'flex', fontSize: 30, fontWeight: 700, letterSpacing: 1 }}>{brand}</div>
        </div>
        {kind ? (
          <div
            style={{
              display: 'flex',
              fontSize: 20,
              letterSpacing: 5,
              textTransform: 'uppercase',
              color: BRAND,
              border: `2px solid ${BRAND}`,
              borderRadius: 999,
              padding: '8px 22px',
            }}
          >
            {kind}
          </div>
        ) : null}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <div
          style={{
            display: 'flex',
            fontSize: titleSize,
            fontWeight: 700,
            lineHeight: 1.05,
            letterSpacing: -2,
            maxWidth: 1020,
          }}
        >
          {title}
        </div>
        <div
          style={{
            display: 'flex',
            marginTop: 26,
            fontSize: 30,
            lineHeight: 1.3,
            color: MUTED,
            maxWidth: 940,
          }}
        >
          {subtitle}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {/* stitch line: the site's signature divider */}
        <div style={{ display: 'flex', width: '100%', borderTop: `3px dashed ${BRAND}`, opacity: 0.9 }} />
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            marginTop: 22,
            fontSize: 24,
            color: MUTED,
          }}
        >
          <div style={{ display: 'flex' }}>{host}</div>
          <div style={{ display: 'flex' }}>Bulk orders · Private label · All-India delivery</div>
        </div>
      </div>
    </div>,
    {
      width: 1200,
      height: 630,
      headers: {
        'Cache-Control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800',
      },
    },
  );
}
