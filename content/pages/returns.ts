/**
 * RETURNS, EXCHANGE AND REFUNDS — default content, English + Hindi. Editable in Admin → Pages.
 *
 * DRAFT POLICY: the return window is a setting (Admin → Settings → Commerce) and is
 * shown at checkout and on the order page, so the text refers to "the return window
 * shown at checkout / on your order page" instead of a fixed number of days.
 * Review with the business owner (and a legal adviser) before launch, then remove the draft note.
 */
import { b, withIds, type PageDefaults } from './helpers';

const html = (...parts: string[]) => parts.join('');

const en = withIds('returns', [
  b(
    'heading',
    {
      eyebrow: 'Policy',
      title: 'Returns, exchange and refunds',
      text: 'What can be returned, what cannot, how to report a problem with an order from {brand}, and how refunds are paid.',
      level: 'h1',
      showUpdated: true,
    },
    { style: { spacing: 'sm' } },
  ),
  b(
    'rich-text',
    {
      width: 'narrow',
      html: html(
        '<blockquote><strong>Draft policy – review before launch.</strong> This is a starting point, not legal advice. Check it against how you actually handle returns and edit it in Admin → Pages.</blockquote>',
      ),
    },
    { style: { spacing: 'none' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'Summary',
      title: 'The policy in short',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'rotate-ccw',
          title: 'Ready-stock retail orders',
          text: 'Can be returned or exchanged within the return window shown at checkout and on your order page, if unused and in original condition.',
        },
        {
          icon: 'scissors',
          title: 'Custom and bulk orders',
          text: 'Made to order for you, so they cannot be returned or exchanged, except for manufacturing defects reported with photo proof.',
        },
        {
          icon: 'indian-rupee',
          title: 'Refunds',
          text: 'Approved refunds go back to the original payment method.',
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'rich-text',
    {
      width: 'narrow',
      html: html(
        '<h2>Ready-stock retail orders</h2>',
        '<p>Items bought as single pieces from ready stock can be returned or exchanged within the return window shown at checkout and on your order page. The window starts on the day of delivery.</p>',
        '<ul>',
        '<li>The item must be unused, unwashed and unaltered, with its tags and original packing.</li>',
        '<li>An exchange for another size or colour depends on stock. If the size you need is not available, we refund the item instead.</li>',
        '<li>Where the courier offers reverse pickup at your pincode, we arrange the pickup. Otherwise we ask you to send the parcel back and share the address.</li>',
        '<li>Who pays the return shipping is confirmed when your request is approved. If the item is defective or we sent the wrong item, you do not pay for the return.</li>',
        '</ul>',
        '<h2>Custom, made-to-order and bulk orders</h2>',
        '<p>Garments with your logo, label or specification, made-to-order styles and all bulk orders are produced specially for you. They <strong>cannot be returned, exchanged or cancelled once production has started</strong>, except where there is a manufacturing defect.</p>',
        '<ul>',
        '<li><strong>What counts as a manufacturing defect:</strong> a stitching or fabric fault, a wrong size label, wrong printing or embroidery compared with the approved artwork, or a quantity or size ratio different from the confirmed order.</li>',
        '<li><strong>What does not:</strong> small differences in shade or measurement within the tolerance written on the size chart or quotation, and choices you approved on the sample or quotation.</li>',
        '<li><strong>How to report:</strong> contact us with your order number, clear photos of the defect and of the carton label, and the number of pieces affected. Please report it as soon as you check the goods, within the period written on your quotation.</li>',
        '<li><strong>What we do:</strong> after checking the photos (and the pieces, if we ask for them back), we repair or replace the affected pieces, or refund their value.</li>',
        '</ul>',
        '<h2>Damaged in transit or wrong item</h2>',
        '<p>If a parcel arrives damaged, opened or with the wrong item, take photos of the outer packing and the item and contact us with your order number. For transport consignments, write the damage or shortage on the transporter’s receipt before signing.</p>',
        '<h2>Cancellations</h2>',
        '<ul>',
        '<li><strong>Retail orders</strong> can be cancelled before they are dispatched. Contact us with your order number or use the order page.</li>',
        '<li><strong>Bulk and custom orders</strong> follow the terms on your quotation. Once production has started they cannot be cancelled.</li>',
        '</ul>',
        '<h2>Refunds</h2>',
        '<p>Once a return is received and checked, or a cancellation is approved, we issue the refund to the <strong>original payment method</strong>:</p>',
        '<ul>',
        '<li>UPI, card, netbanking or wallet payments go back to the same UPI ID, card, account or wallet.</li>',
        '<li>Bank transfers are refunded to the bank account the payment came from.</li>',
        '<li>For cash-on-delivery orders we ask for your bank account or UPI ID.</li>',
        '</ul>',
        '<p>You receive a message when the refund is issued. How long it takes to appear in your account depends on your bank or card issuer.</p>',
        '<h2>How to raise a request</h2>',
        '<ol>',
        '<li>Keep your order number ready. It is on your confirmation message and invoice.</li>',
        '<li>Open My Orders, or contact us on WhatsApp, phone or email.</li>',
        '<li>Tell us the item, the reason, and attach photos if there is a defect or damage.</li>',
        '<li>We reply with the next step: pickup, return address, replacement or refund.</li>',
        '</ol>',
      ),
    },
    { animation: 'fade-up', style: { spacing: 'sm' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'FAQ',
      title: 'Returns questions',
      source: 'library',
      scope: 'returns',
      limit: 10,
      cta: { label: 'Shipping and delivery', href: '/shipping' },
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'Problem with an order?',
      text: 'Send us your order number and photos on WhatsApp, or call during working hours.',
      primaryCta: { label: 'Contact us', href: '/contact' },
      showWhatsApp: true,
      showPhone: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

const hi = withIds('returns', [
  b(
    'heading',
    {
      eyebrow: 'पॉलिसी',
      title: 'रिटर्न, एक्सचेंज और रिफ़ंड',
      text: 'क्या लौटाया जा सकता है और क्या नहीं, {brand} के ऑर्डर में कोई समस्या हो तो कैसे बताएँ, और रिफ़ंड कैसे मिलता है।',
      level: 'h1',
      showUpdated: true,
    },
    { style: { spacing: 'sm' } },
  ),
  b(
    'rich-text',
    {
      width: 'narrow',
      html: html(
        '<blockquote><strong>ड्राफ़्ट पॉलिसी – लॉन्च से पहले जाँच लें।</strong> यह एक शुरुआती मसौदा है, कानूनी सलाह नहीं। इसे अपने रिटर्न के असली तरीके से मिलाएँ और Admin → Pages में बदलें।</blockquote>',
      ),
    },
    { style: { spacing: 'none' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'सार',
      title: 'पॉलिसी संक्षेप में',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'rotate-ccw',
          title: 'रेडी-स्टॉक रिटेल ऑर्डर',
          text: 'चेकआउट और ऑर्डर पेज पर दिखाई गई रिटर्न अवधि के भीतर लौटाए या बदले जा सकते हैं, अगर इस्तेमाल न हुए हों और मूल हालत में हों।',
        },
        {
          icon: 'scissors',
          title: 'कस्टम और बल्क ऑर्डर',
          text: 'ये आपके लिए ऑर्डर पर बनते हैं, इसलिए लौटाए या बदले नहीं जा सकते; केवल मैन्युफ़ैक्चरिंग डिफ़ेक्ट होने पर, फ़ोटो प्रमाण के साथ।',
        },
        {
          icon: 'indian-rupee',
          title: 'रिफ़ंड',
          text: 'मंज़ूर रिफ़ंड उसी तरीके से लौटता है जिससे भुगतान किया गया था।',
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'rich-text',
    {
      width: 'narrow',
      html: html(
        '<h2>रेडी-स्टॉक रिटेल ऑर्डर</h2>',
        '<p>रेडी स्टॉक से खरीदे गए एक-दो पीस चेकआउट और आपके ऑर्डर पेज पर दिखाई गई रिटर्न अवधि के भीतर लौटाए या बदले जा सकते हैं। यह अवधि डिलीवरी के दिन से शुरू होती है।</p>',
        '<ul>',
        '<li>आइटम इस्तेमाल न किया गया हो, धुला न हो, उसमें कोई बदलाव न किया गया हो, और टैग व मूल पैकिंग साथ हो।</li>',
        '<li>दूसरे साइज़ या रंग से एक्सचेंज स्टॉक पर निर्भर है। ज़रूरी साइज़ उपलब्ध न हो तो हम उस आइटम का रिफ़ंड कर देते हैं।</li>',
        '<li>जहाँ कूरियर आपके पिनकोड पर रिवर्स पिकअप देता है, वहाँ पिकअप की व्यवस्था हम करते हैं। नहीं तो हम आपसे पार्सल वापस भेजने को कहते हैं और पता बता देते हैं।</li>',
        '<li>रिटर्न का शिपिंग खर्च कौन देगा, यह आपकी रिक्वेस्ट मंज़ूर होते समय बता दिया जाता है। आइटम में डिफ़ेक्ट हो या हमने गलत आइटम भेजा हो, तो रिटर्न का खर्च आपको नहीं देना होता।</li>',
        '</ul>',
        '<h2>कस्टम, मेड-टू-ऑर्डर और बल्क ऑर्डर</h2>',
        '<p>आपके लोगो, लेबल या स्पेसिफ़िकेशन वाले कपड़े, मेड-टू-ऑर्डर स्टाइल और सभी बल्क ऑर्डर ख़ास आपके लिए बनाए जाते हैं। <strong>उत्पादन शुरू होने के बाद इन्हें लौटाया, बदला या कैंसल नहीं किया जा सकता</strong>; केवल मैन्युफ़ैक्चरिंग डिफ़ेक्ट होने पर ही अपवाद है।</p>',
        '<ul>',
        '<li><strong>मैन्युफ़ैक्चरिंग डिफ़ेक्ट क्या माना जाता है:</strong> सिलाई या कपड़े की खराबी, गलत साइज़ लेबल, मंज़ूर आर्टवर्क से अलग प्रिंटिंग या एम्ब्रॉयडरी, या कन्फ़र्म ऑर्डर से अलग मात्रा या साइज़ रेशियो।</li>',
        '<li><strong>क्या नहीं माना जाता:</strong> साइज़ चार्ट या कोटेशन में लिखी टॉलरेंस के भीतर शेड या नाप का मामूली फ़र्क, और वे बातें जो आपने सैंपल या कोटेशन में मंज़ूर की थीं।</li>',
        '<li><strong>कैसे बताएँ:</strong> ऑर्डर नंबर, खराबी और कार्टन लेबल की साफ़ फ़ोटो, और खराब पीस की संख्या के साथ हमसे संपर्क करें। माल जाँचते ही, कोटेशन में लिखी अवधि के भीतर सूचना दें।</li>',
        '<li><strong>हम क्या करते हैं:</strong> फ़ोटो (और ज़रूरत हो तो वापस मँगवाए गए पीस) जाँचने के बाद हम खराब पीस ठीक करते हैं, बदलते हैं या उनकी कीमत रिफ़ंड करते हैं।</li>',
        '</ul>',
        '<h2>रास्ते में नुकसान या गलत आइटम</h2>',
        '<p>पार्सल टूटा हुआ, खुला हुआ या गलत आइटम के साथ आए तो बाहरी पैकिंग और आइटम की फ़ोटो लें और ऑर्डर नंबर के साथ हमसे संपर्क करें। ट्रांसपोर्ट के माल में साइन करने से पहले नुकसान या कमी ट्रांसपोर्टर की रसीद पर लिख दें।</p>',
        '<h2>कैंसलेशन</h2>',
        '<ul>',
        '<li><strong>रिटेल ऑर्डर</strong> डिस्पैच से पहले कैंसल किए जा सकते हैं। ऑर्डर नंबर के साथ संपर्क करें या ऑर्डर पेज इस्तेमाल करें।</li>',
        '<li><strong>बल्क और कस्टम ऑर्डर</strong> पर आपके कोटेशन की शर्तें लागू होती हैं। उत्पादन शुरू होने के बाद ये कैंसल नहीं होते।</li>',
        '</ul>',
        '<h2>रिफ़ंड</h2>',
        '<p>रिटर्न मिलने और जाँच के बाद, या कैंसलेशन मंज़ूर होने पर, हम रिफ़ंड <strong>उसी तरीके से</strong> लौटाते हैं जिससे भुगतान हुआ था:</p>',
        '<ul>',
        '<li>UPI, कार्ड, नेटबैंकिंग या वॉलेट का भुगतान उसी UPI आईडी, कार्ड, खाते या वॉलेट में वापस जाता है।</li>',
        '<li>बैंक ट्रांसफ़र का रिफ़ंड उसी बैंक खाते में जाता है जिससे भुगतान आया था।</li>',
        '<li>कैश ऑन डिलीवरी ऑर्डर के लिए हम आपका बैंक खाता या UPI आईडी माँगते हैं।</li>',
        '</ul>',
        '<p>रिफ़ंड जारी होते ही आपको मैसेज मिलता है। राशि खाते में कितने समय में दिखेगी, यह आपके बैंक या कार्ड कंपनी पर निर्भर करता है।</p>',
        '<h2>रिक्वेस्ट कैसे करें</h2>',
        '<ol>',
        '<li>अपना ऑर्डर नंबर तैयार रखें। यह कन्फ़र्मेशन मैसेज और इनवॉइस पर लिखा होता है।</li>',
        '<li>“मेरे ऑर्डर” खोलें, या WhatsApp, फ़ोन या ईमेल से संपर्क करें।</li>',
        '<li>आइटम और कारण बताएँ; डिफ़ेक्ट या नुकसान हो तो फ़ोटो साथ भेजें।</li>',
        '<li>हम अगला कदम बताते हैं: पिकअप, वापसी का पता, बदला हुआ आइटम या रिफ़ंड।</li>',
        '</ol>',
      ),
    },
    { animation: 'fade-up', style: { spacing: 'sm' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'सवाल-जवाब',
      title: 'रिटर्न से जुड़े सवाल',
      source: 'library',
      scope: 'returns',
      limit: 10,
      cta: { label: 'शिपिंग और डिलीवरी', href: '/shipping' },
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'ऑर्डर में कोई समस्या है?',
      text: 'अपना ऑर्डर नंबर और फ़ोटो WhatsApp पर भेजें, या काम के समय में कॉल करें।',
      primaryCta: { label: 'संपर्क करें', href: '/contact' },
      showWhatsApp: true,
      showPhone: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

/** Default content for /returns. Editable in Admin → Pages. */
export const returnsPage: PageDefaults = {
  en: {
    title: 'Returns and refunds',
    seoTitle: 'Returns, Exchange and Refund Policy | {brand}',
    seoDescription:
      'Returns policy of {brand}: ready-stock retail items can be returned within the return window shown at checkout; custom and bulk orders are non-returnable except for manufacturing defects; refunds to the original payment method.',
    blocks: en,
  },
  hi: {
    title: 'रिटर्न और रिफ़ंड',
    seoTitle: 'रिटर्न, एक्सचेंज और रिफ़ंड पॉलिसी | {brand}',
    seoDescription:
      '{brand} की रिटर्न पॉलिसी: रेडी-स्टॉक रिटेल आइटम चेकआउट पर दिखाई गई रिटर्न अवधि के भीतर लौटाए जा सकते हैं; कस्टम और बल्क ऑर्डर केवल मैन्युफ़ैक्चरिंग डिफ़ेक्ट पर ही लौटते हैं; रिफ़ंड भुगतान के मूल तरीके से।',
    blocks: hi,
  },
};
