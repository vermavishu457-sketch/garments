/**
 * BULK ORDER — default content for /bulk-order (en + hi). Editable in Admin → Pages.
 *
 * The page explains the 10-step B2B journey and ends in the RFQ form. Business
 * decisions (advance %, quotation validity, sample charge, MOQ, prices) are NOT
 * written here: they live in Site settings / the catalog and are shown on the
 * quotation. The tier-price table is a clearly labelled EXAMPLE for the admin to
 * replace with real figures.
 */
import { b, img, withIds, type PageDefaults } from './helpers';

const en = withIds('bulk-order', [
  b(
    'hero',
    {
      variant: 'image',
      size: 'compact',
      eyebrow: 'Bulk orders',
      title: 'Bulk orders, direct from the factory',
      subtitle:
        'For retailers, wholesalers, brands, schools and companies. Send your requirement, get a written quotation, approve it online and follow production until dispatch.',
      image: img('factory-floor', 'Production floor'),
      primaryCta: { label: 'Request a quote', href: '#quote' },
      secondaryCta: { label: 'Download catalog', href: '/catalog' },
      points: [
        { text: 'Written quotation with GST breakup' },
        { text: 'MOQ shown per category' },
        { text: 'Printing, embroidery and labels' },
        { text: 'All-India dispatch with tracking' },
      ],
    },
    { style: { background: 'ink', spacing: 'none' } },
  ),
  b(
    'steps',
    {
      eyebrow: 'How it works',
      title: 'How a bulk order works, in 10 steps',
      intro:
        'From your first enquiry to delivery and reorder. You can see where your order stands at every step in your account.',
      layout: 'vertical',
      howToSchema: true,
      steps: [
        {
          icon: 'file-text',
          title: 'Send your requirement',
          text: 'Choose products, enter quantities for each size and colour, tell us the customization you need and the delivery date. Use the form on this page or WhatsApp.',
        },
        {
          icon: 'building',
          title: 'Register your business and GST number',
          text: 'Create a business account with your GST number so invoices are made in your business name. Our team approves business accounts after a short check.',
        },
        {
          icon: 'receipt',
          title: 'Receive a written quotation',
          text: 'We review the request and send a PDF quotation with price per piece, GST, shipping, lead time and payment terms. The date until which it is valid is written on the quotation.',
        },
        {
          icon: 'shirt',
          title: 'Order a sample (optional)',
          text: 'You can order a paid sample before the bulk order. The sample charge, and whether it is adjusted against your bulk order, is shown before you pay. Production starts after you approve the sample.',
        },
        {
          icon: 'clipboard-check',
          title: 'Confirm the order',
          text: 'Accept the quotation online. A proforma invoice is generated for your order immediately.',
        },
        {
          icon: 'wallet',
          title: 'Pay the advance',
          text: 'Pay the advance by UPI, card, net banking or bank transfer. The advance percentage is written on your quotation. Bank transfers are verified by our accounts team.',
        },
        {
          icon: 'scissors',
          title: 'Production',
          text: 'Cutting, stitching, finishing, quality check and packing. The current stage and progress are visible in your account.',
        },
        {
          icon: 'banknote',
          title: 'Pay the balance',
          text: 'The balance is paid before dispatch. Approved repeat buyers can request credit terms.',
        },
        {
          icon: 'truck',
          title: 'Dispatch',
          text: 'Goods leave by courier or transport with a tracking or LR number, an e-way bill where required, and a GST tax invoice.',
        },
        {
          icon: 'rotate-ccw',
          title: 'Delivery, feedback and reorder',
          text: 'Confirm delivery, share short feedback, and reorder the same specification from your account whenever you need it again.',
        },
      ],
      cta: { label: 'Request a quote', href: '#quote' },
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'pricing-table',
    {
      eyebrow: 'MOQ & lead time',
      title: 'Minimum order quantity by category',
      intro:
        'MOQ is counted per style, across all sizes and colours. Lead time starts when the order is confirmed and the advance is received.',
      source: 'categories',
      note: 'Need a smaller trial run or a faster delivery? Mention it in your request and we will tell you what is possible.',
      cta: { label: 'Browse the catalog', href: '/products' },
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'pricing-table',
    {
      eyebrow: 'Tier pricing',
      title: 'The more pieces of a style, the lower the price per piece',
      intro:
        'Tier prices apply to the total quantity of one style across all sizes and colours, and exclude GST. The table below only shows how tiers are structured.',
      source: 'custom',
      columns: [{ label: 'Quantity of one style' }, { label: 'Price per piece' }],
      rows: [
        { cells: 'Example: from MOQ up to the first slab | Example: Tier 1 price (highest)' },
        { cells: 'Example: second quantity slab | Example: Tier 2 price' },
        { cells: 'Example: third quantity slab | Example: Tier 3 price' },
        { cells: 'Example: largest quantity slab | Example: Tier 4 price (lowest)' },
      ],
      note: 'EXAMPLE ONLY, not real prices. Replace this table with your own quantity slabs and prices in Admin → Pages → Bulk order, or remove the block. Actual prices for your order are always on the quotation.',
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'Customization',
      title: 'Made with your branding',
      intro:
        'Choose what you need in the quote form and upload your artwork. We confirm placement and colours before production.',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'printer',
          title: 'Logo printing',
          text: 'Your logo or design printed on the garment. Tell us the placement, size and colours.',
        },
        {
          icon: 'needle',
          title: 'Logo embroidery',
          text: 'Embroidered logos for polos, hoodies, jackets and uniforms.',
        },
        {
          icon: 'tag',
          title: 'Woven labels',
          text: 'Neck and size labels with your brand name instead of ours.',
        },
        {
          icon: 'tags',
          title: 'Hang tags',
          text: 'Printed hang tags attached to every piece, ready for the shop floor.',
        },
        {
          icon: 'package',
          title: 'Custom packaging',
          text: 'Individual polybags, size stickers and carton packing in the ratio you specify.',
        },
        {
          icon: 'pen-tool',
          title: 'Your own design',
          text: 'Send a tech pack or a reference sample and we develop the style for you.',
          link: { label: 'Private label', href: '/private-label' },
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'Payment terms & lead time',
      title: 'Clear terms before you pay anything',
      columns: '3',
      variant: 'lines',
      items: [
        {
          icon: 'wallet',
          title: 'Advance',
          text: 'An advance confirms the order and starts production. The advance percentage is written on your quotation.',
        },
        {
          icon: 'banknote',
          title: 'Balance',
          text: 'The balance is paid before dispatch against the proforma invoice. Every payment is shown on your order page.',
        },
        {
          icon: 'qr-code',
          title: 'Ways to pay',
          text: 'UPI, cards and net banking through our payment gateway, or NEFT / RTGS / IMPS bank transfer. For transfers you submit the UTR number and we verify it.',
        },
        {
          icon: 'handshake',
          title: 'Credit terms',
          text: 'Approved repeat buyers can request credit terms. The limit and the number of days are agreed in writing.',
        },
        {
          icon: 'clock',
          title: 'Lead time',
          text: 'The standard lead time for each category is listed above and confirmed on your quotation. It starts when the advance is received.',
        },
        {
          icon: 'receipt',
          title: 'GST invoice',
          text: 'Every order is billed with a GST tax invoice: CGST + SGST or IGST, depending on the delivery state.',
        },
      ],
      cta: { label: 'How to order and pay', href: '/how-to-order' },
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'quote-form',
    {
      eyebrow: 'Request a quote',
      title: 'Tell us what you need',
      intro:
        'Six short steps. We reply with a written quotation: price per piece, GST, shipping, lead time and payment terms.',
    },
    { animation: 'fade-up', style: { anchor: 'quote', background: 'tint', spacing: 'md' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'FAQ',
      title: 'Bulk order questions',
      source: 'library',
      scope: 'bulk-order',
      limit: 12,
      cta: { label: 'How to order and pay', href: '/how-to-order' },
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'Want to see the full range first?',
      text: 'Download the product catalog with fabrics, GSM options and minimum order quantities, or talk to our sales team.',
      primaryCta: { label: 'Download catalog', href: '/catalog' },
      secondaryCta: { label: 'Browse products', href: '/products' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

const hi = withIds('bulk-order', [
  b(
    'hero',
    {
      variant: 'image',
      size: 'compact',
      eyebrow: 'बल्क ऑर्डर',
      title: 'बल्क ऑर्डर, सीधे फ़ैक्टरी से',
      subtitle:
        'रिटेलर, होलसेलर, ब्रांड, स्कूल और कंपनियों के लिए। अपनी ज़रूरत भेजें, लिखित कोटेशन पाएँ, ऑनलाइन मंज़ूरी दें और डिस्पैच तक प्रोडक्शन पर नज़र रखें।',
      image: img('factory-floor', 'प्रोडक्शन फ़्लोर'),
      primaryCta: { label: 'कोटेशन माँगें', href: '#quote' },
      secondaryCta: { label: 'कैटलॉग डाउनलोड करें', href: '/catalog' },
      points: [
        { text: 'GST ब्रेकअप के साथ लिखित कोटेशन' },
        { text: 'हर कैटेगरी का MOQ साफ़ लिखा है' },
        { text: 'प्रिंटिंग, एम्ब्रॉयडरी और लेबल' },
        { text: 'ट्रैकिंग के साथ पूरे भारत में डिस्पैच' },
      ],
    },
    { style: { background: 'ink', spacing: 'none' } },
  ),
  b(
    'steps',
    {
      eyebrow: 'प्रक्रिया',
      title: 'बल्क ऑर्डर कैसे होता है: 10 चरण',
      intro:
        'पहली पूछताछ से लेकर डिलीवरी और दोबारा ऑर्डर तक। हर चरण पर आपका ऑर्डर कहाँ है, यह आप अपने अकाउंट में देख सकते हैं।',
      layout: 'vertical',
      howToSchema: true,
      steps: [
        {
          icon: 'file-text',
          title: 'अपनी ज़रूरत भेजें',
          text: 'प्रोडक्ट चुनें, हर साइज़ और रंग की मात्रा भरें, कस्टमाइज़ेशन और डिलीवरी की तारीख़ बताएँ। इसी पेज का फ़ॉर्म भरें या WhatsApp करें।',
        },
        {
          icon: 'building',
          title: 'बिज़नेस और GST नंबर रजिस्टर करें',
          text: 'अपने GST नंबर के साथ बिज़नेस अकाउंट बनाएँ ताकि इनवॉइस आपके बिज़नेस के नाम पर बने। हमारी टीम छोटी-सी जाँच के बाद बिज़नेस अकाउंट अप्रूव करती है।',
        },
        {
          icon: 'receipt',
          title: 'लिखित कोटेशन पाएँ',
          text: 'हम आपकी रिक्वेस्ट देखकर PDF कोटेशन भेजते हैं: प्रति पीस कीमत, GST, शिपिंग, लीड टाइम और भुगतान की शर्तें। कोटेशन कब तक मान्य है, यह उसी पर लिखा होता है।',
        },
        {
          icon: 'shirt',
          title: 'सैंपल मँगवाएँ (वैकल्पिक)',
          text: 'बल्क ऑर्डर से पहले आप पेड सैंपल मँगवा सकते हैं। सैंपल चार्ज कितना है और वह बल्क ऑर्डर में एडजस्ट होगा या नहीं, यह भुगतान से पहले दिखाया जाता है। सैंपल अप्रूव होने के बाद प्रोडक्शन शुरू होता है।',
        },
        {
          icon: 'clipboard-check',
          title: 'ऑर्डर कन्फ़र्म करें',
          text: 'कोटेशन ऑनलाइन स्वीकार करें। आपके ऑर्डर का प्रोफ़ॉर्मा इनवॉइस तुरंत बन जाता है।',
        },
        {
          icon: 'wallet',
          title: 'एडवांस भुगतान करें',
          text: 'एडवांस का भुगतान UPI, कार्ड, नेट बैंकिंग या बैंक ट्रांसफ़र से करें। एडवांस कितने प्रतिशत है, यह आपके कोटेशन पर लिखा होता है। बैंक ट्रांसफ़र की जाँच हमारी अकाउंट्स टीम करती है।',
        },
        {
          icon: 'scissors',
          title: 'प्रोडक्शन',
          text: 'कटिंग, सिलाई, फ़िनिशिंग, क्वालिटी चेक और पैकिंग। काम किस चरण में है और कितना हुआ, यह आपके अकाउंट में दिखता है।',
        },
        {
          icon: 'banknote',
          title: 'बाकी भुगतान करें',
          text: 'बाकी रकम डिस्पैच से पहले दी जाती है। अप्रूव किए गए पुराने खरीदार क्रेडिट की सुविधा माँग सकते हैं।',
        },
        {
          icon: 'truck',
          title: 'डिस्पैच',
          text: 'माल कूरियर या ट्रांसपोर्ट से ट्रैकिंग या LR नंबर, ज़रूरत होने पर ई-वे बिल और GST टैक्स इनवॉइस के साथ भेजा जाता है।',
        },
        {
          icon: 'rotate-ccw',
          title: 'डिलीवरी, फ़ीडबैक और दोबारा ऑर्डर',
          text: 'डिलीवरी कन्फ़र्म करें, छोटा-सा फ़ीडबैक दें और जब भी ज़रूरत हो, अपने अकाउंट से वही ऑर्डर दोबारा करें।',
        },
      ],
      cta: { label: 'कोटेशन माँगें', href: '#quote' },
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'pricing-table',
    {
      eyebrow: 'MOQ और लीड टाइम',
      title: 'कैटेगरी के अनुसार न्यूनतम ऑर्डर मात्रा',
      intro:
        'MOQ हर स्टाइल के लिए गिना जाता है, सभी साइज़ और रंग मिलाकर। लीड टाइम ऑर्डर कन्फ़र्म होने और एडवांस मिलने के बाद शुरू होता है।',
      source: 'categories',
      note: 'छोटा ट्रायल ऑर्डर या जल्दी डिलीवरी चाहिए? अपनी रिक्वेस्ट में लिखें, हम बताएँगे कि क्या संभव है।',
      cta: { label: 'कैटलॉग देखें', href: '/products' },
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'pricing-table',
    {
      eyebrow: 'टियर प्राइसिंग',
      title: 'एक स्टाइल के जितने ज़्यादा पीस, प्रति पीस कीमत उतनी कम',
      intro:
        'टियर कीमत एक स्टाइल की कुल मात्रा (सभी साइज़ और रंग मिलाकर) पर लगती है और इसमें GST शामिल नहीं होता। नीचे की टेबल सिर्फ़ यह दिखाती है कि टियर कैसे बनते हैं।',
      source: 'custom',
      columns: [{ label: 'एक स्टाइल की मात्रा' }, { label: 'प्रति पीस कीमत' }],
      rows: [
        { cells: 'उदाहरण: MOQ से पहले स्लैब तक | उदाहरण: टियर 1 कीमत (सबसे ज़्यादा)' },
        { cells: 'उदाहरण: दूसरा मात्रा स्लैब | उदाहरण: टियर 2 कीमत' },
        { cells: 'उदाहरण: तीसरा मात्रा स्लैब | उदाहरण: टियर 3 कीमत' },
        { cells: 'उदाहरण: सबसे बड़ा मात्रा स्लैब | उदाहरण: टियर 4 कीमत (सबसे कम)' },
      ],
      note: 'यह सिर्फ़ उदाहरण है, असली कीमतें नहीं। Admin → Pages → Bulk order में इस टेबल की जगह अपने मात्रा स्लैब और कीमतें भरें, या यह ब्लॉक हटा दें। आपके ऑर्डर की असली कीमतें हमेशा कोटेशन पर होती हैं।',
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'कस्टमाइज़ेशन',
      title: 'आपकी ब्रांडिंग के साथ तैयार',
      intro: 'कोटेशन फ़ॉर्म में अपनी ज़रूरत चुनें और आर्टवर्क अपलोड करें। प्रोडक्शन से पहले हम जगह और रंग कन्फ़र्म करते हैं।',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'printer',
          title: 'लोगो प्रिंटिंग',
          text: 'आपका लोगो या डिज़ाइन कपड़े पर प्रिंट किया जाता है। जगह, साइज़ और रंग बताएँ।',
        },
        {
          icon: 'needle',
          title: 'लोगो एम्ब्रॉयडरी',
          text: 'पोलो, हुडी, जैकेट और यूनिफ़ॉर्म पर एम्ब्रॉयडरी वाला लोगो।',
        },
        {
          icon: 'tag',
          title: 'वोवन लेबल',
          text: 'हमारे नाम की जगह आपके ब्रांड नाम के नेक और साइज़ लेबल।',
        },
        {
          icon: 'tags',
          title: 'हैंग टैग',
          text: 'हर पीस पर लगे प्रिंटेड हैंग टैग, दुकान में रखने के लिए तैयार।',
        },
        {
          icon: 'package',
          title: 'कस्टम पैकेजिंग',
          text: 'अलग-अलग पॉलीबैग, साइज़ स्टिकर और आपके बताए रेशियो में कार्टन पैकिंग।',
        },
        {
          icon: 'pen-tool',
          title: 'आपका अपना डिज़ाइन',
          text: 'टेक पैक या रेफ़रेंस सैंपल भेजें, हम आपके लिए स्टाइल तैयार करेंगे।',
          link: { label: 'प्राइवेट लेबल', href: '/private-label' },
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'भुगतान की शर्तें और लीड टाइम',
      title: 'भुगतान से पहले सारी शर्तें साफ़',
      columns: '3',
      variant: 'lines',
      items: [
        {
          icon: 'wallet',
          title: 'एडवांस',
          text: 'एडवांस से ऑर्डर कन्फ़र्म होता है और प्रोडक्शन शुरू होता है। एडवांस कितने प्रतिशत है, यह आपके कोटेशन पर लिखा होता है।',
        },
        {
          icon: 'banknote',
          title: 'बाकी रकम',
          text: 'बाकी रकम प्रोफ़ॉर्मा इनवॉइस के अनुसार डिस्पैच से पहले दी जाती है। हर भुगतान आपके ऑर्डर पेज पर दिखता है।',
        },
        {
          icon: 'qr-code',
          title: 'भुगतान के तरीके',
          text: 'पेमेंट गेटवे से UPI, कार्ड और नेट बैंकिंग, या NEFT / RTGS / IMPS बैंक ट्रांसफ़र। ट्रांसफ़र के बाद आप UTR नंबर जमा करते हैं और हम उसकी जाँच करते हैं।',
        },
        {
          icon: 'handshake',
          title: 'क्रेडिट की सुविधा',
          text: 'अप्रूव किए गए पुराने खरीदार क्रेडिट की सुविधा माँग सकते हैं। लिमिट और दिनों की संख्या लिखित में तय होती है।',
        },
        {
          icon: 'clock',
          title: 'लीड टाइम',
          text: 'हर कैटेगरी का सामान्य लीड टाइम ऊपर दिया है और आपके कोटेशन पर कन्फ़र्म किया जाता है। यह एडवांस मिलने के बाद शुरू होता है।',
        },
        {
          icon: 'receipt',
          title: 'GST इनवॉइस',
          text: 'हर ऑर्डर का GST टैक्स इनवॉइस बनता है: डिलीवरी के राज्य के अनुसार CGST + SGST या IGST।',
        },
      ],
      cta: { label: 'ऑर्डर और भुगतान कैसे करें', href: '/how-to-order' },
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'quote-form',
    {
      eyebrow: 'कोटेशन माँगें',
      title: 'बताइए, आपको क्या चाहिए',
      intro: 'छह छोटे चरण। हम लिखित कोटेशन भेजते हैं: प्रति पीस कीमत, GST, शिपिंग, लीड टाइम और भुगतान की शर्तें।',
    },
    { animation: 'fade-up', style: { anchor: 'quote', background: 'tint', spacing: 'md' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'सवाल-जवाब',
      title: 'बल्क ऑर्डर से जुड़े सवाल',
      source: 'library',
      scope: 'bulk-order',
      limit: 12,
      cta: { label: 'ऑर्डर और भुगतान कैसे करें', href: '/how-to-order' },
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'पहले पूरी रेंज देखना चाहते हैं?',
      text: 'फ़ैब्रिक, GSM विकल्प और न्यूनतम ऑर्डर मात्रा वाला प्रोडक्ट कैटलॉग डाउनलोड करें, या हमारी सेल्स टीम से बात करें।',
      primaryCta: { label: 'कैटलॉग डाउनलोड करें', href: '/catalog' },
      secondaryCta: { label: 'प्रोडक्ट देखें', href: '/products' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

/** Default content for /bulk-order. Editable in Admin → Pages. */
export const bulkOrderPage: PageDefaults = {
  en: {
    title: 'Bulk orders',
    seoTitle: 'Bulk Garment Orders | MOQ, Pricing & Quote | {brand}',
    seoDescription:
      'How to place a bulk garment order with {brand}, {city}: MOQ by category, tier pricing, customization, payment terms, lead time and an online quote request form.',
    blocks: en,
  },
  hi: {
    title: 'बल्क ऑर्डर',
    seoTitle: 'बल्क गारमेंट ऑर्डर | MOQ, कीमत और कोटेशन | {brand}',
    seoDescription:
      '{brand}, {city} से बल्क गारमेंट ऑर्डर कैसे करें: कैटेगरी के अनुसार MOQ, टियर प्राइसिंग, कस्टमाइज़ेशन, भुगतान की शर्तें, लीड टाइम और ऑनलाइन कोटेशन फ़ॉर्म।',
    blocks: hi,
  },
};
