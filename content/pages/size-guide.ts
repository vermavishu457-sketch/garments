/**
 * SIZE GUIDE — default content. Editable in Admin → Pages.
 * The only numbers on this page are in ONE table that is labelled, in its heading and
 * in the text above it, as a sample of the layout and not a chart for any product.
 * Real measurements belong on the product pages. The tolerance figure is described as
 * a common trade practice and the page says the figure for an order is on the quotation.
 */
import { b, withIds, type PageDefaults } from './helpers';

/** Illustrative rows only – shared by both languages so the two tables can never drift apart. */
const SAMPLE_ROWS = [
  ['S', '38', '26', '16.5'],
  ['M', '40', '27', '17.5'],
  ['L', '42', '28', '18.5'],
  ['XL', '44', '29', '19.5'],
  ['XXL', '46', '30', '20.5'],
];
const sampleTable = (head: [string, string, string, string]) =>
  `<table><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${SAMPLE_ROWS.map(
    (row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`,
  ).join('')}</tbody></table>`;

const en = withIds('size-guide', [
  b(
    'heading',
    {
      eyebrow: 'Size guide',
      title: 'How to measure and choose the right size',
      text: 'Our size charts give garment measurements, taken with the garment laid flat. The most reliable way to choose is to measure a garment that already fits you well and compare.',
      level: 'h1',
      showUpdated: true,
    },
    { style: { spacing: 'sm' } },
  ),
  b(
    'steps',
    {
      eyebrow: 'How to measure',
      title: 'Measure a garment you already own',
      intro: 'Lay it flat on a table, smooth it out without stretching, and use a measuring tape.',
      layout: 'vertical',
      howToSchema: true,
      steps: [
        {
          icon: 'ruler',
          title: 'Chest',
          text: 'Measure straight across the front, about one inch below the armhole, from side seam to side seam. Double the number for the full chest unless the chart says "half chest".',
        },
        {
          icon: 'ruler',
          title: 'Length',
          text: 'From the highest point of the shoulder, next to the collar, straight down to the bottom hem.',
        },
        {
          icon: 'ruler',
          title: 'Shoulder',
          text: 'Straight across the back, from one shoulder seam to the other.',
        },
        {
          icon: 'ruler',
          title: 'Sleeve',
          text: 'From the shoulder seam to the end of the sleeve hem or cuff.',
        },
        {
          icon: 'ruler',
          title: 'Waist (lowers, track pants, shorts)',
          text: 'Across the waistband with the elastic relaxed, then doubled. Elastic waistbands stretch beyond this figure.',
        },
        {
          icon: 'ruler',
          title: 'Length of lowers',
          text: 'Outseam: from the top of the waistband to the bottom hem along the side. Inseam: from the crotch seam to the bottom hem.',
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'rich-text',
    {
      width: 'narrow',
      html: `<h2>Sample size chart (example values only)</h2><p><strong>This table is an illustration of how our charts are laid out. It is not the size chart of any product.</strong> Always use the chart shown on the page of the product you are ordering, because every style and fabric is cut differently.</p>${sampleTable(
        ['Size', 'Chest (inches)', 'Length (inches)', 'Shoulder (inches)'],
      )}<p>Each product page shows the chart for that style. <a href="/products">Browse the products</a> to find it, or ask us for the chart on WhatsApp.</p>`,
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'Good to know',
      title: 'Tolerance, shrinkage and colour',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'ruler',
          title: 'Measurement tolerance',
          text: 'Garments are cut in layers and stitched by people, so a finished piece can differ slightly from the chart. Around half an inch either way is common in knitwear. The tolerance for a bulk order is stated on the quotation.',
        },
        {
          icon: 'droplets',
          title: 'Shrinkage',
          text: 'Cotton knits can shrink a little in the first washes. Follow the wash-care label; cold wash and line drying keep the size best.',
        },
        {
          icon: 'palette',
          title: 'Colour variation',
          text: 'Dyed fabric can vary slightly in shade from one lot to the next, and screens do not show colour exactly. Ask for a swatch or sample when the shade matters.',
        },
        {
          icon: 'boxes',
          title: 'Size sets for bulk orders',
          text: 'Before confirming size-wise quantities, ask for a size set (one piece of each size) to try on.',
        },
        {
          icon: 'help-circle',
          title: 'Between two sizes?',
          text: 'Choose the larger size for a relaxed fit and the smaller one for a closer fit.',
        },
        {
          icon: 'pen-tool',
          title: 'Your own size chart',
          text: 'Private label and uniform orders can be made to your measurements.',
          link: { label: 'Private label', href: '/private-label' },
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'Not sure about a size? Ask us.',
      text: 'Send us the product name and the measurements of a garment that fits you. We will suggest the size.',
      primaryCta: { label: 'Browse products', href: '/products' },
      secondaryCta: { label: 'Fabric guide', href: '/fabric-guide' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'ink', spacing: 'md' } },
  ),
]);

const hi = withIds('size-guide', [
  b(
    'heading',
    {
      eyebrow: 'साइज़ गाइड',
      title: 'नाप कैसे लें और सही साइज़ कैसे चुनें',
      text: 'हमारे साइज़ चार्ट में गारमेंट का नाप दिया जाता है, जो गारमेंट को सपाट बिछाकर लिया जाता है। सही साइज़ चुनने का सबसे भरोसेमंद तरीक़ा यह है कि जो कपड़ा आपको अच्छी तरह फ़िट आता है, उसे नापकर चार्ट से मिलाएँ।',
      level: 'h1',
      showUpdated: true,
    },
    { style: { spacing: 'sm' } },
  ),
  b(
    'steps',
    {
      eyebrow: 'नाप कैसे लें',
      title: 'अपने पास मौजूद कपड़े को नापें',
      intro: 'उसे टेबल पर सपाट बिछाएँ, बिना खींचे सीधा करें और इंची टेप से नापें।',
      layout: 'vertical',
      howToSchema: true,
      steps: [
        {
          icon: 'ruler',
          title: 'चेस्ट (सीना)',
          text: 'आर्महोल से क़रीब एक इंच नीचे, एक साइड सीम से दूसरी साइड सीम तक सीधा नापें। पूरे चेस्ट के लिए इसे दोगुना करें, जब तक चार्ट में "हाफ़ चेस्ट" न लिखा हो।',
        },
        {
          icon: 'ruler',
          title: 'लंबाई',
          text: 'कॉलर के पास कंधे के सबसे ऊँचे बिंदु से सीधे नीचे हेम तक।',
        },
        {
          icon: 'ruler',
          title: 'शोल्डर (कंधा)',
          text: 'पीठ की तरफ़ से, एक कंधे की सीम से दूसरे कंधे की सीम तक सीधा।',
        },
        {
          icon: 'ruler',
          title: 'स्लीव (बाँह)',
          text: 'कंधे की सीम से बाँह के हेम या कफ़ के सिरे तक।',
        },
        {
          icon: 'ruler',
          title: 'कमर (लोअर, ट्रैक पैंट, शॉर्ट्स)',
          text: 'इलास्टिक को ढीला रखकर कमरबंद के आर-पार नापें और दोगुना करें। इलास्टिक वाली कमर इस नाप से ज़्यादा खिंचती है।',
        },
        {
          icon: 'ruler',
          title: 'लोअर की लंबाई',
          text: 'आउटसीम: कमरबंद के ऊपरी सिरे से साइड के साथ-साथ नीचे हेम तक। इनसीम: क्रॉच सीम से नीचे हेम तक।',
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'rich-text',
    {
      width: 'narrow',
      html: `<h2>सैंपल साइज़ चार्ट (सिर्फ़ उदाहरण के आँकड़े)</h2><p><strong>यह टेबल सिर्फ़ यह दिखाने के लिए है कि हमारे चार्ट कैसे बने होते हैं। यह किसी भी प्रोडक्ट का साइज़ चार्ट नहीं है।</strong> हमेशा उसी प्रोडक्ट के पेज पर दिया चार्ट देखें जिसे आप ऑर्डर कर रहे हैं, क्योंकि हर स्टाइल और फ़ैब्रिक की कटिंग अलग होती है।</p>${sampleTable(
        ['साइज़', 'चेस्ट (इंच)', 'लंबाई (इंच)', 'शोल्डर (इंच)'],
      )}<p>हर प्रोडक्ट पेज पर उस स्टाइल का चार्ट दिया होता है। उसे देखने के लिए <a href="/hi/products">प्रोडक्ट देखें</a>, या WhatsApp पर हमसे चार्ट माँग लें।</p>`,
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'ध्यान रखने की बातें',
      title: 'टॉलरेंस, श्रिंकेज और रंग',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'ruler',
          title: 'नाप में टॉलरेंस',
          text: 'कपड़ा परतों में कटता है और सिलाई कारीगर करते हैं, इसलिए तैयार पीस का नाप चार्ट से थोड़ा अलग हो सकता है। निटवियर में क़रीब आधा इंच ऊपर-नीचे होना आम बात है। बल्क ऑर्डर की टॉलरेंस कोटेशन में लिखी जाती है।',
        },
        {
          icon: 'droplets',
          title: 'श्रिंकेज (सिकुड़न)',
          text: 'कॉटन निट पहली कुछ धुलाई में थोड़ा सिकुड़ सकता है। वॉश-केयर लेबल के अनुसार धोएँ; ठंडे पानी में धोने और तार पर सुखाने से साइज़ सबसे अच्छा बना रहता है।',
        },
        {
          icon: 'palette',
          title: 'रंग में फ़र्क़',
          text: 'रंगे हुए कपड़े के शेड में एक लॉट से दूसरे लॉट में हल्का फ़र्क़ आ सकता है, और स्क्रीन पर रंग बिल्कुल वैसा नहीं दिखता। शेड ज़रूरी हो तो स्वॉच या सैंपल माँगें।',
        },
        {
          icon: 'boxes',
          title: 'बल्क ऑर्डर के लिए साइज़ सेट',
          text: 'साइज़ के अनुसार मात्रा तय करने से पहले साइज़ सेट (हर साइज़ का एक पीस) मँगवाकर पहनकर देखें।',
        },
        {
          icon: 'help-circle',
          title: 'दो साइज़ के बीच में हैं?',
          text: 'ढीले फ़िट के लिए बड़ा साइज़ लें और चुस्त फ़िट के लिए छोटा।',
        },
        {
          icon: 'pen-tool',
          title: 'आपका अपना साइज़ चार्ट',
          text: 'प्राइवेट लेबल और यूनिफ़ॉर्म ऑर्डर आपके दिए नाप के अनुसार बन सकते हैं।',
          link: { label: 'प्राइवेट लेबल', href: '/private-label' },
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'साइज़ को लेकर पक्का नहीं हैं? हमसे पूछिए।',
      text: 'प्रोडक्ट का नाम और जो कपड़ा आपको फ़िट आता है उसका नाप भेजें। हम साइज़ सुझा देंगे।',
      primaryCta: { label: 'प्रोडक्ट देखें', href: '/products' },
      secondaryCta: { label: 'फ़ैब्रिक गाइड', href: '/fabric-guide' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'ink', spacing: 'md' } },
  ),
]);

export const sizeGuidePage: PageDefaults = {
  en: {
    title: 'Size guide',
    seoTitle: 'Size Guide: How to Measure T-Shirts, Hoodies and Lowers | {brand}',
    seoDescription:
      'How to measure chest, length, shoulder, sleeve and waist, how to read our size charts, and what to know about measurement tolerance, shrinkage and colour variation.',
    blocks: en,
  },
  hi: {
    title: 'साइज़ गाइड',
    seoTitle: 'साइज़ गाइड: टी-शर्ट, हुडी और लोअर का नाप कैसे लें | {brand}',
    seoDescription:
      'चेस्ट, लंबाई, शोल्डर, स्लीव और कमर का नाप कैसे लें, हमारे साइज़ चार्ट कैसे पढ़ें, और नाप की टॉलरेंस, श्रिंकेज व रंग के फ़र्क़ के बारे में ज़रूरी बातें।',
    blocks: hi,
  },
};
