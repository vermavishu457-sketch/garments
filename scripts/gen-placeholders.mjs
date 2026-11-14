/**
 * node scripts/gen-placeholders.mjs
 * Generates the SVG placeholder artwork in public/placeholders/.
 * Every file is visibly captioned "PLACEHOLDER" so nobody mistakes it for a real
 * factory or product photo. Replace them from Admin → Media / Products / Pages.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = join(process.cwd(), 'public', 'placeholders');
mkdirSync(OUT, { recursive: true });

const INK = '#14161a';
const INK2 = '#23272e';
const PAPER = '#f6f2ea';
const PAPER2 = '#e6dfd0';
const BRAND = '#e8522a';

const SHAPES = {
  tshirt:
    'M120 90 L160 70 Q200 104 240 70 L280 90 L332 142 L296 178 L276 160 L276 332 L124 332 L124 160 L104 178 L68 142 Z',
  hoodie:
    'M150 78 Q200 22 250 78 L292 98 L346 252 L306 268 L282 196 L282 338 L118 338 L118 196 L94 268 L54 252 L108 98 Z M158 252 L242 252 L252 304 L148 304 Z M176 84 Q200 118 224 84',
  sweat:
    'M150 76 Q200 104 250 76 L292 98 L346 252 L306 268 L282 196 L282 338 L118 338 L118 196 L94 268 L54 252 L108 98 Z',
  jacket:
    'M150 76 L200 98 L250 76 L292 98 L346 252 L306 268 L282 196 L282 338 L118 338 L118 196 L94 268 L54 252 L108 98 Z M200 98 L200 338 M150 76 L176 120 L200 98 L224 120 L250 76',
  pants: 'M128 62 L272 62 L292 344 L226 344 L200 150 L174 344 L108 344 Z M128 86 L272 86',
  shorts: 'M118 112 L282 112 L304 256 L216 256 L200 176 L184 256 L96 256 Z M118 136 L282 136',
  capri: 'M128 78 L272 78 L288 296 L224 296 L200 162 L176 296 L112 296 Z M128 102 L272 102',
  shirt:
    'M120 92 L166 70 L200 104 L234 70 L280 92 L332 144 L296 180 L276 162 L276 334 L124 334 L124 162 L104 180 L68 144 Z M200 104 L200 334 M166 70 L184 118 L200 104 L216 118 L234 70',
};

const weave = (id, stroke, opacity) => `
  <pattern id="${id}" width="8" height="8" patternUnits="userSpaceOnUse">
    <path d="M0 0H8M0 4H8" stroke="${stroke}" stroke-opacity="${opacity}" stroke-width="1"/>
    <path d="M0 0V8M4 0V8" stroke="${stroke}" stroke-opacity="${opacity}" stroke-width="1"/>
  </pattern>`;

function frame({ w, h, dark, body, label, note = 'Replace with your photo' }) {
  const bg = dark ? INK : PAPER2;
  const bg2 = dark ? INK2 : PAPER;
  const fg = dark ? PAPER : INK;
  const pad = Math.round(w * 0.035);
  const fs = Math.max(14, Math.round(w * 0.0125));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Placeholder: ${label}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${bg2}"/><stop offset="1" stop-color="${bg}"/>
    </linearGradient>${weave('w', fg, dark ? 0.05 : 0.06)}
  </defs>
  <rect width="${w}" height="${h}" fill="url(#g)"/>
  <rect width="${w}" height="${h}" fill="url(#w)"/>
  ${body}
  <g font-family="ui-monospace, Menlo, monospace" font-size="${fs}" fill="${fg}" letter-spacing="${fs * 0.12}">
    <rect x="${pad}" y="${h - pad - fs * 3.4}" width="${fs * 0.6}" height="${fs * 0.6}" fill="${BRAND}"/>
    <text x="${pad + fs * 1.2}" y="${h - pad - fs * 2.8}" fill-opacity="0.9">PLACEHOLDER · ${label.toUpperCase()}</text>
    <text x="${pad}" y="${h - pad - fs * 0.9}" fill-opacity="0.5">${note}</text>
  </g>
</svg>
`;
}

function garment(shape, { w, h, dark, tint }) {
  const size = Math.min(w, h) * 0.62;
  const x = (w - size) / 2;
  const y = (h - size) / 2 - h * 0.03;
  const fg = dark ? PAPER : INK;
  return `<g transform="translate(${x} ${y}) scale(${size / 400})">
    <path d="${SHAPES[shape]}" fill="${tint}" fill-opacity="${dark ? 0.9 : 0.92}" stroke="${fg}" stroke-opacity="0.35" stroke-width="2.5" stroke-linejoin="round" fill-rule="evenodd"/>
  </g>`;
}

/* Abstract "factory floor": receding rows of work tables under hanging lights. */
function floor({ w, h }) {
  const rows = [];
  const vanishX = w * 0.62;
  const vanishY = h * 0.34;
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const y = vanishY + h * 0.62 * t * t + h * 0.04;
    const half = w * (0.06 + 0.55 * t);
    const thickness = 6 + 46 * t * t;
    rows.push(
      `<rect x="${vanishX - half}" y="${y}" width="${half * 2}" height="${thickness}" rx="${thickness / 6}" fill="${PAPER}" fill-opacity="${0.05 + 0.1 * t}"/>`,
    );
    for (let k = -3; k <= 3; k++) {
      const mx = vanishX + (half * 2 * k) / 7.5;
      const mw = 10 + 60 * t * t;
      rows.push(
        `<rect x="${mx - mw / 2}" y="${y - mw * 0.9}" width="${mw}" height="${mw * 0.9}" rx="${mw / 8}" fill="${PAPER}" fill-opacity="${0.04 + 0.12 * t}"/>`,
      );
    }
  }
  const lights = [];
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const lx = vanishX + (i - 2.5) * w * (0.05 + 0.1 * t);
    const ly = h * (0.06 + 0.2 * (1 - t));
    lights.push(
      `<rect x="${lx - 40 - 60 * t}" y="${ly}" width="${80 + 120 * t}" height="${4 + 6 * t}" fill="${BRAND}" fill-opacity="${0.35 + 0.4 * t}"/>`,
    );
  }
  return `<g>${lights.join('')}${rows.join('')}</g>
  <rect width="${w}" height="${h}" fill="${INK}" fill-opacity="0.25"/>`;
}

function numeral(n, { w, h, dark }) {
  const fg = dark ? PAPER : INK;
  return `<text x="${w * 0.5}" y="${h * 0.6}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="${h * 0.5}" fill="${fg}" fill-opacity="0.12">${n}</text>
  <rect x="${w * 0.5 - 60}" y="${h * 0.68}" width="120" height="6" fill="${BRAND}"/>`;
}

function swatch({ w, h }, angle) {
  return `<g transform="rotate(${angle} ${w / 2} ${h / 2})">
    <defs><pattern id="tw" width="14" height="14" patternUnits="userSpaceOnUse"><path d="M0 14L14 0M-3 3L3 -3M11 17L17 11" stroke="${INK}" stroke-opacity="0.18" stroke-width="3"/></pattern></defs>
    <rect x="${-w * 0.2}" y="${-h * 0.2}" width="${w * 1.4}" height="${h * 1.4}" fill="url(#tw)"/>
  </g>`;
}

const files = {};
const wide = { w: 2400, h: 1500, dark: true };
files['factory-hero'] = frame({ ...wide, label: 'factory hero photo / video poster', body: floor(wide) });
files['factory-floor'] = frame({
  w: 1600,
  h: 2000,
  dark: true,
  label: 'factory floor photo',
  body: floor({ w: 1600, h: 2000 }),
});
files['private-label'] = frame({
  w: 1600,
  h: 2000,
  dark: false,
  label: 'labels, hang tags, packaging',
  body: garment('tshirt', { w: 1600, h: 2000, dark: false, tint: BRAND }),
});
files['og-default'] = frame({
  w: 1200,
  h: 630,
  dark: true,
  label: 'social share image',
  body: floor({ w: 1200, h: 630 }),
});

const PROCESS = [
  'fabric store',
  'pattern room',
  'cutting table',
  'stitching line',
  'quality check',
  'packing section',
  'dispatch bay',
];
PROCESS.forEach((label, i) => {
  const dims = { w: 1600, h: 1280, dark: true };
  files[`process-${i + 1}`] = frame({
    ...dims,
    label,
    body: floor(dims) + numeral(String(i + 1).padStart(2, '0'), dims),
  });
});

const PRODUCT_SHAPES = ['tshirt', 'hoodie', 'jacket', 'pants', 'shorts', 'sweat'];
const TINTS = ['#1f2a44', '#3a3d44', '#6d1f2c', '#5b6240', BRAND, '#2747a8'];
PRODUCT_SHAPES.forEach((shape, i) => {
  const dims = { w: 1200, h: 1500, dark: false };
  files[`product-${i + 1}`] = frame({
    ...dims,
    label: 'product photo',
    body: garment(shape, { ...dims, tint: TINTS[i] }),
  });
});
[18, -24, 52].forEach((angle, i) => {
  const dims = { w: 1200, h: 1500, dark: false };
  files[`fabric-${i + 1}`] = frame({ ...dims, label: 'fabric close-up', body: swatch(dims, angle) });
});

const CATEGORIES = {
  't-shirts': 'tshirt',
  hoodies: 'hoodie',
  sweatshirts: 'sweat',
  jackets: 'jacket',
  'track-suits': 'jacket',
  'track-pants': 'pants',
  lowers: 'pants',
  shorts: 'shorts',
  capris: 'capri',
  'pant-shirt': 'shirt',
  uniforms: 'shirt',
};
Object.entries(CATEGORIES).forEach(([slug, shape], i) => {
  const dims = { w: 1200, h: 1500, dark: true };
  files[`category-${slug}`] = frame({
    ...dims,
    label: `${slug} category photo`,
    body: garment(shape, { ...dims, tint: i % 3 === 0 ? BRAND : i % 3 === 1 ? '#3a3f48' : '#c9c0ad' }),
  });
});

for (const name of ['gallery-1', 'gallery-2', 'gallery-3', 'gallery-4', 'gallery-5', 'gallery-6']) {
  const dims = { w: 1600, h: 1200, dark: true };
  files[name] = frame({ ...dims, label: 'factory gallery photo', body: floor(dims) });
}

for (const [name, svg] of Object.entries(files)) writeFileSync(join(OUT, `${name}.svg`), svg);
console.log(`✓ wrote ${Object.keys(files).length} placeholders to public/placeholders`);
