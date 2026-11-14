/**
 * CATALOG DOWNLOAD (lead capture) — default content. Editable in Admin → Pages.
 * `downloadUrl` is empty on purpose: there is no catalog PDF until the owner uploads
 * one. Until then the form still works and tells the visitor the catalog will be sent
 * to them; once a file URL is set, the download button appears after the form is sent.
 * "What is inside" must match the real PDF: see docs/CONTENT-CHECKLIST.md.
 */
import { b, withIds, type PageDefaults } from './helpers';

const en = withIds('catalog', [
  b(
    'heading',
    {
      eyebrow: 'Catalog',
      title: 'Get the {brand} product catalog',
      text: 'Our product range, fabrics, colours, sizes and customization options in one PDF that you can share with your team or your customers.',
      level: 'h1',
    },
    { style: { spacing: 'sm' } },
  ),
  b(
    'contact-form',
    {
      eyebrow: 'Download',
      title: 'Where should we send it?',
      intro:
        'Leave your details and we will share the catalog. We use them only to follow up on your enquiry.',
      enquiryType: 'catalog',
      showBusinessFields: true,
      showContactDetails: true,
      downloadUrl: '',
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md', anchor: 'download' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'Inside the catalog',
      title: 'What you will find in it',
      columns: '3',
      variant: 'lines',
      items: [
        {
          icon: 'shirt',
          title: 'The product range',
          text: 'T-shirts, hoodies, sweatshirts, jackets, track suits, track pants, lowers, shorts, capris and uniforms.',
        },
        {
          icon: 'layers',
          title: 'Fabrics and GSM',
          text: 'The fabric and weight options available for each product.',
        },
        { icon: 'palette', title: 'Colours', text: 'Standard colours, with a note on custom dyeing.' },
        {
          icon: 'ruler',
          title: 'Size charts',
          text: 'Measurement charts and the sizes each style is made in.',
        },
        {
          icon: 'tag',
          title: 'Customization options',
          text: 'Logo printing, embroidery, woven labels, hang tags and packaging.',
        },
        {
          icon: 'file-text',
          title: 'How to order',
          text: 'Minimum order quantities, the quotation process and how to reach us.',
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'Already know what you need?',
      text: 'Skip the catalog and send your requirement. We reply with a written quotation.',
      primaryCta: { label: 'Get a bulk quote', href: '/bulk-order#quote' },
      secondaryCta: { label: 'Browse products online', href: '/products' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

const hi = withIds('catalog', [
  b(
    'heading',
    {
      eyebrow: 'कैटलॉग',
      title: '{brand} का प्रोडक्ट कैटलॉग पाएँ',
      text: 'हमारी प्रोडक्ट रेंज, फ़ैब्रिक, रंग, साइज़ और कस्टमाइज़ेशन के विकल्प एक PDF में, जिसे आप अपनी टीम या ग्राहकों के साथ शेयर कर सकते हैं।',
      level: 'h1',
    },
    { style: { spacing: 'sm' } },
  ),
  b(
    'contact-form',
    {
      eyebrow: 'डाउनलोड',
      title: 'कैटलॉग कहाँ भेजें?',
      intro: 'अपनी जानकारी दें, हम कैटलॉग शेयर कर देंगे। इसका इस्तेमाल सिर्फ़ आपकी पूछताछ पर बात आगे बढ़ाने के लिए होगा।',
      enquiryType: 'catalog',
      showBusinessFields: true,
      showContactDetails: true,
      downloadUrl: '',
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md', anchor: 'download' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'कैटलॉग के अंदर',
      title: 'इसमें आपको क्या मिलेगा',
      columns: '3',
      variant: 'lines',
      items: [
        {
          icon: 'shirt',
          title: 'पूरी प्रोडक्ट रेंज',
          text: 'टी-शर्ट, हुडी, स्वेटशर्ट, जैकेट, ट्रैक सूट, ट्रैक पैंट, लोअर, शॉर्ट्स, कैप्री और यूनिफ़ॉर्म।',
        },
        {
          icon: 'layers',
          title: 'फ़ैब्रिक और GSM',
          text: 'हर प्रोडक्ट के लिए उपलब्ध फ़ैब्रिक और वज़न के विकल्प।',
        },
        { icon: 'palette', title: 'रंग', text: 'स्टैंडर्ड रंग, और कस्टम डाइंग की जानकारी।' },
        { icon: 'ruler', title: 'साइज़ चार्ट', text: 'नाप के चार्ट और हर स्टाइल किन साइज़ में बनता है।' },
        {
          icon: 'tag',
          title: 'कस्टमाइज़ेशन के विकल्प',
          text: 'लोगो प्रिंटिंग, एम्ब्रॉयडरी, वोवन लेबल, हैंग टैग और पैकेजिंग।',
        },
        {
          icon: 'file-text',
          title: 'ऑर्डर कैसे करें',
          text: 'न्यूनतम ऑर्डर मात्रा, कोटेशन की प्रक्रिया और हमसे संपर्क का तरीक़ा।',
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'पहले से पता है कि क्या चाहिए?',
      text: 'कैटलॉग छोड़िए और अपनी ज़रूरत भेजिए। हम लिखित कोटेशन के साथ जवाब देंगे।',
      primaryCta: { label: 'बल्क कोटेशन लें', href: '/bulk-order#quote' },
      secondaryCta: { label: 'प्रोडक्ट ऑनलाइन देखें', href: '/products' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

export const catalogPage: PageDefaults = {
  en: {
    title: 'Catalog download',
    seoTitle: 'Download the {brand} Garment Catalog (PDF)',
    seoDescription:
      'Get the {brand} product catalog: t-shirts, hoodies, track suits, lowers, jackets and uniforms with fabrics, GSM, colours, size charts and customization options.',
    blocks: en,
  },
  hi: {
    title: 'कैटलॉग डाउनलोड',
    seoTitle: '{brand} का गारमेंट कैटलॉग डाउनलोड करें (PDF)',
    seoDescription:
      '{brand} का प्रोडक्ट कैटलॉग पाएँ: टी-शर्ट, हुडी, ट्रैक सूट, लोअर, जैकेट और यूनिफ़ॉर्म; फ़ैब्रिक, GSM, रंग, साइज़ चार्ट और कस्टमाइज़ेशन के विकल्पों के साथ।',
    blocks: hi,
  },
};
