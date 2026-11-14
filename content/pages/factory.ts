/**
 * OUR FACTORY — default content. Editable in Admin → Pages.
 * The gallery uses clearly labelled placeholder artwork until real photos are uploaded.
 * The video block has no URL, so it stays hidden until a real walkthrough video is added.
 * Certifications are read only from Site settings (hidden when the list is empty).
 * Nothing here names a machine brand, a machine count or a capacity figure.
 */
import { b, img, withIds, type PageDefaults } from './helpers';

const en = withIds('factory', [
  b(
    'hero',
    {
      variant: 'image',
      size: 'compact',
      eyebrow: 'Our factory',
      title: 'Inside the {brand} factory in {city}',
      subtitle:
        'See where your order is cut, stitched, checked and packed. You are welcome to visit before you place a bulk order.',
      image: img('factory-hero', 'Factory floor with stitching lines'),
      primaryCta: { label: 'Plan a visit', href: '/contact' },
      secondaryCta: { label: 'Get a bulk quote', href: '/bulk-order#quote' },
    },
    { style: { background: 'ink', spacing: 'none' } },
  ),
  b('stats', { source: 'settings' }, { animation: 'counter', style: { background: 'ink', spacing: 'sm' } }),
  b(
    'gallery',
    {
      eyebrow: 'Factory tour',
      title: 'A walk through the floor',
      intro: 'From the fabric store to the dispatch bay, in the order your garments move.',
      columns: '3',
      ratio: 'landscape',
      lightbox: true,
      images: [
        { image: img('gallery-1', 'Fabric store'), caption: 'Fabric store' },
        { image: img('gallery-2', 'Cutting section'), caption: 'Cutting section' },
        { image: img('gallery-3', 'Stitching lines'), caption: 'Stitching lines' },
        { image: img('gallery-4', 'Printing and embroidery'), caption: 'Printing and embroidery' },
        { image: img('gallery-5', 'Checking and finishing'), caption: 'Checking and finishing' },
        { image: img('gallery-6', 'Packing and dispatch'), caption: 'Packing and dispatch' },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'video',
    {
      eyebrow: 'Video',
      title: 'Factory walkthrough',
      intro: 'A short tour of the production floor.',
      source: 'file',
      url: '',
      poster: img('factory-floor', 'Factory walkthrough video'),
      transcript: '',
      desktopOnly: false,
    },
    { animation: 'fade-up', style: { background: 'ink', spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'Floor tour',
      title: 'What happens in each section',
      intro: 'Every order passes through the same sections, each with its own checks.',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'layers',
          title: 'Fabric store',
          text: 'Fabric is received, checked against the order for GSM and shade, and stored by lot.',
        },
        {
          icon: 'scissors',
          title: 'Cutting',
          text: 'Fabric is relaxed, layered and cut to the marker so that every size in the lot matches the pattern.',
        },
        {
          icon: 'needle',
          title: 'Stitching',
          text: 'Cut panels are assembled on the stitching line, operation by operation, with checks along the line.',
        },
        {
          icon: 'printer',
          title: 'Printing and embroidery',
          text: 'Logos and artwork are applied as specified on the order, before or after stitching depending on the method.',
        },
        {
          icon: 'sparkles',
          title: 'Finishing',
          text: 'Loose threads are trimmed and garments are pressed, measured and checked for finish.',
        },
        {
          icon: 'package',
          title: 'Packing and dispatch',
          text: 'Pieces are folded, tagged and packed by size and colour ratio, and cartons are marked for dispatch.',
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'image-text',
    {
      eyebrow: 'Quality control',
      title: 'Checked at three stages, not just at the end',
      body: '<p>A problem found on the cutting table costs far less than one found in a packed carton. That is why checks are built into the process instead of being left to the last day.</p>',
      bullets: [
        { text: 'Fabric: GSM and shade against the order' },
        { text: 'In-line: stitching and measurements' },
        { text: 'Final: measurements and finish' },
        { text: 'Packing: size and colour ratio' },
      ],
      image: img('process-5', 'Quality checking table'),
      imagePosition: 'left',
      imageRatio: 'landscape',
      primaryCta: { label: 'How bulk orders work', href: '/bulk-order' },
      secondaryLink: { label: 'Fabric guide', href: '/fabric-guide' },
    },
    { animation: 'mask-reveal', style: { spacing: 'md' } },
  ),
  b(
    'certifications',
    { eyebrow: 'Certifications', title: 'Certifications and registrations' },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'map',
    {
      eyebrow: 'Visit us',
      title: 'Visit the factory',
      intro:
        'Buyers are welcome to visit during working hours. Please call or WhatsApp before you come so that someone is free to show you around.',
      showDetails: true,
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'Seen enough? Tell us what you need.',
      text: 'Share quantities, sizes and customization. We reply with price per piece, lead time and payment terms in writing.',
      primaryCta: { label: 'Get a bulk quote', href: '/bulk-order#quote' },
      secondaryCta: { label: 'Download catalog', href: '/catalog' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

const hi = withIds('factory', [
  b(
    'hero',
    {
      variant: 'image',
      size: 'compact',
      eyebrow: 'हमारी फ़ैक्टरी',
      title: '{city} में {brand} की फ़ैक्टरी के अंदर',
      subtitle:
        'देखिए आपके ऑर्डर की कटिंग, सिलाई, जाँच और पैकिंग कहाँ होती है। बल्क ऑर्डर देने से पहले आप फ़ैक्टरी देखने आ सकते हैं।',
      image: img('factory-hero', 'सिलाई लाइन वाला फ़ैक्टरी फ़्लोर'),
      primaryCta: { label: 'विज़िट तय करें', href: '/contact' },
      secondaryCta: { label: 'बल्क कोटेशन लें', href: '/bulk-order#quote' },
    },
    { style: { background: 'ink', spacing: 'none' } },
  ),
  b('stats', { source: 'settings' }, { animation: 'counter', style: { background: 'ink', spacing: 'sm' } }),
  b(
    'gallery',
    {
      eyebrow: 'फ़ैक्टरी टूर',
      title: 'फ़्लोर की एक सैर',
      intro: 'फ़ैब्रिक स्टोर से डिस्पैच तक, उसी क्रम में जिसमें आपके गारमेंट आगे बढ़ते हैं।',
      columns: '3',
      ratio: 'landscape',
      lightbox: true,
      images: [
        { image: img('gallery-1', 'फ़ैब्रिक स्टोर'), caption: 'फ़ैब्रिक स्टोर' },
        { image: img('gallery-2', 'कटिंग सेक्शन'), caption: 'कटिंग सेक्शन' },
        { image: img('gallery-3', 'सिलाई लाइनें'), caption: 'सिलाई लाइनें' },
        { image: img('gallery-4', 'प्रिंटिंग और एम्ब्रॉयडरी'), caption: 'प्रिंटिंग और एम्ब्रॉयडरी' },
        { image: img('gallery-5', 'चेकिंग और फ़िनिशिंग'), caption: 'चेकिंग और फ़िनिशिंग' },
        { image: img('gallery-6', 'पैकिंग और डिस्पैच'), caption: 'पैकिंग और डिस्पैच' },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'video',
    {
      eyebrow: 'वीडियो',
      title: 'फ़ैक्टरी वॉकथ्रू',
      intro: 'प्रोडक्शन फ़्लोर की एक छोटी सैर।',
      source: 'file',
      url: '',
      poster: img('factory-floor', 'फ़ैक्टरी वॉकथ्रू वीडियो'),
      transcript: '',
      desktopOnly: false,
    },
    { animation: 'fade-up', style: { background: 'ink', spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'फ़्लोर टूर',
      title: 'हर सेक्शन में क्या होता है',
      intro: 'हर ऑर्डर इन्हीं सेक्शन से गुज़रता है और हर सेक्शन की अपनी जाँच होती है।',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'layers',
          title: 'फ़ैब्रिक स्टोर',
          text: 'कपड़ा आने पर ऑर्डर के अनुसार GSM और शेड जाँचा जाता है और लॉट के हिसाब से रखा जाता है।',
        },
        {
          icon: 'scissors',
          title: 'कटिंग',
          text: 'कपड़े को रिलैक्स करके परतें बिछाई जाती हैं और मार्कर के अनुसार कटिंग होती है, ताकि लॉट का हर साइज़ पैटर्न से मेल खाए।',
        },
        {
          icon: 'needle',
          title: 'सिलाई',
          text: 'कटे हुए पैनल सिलाई लाइन पर एक-एक ऑपरेशन से जुड़ते हैं और लाइन पर ही जाँच होती रहती है।',
        },
        {
          icon: 'printer',
          title: 'प्रिंटिंग और एम्ब्रॉयडरी',
          text: 'लोगो और आर्टवर्क ऑर्डर के अनुसार लगाए जाते हैं; तरीक़े के हिसाब से सिलाई से पहले या बाद में।',
        },
        {
          icon: 'sparkles',
          title: 'फ़िनिशिंग',
          text: 'ढीले धागे काटे जाते हैं, गारमेंट प्रेस होते हैं और नाप व फ़िनिश जाँची जाती है।',
        },
        {
          icon: 'package',
          title: 'पैकिंग और डिस्पैच',
          text: 'पीस फ़ोल्ड और टैग करके साइज़ व रंग के अनुपात में पैक होते हैं और कार्टन पर डिस्पैच की मार्किंग होती है।',
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'image-text',
    {
      eyebrow: 'क्वालिटी कंट्रोल',
      title: 'जाँच सिर्फ़ आख़िर में नहीं, तीन चरणों में',
      body: '<p>कटिंग टेबल पर पकड़ी गई ग़लती, पैक हो चुके कार्टन में मिली ग़लती से कहीं सस्ती पड़ती है। इसीलिए जाँच आख़िरी दिन पर नहीं छोड़ी जाती, वह प्रक्रिया का हिस्सा है।</p>',
      bullets: [
        { text: 'फ़ैब्रिक: ऑर्डर के अनुसार GSM और शेड' },
        { text: 'इन-लाइन: सिलाई और नाप' },
        { text: 'फ़ाइनल: नाप और फ़िनिश' },
        { text: 'पैकिंग: साइज़ और रंग का अनुपात' },
      ],
      image: img('process-5', 'क्वालिटी चेक टेबल'),
      imagePosition: 'left',
      imageRatio: 'landscape',
      primaryCta: { label: 'बल्क ऑर्डर कैसे होता है', href: '/bulk-order' },
      secondaryLink: { label: 'फ़ैब्रिक गाइड', href: '/fabric-guide' },
    },
    { animation: 'mask-reveal', style: { spacing: 'md' } },
  ),
  b(
    'certifications',
    { eyebrow: 'सर्टिफ़िकेशन', title: 'सर्टिफ़िकेशन और रजिस्ट्रेशन' },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'map',
    {
      eyebrow: 'हमसे मिलें',
      title: 'फ़ैक्टरी देखने आइए',
      intro:
        'खरीदार काम के समय में फ़ैक्टरी देखने आ सकते हैं। आने से पहले कॉल या WhatsApp कर दें ताकि आपको फ़ैक्टरी दिखाने के लिए कोई मौजूद रहे।',
      showDetails: true,
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'फ़ैक्टरी देख ली? अब अपनी ज़रूरत बताएँ।',
      text: 'मात्रा, साइज़ और कस्टमाइज़ेशन बताएँ। हम प्रति पीस कीमत, समय और भुगतान की शर्तें लिखित में भेजते हैं।',
      primaryCta: { label: 'बल्क कोटेशन लें', href: '/bulk-order#quote' },
      secondaryCta: { label: 'कैटलॉग डाउनलोड करें', href: '/catalog' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

export const factoryPage: PageDefaults = {
  en: {
    title: 'Our factory',
    seoTitle: 'Our Factory – {brand} Garment Manufacturing Unit in {city}',
    seoDescription:
      'Tour the {brand} garment factory in {city}: fabric store, cutting, stitching, printing and embroidery, quality checks and packing. Visit us before you place a bulk order.',
    blocks: en,
  },
  hi: {
    title: 'हमारी फ़ैक्टरी',
    seoTitle: 'हमारी फ़ैक्टरी – {city} में {brand} की गारमेंट निर्माण यूनिट',
    seoDescription:
      '{city} में {brand} की गारमेंट फ़ैक्टरी देखें: फ़ैब्रिक स्टोर, कटिंग, सिलाई, प्रिंटिंग और एम्ब्रॉयडरी, क्वालिटी चेक और पैकिंग। बल्क ऑर्डर से पहले फ़ैक्टरी देखने आइए।',
    blocks: hi,
  },
};
