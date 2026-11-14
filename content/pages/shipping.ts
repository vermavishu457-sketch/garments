/**
 * SHIPPING AND DELIVERY — default content, English + Hindi. Editable in Admin → Pages.
 *
 * DRAFT POLICY: charges, free-shipping limits and delivery days are set in
 * Admin → Settings → Shipping and are shown live at checkout, so this page explains
 * HOW they work without repeating numbers that could go out of date.
 * Review with the business owner before launch, then remove the draft note.
 */
import { b, withIds, type PageDefaults } from './helpers';

const html = (...parts: string[]) => parts.join('');

const en = withIds('shipping', [
  b(
    'heading',
    {
      eyebrow: 'Help',
      title: 'Shipping and delivery',
      text: '{brand} delivers across India: courier for retail parcels, courier or road transport for bulk cartons. This page explains charges, delivery time, tracking and what happens if a delivery fails.',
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
        '<blockquote><strong>Draft policy – review before launch.</strong> This page describes how shipping works on the website by default. Check it against your courier and transport arrangements and edit it in Admin → Pages.</blockquote>',
      ),
    },
    { style: { spacing: 'none' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'At a glance',
      title: 'How shipping works',
      columns: '4',
      variant: 'lines',
      items: [
        {
          icon: 'indian-rupee',
          title: 'Charges shown before you pay',
          text: 'The shipping charge is calculated at checkout from your pincode and order, and is shown before payment.',
        },
        {
          icon: 'clock',
          title: 'Estimated delivery date',
          text: 'Checkout shows the expected delivery date for your pincode. It differs by region.',
        },
        {
          icon: 'map-pin',
          title: 'Tracking on every order',
          text: 'A tracking number for courier parcels, an LR number for transport consignments.',
        },
        {
          icon: 'receipt',
          title: 'GST invoice with the goods',
          text: 'Every consignment travels with a tax invoice, and an e-way bill where the law requires one.',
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
        '<h2>Where we deliver</h2>',
        '<p>We deliver to addresses across India. Enter your pincode at checkout to confirm that the courier serves it. If a pincode is not serviceable, the checkout says so before you pay; for bulk orders, ask us about transport to the nearest serviceable point.</p>',
        '<h2>Shipping charges</h2>',
        '<p>For retail orders, the shipping charge is worked out at checkout from your delivery pincode and the order, and you see it in the order summary before you pay. If an order qualifies for free shipping, the cart shows it. For bulk orders, freight is listed as a separate line on your quotation.</p>',
        '<h2>Dispatch and delivery time</h2>',
        '<ul>',
        '<li><strong>Ready-stock items</strong> are packed and handed to the courier after payment is confirmed.</li>',
        '<li><strong>Made-to-order items</strong> are produced first. The production lead time is written on the product page.</li>',
        '<li><strong>Bulk orders</strong> are dispatched when production is complete and the balance is paid. The lead time is written on your quotation.</li>',
        '</ul>',
        '<p>Transit time depends on the region and pincode. The estimated delivery date is shown at checkout and on your order page. Couriers can take longer during festivals, bad weather, strikes or in remote areas.</p>',
        '<h2>Tracking your order</h2>',
        '<p>When the order is dispatched you receive the tracking number. Open the <a href="/track">Track Order</a> page and enter your order number and mobile number, or sign in and open My Orders. Tracking updates come from the courier and can take a few hours to appear after dispatch.</p>',
        '<h2>Bulk orders by transport</h2>',
        '<p>Larger consignments travel as cartons by courier cargo or by road transport, whichever suits the weight and the destination.</p>',
        '<ul>',
        '<li>You receive the transporter’s name and the <strong>LR (lorry receipt) number</strong> to follow the consignment.</li>',
        '<li>An <strong>e-way bill</strong> is generated wherever GST rules require it and travels with the goods together with the tax invoice.</li>',
        '<li>Whether freight is paid in advance or “to pay” on delivery, and whether the goods are delivered to your door or collected from the transporter’s godown, is agreed on the quotation.</li>',
        '<li>Count the cartons and check their condition before you sign the transporter’s receipt. Write any shortage or damage on the receipt and tell us the same day.</li>',
        '</ul>',
        '<h2>Failed delivery and RTO</h2>',
        '<p>The courier attempts delivery at your address and may call you first. If the parcel cannot be delivered (wrong or incomplete address, phone not reachable, nobody available, or the parcel is refused), it is sent back to us. This is called RTO, return to origin.</p>',
        '<ul>',
        '<li>When a parcel returns, we contact you to confirm the address and send it again, or to cancel the order.</li>',
        '<li>Any charge for sending the parcel again, or any deduction on cancellation, is explained to you before we go ahead.</li>',
        '<li>For cash-on-delivery orders, please keep the amount ready and your phone reachable on the day of delivery.</li>',
        '</ul>',
        '<h2>Damaged, opened or wrong parcel</h2>',
        '<p>If the outer packing is torn or opened, tell the delivery person and take photos before accepting the parcel. If an item is damaged or different from your order, contact us with your order number and photos. The <a href="/returns">returns policy</a> explains what happens next.</p>',
      ),
    },
    { animation: 'fade-up', style: { spacing: 'sm' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'FAQ',
      title: 'Shipping questions',
      source: 'library',
      scope: 'shipping',
      limit: 10,
      cta: { label: 'How to order', href: '/how-to-order' },
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'Where is my order?',
      text: 'Track it online with your order number, or message us on WhatsApp.',
      primaryCta: { label: 'Track your order', href: '/track' },
      secondaryCta: { label: 'Contact us', href: '/contact' },
      showWhatsApp: true,
      showPhone: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

const hi = withIds('shipping', [
  b(
    'heading',
    {
      eyebrow: 'सहायता',
      title: 'शिपिंग और डिलीवरी',
      text: '{brand} पूरे भारत में डिलीवरी करता है: रिटेल पार्सल कूरियर से, और बल्क कार्टन कूरियर या रोड ट्रांसपोर्ट से। इस पेज पर शिपिंग चार्ज, डिलीवरी का समय, ट्रैकिंग और डिलीवरी न हो पाने की स्थिति समझाई गई है।',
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
        '<blockquote><strong>ड्राफ़्ट पॉलिसी – लॉन्च से पहले जाँच लें।</strong> इस पेज में वेबसाइट की डिफ़ॉल्ट शिपिंग प्रक्रिया लिखी है। इसे अपने कूरियर और ट्रांसपोर्ट की व्यवस्था से मिलाएँ और Admin → Pages में बदलें।</blockquote>',
      ),
    },
    { style: { spacing: 'none' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'एक नज़र में',
      title: 'शिपिंग कैसे काम करती है',
      columns: '4',
      variant: 'lines',
      items: [
        {
          icon: 'indian-rupee',
          title: 'भुगतान से पहले चार्ज दिखता है',
          text: 'शिपिंग चार्ज चेकआउट पर आपके पिनकोड और ऑर्डर के हिसाब से गिना जाता है और भुगतान से पहले दिखाया जाता है।',
        },
        {
          icon: 'clock',
          title: 'अनुमानित डिलीवरी तारीख',
          text: 'चेकआउट पर आपके पिनकोड के लिए संभावित डिलीवरी तारीख दिखती है। यह क्षेत्र के अनुसार अलग होती है।',
        },
        {
          icon: 'map-pin',
          title: 'हर ऑर्डर की ट्रैकिंग',
          text: 'कूरियर पार्सल के लिए ट्रैकिंग नंबर और ट्रांसपोर्ट के माल के लिए LR नंबर।',
        },
        {
          icon: 'receipt',
          title: 'माल के साथ GST इनवॉइस',
          text: 'हर खेप के साथ टैक्स इनवॉइस जाता है, और जहाँ कानूनन ज़रूरी हो वहाँ ई-वे बिल भी।',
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
        '<h2>हम कहाँ डिलीवरी करते हैं</h2>',
        '<p>हम पूरे भारत में डिलीवरी करते हैं। चेकआउट पर अपना पिनकोड डालकर देख लें कि कूरियर वहाँ सेवा देता है या नहीं। अगर किसी पिनकोड पर सेवा उपलब्ध नहीं है तो चेकआउट भुगतान से पहले ही बता देता है; बल्क ऑर्डर के लिए नज़दीकी उपलब्ध जगह तक ट्रांसपोर्ट के बारे में हमसे पूछें।</p>',
        '<h2>शिपिंग चार्ज</h2>',
        '<p>रिटेल ऑर्डर में शिपिंग चार्ज चेकआउट पर आपके डिलीवरी पिनकोड और ऑर्डर के हिसाब से निकाला जाता है, और भुगतान से पहले ऑर्डर समरी में दिखता है। अगर ऑर्डर पर फ़्री शिपिंग लागू होती है तो कार्ट में दिख जाता है। बल्क ऑर्डर में भाड़ा कोटेशन में अलग लाइन में लिखा होता है।</p>',
        '<h2>डिस्पैच और डिलीवरी का समय</h2>',
        '<ul>',
        '<li><strong>रेडी-स्टॉक आइटम</strong> भुगतान की पुष्टि के बाद पैक करके कूरियर को दे दिए जाते हैं।</li>',
        '<li><strong>मेड-टू-ऑर्डर आइटम</strong> पहले बनाए जाते हैं। उत्पादन में लगने वाला समय प्रोडक्ट पेज पर लिखा होता है।</li>',
        '<li><strong>बल्क ऑर्डर</strong> उत्पादन पूरा होने और बाकी राशि मिलने के बाद भेजे जाते हैं। समय आपके कोटेशन में लिखा होता है।</li>',
        '</ul>',
        '<p>रास्ते में लगने वाला समय क्षेत्र और पिनकोड पर निर्भर करता है। अनुमानित डिलीवरी तारीख चेकआउट और आपके ऑर्डर पेज पर दिखती है। त्योहार, खराब मौसम, हड़ताल या दूर-दराज़ के इलाकों में कूरियर को ज़्यादा समय लग सकता है।</p>',
        '<h2>ऑर्डर ट्रैक करना</h2>',
        '<p>ऑर्डर डिस्पैच होते ही आपको ट्रैकिंग नंबर मिल जाता है। <a href="/hi/track">ट्रैक ऑर्डर</a> पेज खोलकर अपना ऑर्डर नंबर और मोबाइल नंबर डालें, या लॉग-इन करके “मेरे ऑर्डर” खोलें। ट्रैकिंग की जानकारी कूरियर से आती है और डिस्पैच के बाद दिखने में कुछ घंटे लग सकते हैं।</p>',
        '<h2>ट्रांसपोर्ट से बल्क ऑर्डर</h2>',
        '<p>बड़ा माल कार्टन में कूरियर कार्गो या रोड ट्रांसपोर्ट से जाता है; वज़न और जगह के हिसाब से जो ठीक बैठे।</p>',
        '<ul>',
        '<li>माल की स्थिति देखने के लिए आपको ट्रांसपोर्टर का नाम और <strong>LR (बिल्टी) नंबर</strong> दिया जाता है।</li>',
        '<li>जहाँ GST नियमों के अनुसार ज़रूरी हो, <strong>ई-वे बिल</strong> बनाया जाता है और टैक्स इनवॉइस के साथ माल के साथ जाता है।</li>',
        '<li>भाड़ा पहले दिया जाएगा या डिलीवरी पर (“टू-पे”), और माल आपके दरवाज़े तक आएगा या ट्रांसपोर्टर के गोदाम से लेना होगा, यह कोटेशन में तय होता है।</li>',
        '<li>ट्रांसपोर्टर की रसीद पर साइन करने से पहले कार्टन गिनें और उनकी हालत देखें। कमी या नुकसान हो तो रसीद पर लिखें और उसी दिन हमें बताएँ।</li>',
        '</ul>',
        '<h2>डिलीवरी न हो पाना और RTO</h2>',
        '<p>कूरियर आपके पते पर डिलीवरी की कोशिश करता है और पहले कॉल भी कर सकता है। अगर पार्सल डिलीवर नहीं हो पाता (गलत या अधूरा पता, फ़ोन न लगना, घर पर कोई न मिलना, या पार्सल लेने से मना करना), तो वह हमारे पास वापस आ जाता है। इसे RTO (रिटर्न टू ओरिजिन) कहते हैं।</p>',
        '<ul>',
        '<li>पार्सल वापस आने पर हम आपसे संपर्क करके पता कन्फ़र्म करते हैं और दोबारा भेजते हैं, या ऑर्डर कैंसल करते हैं।</li>',
        '<li>दोबारा भेजने का कोई चार्ज या कैंसल करने पर कोई कटौती हो, तो आगे बढ़ने से पहले आपको बताई जाती है।</li>',
        '<li>कैश ऑन डिलीवरी ऑर्डर के लिए डिलीवरी वाले दिन राशि तैयार रखें और फ़ोन चालू रखें।</li>',
        '</ul>',
        '<h2>पार्सल टूटा, खुला या गलत हो</h2>',
        '<p>अगर बाहरी पैकिंग फटी या खुली हुई है तो डिलीवरी वाले को बताएँ और पार्सल लेने से पहले फ़ोटो ले लें। कोई आइटम खराब हो या ऑर्डर से अलग हो तो ऑर्डर नंबर और फ़ोटो के साथ हमसे संपर्क करें। आगे की प्रक्रिया <a href="/hi/returns">रिटर्न पॉलिसी</a> में दी गई है।</p>',
      ),
    },
    { animation: 'fade-up', style: { spacing: 'sm' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'सवाल-जवाब',
      title: 'शिपिंग से जुड़े सवाल',
      source: 'library',
      scope: 'shipping',
      limit: 10,
      cta: { label: 'ऑर्डर कैसे करें', href: '/how-to-order' },
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'मेरा ऑर्डर कहाँ है?',
      text: 'ऑर्डर नंबर से ऑनलाइन ट्रैक करें, या हमें WhatsApp पर मैसेज करें।',
      primaryCta: { label: 'ऑर्डर ट्रैक करें', href: '/track' },
      secondaryCta: { label: 'संपर्क करें', href: '/contact' },
      showWhatsApp: true,
      showPhone: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

/** Default content for /shipping. Editable in Admin → Pages. */
export const shippingPage: PageDefaults = {
  en: {
    title: 'Shipping and delivery',
    seoTitle: 'Shipping and Delivery Across India – Charges, Time, Tracking | {brand}',
    seoDescription:
      'How {brand} ships retail and bulk orders across India: shipping charges shown at checkout, delivery time by region, order tracking, transport with LR number and e-way bill, failed delivery and RTO.',
    blocks: en,
  },
  hi: {
    title: 'शिपिंग और डिलीवरी',
    seoTitle: 'पूरे भारत में शिपिंग और डिलीवरी – चार्ज, समय, ट्रैकिंग | {brand}',
    seoDescription:
      '{brand} रिटेल और बल्क ऑर्डर पूरे भारत में कैसे भेजता है: चेकआउट पर दिखने वाला शिपिंग चार्ज, क्षेत्र के अनुसार डिलीवरी का समय, ऑर्डर ट्रैकिंग, LR नंबर और ई-वे बिल के साथ ट्रांसपोर्ट, डिलीवरी न होना और RTO।',
    blocks: hi,
  },
};
