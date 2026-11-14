/**
 * PAYMENTS — default content, English + Hindi. Editable in Admin → Pages.
 *
 * DRAFT POLICY: written to match how the website works out of the box. Amounts and
 * limits that are business decisions (advance %, COD limit / fee, reconciliation time)
 * are deliberately not written here; the page points to where the live value is shown.
 * Review with the business owner before launch, then remove the draft note.
 */
import { b, withIds, type PageDefaults } from './helpers';

const html = (...parts: string[]) => parts.join('');

const en = withIds('payments', [
  b(
    'heading',
    {
      eyebrow: 'Help',
      title: 'Payment methods',
      text: 'How to pay for retail and bulk orders at {brand}, what happens after you pay, and what to do if a payment does not go through.',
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
        '<blockquote><strong>Draft policy – review before launch.</strong> This page describes the default payment flow of the website. Check it against your actual terms and edit it in Admin → Pages.</blockquote>',
      ),
    },
    { style: { spacing: 'none' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'Online and offline',
      title: 'Ways to pay',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'qr-code',
          title: 'UPI',
          text: 'Any UPI app: scan the QR code or approve the payment request. Usually the quickest way to pay.',
        },
        {
          icon: 'credit-card',
          title: 'Debit and credit cards',
          text: 'Enter the card details on the secure payment page and confirm with your bank’s OTP.',
        },
        {
          icon: 'building',
          title: 'Netbanking',
          text: 'Select your bank and approve the payment from your netbanking login.',
        },
        {
          icon: 'wallet',
          title: 'Wallets',
          text: 'Supported mobile wallets are listed on the payment page.',
        },
        {
          icon: 'banknote',
          title: 'Bank transfer',
          text: 'NEFT, RTGS or IMPS to our company account, mainly for bulk orders. You submit the UTR number and we verify the payment.',
        },
        {
          icon: 'indian-rupee',
          title: 'Cash on delivery',
          text: 'For retail orders where available. COD is shown at checkout only if your pincode and order qualify.',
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
        '<h2>Online payment (UPI, cards, netbanking, wallets)</h2>',
        '<p>Online payments are handled by our payment gateway partner. You enter your card number, UPI PIN or bank password on their secure page; we do not see or store them. Once the gateway confirms the payment, your order is marked as paid and you receive a confirmation.</p>',
        '<h2>Bank transfer for bulk orders</h2>',
        '<ol>',
        '<li>Choose “Bank transfer” when you accept a quotation or at checkout.</li>',
        '<li>Our bank account details are shown on that page and on your proforma invoice. Pay only to the account shown there.</li>',
        '<li>Transfer the exact amount by NEFT, RTGS, IMPS or UPI from your bank.</li>',
        '<li>Open the order page and submit the UTR / reference number of the transfer.</li>',
        '<li>Our accounts team matches it with the bank statement and marks the payment as verified. Production or dispatch then moves ahead.</li>',
        '</ol>',
        '<h2>Advance and balance on bulk orders</h2>',
        '<p>A bulk order is confirmed by paying an advance; the balance is paid before dispatch. The advance amount, the balance and the due dates are written on your quotation and proforma invoice. Bulk prices are quoted per piece without GST, and GST is shown as a separate line.</p>',
        '<h2>Cash on delivery</h2>',
        '<p>Cash on delivery is offered on retail orders only, and only where it is available. If COD can be used for your pincode and order value, it appears as a payment option at checkout along with any COD fee. Custom and bulk orders cannot be paid by COD.</p>',
        '<h2>GST invoice</h2>',
        '<p>Every order comes with a GST tax invoice. Retail prices on the website include GST. Business buyers can enter their GSTIN at checkout or on the quote form so that it is printed on the invoice.</p>',
        '<h2>If a payment fails or shows pending</h2>',
        '<ul>',
        '<li><strong>Failed, no money deducted:</strong> pay again from the order page or use another method.</li>',
        '<li><strong>Money deducted, order still pending:</strong> do not pay again straight away. We reconcile automatically with the payment gateway and the order updates on its own.</li>',
        '<li><strong>Still pending after the time shown on your order page:</strong> contact support with your order number. A payment that never reached us is returned by your bank to the same account or card.</li>',
        '</ul>',
        '<h2>Refunds</h2>',
        '<p>Approved refunds are sent to the original payment method: the same UPI ID, card, bank account or wallet. For cash-on-delivery orders we ask for your bank or UPI details. How quickly the amount shows in your account depends on your bank. See the <a href="/returns">returns and refunds policy</a>.</p>',
      ),
    },
    { animation: 'fade-up', style: { spacing: 'sm' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'FAQ',
      title: 'Payment questions',
      source: 'library',
      scope: 'how-to-order',
      limit: 8,
      cta: { label: 'How to order', href: '/how-to-order' },
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'Question about a payment?',
      text: 'Send us your order number on WhatsApp or call during working hours.',
      primaryCta: { label: 'Contact us', href: '/contact' },
      showWhatsApp: true,
      showPhone: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

const hi = withIds('payments', [
  b(
    'heading',
    {
      eyebrow: 'सहायता',
      title: 'भुगतान के तरीके',
      text: '{brand} पर रिटेल और बल्क ऑर्डर का भुगतान कैसे करें, भुगतान के बाद क्या होता है, और पेमेंट न हो पाए तो क्या करें।',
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
        '<blockquote><strong>ड्राफ़्ट पॉलिसी – लॉन्च से पहले जाँच लें।</strong> इस पेज में वेबसाइट की डिफ़ॉल्ट भुगतान प्रक्रिया लिखी है। इसे अपनी असली शर्तों से मिलाएँ और Admin → Pages में बदलें।</blockquote>',
      ),
    },
    { style: { spacing: 'none' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'ऑनलाइन और ऑफ़लाइन',
      title: 'भुगतान कैसे कर सकते हैं',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'qr-code',
          title: 'UPI',
          text: 'कोई भी UPI ऐप: QR कोड स्कैन करें या पेमेंट रिक्वेस्ट मंज़ूर करें। आम तौर पर यह सबसे तेज़ तरीका है।',
        },
        {
          icon: 'credit-card',
          title: 'डेबिट और क्रेडिट कार्ड',
          text: 'सुरक्षित पेमेंट पेज पर कार्ड की जानकारी भरें और बैंक के OTP से पुष्टि करें।',
        },
        {
          icon: 'building',
          title: 'नेटबैंकिंग',
          text: 'अपना बैंक चुनें और नेटबैंकिंग लॉग-इन से भुगतान मंज़ूर करें।',
        },
        {
          icon: 'wallet',
          title: 'वॉलेट',
          text: 'सपोर्टेड मोबाइल वॉलेट पेमेंट पेज पर दिखते हैं।',
        },
        {
          icon: 'banknote',
          title: 'बैंक ट्रांसफ़र',
          text: 'हमारे कंपनी खाते में NEFT, RTGS या IMPS; ज़्यादातर बल्क ऑर्डर के लिए। आप UTR नंबर देते हैं और हम भुगतान की पुष्टि करते हैं।',
        },
        {
          icon: 'indian-rupee',
          title: 'कैश ऑन डिलीवरी',
          text: 'रिटेल ऑर्डर के लिए, जहाँ उपलब्ध हो। COD चेकआउट पर तभी दिखता है जब आपका पिनकोड और ऑर्डर पात्र हो।',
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
        '<h2>ऑनलाइन भुगतान (UPI, कार्ड, नेटबैंकिंग, वॉलेट)</h2>',
        '<p>ऑनलाइन भुगतान हमारे पेमेंट गेटवे पार्टनर के ज़रिए होता है। कार्ड नंबर, UPI पिन या बैंक पासवर्ड आप उनके सुरक्षित पेज पर डालते हैं; हम इन्हें न देखते हैं, न सेव करते हैं। गेटवे से पुष्टि मिलते ही आपका ऑर्डर “पेड” हो जाता है और आपको कन्फ़र्मेशन मिलता है।</p>',
        '<h2>बल्क ऑर्डर के लिए बैंक ट्रांसफ़र</h2>',
        '<ol>',
        '<li>कोटेशन स्वीकार करते समय या चेकआउट पर “बैंक ट्रांसफ़र” चुनें।</li>',
        '<li>हमारे बैंक खाते की जानकारी उसी पेज पर और आपके प्रोफ़ॉर्मा इनवॉइस में दी जाती है। केवल वहीं दिखाए गए खाते में भुगतान करें।</li>',
        '<li>अपने बैंक से NEFT, RTGS, IMPS या UPI द्वारा पूरी राशि ट्रांसफ़र करें।</li>',
        '<li>ऑर्डर पेज खोलें और ट्रांसफ़र का UTR / रेफ़रेंस नंबर सबमिट करें।</li>',
        '<li>हमारी अकाउंट्स टीम बैंक स्टेटमेंट से मिलान करके भुगतान वेरिफ़ाई करती है। इसके बाद उत्पादन या डिस्पैच आगे बढ़ता है।</li>',
        '</ol>',
        '<h2>बल्क ऑर्डर में एडवांस और बाकी राशि</h2>',
        '<p>बल्क ऑर्डर एडवांस देने पर कन्फ़र्म होता है; बाकी राशि डिस्पैच से पहले दी जाती है। एडवांस, बाकी राशि और भुगतान की तारीखें आपके कोटेशन और प्रोफ़ॉर्मा इनवॉइस में लिखी होती हैं। बल्क कीमत प्रति पीस GST के बिना बताई जाती है और GST अलग लाइन में दिखता है।</p>',
        '<h2>कैश ऑन डिलीवरी</h2>',
        '<p>कैश ऑन डिलीवरी केवल रिटेल ऑर्डर पर और वहीं मिलता है जहाँ यह उपलब्ध है। आपके पिनकोड और ऑर्डर राशि पर COD संभव हो तो चेकआउट पर यह विकल्प दिखता है, साथ में COD शुल्क (अगर हो)। कस्टम और बल्क ऑर्डर का भुगतान COD से नहीं होता।</p>',
        '<h2>GST इनवॉइस</h2>',
        '<p>हर ऑर्डर के साथ GST टैक्स इनवॉइस मिलता है। वेबसाइट पर रिटेल कीमतों में GST शामिल है। बिज़नेस खरीदार चेकआउट या कोटेशन फ़ॉर्म में अपना GSTIN डाल सकते हैं ताकि वह इनवॉइस पर छपे।</p>',
        '<h2>पेमेंट फ़ेल हो जाए या पेंडिंग दिखे</h2>',
        '<ul>',
        '<li><strong>फ़ेल हुआ, पैसे नहीं कटे:</strong> ऑर्डर पेज से दोबारा भुगतान करें या दूसरा तरीका चुनें।</li>',
        '<li><strong>पैसे कट गए, ऑर्डर अब भी पेंडिंग:</strong> तुरंत दोबारा भुगतान न करें। हम पेमेंट गेटवे से अपने-आप मिलान करते हैं और ऑर्डर खुद अपडेट हो जाता है।</li>',
        '<li><strong>ऑर्डर पेज पर बताए गए समय के बाद भी पेंडिंग:</strong> ऑर्डर नंबर के साथ सपोर्ट से संपर्क करें। जो भुगतान हम तक नहीं पहुँचा, उसे बैंक उसी खाते या कार्ड में लौटा देता है।</li>',
        '</ul>',
        '<h2>रिफ़ंड</h2>',
        '<p>मंज़ूर रिफ़ंड उसी तरीके से लौटाया जाता है जिससे भुगतान हुआ था: वही UPI आईडी, कार्ड, बैंक खाता या वॉलेट। कैश ऑन डिलीवरी ऑर्डर के लिए हम आपके बैंक या UPI की जानकारी माँगते हैं। राशि खाते में कितने समय में दिखेगी, यह आपके बैंक पर निर्भर करता है। देखें: <a href="/hi/returns">रिटर्न और रिफ़ंड पॉलिसी</a>।</p>',
      ),
    },
    { animation: 'fade-up', style: { spacing: 'sm' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'सवाल-जवाब',
      title: 'भुगतान से जुड़े सवाल',
      source: 'library',
      scope: 'how-to-order',
      limit: 8,
      cta: { label: 'ऑर्डर कैसे करें', href: '/how-to-order' },
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'भुगतान को लेकर कोई सवाल है?',
      text: 'अपना ऑर्डर नंबर WhatsApp पर भेजें या काम के समय में कॉल करें।',
      primaryCta: { label: 'संपर्क करें', href: '/contact' },
      showWhatsApp: true,
      showPhone: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

/** Default content for /payments. Editable in Admin → Pages. */
export const paymentsPage: PageDefaults = {
  en: {
    title: 'Payment methods',
    seoTitle: 'Payment Methods – UPI, Cards, Netbanking, Bank Transfer, COD | {brand}',
    seoDescription:
      'How to pay at {brand}: UPI, cards, netbanking and wallets online, bank transfer with UTR for bulk orders, cash on delivery where available, GST invoices, failed payments and refunds.',
    blocks: en,
  },
  hi: {
    title: 'भुगतान के तरीके',
    seoTitle: 'भुगतान के तरीके – UPI, कार्ड, नेटबैंकिंग, बैंक ट्रांसफ़र, COD | {brand}',
    seoDescription:
      '{brand} पर भुगतान कैसे करें: UPI, कार्ड, नेटबैंकिंग और वॉलेट से ऑनलाइन, बल्क ऑर्डर के लिए UTR के साथ बैंक ट्रांसफ़र, जहाँ उपलब्ध हो वहाँ कैश ऑन डिलीवरी, GST इनवॉइस, फ़ेल पेमेंट और रिफ़ंड।',
    blocks: hi,
  },
};
