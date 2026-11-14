/**
 * DEALERSHIP / BECOME A RESELLER — default content. Editable in Admin → Pages.
 * Benefits are worded neutrally: no margin, discount, territory, credit or deposit
 * figure is promised. Dealer terms are a business decision the owner must confirm,
 * so the copy says they are shared in writing after the application is reviewed.
 */
import { b, img, withIds, type PageDefaults } from './helpers';

const en = withIds('dealership', [
  b(
    'hero',
    {
      variant: 'image',
      size: 'compact',
      eyebrow: 'Dealership',
      title: 'Become a {brand} reseller',
      subtitle:
        'Buy directly from the factory and sell in your market. For retail shops, wholesalers, distributors and online sellers anywhere in India.',
      image: img('factory-floor', 'Finished garments ready for dispatch'),
      primaryCta: { label: 'Apply now', href: '#apply' },
      secondaryCta: { label: 'Download catalog', href: '/catalog' },
    },
    { style: { background: 'ink', spacing: 'none' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'For resellers',
      title: 'What you get when you buy from the manufacturer',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'factory',
          title: 'Factory-direct supply',
          text: 'You buy from the unit that makes the garments, with no trader in between.',
        },
        {
          icon: 'tags',
          title: 'Prices by quantity',
          text: 'The price per piece reduces as quantity goes up. Dealer terms are shared after we review your application.',
        },
        {
          icon: 'shirt',
          title: 'A wide product range',
          text: 'T-shirts, hoodies, track suits, lowers, shorts, jackets and more, in several colours and sizes.',
          link: { label: 'Browse products', href: '/products' },
        },
        {
          icon: 'receipt',
          title: 'GST billing',
          text: 'A tax invoice with HSN codes on every order, so you can claim input credit.',
        },
        {
          icon: 'rotate-ccw',
          title: 'Simple repeat orders',
          text: 'Reorder from your account and follow production and dispatch online.',
        },
        {
          icon: 'tag',
          title: 'Your own label, if you want it',
          text: 'Add your shop or brand label through our private label service.',
          link: { label: 'Private label', href: '/private-label' },
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'steps',
    {
      eyebrow: 'How it works',
      title: 'Four steps to your first order',
      layout: 'row',
      steps: [
        {
          icon: 'file-text',
          title: 'Apply',
          text: 'Fill in the form below with your business details and what you plan to sell.',
        },
        {
          icon: 'phone',
          title: 'We contact you',
          text: 'Our team calls to understand your market, volumes and product interest.',
        },
        {
          icon: 'receipt',
          title: 'Receive dealer terms',
          text: 'Prices, minimum quantities and payment terms are shared with you in writing.',
        },
        {
          icon: 'truck',
          title: 'Place your first order',
          text: 'Order online or through our team and receive the goods with a GST invoice.',
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'rich-text',
    {
      width: 'narrow',
      html: '<h2>Terms we confirm in writing</h2><p>Every reseller is different, so we do not publish one fixed dealer scheme. These points are agreed with you individually:</p><ul><li><strong>Dealer prices and minimum quantities</strong> depend on the products and volumes you plan to buy.</li><li><strong>Territory or exclusivity</strong> is not automatic. If it matters to you, say so in your application.</li><li><strong>Payment terms</strong> are stated on each quotation. Credit, if any, is agreed separately in writing.</li><li><strong>Returns</strong> follow our <a href="/returns">returns policy</a>.</li></ul>',
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'contact-form',
    {
      eyebrow: 'Apply',
      title: 'Apply for dealership',
      intro:
        'Tell us about your shop or business. The more we know about your market, the more useful our first call will be.',
      enquiryType: 'dealership',
      showBusinessFields: true,
      showContactDetails: true,
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md', anchor: 'apply' } },
  ),
  b(
    'cta-banner',
    {
      title: 'Prefer to talk first?',
      text: 'Call or WhatsApp us during working hours and ask for the dealership team.',
      primaryCta: { label: 'Contact us', href: '/contact' },
      showWhatsApp: true,
      showPhone: true,
    },
    { animation: 'fade-up', style: { background: 'ink', spacing: 'md' } },
  ),
]);

const hi = withIds('dealership', [
  b(
    'hero',
    {
      variant: 'image',
      size: 'compact',
      eyebrow: 'डीलरशिप',
      title: '{brand} के रीसेलर बनें',
      subtitle:
        'सीधे फ़ैक्टरी से खरीदें और अपने बाज़ार में बेचें। भारत में कहीं भी रिटेल दुकान, होलसेलर, डिस्ट्रीब्यूटर और ऑनलाइन सेलर के लिए।',
      image: img('factory-floor', 'डिस्पैच के लिए तैयार गारमेंट'),
      primaryCta: { label: 'अभी आवेदन करें', href: '#apply' },
      secondaryCta: { label: 'कैटलॉग डाउनलोड करें', href: '/catalog' },
    },
    { style: { background: 'ink', spacing: 'none' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'रीसेलर के लिए',
      title: 'निर्माता से खरीदने पर आपको क्या मिलता है',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'factory',
          title: 'फ़ैक्टरी से सीधी सप्लाई',
          text: 'आप उसी यूनिट से खरीदते हैं जो गारमेंट बनाती है; बीच में कोई ट्रेडर नहीं।',
        },
        {
          icon: 'tags',
          title: 'मात्रा के अनुसार कीमत',
          text: 'मात्रा बढ़ने पर प्रति पीस कीमत घटती है। डीलर की शर्तें आपका आवेदन देखने के बाद बताई जाती हैं।',
        },
        {
          icon: 'shirt',
          title: 'बड़ी प्रोडक्ट रेंज',
          text: 'टी-शर्ट, हुडी, ट्रैक सूट, लोअर, शॉर्ट्स, जैकेट और बहुत कुछ, कई रंगों और साइज़ में।',
          link: { label: 'प्रोडक्ट देखें', href: '/products' },
        },
        {
          icon: 'receipt',
          title: 'GST बिलिंग',
          text: 'हर ऑर्डर पर HSN कोड सहित टैक्स इनवॉइस, ताकि आप इनपुट क्रेडिट ले सकें।',
        },
        {
          icon: 'rotate-ccw',
          title: 'दोबारा ऑर्डर आसान',
          text: 'अपने अकाउंट से दोबारा ऑर्डर करें और प्रोडक्शन व डिस्पैच ऑनलाइन देखें।',
        },
        {
          icon: 'tag',
          title: 'चाहें तो अपना लेबल',
          text: 'हमारी प्राइवेट लेबल सेवा से अपनी दुकान या ब्रांड का लेबल लगवाएँ।',
          link: { label: 'प्राइवेट लेबल', href: '/private-label' },
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'steps',
    {
      eyebrow: 'यह कैसे होता है',
      title: 'पहले ऑर्डर तक चार चरण',
      layout: 'row',
      steps: [
        {
          icon: 'file-text',
          title: 'आवेदन करें',
          text: 'नीचे दिए फ़ॉर्म में अपने बिज़नेस की जानकारी और आप क्या बेचना चाहते हैं, यह भरें।',
        },
        {
          icon: 'phone',
          title: 'हम आपसे संपर्क करेंगे',
          text: 'हमारी टीम कॉल करके आपका बाज़ार, मात्रा और पसंद के प्रोडक्ट समझती है।',
        },
        {
          icon: 'receipt',
          title: 'डीलर की शर्तें पाएँ',
          text: 'कीमत, न्यूनतम मात्रा और भुगतान की शर्तें आपको लिखित में भेजी जाती हैं।',
        },
        {
          icon: 'truck',
          title: 'पहला ऑर्डर दें',
          text: 'ऑनलाइन या हमारी टीम के ज़रिए ऑर्डर करें और GST इनवॉइस के साथ माल पाएँ।',
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'rich-text',
    {
      width: 'narrow',
      html: '<h2>जो शर्तें हम लिखित में तय करते हैं</h2><p>हर रीसेलर अलग होता है, इसलिए हम कोई एक तय डीलर स्कीम प्रकाशित नहीं करते। ये बातें आपके साथ अलग से तय होती हैं:</p><ul><li><strong>डीलर कीमत और न्यूनतम मात्रा</strong> इस पर निर्भर करती है कि आप कौन-से प्रोडक्ट और कितनी मात्रा में खरीदना चाहते हैं।</li><li><strong>एरिया या एक्सक्लूसिविटी</strong> अपने-आप नहीं मिलती। अगर यह आपके लिए ज़रूरी है तो आवेदन में ज़रूर लिखें।</li><li><strong>भुगतान की शर्तें</strong> हर कोटेशन में लिखी होती हैं। क्रेडिट, अगर दिया जाए, तो अलग से लिखित में तय होता है।</li><li><strong>रिटर्न</strong> हमारी <a href="/hi/returns">रिटर्न पॉलिसी</a> के अनुसार होते हैं।</li></ul>',
    },
    { animation: 'fade-up', style: { spacing: 'md' } },
  ),
  b(
    'contact-form',
    {
      eyebrow: 'आवेदन',
      title: 'डीलरशिप के लिए आवेदन करें',
      intro:
        'अपनी दुकान या बिज़नेस के बारे में बताएँ। आपके बाज़ार के बारे में हमें जितना पता होगा, हमारी पहली बातचीत उतनी काम की होगी।',
      enquiryType: 'dealership',
      showBusinessFields: true,
      showContactDetails: true,
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md', anchor: 'apply' } },
  ),
  b(
    'cta-banner',
    {
      title: 'पहले बात करना चाहते हैं?',
      text: 'काम के समय में हमें कॉल या WhatsApp करें और डीलरशिप टीम से बात करने को कहें।',
      primaryCta: { label: 'संपर्क करें', href: '/contact' },
      showWhatsApp: true,
      showPhone: true,
    },
    { animation: 'fade-up', style: { background: 'ink', spacing: 'md' } },
  ),
]);

export const dealershipPage: PageDefaults = {
  en: {
    title: 'Dealership',
    seoTitle: 'Become a Reseller or Dealer | {brand} Garment Manufacturer, {city}',
    seoDescription:
      'Apply to become a {brand} reseller. Factory-direct garments from {city} for retail shops, wholesalers, distributors and online sellers, with quantity-based pricing and GST billing.',
    blocks: en,
  },
  hi: {
    title: 'डीलरशिप',
    seoTitle: 'रीसेलर या डीलर बनें | {brand} गारमेंट निर्माता, {city}',
    seoDescription:
      '{brand} के रीसेलर बनने के लिए आवेदन करें। रिटेल दुकान, होलसेलर, डिस्ट्रीब्यूटर और ऑनलाइन सेलर के लिए {city} से फ़ैक्टरी-डायरेक्ट गारमेंट, मात्रा के अनुसार कीमत और GST बिलिंग के साथ।',
    blocks: hi,
  },
};
