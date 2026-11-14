/**
 * CONTACT — default content. Editable in Admin → Pages.
 * Phone, WhatsApp, e-mail, address, hours and the map all come from
 * Admin → Settings → Contact; nothing is typed into this page.
 */
import { b, withIds, type PageDefaults } from './helpers';

const en = withIds('contact', [
  b(
    'heading',
    {
      eyebrow: 'Contact',
      title: 'Talk to the factory',
      text: 'Call, WhatsApp or send us a message. If you need a price for a specific requirement, use the bulk quote form so that we get your sizes and quantities right the first time.',
      level: 'h1',
      cta: { label: 'Get a bulk quote', href: '/bulk-order#quote' },
    },
    { style: { spacing: 'sm' } },
  ),
  b(
    'contact-form',
    {
      eyebrow: 'Message',
      title: 'Send us a message',
      intro: 'For general questions, order help, visits and feedback.',
      enquiryType: 'general',
      showBusinessFields: false,
      showContactDetails: true,
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md', anchor: 'message' } },
  ),
  b(
    'map',
    {
      eyebrow: 'Visit us',
      title: 'Find the factory',
      intro:
        'Visitors are welcome during working hours. Please call before you come so that someone is free to meet you.',
      showDetails: false,
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'Quick links',
      title: 'Looking for something specific?',
      columns: '4',
      variant: 'cards',
      items: [
        {
          icon: 'file-text',
          title: 'Bulk quotation',
          text: 'Products, quantities per size and colour, and customization.',
          link: { label: 'Request a quote', href: '/bulk-order#quote' },
        },
        {
          icon: 'credit-card',
          title: 'Ordering and payment',
          text: 'How to place an order and the ways you can pay.',
          link: { label: 'How to order & pay', href: '/how-to-order' },
        },
        {
          icon: 'boxes',
          title: 'Product catalog',
          text: 'Our range, fabrics and customization options in one file.',
          link: { label: 'Download catalog', href: '/catalog' },
        },
        {
          icon: 'handshake',
          title: 'Dealership',
          text: 'For shops, wholesalers and distributors who want to resell.',
          link: { label: 'Become a reseller', href: '/dealership' },
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'faq',
    { eyebrow: 'FAQ', title: 'Before you write to us', source: 'library', scope: 'global', limit: 5 },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
]);

const hi = withIds('contact', [
  b(
    'heading',
    {
      eyebrow: 'संपर्क',
      title: 'सीधे फ़ैक्टरी से बात करें',
      text: 'कॉल करें, WhatsApp करें या संदेश भेजें। किसी ख़ास ज़रूरत की कीमत जाननी हो तो बल्क कोटेशन फ़ॉर्म भरें, ताकि साइज़ और मात्रा पहली बार में ही सही दर्ज हो जाए।',
      level: 'h1',
      cta: { label: 'बल्क कोटेशन लें', href: '/bulk-order#quote' },
    },
    { style: { spacing: 'sm' } },
  ),
  b(
    'contact-form',
    {
      eyebrow: 'संदेश',
      title: 'हमें संदेश भेजें',
      intro: 'सामान्य सवाल, ऑर्डर में मदद, फ़ैक्टरी विज़िट और सुझाव के लिए।',
      enquiryType: 'general',
      showBusinessFields: false,
      showContactDetails: true,
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md', anchor: 'message' } },
  ),
  b(
    'map',
    {
      eyebrow: 'हमसे मिलें',
      title: 'फ़ैक्टरी का रास्ता',
      intro: 'काम के समय में आप फ़ैक्टरी आ सकते हैं। आने से पहले कॉल कर दें ताकि आपसे मिलने के लिए कोई मौजूद रहे।',
      showDetails: false,
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'ज़रूरी लिंक',
      title: 'कुछ ख़ास ढूँढ रहे हैं?',
      columns: '4',
      variant: 'cards',
      items: [
        {
          icon: 'file-text',
          title: 'बल्क कोटेशन',
          text: 'प्रोडक्ट, साइज़ और रंग के अनुसार मात्रा, और कस्टमाइज़ेशन।',
          link: { label: 'कोटेशन माँगें', href: '/bulk-order#quote' },
        },
        {
          icon: 'credit-card',
          title: 'ऑर्डर और भुगतान',
          text: 'ऑर्डर कैसे करें और भुगतान के कौन-से तरीक़े हैं।',
          link: { label: 'ऑर्डर और भुगतान कैसे करें', href: '/how-to-order' },
        },
        {
          icon: 'boxes',
          title: 'प्रोडक्ट कैटलॉग',
          text: 'हमारी रेंज, फ़ैब्रिक और कस्टमाइज़ेशन के विकल्प एक फ़ाइल में।',
          link: { label: 'कैटलॉग डाउनलोड करें', href: '/catalog' },
        },
        {
          icon: 'handshake',
          title: 'डीलरशिप',
          text: 'दुकान, होलसेलर और डिस्ट्रीब्यूटर के लिए, जो हमारा माल बेचना चाहते हैं।',
          link: { label: 'रीसेलर बनें', href: '/dealership' },
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'faq',
    { eyebrow: 'सवाल-जवाब', title: 'लिखने से पहले एक नज़र', source: 'library', scope: 'global', limit: 5 },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
]);

export const contactPage: PageDefaults = {
  en: {
    title: 'Contact',
    seoTitle: 'Contact {brand} – Garment Manufacturer in {city}',
    seoDescription:
      'Contact {brand} in {city}: phone, WhatsApp, e-mail, factory address, working hours and map. Send an enquiry or request a bulk quotation.',
    blocks: en,
  },
  hi: {
    title: 'संपर्क',
    seoTitle: '{brand} से संपर्क करें – {city} में गारमेंट निर्माता',
    seoDescription:
      '{city} में {brand} से संपर्क करें: फ़ोन, WhatsApp, ई-मेल, फ़ैक्टरी का पता, काम का समय और नक्शा। पूछताछ भेजें या बल्क कोटेशन माँगें।',
    blocks: hi,
  },
};
