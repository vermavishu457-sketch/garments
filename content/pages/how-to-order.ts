/**
 * HOW TO ORDER AND PAY — default content, English + Hindi (both are real stored
 * content, not a browser translation). Editable in Admin → Pages.
 *
 * Nothing here states a number that is a business decision (shipping charge, delivery
 * days, return window, advance %, reconciliation time, COD limit): the text points to
 * the place where the live value from Admin → Settings is shown (checkout, order page,
 * quotation, Shipping page).
 */
import { tabsSchema } from '@/components/blocks/tabs/schema';
import { b, img, withIds, type PageDefaults } from './helpers';

type Step = { icon: string; title: string; text: string };

/**
 * The retail journey has ten stages. The tabs block limits how many steps one tab may
 * hold; if the full list does not fit, the last three stages are shown as one card so
 * the block always validates (an invalid block is hidden on the live site).
 */
function fitTab(steps: Step[], mergedTail: Step): Step[] {
  const fits = tabsSchema.safeParse({ tabs: [{ label: '-', steps }] }).success;
  return fits ? steps : [...steps.slice(0, 7), mergedTail];
}

/* ---- English -------------------------------------------------------------------- */

const retailStepsEn: Step[] = [
  {
    icon: 'search',
    title: 'Choose a product',
    text: 'Browse the catalog or use search. Every product page shows the fabric, GSM, photos and the price including GST.',
  },
  {
    icon: 'ruler',
    title: 'Select size and colour',
    text: 'Check the size chart on the product page, then pick your size and colour.',
  },
  {
    icon: 'shopping-cart',
    title: 'Add to cart',
    text: 'Add one or more items. You can change the quantity or remove items in the cart.',
  },
  {
    icon: 'home',
    title: 'Enter your address',
    text: 'Fill in your name, mobile number, address and pincode. We check delivery to your pincode and show the shipping charge.',
  },
  {
    icon: 'credit-card',
    title: 'Pay',
    text: 'Pay by UPI, card, netbanking or wallet. Cash on delivery appears only where it is available.',
  },
  {
    icon: 'badge-check',
    title: 'Order confirmation',
    text: 'Your order number appears on screen and you receive a confirmation message. Keep the order number for tracking.',
  },
  {
    icon: 'package',
    title: 'Production / packing',
    text: 'Ready-stock items are checked and packed. Made-to-order items are produced first; the lead time is written on the product page.',
  },
  {
    icon: 'truck',
    title: 'Dispatch',
    text: 'The parcel is handed to the courier with a GST invoice.',
  },
  {
    icon: 'map-pin',
    title: 'Tracking',
    text: 'You receive a tracking number. Check where the parcel is at any time on the Track Order page.',
  },
  {
    icon: 'clipboard-check',
    title: 'Delivery',
    text: 'The courier delivers to your address. Check the parcel and contact us if anything is wrong.',
  },
];

const retailTailEn: Step = {
  icon: 'truck',
  title: 'Dispatch, tracking and delivery',
  text: 'The parcel leaves by courier with a GST invoice. You receive a tracking number for the Track Order page, and the courier delivers to your address.',
};

const bulkStepsEn: Step[] = [
  {
    icon: 'file-text',
    title: 'Request a quote',
    text: 'Fill in the quote form: products, quantity for each size and colour, and any logo, label or packaging you need.',
  },
  {
    icon: 'receipt',
    title: 'Receive the quotation',
    text: 'We send a written quotation with the price per piece, GST, shipping, lead time and payment terms.',
  },
  {
    icon: 'shirt',
    title: 'Sample (optional)',
    text: 'Want to check fabric and fit first? Order a sample. The sample terms are written on the quotation.',
  },
  {
    icon: 'wallet',
    title: 'Accept and pay the advance',
    text: 'Accept the quotation online and pay the advance by UPI, card, netbanking or bank transfer. The advance amount is shown on the quotation.',
  },
  {
    icon: 'factory',
    title: 'Production',
    text: 'Production starts once the advance is received. You can follow the status in your account.',
  },
  {
    icon: 'banknote',
    title: 'Pay the balance',
    text: 'When the order is ready we ask for the balance amount. It is paid before dispatch.',
  },
  {
    icon: 'truck',
    title: 'Dispatch',
    text: 'The goods leave by courier or transport with a GST invoice and a tracking or LR number.',
  },
];

const en = withIds('how-to-order', [
  b(
    'heading',
    {
      eyebrow: 'Help',
      title: 'How to order and pay',
      text: 'There are two ways to buy from {brand}: single pieces from the website, or a bulk order for your shop or business with a written quotation. Both are explained step by step on this page.',
      level: 'h1',
      showUpdated: true,
    },
    { style: { spacing: 'sm' } },
  ),
  b(
    'tabs',
    {
      eyebrow: 'Step by step',
      title: 'Choose how you want to buy',
      tabs: [
        {
          label: 'Buy for myself',
          intro: 'For one piece or a few pieces, paid online and delivered to your address.',
          steps: fitTab(retailStepsEn, retailTailEn),
          cta: { label: 'Browse products', href: '/products' },
        },
        {
          label: 'Bulk order for my shop / business',
          intro:
            'For retailers, wholesalers, brands, schools and companies. The price per piece depends on the quantity, so every bulk order starts with a quotation.',
          steps: bulkStepsEn,
          cta: { label: 'Request a bulk quote', href: '/bulk-order#quote' },
        },
      ],
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'Payment methods',
      title: 'Ways to pay',
      intro:
        'Online payments are processed by a secure payment gateway. Your card number, UPI PIN and bank password are entered there and are never stored by us.',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'qr-code',
          title: 'UPI',
          text: 'Pay from any UPI app such as PhonePe, Google Pay, Paytm or BHIM. Scan the QR code or approve the payment request in your app.',
        },
        {
          icon: 'credit-card',
          title: 'Debit and credit cards',
          text: 'Enter your card details on the payment page and confirm with the OTP sent by your bank.',
        },
        {
          icon: 'building',
          title: 'Netbanking',
          text: 'Choose your bank, log in to your netbanking and approve the payment.',
        },
        {
          icon: 'wallet',
          title: 'Wallets',
          text: 'Pay from a supported mobile wallet. The wallets available are listed on the payment page.',
        },
        {
          icon: 'banknote',
          title: 'Bank transfer (NEFT / RTGS / IMPS)',
          text: 'Mostly used for bulk orders. Our account details are shown at checkout and on your proforma invoice. After the transfer, enter the UTR number on the order page so we can verify it.',
        },
        {
          icon: 'indian-rupee',
          title: 'Cash on delivery (where available)',
          text: 'Offered on retail orders only. If your pincode and order qualify, COD appears as an option at checkout.',
        },
      ],
      cta: { label: 'More about payments', href: '/payments' },
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'rich-text',
    {
      width: 'narrow',
      html: [
        '<h2>If a payment fails or the order shows “pending”</h2>',
        '<ul>',
        '<li><strong>Payment failed and no money was deducted:</strong> open the order page and pay again, or choose another payment method.</li>',
        '<li><strong>Money was deducted but the order shows “payment pending”:</strong> please do not pay a second time straight away. We reconcile automatically with the payment gateway, and the order updates on its own once the payment is confirmed.</li>',
        '<li><strong>Still pending after the time shown on your order page:</strong> contact support on WhatsApp or by phone with your order number. If the payment never reached us, your bank returns the amount to the same account or card.</li>',
        '<li><strong>Bank transfer:</strong> the order shows “awaiting verification” until our accounts team matches your UTR number with the bank statement.</li>',
        '</ul>',
      ].join(''),
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'After you order',
      title: 'Delivery, tracking and returns',
      columns: '2',
      variant: 'lines',
      items: [
        {
          icon: 'clock',
          title: 'Delivery time by region',
          text: 'Delivery time depends on your region and pincode. The estimated delivery date is shown at checkout before you pay. Made-to-order items and bulk orders add the production lead time.',
          link: { label: 'Delivery times', href: '/shipping' },
        },
        {
          icon: 'indian-rupee',
          title: 'Shipping charges',
          text: 'The shipping charge for your order is calculated at checkout and shown before you pay. On a bulk quotation, shipping is listed as a separate line.',
          link: { label: 'Shipping page', href: '/shipping' },
        },
        {
          icon: 'map-pin',
          title: 'How tracking works',
          text: 'After dispatch you receive a tracking number. Enter your order number and mobile number on the Track Order page, or sign in and open My Orders.',
          link: { label: 'Track your order', href: '/track' },
        },
        {
          icon: 'rotate-ccw',
          title: 'Returns, exchange and refunds',
          text: 'Ready-stock retail items can be returned or exchanged within the return window shown at checkout and on your order page. Custom and bulk orders are made to order and cannot be returned, except for manufacturing defects. Refunds go back to the original payment method.',
          link: { label: 'Returns policy', href: '/returns' },
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'video',
    {
      eyebrow: 'Explainer',
      title: 'Watch how ordering works',
      intro: 'A short video of both order journeys, with captions in English and Hindi.',
      source: 'file',
      // Empty on purpose: the section appears once a video is uploaded in Admin → Pages.
      url: '',
      poster: img('factory-floor', 'How to order explainer video'),
      captionsEn: '',
      captionsHi: '',
      transcript:
        'Buying for yourself: choose a product, select your size and colour, add it to the cart, enter your address and pay. You receive an order confirmation. We pack the order and dispatch it, you receive a tracking number, and the courier delivers the parcel.\n\nBulk order for a shop or business: request a quote and receive a written quotation. Order a sample if you want one. Accept the quotation and pay the advance. We produce the order, you pay the balance, and we dispatch the goods.',
      desktopOnly: true,
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'FAQ',
      title: 'Questions about ordering and payment',
      source: 'library',
      scope: 'how-to-order',
      limit: 12,
      cta: { label: 'Bulk order questions', href: '/bulk-order' },
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'Need help with an order?',
      text: 'Message us on WhatsApp or call us during working hours. Keep your order number ready if you have one.',
      primaryCta: { label: 'Contact us', href: '/contact' },
      showWhatsApp: true,
      showPhone: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

/* ---- Hindi ---------------------------------------------------------------------- */

const retailStepsHi: Step[] = [
  {
    icon: 'search',
    title: 'प्रोडक्ट चुनें',
    text: 'कैटलॉग देखें या सर्च करें। हर प्रोडक्ट पेज पर कपड़ा, GSM, फ़ोटो और GST सहित कीमत दी गई है।',
  },
  {
    icon: 'ruler',
    title: 'साइज़ और रंग चुनें',
    text: 'प्रोडक्ट पेज पर साइज़ चार्ट देखें, फिर अपना साइज़ और रंग चुनें।',
  },
  {
    icon: 'shopping-cart',
    title: 'कार्ट में डालें',
    text: 'एक या ज़्यादा आइटम कार्ट में डालें। कार्ट में मात्रा बदल सकते हैं या आइटम हटा सकते हैं।',
  },
  {
    icon: 'home',
    title: 'पता भरें',
    text: 'अपना नाम, मोबाइल नंबर, पता और पिनकोड भरें। हम आपके पिनकोड पर डिलीवरी जाँचते हैं और शिपिंग चार्ज दिखाते हैं।',
  },
  {
    icon: 'credit-card',
    title: 'भुगतान करें',
    text: 'UPI, कार्ड, नेटबैंकिंग या वॉलेट से भुगतान करें। कैश ऑन डिलीवरी केवल वहीं दिखता है जहाँ यह उपलब्ध है।',
  },
  {
    icon: 'badge-check',
    title: 'ऑर्डर कन्फ़र्मेशन',
    text: 'स्क्रीन पर आपका ऑर्डर नंबर दिखता है और कन्फ़र्मेशन मैसेज आता है। ट्रैकिंग के लिए ऑर्डर नंबर संभालकर रखें।',
  },
  {
    icon: 'package',
    title: 'उत्पादन / पैकिंग',
    text: 'रेडी-स्टॉक आइटम जाँचकर पैक किए जाते हैं। मेड-टू-ऑर्डर आइटम पहले बनाए जाते हैं; लगने वाला समय प्रोडक्ट पेज पर लिखा होता है।',
  },
  {
    icon: 'truck',
    title: 'डिस्पैच',
    text: 'पार्सल GST इनवॉइस के साथ कूरियर को सौंप दिया जाता है।',
  },
  {
    icon: 'map-pin',
    title: 'ट्रैकिंग',
    text: 'आपको ट्रैकिंग नंबर मिलता है। ट्रैक ऑर्डर पेज पर कभी भी देखें कि पार्सल कहाँ पहुँचा है।',
  },
  {
    icon: 'clipboard-check',
    title: 'डिलीवरी',
    text: 'कूरियर आपके पते पर पार्सल पहुँचाता है। पार्सल जाँच लें और कोई गड़बड़ी हो तो हमसे संपर्क करें।',
  },
];

const retailTailHi: Step = {
  icon: 'truck',
  title: 'डिस्पैच, ट्रैकिंग और डिलीवरी',
  text: 'पार्सल GST इनवॉइस के साथ कूरियर से भेजा जाता है। आपको ट्रैकिंग नंबर मिलता है जिससे ट्रैक ऑर्डर पेज पर स्थिति देख सकते हैं, और कूरियर आपके पते पर डिलीवरी करता है।',
};

const bulkStepsHi: Step[] = [
  {
    icon: 'file-text',
    title: 'कोटेशन माँगें',
    text: 'कोटेशन फ़ॉर्म भरें: प्रोडक्ट, हर साइज़ और रंग की मात्रा, और लोगो, लेबल या पैकेजिंग की ज़रूरत।',
  },
  {
    icon: 'receipt',
    title: 'कोटेशन प्राप्त करें',
    text: 'हम लिखित कोटेशन भेजते हैं जिसमें प्रति पीस कीमत, GST, शिपिंग, लगने वाला समय और भुगतान की शर्तें होती हैं।',
  },
  {
    icon: 'shirt',
    title: 'सैंपल (वैकल्पिक)',
    text: 'पहले कपड़ा और फ़िटिंग देखना चाहते हैं? सैंपल ऑर्डर करें। सैंपल की शर्तें कोटेशन में लिखी होती हैं।',
  },
  {
    icon: 'wallet',
    title: 'स्वीकार करें और एडवांस दें',
    text: 'कोटेशन ऑनलाइन स्वीकार करें और UPI, कार्ड, नेटबैंकिंग या बैंक ट्रांसफ़र से एडवांस दें। एडवांस की राशि कोटेशन में लिखी होती है।',
  },
  {
    icon: 'factory',
    title: 'उत्पादन',
    text: 'एडवांस मिलते ही उत्पादन शुरू होता है। आप अपने अकाउंट में ऑर्डर की स्थिति देख सकते हैं।',
  },
  {
    icon: 'banknote',
    title: 'बाकी राशि का भुगतान',
    text: 'ऑर्डर तैयार होने पर हम बाकी राशि माँगते हैं। यह डिस्पैच से पहले दी जाती है।',
  },
  {
    icon: 'truck',
    title: 'डिस्पैच',
    text: 'माल GST इनवॉइस और ट्रैकिंग या LR नंबर के साथ कूरियर या ट्रांसपोर्ट से भेजा जाता है।',
  },
];

const hi = withIds('how-to-order', [
  b(
    'heading',
    {
      eyebrow: 'सहायता',
      title: 'ऑर्डर और भुगतान कैसे करें',
      text: '{brand} से खरीदने के दो तरीके हैं: वेबसाइट से एक-दो पीस खरीदना, या अपनी दुकान या बिज़नेस के लिए लिखित कोटेशन के साथ बल्क ऑर्डर देना। दोनों तरीके इस पेज पर स्टेप-बाय-स्टेप समझाए गए हैं।',
      level: 'h1',
      showUpdated: true,
    },
    { style: { spacing: 'sm' } },
  ),
  b(
    'tabs',
    {
      eyebrow: 'स्टेप-बाय-स्टेप',
      title: 'चुनें कि आप कैसे खरीदना चाहते हैं',
      tabs: [
        {
          label: 'अपने लिए खरीदें',
          intro: 'एक या कुछ पीस के लिए: ऑनलाइन भुगतान करें और सामान आपके पते पर पहुँचेगा।',
          steps: fitTab(retailStepsHi, retailTailHi),
          cta: { label: 'प्रोडक्ट देखें', href: '/products' },
        },
        {
          label: 'दुकान / बिज़नेस के लिए बल्क ऑर्डर',
          intro:
            'रिटेलर, होलसेलर, ब्रांड, स्कूल और कंपनियों के लिए। प्रति पीस कीमत मात्रा पर निर्भर करती है, इसलिए हर बल्क ऑर्डर कोटेशन से शुरू होता है।',
          steps: bulkStepsHi,
          cta: { label: 'बल्क कोटेशन माँगें', href: '/bulk-order#quote' },
        },
      ],
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'भुगतान के तरीके',
      title: 'भुगतान कैसे कर सकते हैं',
      intro:
        'ऑनलाइन भुगतान सुरक्षित पेमेंट गेटवे से होता है। आपका कार्ड नंबर, UPI पिन और बैंक पासवर्ड वहीं डाले जाते हैं; हम इन्हें कभी सेव नहीं करते।',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'qr-code',
          title: 'UPI',
          text: 'PhonePe, Google Pay, Paytm या BHIM जैसे किसी भी UPI ऐप से भुगतान करें। QR कोड स्कैन करें या अपने ऐप में पेमेंट रिक्वेस्ट मंज़ूर करें।',
        },
        {
          icon: 'credit-card',
          title: 'डेबिट और क्रेडिट कार्ड',
          text: 'पेमेंट पेज पर कार्ड की जानकारी भरें और बैंक से आए OTP से पुष्टि करें।',
        },
        {
          icon: 'building',
          title: 'नेटबैंकिंग',
          text: 'अपना बैंक चुनें, नेटबैंकिंग में लॉग-इन करें और भुगतान मंज़ूर करें।',
        },
        {
          icon: 'wallet',
          title: 'वॉलेट',
          text: 'सपोर्टेड मोबाइल वॉलेट से भुगतान करें। उपलब्ध वॉलेट पेमेंट पेज पर दिखते हैं।',
        },
        {
          icon: 'banknote',
          title: 'बैंक ट्रांसफ़र (NEFT / RTGS / IMPS)',
          text: 'ज़्यादातर बल्क ऑर्डर के लिए। हमारे खाते की जानकारी चेकआउट पर और आपके प्रोफ़ॉर्मा इनवॉइस में दी जाती है। ट्रांसफ़र के बाद ऑर्डर पेज पर UTR नंबर डालें ताकि हम भुगतान की पुष्टि कर सकें।',
        },
        {
          icon: 'indian-rupee',
          title: 'कैश ऑन डिलीवरी (जहाँ उपलब्ध हो)',
          text: 'केवल रिटेल ऑर्डर पर। आपका पिनकोड और ऑर्डर पात्र हो तो चेकआउट पर COD का विकल्प दिखता है।',
        },
      ],
      cta: { label: 'भुगतान के बारे में और जानें', href: '/payments' },
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'rich-text',
    {
      width: 'narrow',
      html: [
        '<h2>पेमेंट फ़ेल हो जाए या ऑर्डर “पेंडिंग” दिखे तो क्या करें</h2>',
        '<ul>',
        '<li><strong>पेमेंट फ़ेल हुआ और पैसे नहीं कटे:</strong> ऑर्डर पेज खोलकर दोबारा भुगतान करें या भुगतान का दूसरा तरीका चुनें।</li>',
        '<li><strong>पैसे कट गए लेकिन ऑर्डर “पेमेंट पेंडिंग” दिखा रहा है:</strong> कृपया तुरंत दोबारा भुगतान न करें। हम पेमेंट गेटवे से अपने-आप मिलान करते हैं और भुगतान की पुष्टि होते ही ऑर्डर खुद अपडेट हो जाता है।</li>',
        '<li><strong>ऑर्डर पेज पर बताए गए समय के बाद भी पेंडिंग है:</strong> अपने ऑर्डर नंबर के साथ WhatsApp या फ़ोन पर सपोर्ट से संपर्क करें। अगर भुगतान हम तक पहुँचा ही नहीं है, तो बैंक वह राशि उसी खाते या कार्ड में लौटा देता है।</li>',
        '<li><strong>बैंक ट्रांसफ़र:</strong> जब तक हमारी अकाउंट्स टीम आपके UTR नंबर का बैंक स्टेटमेंट से मिलान नहीं कर लेती, ऑर्डर “वेरिफ़िकेशन बाकी” दिखाता है।</li>',
        '</ul>',
      ].join(''),
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'ऑर्डर के बाद',
      title: 'डिलीवरी, ट्रैकिंग और रिटर्न',
      columns: '2',
      variant: 'lines',
      items: [
        {
          icon: 'clock',
          title: 'क्षेत्र के अनुसार डिलीवरी का समय',
          text: 'डिलीवरी का समय आपके क्षेत्र और पिनकोड पर निर्भर करता है। अनुमानित डिलीवरी तारीख भुगतान से पहले चेकआउट पर दिखाई जाती है। मेड-टू-ऑर्डर और बल्क ऑर्डर में उत्पादन का समय अलग से जुड़ता है।',
          link: { label: 'डिलीवरी का समय', href: '/shipping' },
        },
        {
          icon: 'indian-rupee',
          title: 'शिपिंग चार्ज',
          text: 'आपके ऑर्डर का शिपिंग चार्ज चेकआउट पर गिना जाता है और भुगतान से पहले दिखाया जाता है। बल्क कोटेशन में शिपिंग अलग लाइन में लिखी होती है।',
          link: { label: 'शिपिंग पेज', href: '/shipping' },
        },
        {
          icon: 'map-pin',
          title: 'ट्रैकिंग कैसे काम करती है',
          text: 'डिस्पैच के बाद आपको ट्रैकिंग नंबर मिलता है। ट्रैक ऑर्डर पेज पर अपना ऑर्डर नंबर और मोबाइल नंबर डालें, या लॉग-इन करके “मेरे ऑर्डर” खोलें।',
          link: { label: 'ऑर्डर ट्रैक करें', href: '/track' },
        },
        {
          icon: 'rotate-ccw',
          title: 'रिटर्न, एक्सचेंज और रिफ़ंड',
          text: 'रेडी-स्टॉक रिटेल आइटम चेकआउट और ऑर्डर पेज पर दिखाई गई रिटर्न अवधि के भीतर लौटाए या बदले जा सकते हैं। कस्टम और बल्क ऑर्डर ऑर्डर पर बनते हैं, इसलिए मैन्युफ़ैक्चरिंग डिफ़ेक्ट को छोड़कर वापस नहीं होते। रिफ़ंड उसी तरीके से लौटता है जिससे भुगतान किया गया था।',
          link: { label: 'रिटर्न पॉलिसी', href: '/returns' },
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'video',
    {
      eyebrow: 'वीडियो',
      title: 'देखें: ऑर्डर कैसे होता है',
      intro: 'दोनों तरह के ऑर्डर का छोटा वीडियो, हिन्दी और अंग्रेज़ी कैप्शन के साथ।',
      source: 'file',
      url: '',
      poster: img('factory-floor', 'ऑर्डर कैसे करें – वीडियो'),
      captionsEn: '',
      captionsHi: '',
      transcript:
        'अपने लिए खरीदना: प्रोडक्ट चुनें, साइज़ और रंग चुनें, कार्ट में डालें, पता भरें और भुगतान करें। आपको ऑर्डर कन्फ़र्मेशन मिलता है। हम ऑर्डर पैक करके डिस्पैच करते हैं, आपको ट्रैकिंग नंबर मिलता है और कूरियर पार्सल पहुँचा देता है।\n\nदुकान या बिज़नेस के लिए बल्क ऑर्डर: कोटेशन माँगें और लिखित कोटेशन प्राप्त करें। चाहें तो सैंपल मँगवाएँ। कोटेशन स्वीकार करें और एडवांस दें। हम ऑर्डर तैयार करते हैं, आप बाकी राशि देते हैं और हम माल डिस्पैच कर देते हैं।',
      desktopOnly: true,
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'सवाल-जवाब',
      title: 'ऑर्डर और भुगतान से जुड़े सवाल',
      source: 'library',
      scope: 'how-to-order',
      limit: 12,
      cta: { label: 'बल्क ऑर्डर के सवाल', href: '/bulk-order' },
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'ऑर्डर में मदद चाहिए?',
      text: 'हमें WhatsApp पर मैसेज करें या काम के समय में कॉल करें। ऑर्डर नंबर हो तो साथ रखें।',
      primaryCta: { label: 'संपर्क करें', href: '/contact' },
      showWhatsApp: true,
      showPhone: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

/** Default content for /how-to-order. Editable in Admin → Pages. */
export const howToOrderPage: PageDefaults = {
  en: {
    title: 'How to order and pay',
    seoTitle: 'How to Order and Pay – Retail and Bulk Orders | {brand}',
    seoDescription:
      'Step-by-step guide to ordering from {brand}: buying single pieces online, placing a bulk order with a quotation, payment methods (UPI, cards, netbanking, bank transfer, COD), delivery, tracking and returns.',
    blocks: en,
  },
  hi: {
    title: 'ऑर्डर और भुगतान कैसे करें',
    seoTitle: 'ऑर्डर और भुगतान कैसे करें – रिटेल और बल्क ऑर्डर | {brand}',
    seoDescription:
      '{brand} से ऑर्डर करने की पूरी जानकारी: वेबसाइट से एक पीस खरीदना, कोटेशन के साथ बल्क ऑर्डर, भुगतान के तरीके (UPI, कार्ड, नेटबैंकिंग, बैंक ट्रांसफ़र, COD), डिलीवरी, ट्रैकिंग और रिटर्न।',
    blocks: hi,
  },
};
