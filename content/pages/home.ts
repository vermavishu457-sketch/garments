/**
 * HOME — default content (manufacturer-first). Editable in Admin → Pages.
 *
 * {brand} / {city} tokens are filled from Site settings. Statements about your
 * factory (quality checks, capacity, certifications) are written neutrally;
 * review them against docs/CONTENT-CHECKLIST.md and keep only what is true.
 */
import { b, img, withIds, type PageDefaults } from './helpers';

const en = withIds('home', [
  b(
    'hero',
    {
      variant: 'image',
      size: 'full',
      eyebrow: 'Garment manufacturer in {city}',
      title: '{brand} – Garment Manufacturer in {city}',
      subtitle:
        'Bulk orders for retailers, brands and institutions. T-shirts, hoodies, track suits, lowers, jackets and uniforms, cut and stitched in our own factory and delivered across India.',
      image: img('factory-hero', 'Factory floor with stitching lines'),
      primaryCta: { label: 'Get a bulk quote', href: '/bulk-order#quote' },
      secondaryCta: { label: 'Browse catalog', href: '/products' },
      tertiaryLink: { label: 'Buy single pieces', href: '/products?channel=retail' },
      points: [
        { text: 'Factory-direct pricing' },
        { text: 'Custom & private label' },
        { text: 'GST invoice on every order' },
        { text: 'All-India delivery' },
      ],
    },
    { animation: 'parallax', style: { background: 'ink', spacing: 'none' } },
  ),
  b('stats', { source: 'settings' }, { animation: 'counter', style: { background: 'ink', spacing: 'sm' } }),
  b(
    'logo-marquee',
    {
      source: 'text',
      speed: 45,
      items: [
        { text: 'T-Shirts' },
        { text: 'Hoodies' },
        { text: 'Jackets' },
        { text: 'Track Suits' },
        { text: 'Track Pants' },
        { text: 'Lowers' },
        { text: 'Shorts' },
        { text: 'Capris' },
        { text: 'Pant-Shirt' },
        { text: 'Sweatshirts' },
        { text: 'Uniforms' },
      ],
    },
    { animation: 'marquee', style: { spacing: 'sm' } },
  ),
  b(
    'category-grid',
    {
      eyebrow: 'What we manufacture',
      title: 'Made to order, in every size run',
      intro: 'Pick a category to see fabrics, GSM options, minimum order quantity and lead time.',
      limit: 12,
      showMoq: true,
      cta: { label: 'View all products', href: '/products' },
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'process-timeline',
    {
      eyebrow: 'Our process',
      title: 'From fabric roll to finished garment',
      intro: 'Every order follows the same seven steps inside our unit.',
      steps: [
        {
          icon: 'layers',
          title: 'Fabric sourcing',
          text: 'Fabric is selected for the GSM, composition and colour agreed on your order, then checked before it is issued for cutting.',
          image: img('process-1', 'Fabric rolls in the store'),
        },
        {
          icon: 'pen-tool',
          title: 'Design & pattern',
          text: 'Patterns and a size set are prepared from your tech pack or one of our standard fits.',
          image: img('process-2', 'Pattern making'),
        },
        {
          icon: 'scissors',
          title: 'Cutting',
          text: 'Fabric is layered and cut to the marker so every size is consistent across the lot.',
          image: img('process-3', 'Cutting table'),
        },
        {
          icon: 'needle',
          title: 'Stitching',
          text: 'Panels move down the stitching line, with printing, embroidery and labels added as specified.',
          image: img('process-4', 'Stitching line'),
        },
        {
          icon: 'clipboard-check',
          title: 'Quality check',
          text: 'Garments are checked for measurements, stitching and finish before they are passed for packing.',
          image: img('process-5', 'Quality checking table'),
        },
        {
          icon: 'package',
          title: 'Packing',
          text: 'Pieces are pressed, folded, tagged and packed by size and colour ratio.',
          image: img('process-6', 'Packing section'),
        },
        {
          icon: 'truck',
          title: 'Dispatch',
          text: 'Cartons leave by courier or transport with a GST invoice and tracking details.',
          image: img('process-7', 'Cartons ready for dispatch'),
        },
      ],
      cta: { label: 'See our factory', href: '/factory' },
    },
    { animation: 'pinned-scroll', style: { background: 'ink', spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'Why buy from us',
      title: 'The advantages of buying from the factory',
      columns: '3',
      variant: 'lines',
      items: [
        {
          icon: 'indian-rupee',
          title: 'Factory-direct pricing',
          text: 'You deal with the manufacturer, so there is no trader margin in between.',
        },
        {
          icon: 'tags',
          title: 'Clear MOQ and tiered pricing',
          text: 'MOQ is shown per product and the price per piece drops as quantity goes up.',
        },
        {
          icon: 'tag',
          title: 'Custom branding & private label',
          text: 'Your logo, labels, hang tags and packaging on our garments.',
        },
        {
          icon: 'badge-check',
          title: 'Quality control',
          text: 'Checks at fabric, in-line and final stage before packing.',
        },
        {
          icon: 'clock',
          title: 'On-time delivery',
          text: 'A lead time is committed on every quotation and tracked in your account.',
        },
        {
          icon: 'truck',
          title: 'All-India shipping',
          text: 'Courier for parcels, transport for bulk cartons, with tracking.',
        },
        {
          icon: 'receipt',
          title: 'GST invoice',
          text: 'Tax invoice with HSN codes on every order for input credit.',
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'image-text',
    {
      eyebrow: 'Custom & private label',
      title: 'Your brand on every piece',
      body: '<p>Launch or extend your own clothing line without running a factory. Send us your artwork or tech pack and we produce the garments under your label.</p>',
      bullets: [
        { text: 'Logo printing' },
        { text: 'Logo embroidery' },
        { text: 'Woven neck labels' },
        { text: 'Hang tags' },
        { text: 'Custom packaging' },
        { text: 'Size & wash-care labels' },
      ],
      image: img('private-label', 'Woven labels and hang tags'),
      imagePosition: 'left',
      imageRatio: 'portrait',
      primaryCta: { label: 'Private label details', href: '/private-label' },
      secondaryLink: { label: 'Request a quote', href: '/bulk-order#quote' },
    },
    { animation: 'mask-reveal', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'steps',
    {
      eyebrow: 'Bulk orders',
      title: 'How a bulk order works',
      intro: 'A short version. The Bulk Order page explains every step, payment terms and lead times.',
      layout: 'row',
      steps: [
        {
          icon: 'file-text',
          title: 'Request a quote',
          text: 'Choose products, quantities per size and colour, and any customization.',
        },
        {
          icon: 'receipt',
          title: 'Get a written quotation',
          text: 'Price per piece, GST, shipping, lead time and payment terms.',
        },
        {
          icon: 'wallet',
          title: 'Confirm with an advance',
          text: 'Accept online and pay the advance by UPI, card or bank transfer.',
        },
        {
          icon: 'truck',
          title: 'Production & dispatch',
          text: 'Track production in your account, pay the balance, receive tracking.',
        },
      ],
      cta: { label: 'Full bulk order process', href: '/bulk-order' },
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'Fabrics & quality',
      title: 'Fabrics we work with',
      intro: 'GSM and composition are confirmed on your quotation. Ask for swatches with your sample.',
      columns: '4',
      variant: 'cards',
      items: [
        {
          icon: 'shirt',
          title: 'Cotton single jersey',
          text: 'Combed and bio-washed cotton for t-shirts, typically 160–220 GSM.',
        },
        {
          icon: 'thermometer',
          title: 'Polyfleece',
          text: 'Brushed cotton-poly fleece for hoodies and winter wear, typically 280–340 GSM.',
        },
        {
          icon: 'layers',
          title: 'Loop knit / terry',
          text: 'French terry for sweatshirts, joggers and shorts, typically 220–300 GSM.',
        },
        {
          icon: 'wind',
          title: 'Dri-fit polyester',
          text: 'Moisture-wicking knits for sportswear and events, typically 130–180 GSM.',
        },
        {
          icon: 'ruler',
          title: 'GSM check',
          text: 'Fabric weight is checked against the order specification.',
        },
        {
          icon: 'droplets',
          title: 'Shrinkage check',
          text: 'Wash tests so finished measurements stay within tolerance.',
        },
        {
          icon: 'palette',
          title: 'Colour fastness',
          text: 'Rub and wash tests on dyed fabric before bulk cutting.',
        },
        {
          icon: 'clipboard-check',
          title: 'Final inspection',
          text: 'Measurements, stitching and finish checked before packing.',
        },
      ],
      cta: { label: 'Fabric guide', href: '/fabric-guide' },
    },
    { animation: 'stagger', style: { background: 'weave', spacing: 'md' } },
  ),
  b(
    'logo-marquee',
    { title: 'Trusted by', source: 'clients', speed: 40 },
    { animation: 'marquee', style: { spacing: 'sm' } },
  ),
  b(
    'testimonials',
    { eyebrow: 'Clients', title: 'What our buyers say', limit: 6 },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'product-carousel',
    {
      eyebrow: 'Catalog',
      title: 'Featured products',
      intro: 'Available as single pieces or in bulk with tier pricing.',
      source: 'featured',
      limit: 10,
      cta: { label: 'View all products', href: '/products' },
    },
    { animation: 'pinned-scroll', style: { spacing: 'md' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'FAQ',
      title: 'Questions buyers ask us',
      source: 'library',
      scope: 'global',
      limit: 6,
      cta: { label: 'How to order & pay', href: '/how-to-order' },
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'Tell us what you need. Get a written quote.',
      text: 'Share quantities, sizes and customization. Our team replies with price per piece, lead time and payment terms.',
      primaryCta: { label: 'Get a bulk quote', href: '/bulk-order#quote' },
      secondaryCta: { label: 'Download catalog', href: '/catalog' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

const hi = withIds('home', [
  b(
    'hero',
    {
      variant: 'image',
      size: 'full',
      eyebrow: '{city} में गारमेंट निर्माता',
      title: '{brand} – {city} में गारमेंट निर्माता',
      subtitle:
        'रिटेलर, ब्रांड और संस्थानों के लिए बल्क ऑर्डर। टी-शर्ट, हुडी, ट्रैक सूट, लोअर, जैकेट और यूनिफ़ॉर्म हमारी अपनी फ़ैक्टरी में बनते हैं और पूरे भारत में डिलीवर होते हैं।',
      image: img('factory-hero', 'सिलाई लाइन वाला फ़ैक्टरी फ़्लोर'),
      primaryCta: { label: 'बल्क कोटेशन लें', href: '/bulk-order#quote' },
      secondaryCta: { label: 'कैटलॉग देखें', href: '/products' },
      tertiaryLink: { label: 'एक पीस खरीदें', href: '/products?channel=retail' },
      points: [
        { text: 'फ़ैक्टरी से सीधी कीमत' },
        { text: 'कस्टम और प्राइवेट लेबल' },
        { text: 'हर ऑर्डर पर GST इनवॉइस' },
        { text: 'पूरे भारत में डिलीवरी' },
      ],
    },
    { animation: 'parallax', style: { background: 'ink', spacing: 'none' } },
  ),
  b('stats', { source: 'settings' }, { animation: 'counter', style: { background: 'ink', spacing: 'sm' } }),
  b(
    'logo-marquee',
    {
      source: 'text',
      speed: 45,
      items: [
        { text: 'टी-शर्ट' },
        { text: 'हुडी' },
        { text: 'जैकेट' },
        { text: 'ट्रैक सूट' },
        { text: 'ट्रैक पैंट' },
        { text: 'लोअर' },
        { text: 'शॉर्ट्स' },
        { text: 'कैप्री' },
        { text: 'पैंट-शर्ट' },
        { text: 'स्वेटशर्ट' },
        { text: 'यूनिफ़ॉर्म' },
      ],
    },
    { animation: 'marquee', style: { spacing: 'sm' } },
  ),
  b(
    'category-grid',
    {
      eyebrow: 'हम क्या बनाते हैं',
      title: 'ऑर्डर पर, हर साइज़ में',
      intro: 'कैटेगरी चुनें और फ़ैब्रिक, GSM, न्यूनतम ऑर्डर मात्रा और समय देखें।',
      limit: 12,
      showMoq: true,
      cta: { label: 'सभी प्रोडक्ट देखें', href: '/products' },
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'process-timeline',
    {
      eyebrow: 'हमारी प्रक्रिया',
      title: 'कपड़े के रोल से तैयार गारमेंट तक',
      intro: 'हर ऑर्डर हमारी यूनिट में इन्हीं सात चरणों से गुज़रता है।',
      steps: [
        {
          icon: 'layers',
          title: 'फ़ैब्रिक सोर्सिंग',
          text: 'आपके ऑर्डर के GSM, कंपोज़िशन और रंग के अनुसार कपड़ा चुना जाता है और कटिंग से पहले जाँचा जाता है।',
          image: img('process-1', 'स्टोर में कपड़े के रोल'),
        },
        {
          icon: 'pen-tool',
          title: 'डिज़ाइन और पैटर्न',
          text: 'आपके टेक पैक या हमारे स्टैंडर्ड फ़िट से पैटर्न और साइज़ सेट तैयार होता है।',
          image: img('process-2', 'पैटर्न बनाना'),
        },
        {
          icon: 'scissors',
          title: 'कटिंग',
          text: 'कपड़े की परतें बिछाकर मार्कर के अनुसार कटिंग होती है ताकि हर साइज़ एक जैसा रहे।',
          image: img('process-3', 'कटिंग टेबल'),
        },
        {
          icon: 'needle',
          title: 'सिलाई',
          text: 'पैनल सिलाई लाइन से गुज़रते हैं; प्रिंटिंग, एम्ब्रॉयडरी और लेबल ज़रूरत के अनुसार लगते हैं।',
          image: img('process-4', 'सिलाई लाइन'),
        },
        {
          icon: 'clipboard-check',
          title: 'क्वालिटी चेक',
          text: 'पैकिंग से पहले नाप, सिलाई और फ़िनिश की जाँच होती है।',
          image: img('process-5', 'क्वालिटी चेक टेबल'),
        },
        {
          icon: 'package',
          title: 'पैकिंग',
          text: 'पीस प्रेस, फ़ोल्ड और टैग करके साइज़ और रंग के अनुपात में पैक किए जाते हैं।',
          image: img('process-6', 'पैकिंग सेक्शन'),
        },
        {
          icon: 'truck',
          title: 'डिस्पैच',
          text: 'कार्टन GST इनवॉइस और ट्रैकिंग के साथ कूरियर या ट्रांसपोर्ट से भेजे जाते हैं।',
          image: img('process-7', 'डिस्पैच के लिए तैयार कार्टन'),
        },
      ],
      cta: { label: 'हमारी फ़ैक्टरी देखें', href: '/factory' },
    },
    { animation: 'pinned-scroll', style: { background: 'ink', spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'हमसे क्यों खरीदें',
      title: 'फ़ैक्टरी से सीधे खरीदने के फ़ायदे',
      columns: '3',
      variant: 'lines',
      items: [
        {
          icon: 'indian-rupee',
          title: 'फ़ैक्टरी से सीधी कीमत',
          text: 'आप सीधे निर्माता से खरीदते हैं, बीच में ट्रेडर का मार्जिन नहीं।',
        },
        {
          icon: 'tags',
          title: 'साफ़ MOQ और टियर प्राइसिंग',
          text: 'हर प्रोडक्ट पर MOQ लिखा है और मात्रा बढ़ने पर प्रति पीस कीमत घटती है।',
        },
        {
          icon: 'tag',
          title: 'कस्टम ब्रांडिंग और प्राइवेट लेबल',
          text: 'हमारे गारमेंट पर आपका लोगो, लेबल, हैंग टैग और पैकेजिंग।',
        },
        { icon: 'badge-check', title: 'क्वालिटी कंट्रोल', text: 'फ़ैब्रिक, इन-लाइन और फ़ाइनल स्टेज पर जाँच।' },
        {
          icon: 'clock',
          title: 'समय पर डिलीवरी',
          text: 'हर कोटेशन में समय तय होता है और आपके अकाउंट में ट्रैक होता है।',
        },
        {
          icon: 'truck',
          title: 'पूरे भारत में शिपिंग',
          text: 'पार्सल के लिए कूरियर, बल्क कार्टन के लिए ट्रांसपोर्ट, ट्रैकिंग के साथ।',
        },
        {
          icon: 'receipt',
          title: 'GST इनवॉइस',
          text: 'इनपुट क्रेडिट के लिए हर ऑर्डर पर HSN कोड सहित टैक्स इनवॉइस।',
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'image-text',
    {
      eyebrow: 'कस्टम और प्राइवेट लेबल',
      title: 'हर पीस पर आपका ब्रांड',
      body: '<p>फ़ैक्टरी चलाए बिना अपनी क्लोदिंग लाइन शुरू करें या बढ़ाएँ। अपना आर्टवर्क या टेक पैक भेजें, हम आपके लेबल के साथ गारमेंट तैयार करते हैं।</p>',
      bullets: [
        { text: 'लोगो प्रिंटिंग' },
        { text: 'लोगो एम्ब्रॉयडरी' },
        { text: 'वोवन नेक लेबल' },
        { text: 'हैंग टैग' },
        { text: 'कस्टम पैकेजिंग' },
        { text: 'साइज़ और वॉश-केयर लेबल' },
      ],
      image: img('private-label', 'वोवन लेबल और हैंग टैग'),
      imagePosition: 'left',
      imageRatio: 'portrait',
      primaryCta: { label: 'प्राइवेट लेबल की जानकारी', href: '/private-label' },
      secondaryLink: { label: 'कोटेशन माँगें', href: '/bulk-order#quote' },
    },
    { animation: 'mask-reveal', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'steps',
    {
      eyebrow: 'बल्क ऑर्डर',
      title: 'बल्क ऑर्डर कैसे होता है',
      intro: 'यह छोटा रूप है। बल्क ऑर्डर पेज पर हर चरण, भुगतान की शर्तें और समय समझाया गया है।',
      layout: 'row',
      steps: [
        { icon: 'file-text', title: 'कोटेशन माँगें', text: 'प्रोडक्ट, साइज़ और रंग के अनुसार मात्रा और कस्टमाइज़ेशन चुनें।' },
        {
          icon: 'receipt',
          title: 'लिखित कोटेशन पाएँ',
          text: 'प्रति पीस कीमत, GST, शिपिंग, समय और भुगतान की शर्तें।',
        },
        {
          icon: 'wallet',
          title: 'एडवांस देकर कन्फ़र्म करें',
          text: 'ऑनलाइन स्वीकार करें और UPI, कार्ड या बैंक ट्रांसफ़र से एडवांस दें।',
        },
        { icon: 'truck', title: 'उत्पादन और डिस्पैच', text: 'अकाउंट में उत्पादन ट्रैक करें, बाकी भुगतान करें, ट्रैकिंग पाएँ।' },
      ],
      cta: { label: 'पूरी बल्क ऑर्डर प्रक्रिया', href: '/bulk-order' },
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'फ़ैब्रिक और क्वालिटी',
      title: 'हम किन फ़ैब्रिक में काम करते हैं',
      intro: 'GSM और कंपोज़िशन आपके कोटेशन में कन्फ़र्म किए जाते हैं। सैंपल के साथ स्वॉच माँगें।',
      columns: '4',
      variant: 'cards',
      items: [
        {
          icon: 'shirt',
          title: 'कॉटन सिंगल जर्सी',
          text: 'टी-शर्ट के लिए कॉम्ब्ड और बायो-वॉश्ड कॉटन, आमतौर पर 160–220 GSM।',
        },
        {
          icon: 'thermometer',
          title: 'पॉलीफ़्लीस',
          text: 'हुडी और विंटर वियर के लिए ब्रश्ड कॉटन-पॉली फ़्लीस, आमतौर पर 280–340 GSM।',
        },
        {
          icon: 'layers',
          title: 'लूप निट / टेरी',
          text: 'स्वेटशर्ट, जॉगर और शॉर्ट्स के लिए फ़्रेंच टेरी, आमतौर पर 220–300 GSM।',
        },
        {
          icon: 'wind',
          title: 'ड्राई-फ़िट पॉलिएस्टर',
          text: 'स्पोर्ट्सवियर और इवेंट के लिए पसीना सोखने वाला निट, आमतौर पर 130–180 GSM।',
        },
        { icon: 'ruler', title: 'GSM जाँच', text: 'कपड़े का वज़न ऑर्डर के अनुसार जाँचा जाता है।' },
        { icon: 'droplets', title: 'श्रिंकेज जाँच', text: 'वॉश टेस्ट ताकि तैयार नाप टॉलरेंस में रहे।' },
        { icon: 'palette', title: 'रंग की पक्काई', text: 'बल्क कटिंग से पहले रंगे कपड़े पर रब और वॉश टेस्ट।' },
        { icon: 'clipboard-check', title: 'फ़ाइनल इंस्पेक्शन', text: 'पैकिंग से पहले नाप, सिलाई और फ़िनिश की जाँच।' },
      ],
      cta: { label: 'फ़ैब्रिक गाइड', href: '/fabric-guide' },
    },
    { animation: 'stagger', style: { background: 'weave', spacing: 'md' } },
  ),
  b(
    'logo-marquee',
    { title: 'हमारे ग्राहक', source: 'clients', speed: 40 },
    { animation: 'marquee', style: { spacing: 'sm' } },
  ),
  b(
    'testimonials',
    { eyebrow: 'ग्राहक', title: 'हमारे खरीदार क्या कहते हैं', limit: 6 },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'product-carousel',
    {
      eyebrow: 'कैटलॉग',
      title: 'चुनिंदा प्रोडक्ट',
      intro: 'एक पीस या टियर प्राइसिंग के साथ बल्क में उपलब्ध।',
      source: 'featured',
      limit: 10,
      cta: { label: 'सभी प्रोडक्ट देखें', href: '/products' },
    },
    { animation: 'pinned-scroll', style: { spacing: 'md' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'सवाल-जवाब',
      title: 'खरीदार हमसे क्या पूछते हैं',
      source: 'library',
      scope: 'global',
      limit: 6,
      cta: { label: 'ऑर्डर और भुगतान कैसे करें', href: '/how-to-order' },
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'अपनी ज़रूरत बताएँ। लिखित कोटेशन पाएँ।',
      text: 'मात्रा, साइज़ और कस्टमाइज़ेशन बताएँ। हमारी टीम प्रति पीस कीमत, समय और भुगतान की शर्तों के साथ जवाब देती है।',
      primaryCta: { label: 'बल्क कोटेशन लें', href: '/bulk-order#quote' },
      secondaryCta: { label: 'कैटलॉग डाउनलोड करें', href: '/catalog' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

export const home: PageDefaults = {
  en: {
    title: 'Home',
    seoTitle: '{brand} – Garment Manufacturer in {city} | Bulk Orders, Private Label & Uniforms',
    seoDescription:
      '{brand} is a garment manufacturer in {city} making t-shirts, hoodies, track suits, lowers, jackets and uniforms to order. Factory-direct pricing, MOQ-based tier prices, custom branding and all-India delivery.',
    blocks: en,
  },
  hi: {
    title: 'होम',
    seoTitle: '{brand} – {city} में गारमेंट निर्माता | बल्क ऑर्डर, प्राइवेट लेबल और यूनिफ़ॉर्म',
    seoDescription:
      '{brand} {city} में गारमेंट निर्माता है। टी-शर्ट, हुडी, ट्रैक सूट, लोअर, जैकेट और यूनिफ़ॉर्म ऑर्डर पर बनते हैं। फ़ैक्टरी से सीधी कीमत, टियर प्राइसिंग, कस्टम ब्रांडिंग और पूरे भारत में डिलीवरी।',
    blocks: hi,
  },
};
