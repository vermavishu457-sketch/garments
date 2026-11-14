/**
 * PRIVATE LABEL / OEM — default content. Editable in Admin → Pages.
 * Business decisions (minimum quantity for customization, setup charges, sample
 * charges, who owns patterns, exclusivity) are NOT stated as facts here: the copy says
 * they are confirmed on the quotation. The MOQ table is read live from the catalog.
 * Review every "we …" sentence against docs/CONTENT-CHECKLIST.md.
 */
import { b, img, withIds, type PageDefaults } from './helpers';

const en = withIds('private-label', [
  b(
    'hero',
    {
      variant: 'image',
      size: 'compact',
      eyebrow: 'Private label / OEM',
      title: 'Your brand, made in our factory',
      subtitle:
        'We manufacture garments under your label: your choice of fabric and fit, your logo, your labels, tags and packaging. You build the brand; we handle production.',
      image: img('private-label', 'Woven labels and hang tags'),
      primaryCta: { label: 'Request a private label quote', href: '/bulk-order#quote' },
      secondaryCta: { label: 'How it works', href: '#process' },
    },
    { style: { background: 'ink', spacing: 'none' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'What we can customise',
      title: 'Everything a buyer sees can carry your brand',
      columns: '4',
      variant: 'lines',
      items: [
        {
          icon: 'printer',
          title: 'Logo printing',
          text: 'The print method is chosen for your artwork, fabric and quantity, and named on the quotation.',
        },
        {
          icon: 'needle',
          title: 'Logo embroidery',
          text: 'Embroidered from your logo file after a one-time digitising step.',
        },
        {
          icon: 'tag',
          title: 'Woven neck labels',
          text: 'Your brand label stitched at the neck, with the size on the label or a separate tab.',
        },
        { icon: 'tags', title: 'Hang tags', text: 'Printed tags to your design, attached to every piece.' },
        {
          icon: 'package',
          title: 'Custom packaging',
          text: 'Polybags, stickers and carton marking to your instructions.',
        },
        {
          icon: 'file-text',
          title: 'Size and wash-care labels',
          text: 'Size, fibre content and wash-care labels to your specification.',
        },
        {
          icon: 'palette',
          title: 'Fabric and colour',
          text: 'Pick fabric, GSM and colour from our range, or ask us to source to your specification.',
        },
        {
          icon: 'ruler',
          title: 'Fit and pattern',
          text: 'Use one of our standard fits, or send a tech pack or reference sample for your own pattern.',
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'steps',
    {
      eyebrow: 'Process',
      title: 'How private label production works',
      intro: 'Six steps from your brief to cartons carrying your brand.',
      layout: 'row',
      howToSchema: true,
      steps: [
        {
          icon: 'file-text',
          title: 'Share your brief',
          text: 'Send a tech pack, a reference sample or product links, with quantities per size and colour.',
        },
        {
          icon: 'receipt',
          title: 'Get a written quotation',
          text: 'Price per piece, setup charges, minimum quantity for your customization, lead time and payment terms.',
        },
        {
          icon: 'pen-tool',
          title: 'Approve artwork and sample',
          text: 'We send a mock-up for approval. A physical sample can be made before bulk production.',
        },
        {
          icon: 'wallet',
          title: 'Confirm with an advance',
          text: 'Production is scheduled once you accept the quotation and the advance is received.',
        },
        {
          icon: 'clipboard-check',
          title: 'Bulk production and checks',
          text: 'Garments are produced to the approved sample and checked before packing.',
        },
        {
          icon: 'truck',
          title: 'Dispatch under your brand',
          text: 'Packed with your labels and tags, and dispatched with a GST invoice and tracking details.',
        },
      ],
      cta: { label: 'Start with a quote', href: '/bulk-order#quote' },
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md', anchor: 'process' } },
  ),
  b(
    'pricing-table',
    {
      eyebrow: 'MOQ & lead time',
      title: 'Minimum quantities by category',
      intro:
        'Each product has a minimum order quantity, and customization has its own minimum per design. Both are confirmed on your quotation.',
      source: 'categories',
      note: 'Setup charges, such as print screens, embroidery digitising and minimums for labels and tags, are listed separately on the quotation.',
      cta: { label: 'Bulk order process', href: '/bulk-order' },
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'image-text',
    {
      eyebrow: 'Artwork approval',
      title: 'Nothing is produced until you approve it',
      body: '<p>Send your artwork as a vector file (AI, EPS, PDF or SVG) or the highest-resolution image you have. We prepare a mock-up showing size, position and colours on the garment.</p><p>Bulk printing or embroidery starts only after you approve the mock-up in writing. Changes requested after approval can affect cost and delivery date, so we confirm them with you first.</p>',
      bullets: [
        { text: 'Vector artwork preferred' },
        { text: 'Mock-up with size and placement' },
        { text: 'Written approval before bulk' },
        { text: 'Colours matched as closely as the method allows' },
      ],
      image: img('process-2', 'Artwork and pattern preparation'),
      imagePosition: 'right',
      imageRatio: 'landscape',
    },
    { animation: 'mask-reveal', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'Designs and ownership',
      title: 'Your designs stay yours',
      intro:
        'The points below are our starting position. The terms that apply to your order are written on your quotation.',
      columns: '2',
      variant: 'cards',
      items: [
        {
          icon: 'shield-check',
          title: 'Artwork you supply remains your property',
          text: 'Logos, artwork and designs you send are used only to produce your order.',
        },
        {
          icon: 'tag',
          title: 'Your label is supplied only to you',
          text: 'Garments carrying your branding are not sold to other buyers.',
        },
        {
          icon: 'file-text',
          title: 'Anything more is confirmed in writing',
          text: 'Ownership of patterns we develop for you, exclusivity of a style or colour, and confidentiality are agreed on the quotation.',
        },
        {
          icon: 'badge-check',
          title: 'You confirm the right to use your artwork',
          text: 'Please make sure you own, or are licensed to use, the logos and designs you ask us to reproduce.',
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'FAQ',
      title: 'Private label questions',
      source: 'custom',
      items: [
        {
          question: 'What is the minimum quantity for private label?',
          answer:
            'There is a minimum order quantity per product and a minimum per design for customization. Both are shown on the product pages and confirmed on your quotation.',
        },
        {
          question: 'Can I get a sample before the bulk order?',
          answer:
            'Yes, a sample can be made before bulk production. Sample charges, and whether they are adjusted against your order, are stated on the quotation.',
        },
        {
          question: 'Which file format do you need for my logo?',
          answer:
            'A vector file (AI, EPS, PDF or SVG) gives the best result. If you only have an image, send the highest resolution you have and we will tell you whether it can be used.',
        },
        {
          question: 'Are there setup charges?',
          answer:
            'Some customization has one-time setup costs, for example print screens or embroidery digitising. They are listed separately on the quotation.',
        },
        {
          question: 'Who owns the designs?',
          answer:
            'Artwork and logos you supply remain yours. Any further terms, such as exclusivity of a style, are agreed in writing on the quotation.',
        },
        {
          question: 'Can you make a completely new style from my design?',
          answer:
            'Send us a tech pack or a reference sample. We will confirm whether we can make it, the minimum quantity and the development time.',
        },
      ],
      cta: { label: 'How to order & pay', href: '/how-to-order' },
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'Ready to put your label on it?',
      text: 'Send your brief with quantities per size and colour. We reply with a written quotation.',
      primaryCta: { label: 'Request a quote', href: '/bulk-order#quote' },
      secondaryCta: { label: 'Download catalog', href: '/catalog' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

const hi = withIds('private-label', [
  b(
    'hero',
    {
      variant: 'image',
      size: 'compact',
      eyebrow: 'प्राइवेट लेबल / OEM',
      title: 'आपका ब्रांड, हमारी फ़ैक्टरी में तैयार',
      subtitle:
        'हम आपके लेबल के साथ गारमेंट बनाते हैं: फ़ैब्रिक और फ़िट आपकी पसंद का, लोगो, लेबल, टैग और पैकेजिंग आपकी। ब्रांड आप बनाइए, प्रोडक्शन हम सँभालेंगे।',
      image: img('private-label', 'वोवन लेबल और हैंग टैग'),
      primaryCta: { label: 'प्राइवेट लेबल कोटेशन माँगें', href: '/bulk-order#quote' },
      secondaryCta: { label: 'यह कैसे होता है', href: '#process' },
    },
    { style: { background: 'ink', spacing: 'none' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'क्या-क्या कस्टमाइज़ हो सकता है',
      title: 'खरीदार को जो भी दिखता है, उस पर आपका ब्रांड',
      columns: '4',
      variant: 'lines',
      items: [
        {
          icon: 'printer',
          title: 'लोगो प्रिंटिंग',
          text: 'प्रिंट का तरीक़ा आपके आर्टवर्क, फ़ैब्रिक और मात्रा के अनुसार चुना जाता है और कोटेशन में लिखा जाता है।',
        },
        {
          icon: 'needle',
          title: 'लोगो एम्ब्रॉयडरी',
          text: 'आपकी लोगो फ़ाइल से एक बार डिजिटाइज़िंग के बाद एम्ब्रॉयडरी।',
        },
        {
          icon: 'tag',
          title: 'वोवन नेक लेबल',
          text: 'गले पर आपका ब्रांड लेबल; साइज़ उसी लेबल पर या अलग टैब पर।',
        },
        { icon: 'tags', title: 'हैंग टैग', text: 'आपके डिज़ाइन के प्रिंटेड टैग, हर पीस पर लगे हुए।' },
        {
          icon: 'package',
          title: 'कस्टम पैकेजिंग',
          text: 'आपके निर्देश के अनुसार पॉलीबैग, स्टिकर और कार्टन मार्किंग।',
        },
        {
          icon: 'file-text',
          title: 'साइज़ और वॉश-केयर लेबल',
          text: 'आपकी ज़रूरत के अनुसार साइज़, फ़ाइबर और वॉश-केयर लेबल।',
        },
        {
          icon: 'palette',
          title: 'फ़ैब्रिक और रंग',
          text: 'हमारी रेंज से फ़ैब्रिक, GSM और रंग चुनें, या अपनी ज़रूरत के अनुसार मँगवाने को कहें।',
        },
        {
          icon: 'ruler',
          title: 'फ़िट और पैटर्न',
          text: 'हमारा स्टैंडर्ड फ़िट लें, या अपने पैटर्न के लिए टेक पैक या रेफ़रेंस सैंपल भेजें।',
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'steps',
    {
      eyebrow: 'प्रक्रिया',
      title: 'प्राइवेट लेबल प्रोडक्शन कैसे होता है',
      intro: 'आपकी ब्रीफ़ से आपके ब्रांड वाले कार्टन तक, छह चरण।',
      layout: 'row',
      howToSchema: true,
      steps: [
        {
          icon: 'file-text',
          title: 'अपनी ब्रीफ़ भेजें',
          text: 'टेक पैक, रेफ़रेंस सैंपल या प्रोडक्ट लिंक भेजें, साथ में साइज़ और रंग के अनुसार मात्रा।',
        },
        {
          icon: 'receipt',
          title: 'लिखित कोटेशन पाएँ',
          text: 'प्रति पीस कीमत, सेटअप चार्ज, आपके कस्टमाइज़ेशन की न्यूनतम मात्रा, समय और भुगतान की शर्तें।',
        },
        {
          icon: 'pen-tool',
          title: 'आर्टवर्क और सैंपल मंज़ूर करें',
          text: 'हम मंज़ूरी के लिए मॉक-अप भेजते हैं। बल्क प्रोडक्शन से पहले सैंपल भी बन सकता है।',
        },
        {
          icon: 'wallet',
          title: 'एडवांस देकर कन्फ़र्म करें',
          text: 'कोटेशन स्वीकार होने और एडवांस मिलने के बाद प्रोडक्शन शेड्यूल होता है।',
        },
        {
          icon: 'clipboard-check',
          title: 'बल्क प्रोडक्शन और जाँच',
          text: 'गारमेंट मंज़ूर किए गए सैंपल के अनुसार बनते हैं और पैकिंग से पहले जाँचे जाते हैं।',
        },
        {
          icon: 'truck',
          title: 'आपके ब्रांड के साथ डिस्पैच',
          text: 'आपके लेबल और टैग के साथ पैक होकर GST इनवॉइस और ट्रैकिंग के साथ भेजे जाते हैं।',
        },
      ],
      cta: { label: 'कोटेशन से शुरू करें', href: '/bulk-order#quote' },
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md', anchor: 'process' } },
  ),
  b(
    'pricing-table',
    {
      eyebrow: 'MOQ और समय',
      title: 'कैटेगरी के अनुसार न्यूनतम मात्रा',
      intro:
        'हर प्रोडक्ट की एक न्यूनतम ऑर्डर मात्रा है और कस्टमाइज़ेशन की प्रति डिज़ाइन अपनी न्यूनतम मात्रा है। दोनों आपके कोटेशन में कन्फ़र्म की जाती हैं।',
      source: 'categories',
      note: 'प्रिंट स्क्रीन, एम्ब्रॉयडरी डिजिटाइज़िंग और लेबल व टैग की न्यूनतम मात्रा जैसे सेटअप चार्ज कोटेशन में अलग से लिखे जाते हैं।',
      cta: { label: 'बल्क ऑर्डर प्रक्रिया', href: '/bulk-order' },
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'image-text',
    {
      eyebrow: 'आर्टवर्क की मंज़ूरी',
      title: 'आपकी मंज़ूरी के बिना कुछ नहीं बनता',
      body: '<p>अपना आर्टवर्क वेक्टर फ़ाइल (AI, EPS, PDF या SVG) में भेजें, या आपके पास जो सबसे अच्छी क्वालिटी की इमेज हो वह भेजें। हम गारमेंट पर साइज़, जगह और रंग दिखाता हुआ मॉक-अप तैयार करते हैं।</p><p>बल्क प्रिंटिंग या एम्ब्रॉयडरी तभी शुरू होती है जब आप मॉक-अप को लिखित में मंज़ूर कर दें। मंज़ूरी के बाद माँगे गए बदलाव से कीमत और डिलीवरी की तारीख़ बदल सकती है, इसलिए हम पहले आपसे कन्फ़र्म करते हैं।</p>',
      bullets: [
        { text: 'वेक्टर आर्टवर्क बेहतर रहता है' },
        { text: 'साइज़ और जगह के साथ मॉक-अप' },
        { text: 'बल्क से पहले लिखित मंज़ूरी' },
        { text: 'रंग उतने क़रीब मिलाए जाते हैं जितना तरीक़ा अनुमति दे' },
      ],
      image: img('process-2', 'आर्टवर्क और पैटर्न की तैयारी'),
      imagePosition: 'right',
      imageRatio: 'landscape',
    },
    { animation: 'mask-reveal', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'डिज़ाइन और स्वामित्व',
      title: 'आपके डिज़ाइन आपके ही रहते हैं',
      intro: 'नीचे की बातें हमारा सामान्य तरीक़ा हैं। आपके ऑर्डर पर लागू शर्तें आपके कोटेशन में लिखी जाती हैं।',
      columns: '2',
      variant: 'cards',
      items: [
        {
          icon: 'shield-check',
          title: 'आपका भेजा आर्टवर्क आपकी संपत्ति है',
          text: 'आपके भेजे लोगो, आर्टवर्क और डिज़ाइन केवल आपका ऑर्डर बनाने के लिए इस्तेमाल होते हैं।',
        },
        {
          icon: 'tag',
          title: 'आपका लेबल सिर्फ़ आपको सप्लाई होता है',
          text: 'आपकी ब्रांडिंग वाले गारमेंट दूसरे खरीदारों को नहीं बेचे जाते।',
        },
        {
          icon: 'file-text',
          title: 'बाक़ी बातें लिखित में तय होती हैं',
          text: 'हमारे बनाए पैटर्न का स्वामित्व, किसी स्टाइल या रंग की एक्सक्लूसिविटी और गोपनीयता कोटेशन में तय की जाती है।',
        },
        {
          icon: 'badge-check',
          title: 'आर्टवर्क इस्तेमाल करने का अधिकार आपका हो',
          text: 'कृपया पक्का कर लें कि जो लोगो और डिज़ाइन आप हमसे बनवा रहे हैं, उनके आप मालिक हैं या आपके पास उनका लाइसेंस है।',
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'सवाल-जवाब',
      title: 'प्राइवेट लेबल से जुड़े सवाल',
      source: 'custom',
      items: [
        {
          question: 'प्राइवेट लेबल के लिए न्यूनतम मात्रा कितनी है?',
          answer:
            'हर प्रोडक्ट की न्यूनतम ऑर्डर मात्रा होती है और कस्टमाइज़ेशन के लिए प्रति डिज़ाइन न्यूनतम मात्रा होती है। दोनों प्रोडक्ट पेज पर दी गई हैं और आपके कोटेशन में कन्फ़र्म की जाती हैं।',
        },
        {
          question: 'क्या बल्क ऑर्डर से पहले सैंपल मिल सकता है?',
          answer:
            'हाँ, बल्क प्रोडक्शन से पहले सैंपल बनाया जा सकता है। सैंपल का चार्ज और वह ऑर्डर में एडजस्ट होगा या नहीं, यह कोटेशन में लिखा होता है।',
        },
        {
          question: 'लोगो के लिए कौन-सा फ़ाइल फ़ॉर्मेट चाहिए?',
          answer:
            'वेक्टर फ़ाइल (AI, EPS, PDF या SVG) से सबसे अच्छा नतीजा मिलता है। अगर आपके पास सिर्फ़ इमेज है तो सबसे ज़्यादा रेज़ोल्यूशन वाली भेजें, हम बता देंगे कि वह काम आएगी या नहीं।',
        },
        {
          question: 'क्या सेटअप चार्ज लगते हैं?',
          answer:
            'कुछ कस्टमाइज़ेशन में एक बार का सेटअप ख़र्च होता है, जैसे प्रिंट स्क्रीन या एम्ब्रॉयडरी डिजिटाइज़िंग। यह कोटेशन में अलग से लिखा जाता है।',
        },
        {
          question: 'डिज़ाइन का मालिक कौन होता है?',
          answer:
            'आपका भेजा आर्टवर्क और लोगो आपका ही रहता है। किसी स्टाइल की एक्सक्लूसिविटी जैसी बाक़ी शर्तें कोटेशन में लिखित रूप से तय होती हैं।',
        },
        {
          question: 'क्या आप मेरे डिज़ाइन से बिल्कुल नया स्टाइल बना सकते हैं?',
          answer:
            'हमें टेक पैक या रेफ़रेंस सैंपल भेजें। हम बताएँगे कि वह बन सकता है या नहीं, न्यूनतम मात्रा कितनी होगी और डेवलपमेंट में कितना समय लगेगा।',
        },
      ],
      cta: { label: 'ऑर्डर और भुगतान कैसे करें', href: '/how-to-order' },
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'अपना लेबल लगाने के लिए तैयार हैं?',
      text: 'साइज़ और रंग के अनुसार मात्रा के साथ अपनी ब्रीफ़ भेजें। हम लिखित कोटेशन के साथ जवाब देंगे।',
      primaryCta: { label: 'कोटेशन माँगें', href: '/bulk-order#quote' },
      secondaryCta: { label: 'कैटलॉग डाउनलोड करें', href: '/catalog' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

export const privateLabelPage: PageDefaults = {
  en: {
    title: 'Private label',
    seoTitle: 'Private Label & OEM Garment Manufacturing in {city} | {brand}',
    seoDescription:
      'Private label clothing manufacturer in {city}. {brand} produces t-shirts, hoodies, track suits and more under your brand with logo printing, embroidery, woven labels, hang tags and custom packaging.',
    blocks: en,
  },
  hi: {
    title: 'प्राइवेट लेबल',
    seoTitle: '{city} में प्राइवेट लेबल और OEM गारमेंट निर्माण | {brand}',
    seoDescription:
      '{city} में प्राइवेट लेबल क्लोदिंग निर्माता। {brand} आपके ब्रांड के साथ टी-शर्ट, हुडी, ट्रैक सूट आदि बनाता है: लोगो प्रिंटिंग, एम्ब्रॉयडरी, वोवन लेबल, हैंग टैग और कस्टम पैकेजिंग।',
    blocks: hi,
  },
};
