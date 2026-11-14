/**
 * DEMO CATALOG — clearly labelled sample data (is_demo = true).
 *
 * Used in two places:
 *   1. Demo mode: when Supabase keys are missing the public site renders from this file.
 *   2. `npm run db:seed` inserts the same rows into your Supabase project so you can
 *      try the admin panel. Delete them from Admin → Products → "Remove demo data".
 *
 * Names, prices, MOQs and tiers are SAMPLES to show the layout. They are not your
 * real products or prices.
 */
import type { Tables } from '@/types/database';

type Category = Tables<'categories'>;
type Product = Tables<'products'>;
type Variant = Tables<'product_variants'>;
type Tier = Tables<'price_tiers'>;
type SizeChart = Tables<'size_charts'>;
type Faq = Tables<'faqs'>;

const NOW = '2026-01-01T00:00:00.000Z';
const id = (group: number, n: number) =>
  `00000000-0000-4000-8${String(group).padStart(3, '0')}-${String(n).padStart(12, '0')}`;

/* ---- categories --------------------------------------------------------------- */
const CATEGORY_DEFS: Array<[slug: string, en: string, hi: string, moq: number, lead: number]> = [
  ['t-shirts', 'T-Shirts', 'टी-शर्ट', 100, 12],
  ['hoodies', 'Hoodies', 'हुडी', 60, 18],
  ['sweatshirts', 'Sweatshirts', 'स्वेटशर्ट', 60, 18],
  ['jackets', 'Jackets', 'जैकेट', 50, 21],
  ['track-suits', 'Track Suits', 'ट्रैक सूट', 50, 20],
  ['track-pants', 'Track Pants', 'ट्रैक पैंट', 80, 15],
  ['lowers', 'Lowers & Joggers', 'लोअर और जॉगर', 80, 15],
  ['shorts', 'Shorts (Nikkar)', 'शॉर्ट्स (निक्कर)', 100, 12],
  ['capris', 'Capris', 'कैप्री', 80, 15],
  ['pant-shirt', 'Pant-Shirt Sets', 'पैंट-शर्ट सेट', 50, 20],
  ['uniforms', 'Uniforms', 'यूनिफ़ॉर्म', 50, 20],
];

export const DEMO_CATEGORIES: Category[] = CATEGORY_DEFS.map(([slug, en, hi, moq, lead], i) => ({
  id: id(1, i + 1),
  slug,
  name_en: en,
  name_hi: hi,
  description: null,
  description_hi: null,
  summary_en: null,
  summary_hi: null,
  image: `/placeholders/category-${slug}.svg`,
  parent_id: null,
  sort_order: i,
  default_moq: moq,
  default_lead_time_days: lead,
  seo_title: null,
  seo_description: null,
  is_active: true,
  is_demo: true,
  created_at: NOW,
  updated_at: NOW,
}));

const categoryId = (slug: string) => DEMO_CATEGORIES.find((c) => c.slug === slug)!.id;

/* ---- size charts -------------------------------------------------------------- */
export const DEMO_SIZE_CHARTS: SizeChart[] = [
  {
    id: id(2, 1),
    name: 'Tops – regular fit (sample)',
    unit: 'in',
    rows: {
      columns: ['Size', 'Chest', 'Length', 'Shoulder'],
      rows: [
        ['S', '38', '26', '16.5'],
        ['M', '40', '27', '17.5'],
        ['L', '42', '28', '18.5'],
        ['XL', '44', '29', '19.5'],
        ['XXL', '46', '30', '20.5'],
      ],
    },
    notes: 'Sample chart. Measurements in inches, tolerance ± 0.5 in.',
    is_demo: true,
    created_at: NOW,
    updated_at: NOW,
  },
  {
    id: id(2, 2),
    name: 'Bottoms – regular fit (sample)',
    unit: 'in',
    rows: {
      columns: ['Size', 'Waist (relaxed)', 'Length', 'Hip'],
      rows: [
        ['S', '28', '38', '38'],
        ['M', '30', '39', '40'],
        ['L', '32', '40', '42'],
        ['XL', '34', '41', '44'],
        ['XXL', '36', '42', '46'],
      ],
    },
    notes: 'Sample chart. Measurements in inches, tolerance ± 0.5 in.',
    is_demo: true,
    created_at: NOW,
    updated_at: NOW,
  },
];

/* ---- products ----------------------------------------------------------------- */
const COLORS = {
  black: ['Black', '#16181d'],
  white: ['White', '#f5f3ee'],
  navy: ['Navy', '#1f2a44'],
  grey: ['Grey Melange', '#9a9da3'],
  maroon: ['Maroon', '#6d1f2c'],
  olive: ['Olive', '#5b6240'],
  royal: ['Royal Blue', '#2747a8'],
  red: ['Red', '#b3261e'],
} as const;
type ColorKey = keyof typeof COLORS;

type ProductDef = {
  slug: string;
  en: string;
  hi: string;
  category: string;
  fabric: string;
  gsm: number;
  fit: string;
  gender: Product['gender'];
  season: string;
  hsn: string;
  gst: number;
  moq: number;
  lead: number;
  price: number;
  mrp: number;
  weight: number;
  colors: ColorKey[];
  sizes: string[];
  tiers: Array<[min: number, max: number | null, price: number]>;
  short: string;
  shortHi: string;
  bottoms?: boolean;
  featured?: boolean;
  madeToOrder?: boolean;
  retail?: boolean;
};

const TOP_SIZES = ['S', 'M', 'L', 'XL', 'XXL'];

const PRODUCT_DEFS: ProductDef[] = [
  {
    slug: 'classic-crew-neck-t-shirt-180-gsm',
    en: 'Classic Crew Neck T-Shirt – 180 GSM',
    hi: 'क्लासिक राउंड नेक टी-शर्ट – 180 GSM',
    category: 't-shirts',
    fabric: '100% Combed Cotton, Bio-washed',
    gsm: 180,
    fit: 'Regular',
    gender: 'unisex',
    season: 'All season',
    hsn: '6109',
    gst: 5,
    moq: 100,
    lead: 12,
    price: 349,
    mrp: 499,
    weight: 190,
    colors: ['black', 'white', 'navy', 'grey', 'maroon'],
    sizes: TOP_SIZES,
    tiers: [
      [100, 249, 165],
      [250, 499, 152],
      [500, null, 139],
    ],
    short: 'Everyday combed-cotton crew neck with ribbed collar. Ideal blank for printing and private label.',
    shortHi: 'रोज़ पहनने वाली कॉम्ब्ड कॉटन राउंड नेक टी-शर्ट। प्रिंटिंग और प्राइवेट लेबल के लिए उपयुक्त।',
    featured: true,
  },
  {
    slug: 'pique-polo-t-shirt-220-gsm',
    en: 'Pique Polo T-Shirt – 220 GSM',
    hi: 'पीके पोलो टी-शर्ट – 220 GSM',
    category: 't-shirts',
    fabric: 'Cotton Pique (Matty)',
    gsm: 220,
    fit: 'Regular',
    gender: 'men',
    season: 'All season',
    hsn: '6105',
    gst: 5,
    moq: 100,
    lead: 14,
    price: 449,
    mrp: 699,
    weight: 240,
    colors: ['navy', 'white', 'black', 'royal'],
    sizes: TOP_SIZES,
    tiers: [
      [100, 249, 245],
      [250, 499, 229],
      [500, null, 215],
    ],
    short: 'Collared pique polo with side slits. Popular for corporate and staff uniforms with embroidery.',
    shortHi: 'कॉलर वाली पीके पोलो टी-शर्ट। कॉर्पोरेट और स्टाफ़ यूनिफ़ॉर्म के लिए लोकप्रिय।',
    featured: true,
  },
  {
    slug: 'dri-fit-sports-t-shirt-140-gsm',
    en: 'Dri-Fit Sports T-Shirt – 140 GSM',
    hi: 'ड्राई-फ़िट स्पोर्ट्स टी-शर्ट – 140 GSM',
    category: 't-shirts',
    fabric: 'Polyester Dri-Fit (moisture wicking)',
    gsm: 140,
    fit: 'Athletic',
    gender: 'unisex',
    season: 'Summer',
    hsn: '6109',
    gst: 5,
    moq: 100,
    lead: 12,
    price: 299,
    mrp: 449,
    weight: 150,
    colors: ['black', 'royal', 'red', 'white'],
    sizes: TOP_SIZES,
    tiers: [
      [100, 249, 135],
      [250, 499, 124],
      [500, null, 115],
    ],
    short: 'Lightweight quick-dry jersey for sports teams, events and marathons. Sublimation friendly.',
    shortHi: 'हल्की, जल्दी सूखने वाली जर्सी। स्पोर्ट्स टीम और इवेंट के लिए।',
  },
  {
    slug: 'pullover-hoodie-320-gsm-fleece',
    en: 'Pullover Hoodie – 320 GSM Fleece',
    hi: 'पुलओवर हुडी – 320 GSM फ़्लीस',
    category: 'hoodies',
    fabric: 'Cotton-Poly Brushed Fleece',
    gsm: 320,
    fit: 'Regular',
    gender: 'unisex',
    season: 'Winter',
    hsn: '6110',
    gst: 5,
    moq: 60,
    lead: 18,
    price: 899,
    mrp: 1299,
    weight: 520,
    colors: ['black', 'grey', 'navy', 'maroon', 'olive'],
    sizes: TOP_SIZES,
    tiers: [
      [60, 149, 465],
      [150, 299, 439],
      [300, null, 415],
    ],
    short: 'Warm brushed-fleece hoodie with kangaroo pocket and lined hood. Print or embroidery ready.',
    shortHi: 'गर्म फ़्लीस हुडी, कंगारू पॉकेट के साथ। प्रिंट या एम्ब्रॉयडरी के लिए तैयार।',
    featured: true,
  },
  {
    slug: 'zipper-hoodie-300-gsm',
    en: 'Zipper Hoodie – 300 GSM',
    hi: 'ज़िपर हुडी – 300 GSM',
    category: 'hoodies',
    fabric: 'Cotton-Poly Fleece',
    gsm: 300,
    fit: 'Regular',
    gender: 'unisex',
    season: 'Winter',
    hsn: '6110',
    gst: 5,
    moq: 60,
    lead: 18,
    price: 999,
    mrp: 1499,
    weight: 540,
    colors: ['black', 'navy', 'grey'],
    sizes: TOP_SIZES,
    tiers: [
      [60, 149, 525],
      [150, 299, 495],
      [300, null, 469],
    ],
    short: 'Full-zip fleece hoodie with metal zipper and split pockets.',
    shortHi: 'फ़ुल-ज़िप फ़्लीस हुडी, मेटल ज़िपर के साथ।',
  },
  {
    slug: 'crew-sweatshirt-280-gsm-terry',
    en: 'Crew Sweatshirt – 280 GSM Loop Terry',
    hi: 'क्रू स्वेटशर्ट – 280 GSM लूप टेरी',
    category: 'sweatshirts',
    fabric: 'Cotton Loop Knit (French Terry)',
    gsm: 280,
    fit: 'Relaxed',
    gender: 'unisex',
    season: 'Winter',
    hsn: '6110',
    gst: 5,
    moq: 60,
    lead: 16,
    price: 699,
    mrp: 999,
    weight: 420,
    colors: ['grey', 'black', 'navy', 'olive'],
    sizes: TOP_SIZES,
    tiers: [
      [60, 149, 375],
      [150, 299, 355],
      [300, null, 335],
    ],
    short: 'Loop-terry crew neck sweatshirt with ribbed cuffs and hem.',
    shortHi: 'लूप टेरी क्रू नेक स्वेटशर्ट।',
    featured: true,
  },
  {
    slug: 'bomber-jacket-nylon',
    en: 'Bomber Jacket – Quilted Lining',
    hi: 'बॉम्बर जैकेट – क्विल्टेड लाइनिंग',
    category: 'jackets',
    fabric: 'Nylon shell, quilted polyester lining',
    gsm: 260,
    fit: 'Regular',
    gender: 'men',
    season: 'Winter',
    hsn: '6201',
    gst: 5,
    moq: 50,
    lead: 21,
    price: 1499,
    mrp: 2199,
    weight: 620,
    colors: ['black', 'olive', 'navy'],
    sizes: TOP_SIZES,
    tiers: [
      [50, 99, 845],
      [100, 249, 799],
      [250, null, 759],
    ],
    short: 'Classic bomber with rib collar, cuffs and hem. Made to order.',
    shortHi: 'क्लासिक बॉम्बर जैकेट। ऑर्डर पर बनाई जाती है।',
    madeToOrder: true,
  },
  {
    slug: 'track-suit-set-super-poly',
    en: 'Track Suit Set – Super Poly',
    hi: 'ट्रैक सूट सेट – सुपर पॉली',
    category: 'track-suits',
    fabric: 'Super Poly (brushed inside)',
    gsm: 240,
    fit: 'Regular',
    gender: 'unisex',
    season: 'All season',
    hsn: '6112',
    gst: 5,
    moq: 50,
    lead: 20,
    price: 1299,
    mrp: 1899,
    weight: 780,
    colors: ['navy', 'black', 'royal'],
    sizes: TOP_SIZES,
    tiers: [
      [50, 99, 695],
      [100, 249, 659],
      [250, null, 625],
    ],
    short: 'Jacket and track pant set with contrast piping. Popular with schools, academies and clubs.',
    shortHi: 'जैकेट और ट्रैक पैंट का सेट। स्कूल, अकादमी और क्लब के लिए लोकप्रिय।',
    featured: true,
  },
  {
    slug: 'track-pant-4-way-lycra',
    en: 'Track Pant – 4-Way Lycra',
    hi: 'ट्रैक पैंट – 4-वे लाइक्रा',
    category: 'track-pants',
    fabric: 'Polyester 4-Way Lycra',
    gsm: 220,
    fit: 'Slim',
    gender: 'men',
    season: 'All season',
    hsn: '6103',
    gst: 5,
    moq: 80,
    lead: 15,
    price: 549,
    mrp: 799,
    weight: 300,
    colors: ['black', 'navy', 'grey'],
    sizes: TOP_SIZES,
    bottoms: true,
    tiers: [
      [80, 199, 285],
      [200, 499, 268],
      [500, null, 252],
    ],
    short: 'Stretch track pant with zip pockets and elastic waistband with drawcord.',
    shortHi: 'स्ट्रेच ट्रैक पैंट, ज़िप पॉकेट के साथ।',
  },
  {
    slug: 'cotton-jogger-lower-240-gsm',
    en: 'Cotton Jogger Lower – 240 GSM',
    hi: 'कॉटन जॉगर लोअर – 240 GSM',
    category: 'lowers',
    fabric: 'Cotton Loop Knit',
    gsm: 240,
    fit: 'Regular',
    gender: 'unisex',
    season: 'All season',
    hsn: '6103',
    gst: 5,
    moq: 80,
    lead: 15,
    price: 499,
    mrp: 749,
    weight: 330,
    colors: ['grey', 'black', 'navy'],
    sizes: TOP_SIZES,
    bottoms: true,
    tiers: [
      [80, 199, 255],
      [200, 499, 239],
      [500, null, 225],
    ],
    short: 'Soft cotton jogger with rib cuffs and side pockets.',
    shortHi: 'मुलायम कॉटन जॉगर, रिब कफ़ और साइड पॉकेट के साथ।',
    featured: true,
  },
  {
    slug: 'terry-shorts-nikkar',
    en: 'Terry Shorts (Nikkar) – 220 GSM',
    hi: 'टेरी शॉर्ट्स (निक्कर) – 220 GSM',
    category: 'shorts',
    fabric: 'Cotton Terry',
    gsm: 220,
    fit: 'Regular',
    gender: 'men',
    season: 'Summer',
    hsn: '6103',
    gst: 5,
    moq: 100,
    lead: 12,
    price: 299,
    mrp: 449,
    weight: 200,
    colors: ['black', 'grey', 'navy', 'olive'],
    sizes: TOP_SIZES,
    bottoms: true,
    tiers: [
      [100, 249, 145],
      [250, 499, 135],
      [500, null, 125],
    ],
    short: 'Above-knee terry shorts with elastic waist and two pockets.',
    shortHi: 'घुटने से ऊपर टेरी शॉर्ट्स, इलास्टिक कमर और दो पॉकेट।',
  },
  {
    slug: 'womens-capri-cotton-lycra',
    en: "Women's Capri – Cotton Lycra",
    hi: 'महिलाओं की कैप्री – कॉटन लाइक्रा',
    category: 'capris',
    fabric: 'Cotton Lycra (95/5)',
    gsm: 200,
    fit: 'Slim',
    gender: 'women',
    season: 'Summer',
    hsn: '6104',
    gst: 5,
    moq: 80,
    lead: 15,
    price: 349,
    mrp: 549,
    weight: 210,
    colors: ['black', 'navy', 'maroon'],
    sizes: ['S', 'M', 'L', 'XL'],
    bottoms: true,
    tiers: [
      [80, 199, 175],
      [200, 499, 162],
      [500, null, 152],
    ],
    short: 'Three-quarter length stretch capri with flat waistband.',
    shortHi: 'तीन-चौथाई लंबाई की स्ट्रेच कैप्री।',
  },
  {
    slug: 'school-uniform-pant-shirt-set',
    en: 'School Uniform Pant-Shirt Set',
    hi: 'स्कूल यूनिफ़ॉर्म पैंट-शर्ट सेट',
    category: 'pant-shirt',
    fabric: 'Poly-Viscose suiting, Poly-Cotton shirting',
    gsm: 190,
    fit: 'Regular',
    gender: 'kids',
    season: 'All season',
    hsn: '6203',
    gst: 5,
    moq: 50,
    lead: 20,
    price: 799,
    mrp: 1099,
    weight: 520,
    colors: ['navy', 'grey', 'white'],
    sizes: ['24', '26', '28', '30', '32', '34'],
    tiers: [
      [50, 149, 445],
      [150, 399, 419],
      [400, null, 395],
    ],
    short: 'Made-to-order school uniform sets in your school colours, with embroidered crest.',
    shortHi: 'आपके स्कूल के रंगों में ऑर्डर पर बने यूनिफ़ॉर्म सेट, एम्ब्रॉयडरी लोगो के साथ।',
    madeToOrder: true,
    retail: false,
  },
];

function buildProduct(def: ProductDef, index: number): Product {
  const sizeChart = def.bottoms ? DEMO_SIZE_CHARTS[1]! : DEMO_SIZE_CHARTS[0]!;
  return {
    id: id(3, index + 1),
    slug: def.slug,
    name_en: def.en,
    name_hi: def.hi,
    category_id: categoryId(def.category),
    short_description: def.short,
    short_description_hi: def.shortHi,
    description: `<p>${def.short}</p><p><strong>Demo product.</strong> Replace this description, the photos and the prices from Admin → Products.</p>`,
    description_hi: `<p>${def.shortHi}</p><p><strong>डेमो प्रोडक्ट।</strong> यह विवरण, फ़ोटो और कीमतें Admin → Products से बदलें।</p>`,
    fabric: def.fabric,
    gsm: def.gsm,
    fit: def.fit,
    gender: def.gender,
    season: def.season,
    wash_care: 'Machine wash cold with similar colours. Do not bleach. Dry in shade. Warm iron on reverse.',
    hsn_code: def.hsn,
    gst_percent: def.gst,
    moq: def.moq,
    retail_enabled: def.retail ?? true,
    b2b_enabled: true,
    customization_available: true,
    made_to_order: def.madeToOrder ?? false,
    lead_time_days: def.lead,
    b2b_price_visibility: null,
    images: [
      {
        url: `/placeholders/product-${(index % 6) + 1}.svg`,
        alt: `${def.en} – front (placeholder image)`,
        width: 1200,
        height: 1500,
      },
      {
        url: `/placeholders/product-${((index + 2) % 6) + 1}.svg`,
        alt: `${def.en} – detail (placeholder image)`,
        width: 1200,
        height: 1500,
      },
      {
        url: `/placeholders/fabric-${(index % 3) + 1}.svg`,
        alt: `${def.fabric} fabric close-up (placeholder image)`,
        width: 1200,
        height: 1500,
      },
    ],
    video_url: null,
    size_chart_id: sizeChart.id,
    specs: [
      { label: 'Fabric', value: def.fabric },
      { label: 'GSM', value: String(def.gsm) },
      { label: 'Fit', value: def.fit },
      { label: 'Season', value: def.season },
    ],
    seo_title: null,
    seo_description: null,
    og_image: null,
    status: 'published',
    is_featured: def.featured ?? false,
    is_demo: true,
    published_at: NOW,
    created_at: NOW,
    updated_at: NOW,
    search: null,
    min_price: def.price,
    max_price: def.price,
    min_mrp: def.mrp,
    colors: def.colors.map((c) => COLORS[c][0]),
    sizes: def.sizes,
    total_stock: def.madeToOrder ? 0 : def.colors.length * def.sizes.length * 40,
  };
}

export const DEMO_PRODUCTS: Product[] = PRODUCT_DEFS.map(buildProduct);

export const DEMO_VARIANTS: Variant[] = PRODUCT_DEFS.flatMap((def, p) =>
  def.colors.flatMap((colorKey, c) =>
    def.sizes.map((size, s) => {
      const [color, hex] = COLORS[colorKey];
      return {
        id: id(4, p * 100 + c * 10 + s + 1),
        product_id: id(3, p + 1),
        sku: `DEMO-${def.slug
          .split('-')
          .map((w) => w[0])
          .join('')
          .toUpperCase()
          .slice(0, 5)}${p + 1}-${colorKey.toUpperCase().slice(0, 3)}-${size}`,
        color,
        color_hex: hex,
        size,
        retail_price: def.price,
        mrp: def.mrp,
        stock_qty: def.madeToOrder ? 0 : 40,
        weight_grams: def.weight,
        barcode: null,
        sort_order: c * 10 + s,
        is_active: true,
        created_at: NOW,
        updated_at: NOW,
      } satisfies Variant;
    }),
  ),
);

export const DEMO_TIERS: Tier[] = PRODUCT_DEFS.flatMap((def, p) =>
  def.tiers.map(([min, max, price], t) => ({
    id: id(5, p * 10 + t + 1),
    product_id: id(3, p + 1),
    min_qty: min,
    max_qty: max,
    price_per_piece: price,
    created_at: NOW,
    updated_at: NOW,
  })),
);

/* ---- FAQs (generic, factual process questions — answers reference admin-editable settings) ---- */
const FAQ_DEFS: Array<[scope: string, qEn: string, qHi: string, aEn: string, aHi: string]> = [
  [
    'global',
    'Are you a manufacturer or a trader?',
    'क्या आप निर्माता हैं या ट्रेडर?',
    'We are a manufacturer. Garments are cut, stitched, checked and packed in our own unit, and you buy factory-direct.',
    'हम निर्माता हैं। कपड़ों की कटिंग, सिलाई, जाँच और पैकिंग हमारी अपनी यूनिट में होती है और आप सीधे फ़ैक्टरी से खरीदते हैं।',
  ],
  [
    'global',
    'What is the minimum order quantity (MOQ)?',
    'न्यूनतम ऑर्डर मात्रा (MOQ) कितनी है?',
    'MOQ depends on the product and is shown on every product page and on the Bulk Order page. Single pieces of ready-stock styles can be bought from the website.',
    'MOQ प्रोडक्ट के अनुसार अलग होती है और हर प्रोडक्ट पेज तथा बल्क ऑर्डर पेज पर दी गई है। रेडी-स्टॉक स्टाइल का एक पीस भी वेबसाइट से खरीदा जा सकता है।',
  ],
  [
    'global',
    'Can you put our logo and labels on the garments?',
    'क्या आप कपड़ों पर हमारा लोगो और लेबल लगा सकते हैं?',
    'Yes. We offer logo printing, embroidery, woven labels, hang tags and custom packaging for bulk orders. Share your artwork with the quote request.',
    'हाँ। बल्क ऑर्डर के लिए लोगो प्रिंटिंग, एम्ब्रॉयडरी, वोवन लेबल, हैंग टैग और कस्टम पैकेजिंग उपलब्ध है। कोटेशन रिक्वेस्ट के साथ अपना आर्टवर्क भेजें।',
  ],
  [
    'global',
    'Do you give a GST invoice?',
    'क्या आप GST इनवॉइस देते हैं?',
    'Yes. Every order comes with a GST tax invoice. Business buyers can add their GSTIN to claim input tax credit.',
    'हाँ। हर ऑर्डर के साथ GST टैक्स इनवॉइस मिलता है। बिज़नेस खरीदार इनपुट टैक्स क्रेडिट के लिए अपना GSTIN जोड़ सकते हैं।',
  ],
  [
    'global',
    'Do you deliver across India?',
    'क्या आप पूरे भारत में डिलीवरी करते हैं?',
    'Yes. Retail orders ship by courier and bulk orders by courier or transport, with a tracking number shared at dispatch.',
    'हाँ। रिटेल ऑर्डर कूरियर से और बल्क ऑर्डर कूरियर या ट्रांसपोर्ट से भेजे जाते हैं। डिस्पैच पर ट्रैकिंग नंबर दिया जाता है।',
  ],
  [
    'bulk-order',
    'How do I get a bulk quotation?',
    'बल्क कोटेशन कैसे मिलेगा?',
    'Fill the Request a Quote form with products, quantities per size and colour, and customization. Our team reviews it and sends a written quotation with price per piece, GST, shipping, lead time and payment terms.',
    'कोटेशन फ़ॉर्म में प्रोडक्ट, साइज़ और रंग के अनुसार मात्रा और कस्टमाइज़ेशन भरें। हमारी टीम जाँच कर प्रति पीस कीमत, GST, शिपिंग, समय और भुगतान शर्तों के साथ लिखित कोटेशन भेजती है।',
  ],
  [
    'bulk-order',
    'Can I see a sample before placing a bulk order?',
    'क्या बल्क ऑर्डर से पहले सैंपल देख सकते हैं?',
    'Yes, a paid sample can be ordered after you receive the quotation. Sample terms are mentioned on the quotation.',
    'हाँ, कोटेशन मिलने के बाद पेड सैंपल ऑर्डर किया जा सकता है। सैंपल की शर्तें कोटेशन में लिखी होती हैं।',
  ],
  [
    'bulk-order',
    'What are the payment terms for bulk orders?',
    'बल्क ऑर्डर के लिए भुगतान की शर्तें क्या हैं?',
    'An advance is paid to confirm the order and start production; the balance is paid before dispatch. The exact percentage is written on your quotation.',
    'ऑर्डर कन्फ़र्म करने और उत्पादन शुरू करने के लिए एडवांस दिया जाता है; बाकी राशि डिस्पैच से पहले दी जाती है। सही प्रतिशत आपके कोटेशन में लिखा होता है।',
  ],
  [
    'how-to-order',
    'My payment failed but money was deducted. What should I do?',
    'पेमेंट फ़ेल हो गया लेकिन पैसे कट गए। क्या करें?',
    'Do not pay again immediately. Payments are reconciled automatically; if the order still shows pending after the time mentioned on this page, contact us on WhatsApp with your order number.',
    'तुरंत दोबारा भुगतान न करें। भुगतान अपने-आप मिलान हो जाता है; यदि इस पेज पर बताए समय के बाद भी ऑर्डर पेंडिंग दिखे तो ऑर्डर नंबर के साथ WhatsApp पर संपर्क करें।',
  ],
  [
    'how-to-order',
    'How do I track my order?',
    'अपना ऑर्डर कैसे ट्रैक करें?',
    'Open the Track Order page and enter your order number and phone number, or sign in and open My Orders.',
    'ट्रैक ऑर्डर पेज खोलें और अपना ऑर्डर नंबर तथा फ़ोन नंबर डालें, या लॉग-इन करके “मेरे ऑर्डर” देखें।',
  ],
];

export const DEMO_FAQS: Faq[] = FAQ_DEFS.map(([scope, qEn, qHi, aEn, aHi], i) => ({
  id: id(6, i + 1),
  scope,
  ref_id: null,
  question_en: qEn,
  question_hi: qHi,
  answer_en: aEn,
  answer_hi: aHi,
  sort_order: i,
  is_active: true,
  is_demo: true,
  created_at: NOW,
  updated_at: NOW,
}));
