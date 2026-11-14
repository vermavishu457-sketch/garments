/**
 * ABOUT — default content. Editable in Admin → Pages.
 * Written neutrally: nothing here states a year, a number, a client or a certificate.
 * Stats, certifications, client logos and testimonials come from Site settings / the
 * admin lists and stay hidden until real entries exist. See docs/CONTENT-CHECKLIST.md.
 */
import { b, img, withIds, type PageDefaults } from './helpers';

const en = withIds('about', [
  b(
    'hero',
    {
      variant: 'image',
      size: 'compact',
      eyebrow: 'About {brand}',
      title: 'A garment manufacturer that works directly with buyers',
      subtitle:
        '{brand} is a garment manufacturing unit in {city}. We make t-shirts, hoodies, track suits, lowers, jackets and uniforms to order for retailers, brands and institutions, and sell selected styles directly to customers.',
      image: img('factory-floor', 'Production floor'),
      primaryCta: { label: 'See our factory', href: '/factory' },
      secondaryCta: { label: 'Get a bulk quote', href: '/bulk-order#quote' },
    },
    { style: { background: 'ink', spacing: 'none' } },
  ),
  b('stats', { source: 'settings' }, { animation: 'counter', style: { background: 'ink', spacing: 'sm' } }),
  b(
    'image-text',
    {
      eyebrow: 'Who we are',
      title: 'Made to order, from fabric to finished carton',
      body: '<p>We are a manufacturer, not a trading company. Orders are cut, stitched, finished and packed in our own unit in {city}, which lets us control quality, quantity and delivery dates directly.</p><p>We work in two ways: bulk production for businesses and institutions, and direct sales of selected styles to individual customers through this website. Both come off the same production floor and both are billed with a GST invoice.</p>',
      bullets: [
        { text: 'Bulk orders for retailers and wholesalers' },
        { text: 'Private label for clothing brands' },
        { text: 'School and corporate uniforms' },
        { text: 'Single pieces for individual customers' },
      ],
      image: img('process-4', 'Stitching line'),
      imagePosition: 'right',
      imageRatio: 'landscape',
      primaryCta: { label: 'What we manufacture', href: '/products' },
    },
    { animation: 'mask-reveal', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'Who we work with',
      title: 'Buyers we make garments for',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'building',
          title: 'Retail shops and wholesalers',
          text: 'Regular styles in size sets and colour assortments, priced by quantity.',
          link: { label: 'Bulk orders', href: '/bulk-order' },
        },
        {
          icon: 'tag',
          title: 'Clothing brands',
          text: 'Production under your own label, from your tech pack or one of our fits.',
          link: { label: 'Private label', href: '/private-label' },
        },
        {
          icon: 'graduation-cap',
          title: 'Schools and institutions',
          text: 'Uniforms, house t-shirts, track suits and winter wear in your colours.',
          link: { label: 'Uniforms', href: '/uniforms' },
        },
        {
          icon: 'briefcase',
          title: 'Companies and event organisers',
          text: 'Staff uniforms, team t-shirts and event wear with your logo.',
          link: { label: 'Corporate uniforms', href: '/uniforms' },
        },
        {
          icon: 'handshake',
          title: 'Resellers and dealers',
          text: 'Factory-direct supply for shops, distributors and online sellers.',
          link: { label: 'Become a reseller', href: '/dealership' },
        },
        {
          icon: 'shopping-cart',
          title: 'Individual customers',
          text: 'Selected styles are available as single pieces from the online catalog.',
          link: { label: 'Shop the catalog', href: '/products' },
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'How we work',
      title: 'What you can expect from us',
      columns: '3',
      variant: 'lines',
      items: [
        {
          icon: 'file-text',
          title: 'A written quotation first',
          text: 'Price per piece, GST, shipping, lead time and payment terms are confirmed in writing before production starts.',
        },
        {
          icon: 'clipboard-check',
          title: 'Your approval before bulk',
          text: 'Fabric, colour, artwork and sizes are approved by you first. Samples are available on request.',
        },
        {
          icon: 'badge-check',
          title: 'Checks before packing',
          text: 'Garments are checked for measurements, stitching and finish before they are packed.',
        },
        {
          icon: 'receipt',
          title: 'Clear paperwork',
          text: 'A GST tax invoice with HSN codes on every order, and tracking details at dispatch.',
        },
        {
          icon: 'message-circle',
          title: 'Direct contact with the factory',
          text: 'You deal with our own team by phone, WhatsApp or e-mail, from enquiry to delivery.',
        },
        {
          icon: 'truck',
          title: 'Delivery across India',
          text: 'Courier for parcels and transport for bulk cartons.',
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'certifications',
    { eyebrow: 'Certifications', title: 'Certifications and registrations' },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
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
    'cta-banner',
    {
      title: 'See the factory, or start with a quote.',
      text: 'Tell us what you need and we will reply with a written quotation. You are welcome to visit the unit before you order.',
      primaryCta: { label: 'Get a bulk quote', href: '/bulk-order#quote' },
      secondaryCta: { label: 'Contact us', href: '/contact' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

const hi = withIds('about', [
  b(
    'hero',
    {
      variant: 'image',
      size: 'compact',
      eyebrow: '{brand} के बारे में',
      title: 'गारमेंट निर्माता, जो सीधे खरीदारों के साथ काम करता है',
      subtitle:
        '{brand} {city} की एक गारमेंट निर्माण यूनिट है। हम रिटेलर, ब्रांड और संस्थानों के लिए टी-शर्ट, हुडी, ट्रैक सूट, लोअर, जैकेट और यूनिफ़ॉर्म ऑर्डर पर बनाते हैं और चुनिंदा स्टाइल सीधे ग्राहकों को भी बेचते हैं।',
      image: img('factory-floor', 'प्रोडक्शन फ़्लोर'),
      primaryCta: { label: 'हमारी फ़ैक्टरी देखें', href: '/factory' },
      secondaryCta: { label: 'बल्क कोटेशन लें', href: '/bulk-order#quote' },
    },
    { style: { background: 'ink', spacing: 'none' } },
  ),
  b('stats', { source: 'settings' }, { animation: 'counter', style: { background: 'ink', spacing: 'sm' } }),
  b(
    'image-text',
    {
      eyebrow: 'हम कौन हैं',
      title: 'कपड़े से तैयार कार्टन तक, सब ऑर्डर पर',
      body: '<p>हम निर्माता हैं, ट्रेडिंग कंपनी नहीं। ऑर्डर की कटिंग, सिलाई, फ़िनिशिंग और पैकिंग {city} में हमारी अपनी यूनिट में होती है, इसलिए क्वालिटी, मात्रा और डिलीवरी की तारीख़ सीधे हमारे हाथ में रहती है।</p><p>हम दो तरह से काम करते हैं: बिज़नेस और संस्थानों के लिए बल्क प्रोडक्शन, और इस वेबसाइट से चुनिंदा स्टाइल की सीधी बिक्री। दोनों एक ही प्रोडक्शन फ़्लोर पर बनते हैं और दोनों पर GST इनवॉइस मिलता है।</p>',
      bullets: [
        { text: 'रिटेलर और होलसेलर के लिए बल्क ऑर्डर' },
        { text: 'क्लोदिंग ब्रांड के लिए प्राइवेट लेबल' },
        { text: 'स्कूल और कॉर्पोरेट यूनिफ़ॉर्म' },
        { text: 'ग्राहकों के लिए सिंगल पीस' },
      ],
      image: img('process-4', 'सिलाई लाइन'),
      imagePosition: 'right',
      imageRatio: 'landscape',
      primaryCta: { label: 'हम क्या बनाते हैं', href: '/products' },
    },
    { animation: 'mask-reveal', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'हम किनके साथ काम करते हैं',
      title: 'जिन खरीदारों के लिए हम गारमेंट बनाते हैं',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'building',
          title: 'रिटेल दुकानें और होलसेलर',
          text: 'साइज़ सेट और रंगों के असॉर्टमेंट में रेगुलर स्टाइल, मात्रा के अनुसार कीमत।',
          link: { label: 'बल्क ऑर्डर', href: '/bulk-order' },
        },
        {
          icon: 'tag',
          title: 'क्लोदिंग ब्रांड',
          text: 'आपके टेक पैक या हमारे फ़िट से, आपके अपने लेबल के साथ प्रोडक्शन।',
          link: { label: 'प्राइवेट लेबल', href: '/private-label' },
        },
        {
          icon: 'graduation-cap',
          title: 'स्कूल और संस्थान',
          text: 'आपके रंगों में यूनिफ़ॉर्म, हाउस टी-शर्ट, ट्रैक सूट और विंटर वियर।',
          link: { label: 'यूनिफ़ॉर्म', href: '/uniforms' },
        },
        {
          icon: 'briefcase',
          title: 'कंपनियाँ और इवेंट आयोजक',
          text: 'आपके लोगो के साथ स्टाफ़ यूनिफ़ॉर्म, टीम टी-शर्ट और इवेंट वियर।',
          link: { label: 'कॉर्पोरेट यूनिफ़ॉर्म', href: '/uniforms' },
        },
        {
          icon: 'handshake',
          title: 'रीसेलर और डीलर',
          text: 'दुकानों, डिस्ट्रीब्यूटर और ऑनलाइन सेलर के लिए फ़ैक्टरी से सीधी सप्लाई।',
          link: { label: 'रीसेलर बनें', href: '/dealership' },
        },
        {
          icon: 'shopping-cart',
          title: 'व्यक्तिगत ग्राहक',
          text: 'चुनिंदा स्टाइल ऑनलाइन कैटलॉग से एक पीस में भी मिलते हैं।',
          link: { label: 'कैटलॉग से खरीदें', href: '/products' },
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'हम कैसे काम करते हैं',
      title: 'आप हमसे क्या उम्मीद कर सकते हैं',
      columns: '3',
      variant: 'lines',
      items: [
        {
          icon: 'file-text',
          title: 'पहले लिखित कोटेशन',
          text: 'प्रति पीस कीमत, GST, शिपिंग, समय और भुगतान की शर्तें उत्पादन शुरू होने से पहले लिखित में तय होती हैं।',
        },
        {
          icon: 'clipboard-check',
          title: 'बल्क से पहले आपकी मंज़ूरी',
          text: 'फ़ैब्रिक, रंग, आर्टवर्क और साइज़ पहले आप मंज़ूर करते हैं। माँगने पर सैंपल मिलता है।',
        },
        {
          icon: 'badge-check',
          title: 'पैकिंग से पहले जाँच',
          text: 'पैक करने से पहले गारमेंट का नाप, सिलाई और फ़िनिश जाँची जाती है।',
        },
        {
          icon: 'receipt',
          title: 'साफ़ काग़ज़ात',
          text: 'हर ऑर्डर पर HSN कोड सहित GST टैक्स इनवॉइस और डिस्पैच पर ट्रैकिंग की जानकारी।',
        },
        {
          icon: 'message-circle',
          title: 'फ़ैक्टरी से सीधा संपर्क',
          text: 'पूछताछ से डिलीवरी तक आप फ़ोन, WhatsApp या ई-मेल पर हमारी अपनी टीम से बात करते हैं।',
        },
        {
          icon: 'truck',
          title: 'पूरे भारत में डिलीवरी',
          text: 'पार्सल के लिए कूरियर और बल्क कार्टन के लिए ट्रांसपोर्ट।',
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'certifications',
    { eyebrow: 'सर्टिफ़िकेशन', title: 'सर्टिफ़िकेशन और रजिस्ट्रेशन' },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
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
    'cta-banner',
    {
      title: 'फ़ैक्टरी देखें, या कोटेशन से शुरुआत करें।',
      text: 'अपनी ज़रूरत बताएँ, हम लिखित कोटेशन के साथ जवाब देंगे। ऑर्डर से पहले आप यूनिट देखने भी आ सकते हैं।',
      primaryCta: { label: 'बल्क कोटेशन लें', href: '/bulk-order#quote' },
      secondaryCta: { label: 'संपर्क करें', href: '/contact' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

export const aboutPage: PageDefaults = {
  en: {
    title: 'About us',
    seoTitle: 'About {brand} – Garment Manufacturer in {city}',
    seoDescription:
      '{brand} is a garment manufacturer in {city} making t-shirts, hoodies, track suits, lowers, jackets and uniforms to order for retailers, brands, schools and companies across India.',
    blocks: en,
  },
  hi: {
    title: 'हमारे बारे में',
    seoTitle: '{brand} के बारे में – {city} में गारमेंट निर्माता',
    seoDescription:
      '{brand} {city} में गारमेंट निर्माता है। रिटेलर, ब्रांड, स्कूल और कंपनियों के लिए टी-शर्ट, हुडी, ट्रैक सूट, लोअर, जैकेट और यूनिफ़ॉर्म ऑर्डर पर बनते हैं, पूरे भारत में डिलीवरी के साथ।',
    blocks: hi,
  },
};
