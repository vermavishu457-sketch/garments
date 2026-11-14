/**
 * UNIFORMS (school / corporate / teams) — default content. Editable in Admin → Pages.
 * MOQ and lead time are read live from the catalog (pricing-table block); nothing here
 * quotes a price, a quantity or a delivery promise. See docs/CONTENT-CHECKLIST.md.
 */
import { b, img, withIds, type PageDefaults } from './helpers';

const en = withIds('uniforms', [
  b(
    'hero',
    {
      variant: 'image',
      size: 'compact',
      eyebrow: 'Uniforms',
      title: 'School and corporate uniforms, made to order',
      subtitle:
        'T-shirts, track suits, shirts and trousers, sweatshirts and jackets in your colours, with your logo, in the sizes you need.',
      image: img('category-uniforms', 'Uniform garments'),
      primaryCta: { label: 'Get a uniform quote', href: '/bulk-order#quote' },
      secondaryCta: { label: 'View uniform products', href: '/products/uniforms' },
    },
    { style: { background: 'ink', spacing: 'none' } },
  ),
  b(
    'tabs',
    {
      eyebrow: 'Who we make for',
      title: 'Uniforms for schools, companies and teams',
      intro:
        'Choose the one closest to you. The ordering steps are the same; the garments and deadlines differ.',
      tabs: [
        {
          label: 'Schools',
          intro:
            'Daily uniforms, house t-shirts, sports kits, track suits and winter wear for schools, colleges and coaching institutes.',
          steps: [
            {
              icon: 'palette',
              title: 'Share your design',
              text: 'Send your current uniform, logo and colour references, or ask us to suggest options.',
            },
            {
              icon: 'ruler',
              title: 'Confirm sizes',
              text: 'Give us the number of pieces per size. A size set can be sent for trials before the bulk order.',
            },
            {
              icon: 'badge-check',
              title: 'Approve a sample',
              text: 'A sample is made in your fabric, colour and logo for approval.',
            },
            {
              icon: 'clock',
              title: 'Plan around reopening',
              text: 'Tell us your session start date when you ask for a quote, so the lead time can be planned around it.',
            },
          ],
          body: '<h3>What schools usually order</h3><ul><li>House and sports t-shirts in house colours</li><li>Track suits and track pants</li><li>Shirts with trousers or shorts</li><li>Sweatshirts, hoodies and jackets for winter</li></ul><p>For repeat orders, mention your earlier order number so we can match the specification. Small shade differences between dye lots are normal.</p>',
          cta: { label: 'Get a school uniform quote', href: '/bulk-order#quote' },
        },
        {
          label: 'Companies',
          intro:
            'Polo t-shirts, round-neck t-shirts, hoodies and jackets with your company logo for staff, field teams, events and promotions.',
          steps: [
            {
              icon: 'shirt',
              title: 'Pick the garment',
              text: 'Choose a style, fabric and colour from the catalog, or send a reference.',
            },
            {
              icon: 'pen-tool',
              title: 'Send your logo',
              text: 'Printing or embroidery, with a mock-up for your approval before production.',
            },
            {
              icon: 'users',
              title: 'Sizes for your team',
              text: 'Share the quantities per size. Use the size chart on the product page to collect sizes.',
            },
            {
              icon: 'receipt',
              title: 'GST invoice',
              text: 'A tax invoice in your company name with your GSTIN for input credit.',
            },
          ],
          body: '<h3>Common uses</h3><ul><li>Staff and shop-floor uniforms</li><li>Sales and delivery team t-shirts</li><li>Event, marathon and conference t-shirts</li><li>Employee welcome kits and gifting</li></ul>',
          cta: { label: 'Get a corporate uniform quote', href: '/bulk-order#quote' },
        },
        {
          label: 'Teams and events',
          intro:
            'Sports academies, clubs, hospitals, hotels, NGOs and event organisers who need one design across many sizes.',
          steps: [
            {
              icon: 'wind',
              title: 'Choose the fabric',
              text: 'Dri-fit polyester for sport and outdoor events, cotton for everyday wear.',
            },
            {
              icon: 'printer',
              title: 'Names, numbers and logos',
              text: 'Tell us what goes on the front, back and sleeves. We confirm the print method on the quotation.',
            },
            {
              icon: 'clipboard-check',
              title: 'Approve the mock-up',
              text: 'Production starts after you approve the design and the size-wise list.',
            },
            {
              icon: 'truck',
              title: 'Delivery before the date',
              text: 'Give us your event date with the enquiry so we can confirm whether it is achievable.',
            },
          ],
          body: '<p>For dated events, please enquire as early as you can. We will tell you plainly if the quantity cannot be made in the time available.</p>',
          cta: { label: 'Get a quote', href: '/bulk-order#quote' },
        },
      ],
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'Why order from the manufacturer',
      title: 'What matters in a uniform order',
      columns: '3',
      variant: 'lines',
      items: [
        {
          icon: 'layers',
          title: 'Consistent colour',
          text: 'Shade is checked against the approved sample before cutting. Tell us if the whole order must come from one dye lot.',
        },
        {
          icon: 'ruler',
          title: 'A full size range',
          text: 'The size range is listed on each product. Ask us about sizes outside it.',
        },
        {
          icon: 'needle',
          title: 'Logo printing and embroidery',
          text: 'Your crest or logo on the chest, sleeve or back, approved by you before production.',
        },
        {
          icon: 'rotate-ccw',
          title: 'Repeat orders',
          text: 'Reorder for new admissions or new joiners by quoting your earlier order.',
        },
        {
          icon: 'tags',
          title: 'Prices by quantity',
          text: 'The price per piece is quoted for your quantity, with GST shown separately.',
        },
        {
          icon: 'truck',
          title: 'Delivery across India',
          text: 'Cartons are packed size-wise and dispatched with tracking details.',
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'pricing-table',
    {
      eyebrow: 'MOQ & lead time',
      title: 'Minimum quantities and lead times',
      intro: 'Taken from our catalog. The figures for your order are confirmed on the quotation.',
      source: 'categories',
      cta: { label: 'Bulk order process', href: '/bulk-order' },
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'FAQ',
      title: 'Uniform questions',
      source: 'custom',
      items: [
        {
          question: 'What is the minimum order for uniforms?',
          answer:
            'The minimum order quantity depends on the garment. It is shown on each product page and confirmed on your quotation.',
        },
        {
          question: 'Can you match our existing uniform?',
          answer:
            'Send us a piece, or clear photos with the fabric details. We will tell you how closely the fabric and colour can be matched before you order.',
        },
        {
          question: 'How long does a uniform order take?',
          answer:
            'Lead time depends on quantity, fabric and customization, and is committed on your quotation. Schools should enquire well before the reopening season.',
        },
        {
          question: 'Can parents or employees order individually?',
          answer:
            'Bulk uniform orders are placed by the school or company. If you want individual ordering for your institution, contact us to discuss it.',
        },
        {
          question: 'Do you give a GST invoice?',
          answer: 'Yes. Every order is billed with a GST tax invoice in the name of the school or company.',
        },
      ],
      cta: { label: 'Size guide', href: '/size-guide' },
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'Send us your uniform requirement.',
      text: 'Garment, colours, logo, quantities per size and the date you need them by. We reply with a written quotation.',
      primaryCta: { label: 'Get a uniform quote', href: '/bulk-order#quote' },
      secondaryCta: { label: 'Contact us', href: '/contact' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

const hi = withIds('uniforms', [
  b(
    'hero',
    {
      variant: 'image',
      size: 'compact',
      eyebrow: 'यूनिफ़ॉर्म',
      title: 'स्कूल और कॉर्पोरेट यूनिफ़ॉर्म, ऑर्डर पर तैयार',
      subtitle: 'टी-शर्ट, ट्रैक सूट, शर्ट-पैंट, स्वेटशर्ट और जैकेट: आपके रंगों में, आपके लोगो के साथ, आपकी ज़रूरत के साइज़ में।',
      image: img('category-uniforms', 'यूनिफ़ॉर्म गारमेंट'),
      primaryCta: { label: 'यूनिफ़ॉर्म कोटेशन लें', href: '/bulk-order#quote' },
      secondaryCta: { label: 'यूनिफ़ॉर्म प्रोडक्ट देखें', href: '/products/uniforms' },
    },
    { style: { background: 'ink', spacing: 'none' } },
  ),
  b(
    'tabs',
    {
      eyebrow: 'हम किनके लिए बनाते हैं',
      title: 'स्कूल, कंपनी और टीम के लिए यूनिफ़ॉर्म',
      intro: 'जो आपके सबसे क़रीब हो, उसे चुनें। ऑर्डर के चरण एक जैसे हैं; गारमेंट और समय-सीमा अलग होती है।',
      tabs: [
        {
          label: 'स्कूल',
          intro:
            'स्कूल, कॉलेज और कोचिंग संस्थानों के लिए रोज़ की यूनिफ़ॉर्म, हाउस टी-शर्ट, स्पोर्ट्स किट, ट्रैक सूट और विंटर वियर।',
          steps: [
            {
              icon: 'palette',
              title: 'अपना डिज़ाइन बताएँ',
              text: 'अपनी मौजूदा यूनिफ़ॉर्म, लोगो और रंग भेजें, या हमसे विकल्प सुझाने को कहें।',
            },
            {
              icon: 'ruler',
              title: 'साइज़ कन्फ़र्म करें',
              text: 'हर साइज़ में कितने पीस चाहिए, यह बताएँ। बल्क ऑर्डर से पहले ट्रायल के लिए साइज़ सेट भेजा जा सकता है।',
            },
            {
              icon: 'badge-check',
              title: 'सैंपल मंज़ूर करें',
              text: 'आपके फ़ैब्रिक, रंग और लोगो में सैंपल बनाकर मंज़ूरी के लिए भेजा जाता है।',
            },
            {
              icon: 'clock',
              title: 'सत्र शुरू होने के हिसाब से योजना',
              text: 'कोटेशन माँगते समय सत्र शुरू होने की तारीख़ बताएँ, ताकि समय उसी के अनुसार तय किया जा सके।',
            },
          ],
          body: '<h3>स्कूल आमतौर पर क्या ऑर्डर करते हैं</h3><ul><li>हाउस के रंगों में हाउस और स्पोर्ट्स टी-शर्ट</li><li>ट्रैक सूट और ट्रैक पैंट</li><li>शर्ट के साथ पैंट या शॉर्ट्स</li><li>सर्दियों के लिए स्वेटशर्ट, हुडी और जैकेट</li></ul><p>दोबारा ऑर्डर करते समय पिछला ऑर्डर नंबर बताएँ ताकि हम वही स्पेसिफ़िकेशन मिला सकें। अलग-अलग डाई लॉट में शेड का हल्का फ़र्क़ सामान्य है।</p>',
          cta: { label: 'स्कूल यूनिफ़ॉर्म कोटेशन लें', href: '/bulk-order#quote' },
        },
        {
          label: 'कंपनियाँ',
          intro:
            'स्टाफ़, फ़ील्ड टीम, इवेंट और प्रमोशन के लिए कंपनी के लोगो वाली पोलो टी-शर्ट, राउंड-नेक टी-शर्ट, हुडी और जैकेट।',
          steps: [
            {
              icon: 'shirt',
              title: 'गारमेंट चुनें',
              text: 'कैटलॉग से स्टाइल, फ़ैब्रिक और रंग चुनें, या कोई रेफ़रेंस भेजें।',
            },
            {
              icon: 'pen-tool',
              title: 'अपना लोगो भेजें',
              text: 'प्रिंटिंग या एम्ब्रॉयडरी; प्रोडक्शन से पहले मंज़ूरी के लिए मॉक-अप मिलता है।',
            },
            {
              icon: 'users',
              title: 'टीम के साइज़',
              text: 'साइज़ के अनुसार मात्रा बताएँ। साइज़ इकट्ठा करने के लिए प्रोडक्ट पेज का साइज़ चार्ट इस्तेमाल करें।',
            },
            {
              icon: 'receipt',
              title: 'GST इनवॉइस',
              text: 'इनपुट क्रेडिट के लिए आपकी कंपनी के नाम और GSTIN के साथ टैक्स इनवॉइस।',
            },
          ],
          body: '<h3>आम इस्तेमाल</h3><ul><li>स्टाफ़ और शॉप-फ़्लोर यूनिफ़ॉर्म</li><li>सेल्स और डिलीवरी टीम की टी-शर्ट</li><li>इवेंट, मैराथन और कॉन्फ़्रेंस टी-शर्ट</li><li>कर्मचारियों की वेलकम किट और गिफ़्टिंग</li></ul>',
          cta: { label: 'कॉर्पोरेट यूनिफ़ॉर्म कोटेशन लें', href: '/bulk-order#quote' },
        },
        {
          label: 'टीम और इवेंट',
          intro: 'स्पोर्ट्स अकादमी, क्लब, अस्पताल, होटल, NGO और इवेंट आयोजक, जिन्हें एक ही डिज़ाइन कई साइज़ में चाहिए।',
          steps: [
            {
              icon: 'wind',
              title: 'फ़ैब्रिक चुनें',
              text: 'खेल और आउटडोर इवेंट के लिए ड्राई-फ़िट पॉलिएस्टर, रोज़ के पहनने के लिए कॉटन।',
            },
            {
              icon: 'printer',
              title: 'नाम, नंबर और लोगो',
              text: 'बताएँ कि आगे, पीछे और स्लीव पर क्या छपेगा। प्रिंट का तरीक़ा हम कोटेशन में कन्फ़र्म करते हैं।',
            },
            {
              icon: 'clipboard-check',
              title: 'मॉक-अप मंज़ूर करें',
              text: 'डिज़ाइन और साइज़ की सूची मंज़ूर होने के बाद प्रोडक्शन शुरू होता है।',
            },
            {
              icon: 'truck',
              title: 'तारीख़ से पहले डिलीवरी',
              text: 'पूछताछ के साथ इवेंट की तारीख़ बताएँ ताकि हम कन्फ़र्म कर सकें कि वह संभव है या नहीं।',
            },
          ],
          body: '<p>तय तारीख़ वाले इवेंट के लिए जितना जल्दी हो सके पूछताछ करें। अगर उपलब्ध समय में उतनी मात्रा नहीं बन सकती, तो हम साफ़ बता देंगे।</p>',
          cta: { label: 'कोटेशन लें', href: '/bulk-order#quote' },
        },
      ],
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'निर्माता से ऑर्डर क्यों करें',
      title: 'यूनिफ़ॉर्म ऑर्डर में क्या मायने रखता है',
      columns: '3',
      variant: 'lines',
      items: [
        {
          icon: 'layers',
          title: 'एक जैसा रंग',
          text: 'कटिंग से पहले शेड को मंज़ूर किए गए सैंपल से मिलाया जाता है। अगर पूरा ऑर्डर एक ही डाई लॉट से चाहिए तो हमें बताएँ।',
        },
        {
          icon: 'ruler',
          title: 'पूरी साइज़ रेंज',
          text: 'हर प्रोडक्ट पर साइज़ रेंज दी गई है। उससे बाहर के साइज़ के लिए हमसे पूछें।',
        },
        {
          icon: 'needle',
          title: 'लोगो प्रिंटिंग और एम्ब्रॉयडरी',
          text: 'सीने, स्लीव या पीठ पर आपका क्रेस्ट या लोगो, प्रोडक्शन से पहले आपकी मंज़ूरी के साथ।',
        },
        {
          icon: 'rotate-ccw',
          title: 'दोबारा ऑर्डर',
          text: 'नए एडमिशन या नए कर्मचारियों के लिए पिछले ऑर्डर का हवाला देकर दोबारा ऑर्डर करें।',
        },
        {
          icon: 'tags',
          title: 'मात्रा के अनुसार कीमत',
          text: 'प्रति पीस कीमत आपकी मात्रा के हिसाब से कोट की जाती है और GST अलग से दिखाया जाता है।',
        },
        {
          icon: 'truck',
          title: 'पूरे भारत में डिलीवरी',
          text: 'कार्टन साइज़ के अनुसार पैक होकर ट्रैकिंग की जानकारी के साथ भेजे जाते हैं।',
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'pricing-table',
    {
      eyebrow: 'MOQ और समय',
      title: 'न्यूनतम मात्रा और लगने वाला समय',
      intro: 'यह जानकारी हमारे कैटलॉग से ली गई है। आपके ऑर्डर के आँकड़े कोटेशन में कन्फ़र्म किए जाते हैं।',
      source: 'categories',
      cta: { label: 'बल्क ऑर्डर प्रक्रिया', href: '/bulk-order' },
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'सवाल-जवाब',
      title: 'यूनिफ़ॉर्म से जुड़े सवाल',
      source: 'custom',
      items: [
        {
          question: 'यूनिफ़ॉर्म के लिए न्यूनतम ऑर्डर कितना है?',
          answer:
            'न्यूनतम ऑर्डर मात्रा गारमेंट के अनुसार अलग होती है। यह हर प्रोडक्ट पेज पर दी गई है और आपके कोटेशन में कन्फ़र्म की जाती है।',
        },
        {
          question: 'क्या आप हमारी मौजूदा यूनिफ़ॉर्म से मिलान कर सकते हैं?',
          answer:
            'हमें एक पीस भेजें, या फ़ैब्रिक की जानकारी के साथ साफ़ फ़ोटो भेजें। ऑर्डर से पहले हम बता देंगे कि फ़ैब्रिक और रंग कितना क़रीब मिल सकता है।',
        },
        {
          question: 'यूनिफ़ॉर्म ऑर्डर में कितना समय लगता है?',
          answer:
            'समय मात्रा, फ़ैब्रिक और कस्टमाइज़ेशन पर निर्भर करता है और आपके कोटेशन में तय किया जाता है। स्कूलों को सत्र शुरू होने से काफ़ी पहले पूछताछ कर लेनी चाहिए।',
        },
        {
          question: 'क्या अभिभावक या कर्मचारी अलग-अलग ऑर्डर कर सकते हैं?',
          answer:
            'बल्क यूनिफ़ॉर्म ऑर्डर स्कूल या कंपनी की ओर से दिए जाते हैं। अगर आप अपने संस्थान के लिए अलग-अलग ऑर्डर की सुविधा चाहते हैं तो हमसे बात करें।',
        },
        {
          question: 'क्या GST इनवॉइस मिलता है?',
          answer: 'हाँ। हर ऑर्डर पर स्कूल या कंपनी के नाम से GST टैक्स इनवॉइस बनता है।',
        },
      ],
      cta: { label: 'साइज़ गाइड', href: '/size-guide' },
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'अपनी यूनिफ़ॉर्म की ज़रूरत हमें भेजें।',
      text: 'गारमेंट, रंग, लोगो, साइज़ के अनुसार मात्रा और किस तारीख़ तक चाहिए। हम लिखित कोटेशन के साथ जवाब देंगे।',
      primaryCta: { label: 'यूनिफ़ॉर्म कोटेशन लें', href: '/bulk-order#quote' },
      secondaryCta: { label: 'संपर्क करें', href: '/contact' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

export const uniformsPage: PageDefaults = {
  en: {
    title: 'Uniforms',
    seoTitle: 'School & Corporate Uniform Manufacturer in {city} | {brand}',
    seoDescription:
      '{brand} manufactures school uniforms, corporate t-shirts, track suits and team wear to order in {city}, with logo printing and embroidery, GST invoice and delivery across India.',
    blocks: en,
  },
  hi: {
    title: 'यूनिफ़ॉर्म',
    seoTitle: '{city} में स्कूल और कॉर्पोरेट यूनिफ़ॉर्म निर्माता | {brand}',
    seoDescription:
      '{brand} {city} में स्कूल यूनिफ़ॉर्म, कॉर्पोरेट टी-शर्ट, ट्रैक सूट और टीम वियर ऑर्डर पर बनाता है: लोगो प्रिंटिंग और एम्ब्रॉयडरी, GST इनवॉइस और पूरे भारत में डिलीवरी।',
    blocks: hi,
  },
};
