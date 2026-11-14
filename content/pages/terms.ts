/**
 * TERMS AND CONDITIONS — STARTER DRAFT. Editable in Admin → Pages.
 *
 * ⚠️  Not legal advice. The page opens with a visible "Draft – have this reviewed by a
 * lawyer" notice; remove that block only after a lawyer has reviewed the text.
 * Commercial terms (advance %, quotation validity, return window, quantity tolerance)
 * are deliberately NOT written as numbers here — the text points to the quotation /
 * policy pages, which read the owner's confirmed values from Site settings.
 * "[name to be added]" is a visible placeholder for the grievance officer.
 */
import { b, withIds, type PageDefaults } from './helpers';

const EN_HTML = [
  '<h2>1. Who we are</h2>',
  '<p>This website is operated by {brand} ("we", "us"), a garment manufacturer based in {city}, India. Our registered name, address and GSTIN appear on our invoices and in the footer of this website. "You" means the person or business that places an order or uses the website.</p>',

  '<h2>2. Quotations and orders</h2>',
  '<ul>',
  '<li>For bulk and custom orders, the prices, quantities, specifications, lead time and payment terms are those written on our quotation or proforma invoice. A quotation is valid for the period stated on it.</li>',
  '<li>A bulk or custom order is confirmed only when we have accepted it and received the advance or full payment shown on the quotation.</li>',
  '<li>A retail order placed on the website is confirmed when payment is received or, where cash on delivery is offered, when we confirm the order.</li>',
  '<li>We may decline or cancel an order if a product is unavailable, if a price or description was shown in error, or if we cannot verify the order. Any amount paid for the cancelled part is refunded.</li>',
  '</ul>',

  '<h2>3. Prices and GST</h2>',
  '<ul>',
  '<li>Retail prices on the website include GST unless stated otherwise. Bulk and tier prices exclude GST unless stated otherwise; GST is added at the applicable rate and shown on the quotation and the invoice.</li>',
  '<li>Shipping, packing, customization and setup charges are shown separately where they apply.</li>',
  '<li>A GST tax invoice is issued for every order. To claim input tax credit, give us your correct GSTIN before the invoice is raised. An invoice can be changed afterwards only as tax law allows.</li>',
  '</ul>',

  '<h2>4. Payment</h2>',
  '<ul>',
  '<li>Bulk and custom orders: the advance stated on the quotation is payable to confirm the order. The balance is payable before dispatch unless we have agreed credit terms in writing.</li>',
  '<li>We accept the payment methods shown at checkout or on the proforma invoice. A bank transfer counts as paid once we have verified the credit in our account.</li>',
  '<li>If the balance is not paid within the time stated on the proforma invoice, we may hold the goods and, after written notice, treat the order as cancelled by you under section 6.</li>',
  '</ul>',

  '<h2>5. Made-to-order production, samples and approvals</h2>',
  '<ul>',
  '<li>Bulk, custom and private label goods are made to your order. Production starts after you approve the specification (fabric, GSM, colour, sizes, artwork and its placement) in writing or by accepting the quotation.</li>',
  '<li>Where you have approved a sample or mock-up, the bulk goods are made to match it within normal manufacturing tolerances.</li>',
  '<li>Lead times are estimates, counted from order confirmation or final approval, whichever is later. We will tell you promptly about any delay. Late approvals, changes or late payment extend the lead time.</li>',
  '<li>Because fabric is cut in lots, the quantity delivered in a size or colour can differ slightly from the quantity ordered. You are billed for the quantity actually delivered.</li>',
  '</ul>',

  '<h2>6. Changes and cancellation</h2>',
  '<ul>',
  '<li><strong>Before production starts:</strong> you may cancel a bulk or custom order in writing. We refund the advance after deducting costs already incurred for your order, such as fabric bought or dyed for it, sampling, print screens and embroidery digitising.</li>',
  '<li><strong>After production starts</strong> (fabric has been cut, or printing or embroidery has begun): the order can no longer be cancelled and the advance paid is forfeited.</li>',
  '<li>Changes to quantity, sizes, colours or artwork after approval are possible only if we agree in writing, and may change the price and the delivery date.</li>',
  '<li>A retail order can be cancelled before it is dispatched, for a full refund.</li>',
  '</ul>',

  '<h2>7. Custom branding and intellectual property</h2>',
  '<ul>',
  '<li>You confirm that you own, or are licensed to use, every logo, name, design and artwork you ask us to reproduce, and you accept responsibility for any claim that arises from our using them on your instructions.</li>',
  '<li>Artwork you supply remains yours. We use it only to make your order, unless you allow us to show the work as a sample.</li>',
  '<li>Our own designs, patterns, photographs and website content remain ours and may not be copied without our permission.</li>',
  '</ul>',

  '<h2>8. Sizes, colour and care</h2>',
  '<ul>',
  '<li>Measurements are subject to normal manufacturing tolerance, as described in the <a href="/size-guide">size guide</a> or on your quotation.</li>',
  '<li>Shade can vary slightly between dye lots, and colours on a screen differ from the fabric. Such variation is not a defect.</li>',
  '<li>Garments must be washed and cared for as shown on the wash-care label.</li>',
  '</ul>',

  '<h2>9. Delivery</h2>',
  '<ul>',
  '<li>We deliver within India through courier and transport companies. Delivery dates given by carriers are estimates. Details are in our <a href="/shipping">shipping policy</a>.</li>',
  '<li>For retail orders we are responsible for the goods until they are delivered to your address. For bulk orders sent by transport, responsibility passes to you when the goods are handed to the transporter, unless the quotation says otherwise.</li>',
  '<li>Check the cartons when they arrive. Report visible damage or shortage to the carrier and to us, with photographs, as described in the shipping policy.</li>',
  '</ul>',

  '<h2>10. Returns, defects and refunds</h2>',
  '<ul>',
  '<li>Custom, private label and bulk goods are made specially for you. They cannot be returned or exchanged, except for manufacturing defects.</li>',
  '<li>A manufacturing defect is a fault in fabric, stitching, printing or measurement beyond the agreed tolerance. To make a claim, write to us within the period stated in our <a href="/returns">returns policy</a>, with your order number and clear photographs or video. We may ask for the pieces to be sent back for inspection.</li>',
  '<li>For an accepted claim we will repair, replace or refund the defective pieces. Our liability is limited to the price of those pieces.</li>',
  '<li>Retail purchases can be returned as described in the returns policy.</li>',
  '</ul>',

  '<h2>11. Liability</h2>',
  '<p>We are not liable for indirect or consequential loss, such as loss of profit, loss of business or the cost of a missed event. Nothing in these terms limits a right you have under Indian consumer protection law that cannot be excluded.</p>',
  '<p>We are not responsible for delay or failure caused by events outside our reasonable control, including strikes, transport disruption, power failure, natural events and government action.</p>',

  '<h2>12. Using this website</h2>',
  '<ul>',
  '<li>Keep your password and one-time passwords (OTPs) confidential. You are responsible for orders placed from your account.</li>',
  '<li>Do not misuse the website, try to access it without authorisation, or copy its content for commercial use.</li>',
  '<li>We try to show products, colours and prices accurately. Errors can occur and are corrected when found.</li>',
  '</ul>',

  '<h2>13. Privacy</h2>',
  '<p>We handle personal data as described in our <a href="/privacy">privacy policy</a>.</p>',

  '<h2>14. Governing law and disputes</h2>',
  '<p>These terms are governed by the laws of India. Subject to any right a consumer has to approach a consumer commission, the courts at {city} have jurisdiction over disputes arising from them. Please write to us first; most problems can be settled directly.</p>',

  '<h2>15. Contact and grievances</h2>',
  '<p>For questions or complaints about an order or these terms, write to {email} or call {phone}. Grievance officer: [name to be added], {email}.</p>',

  '<h2>16. Changes to these terms</h2>',
  '<p>We may update these terms. The version published on this page on the date of your order applies to that order.</p>',
].join('');

const HI_HTML = [
  '<h2>1. हम कौन हैं</h2>',
  '<p>यह वेबसाइट {brand} ("हम") चलाता है, जो {city}, भारत में स्थित गारमेंट निर्माता है। हमारा रजिस्टर्ड नाम, पता और GSTIN हमारे इनवॉइस पर और इस वेबसाइट के फ़ुटर में दिया गया है। "आप" का मतलब वह व्यक्ति या बिज़नेस है जो ऑर्डर देता है या वेबसाइट इस्तेमाल करता है।</p>',

  '<h2>2. कोटेशन और ऑर्डर</h2>',
  '<ul>',
  '<li>बल्क और कस्टम ऑर्डर के लिए कीमत, मात्रा, स्पेसिफ़िकेशन, समय और भुगतान की शर्तें वही मानी जाएँगी जो हमारे कोटेशन या प्रोफ़ॉर्मा इनवॉइस में लिखी हैं। कोटेशन उतनी ही अवधि के लिए मान्य है जितनी उस पर लिखी है।</li>',
  '<li>बल्क या कस्टम ऑर्डर तभी कन्फ़र्म माना जाएगा जब हम उसे स्वीकार कर लें और कोटेशन में लिखा एडवांस या पूरा भुगतान हमें मिल जाए।</li>',
  '<li>वेबसाइट पर दिया गया रिटेल ऑर्डर भुगतान मिलने पर कन्फ़र्म होता है; जहाँ कैश ऑन डिलीवरी उपलब्ध है, वहाँ हमारे कन्फ़र्म करने पर।</li>',
  '<li>अगर प्रोडक्ट उपलब्ध न हो, कीमत या विवरण ग़लती से दिखा हो, या हम ऑर्डर की पुष्टि न कर पाएँ, तो हम ऑर्डर अस्वीकार या रद्द कर सकते हैं। रद्द किए गए हिस्से के लिए दी गई राशि वापस की जाएगी।</li>',
  '</ul>',

  '<h2>3. कीमत और GST</h2>',
  '<ul>',
  '<li>जब तक अलग से न लिखा हो, वेबसाइट पर रिटेल कीमतों में GST शामिल है। जब तक अलग से न लिखा हो, बल्क और टियर कीमतों में GST शामिल नहीं है; GST लागू दर पर जोड़ा जाता है और कोटेशन व इनवॉइस में दिखाया जाता है।</li>',
  '<li>जहाँ लागू हो, शिपिंग, पैकिंग, कस्टमाइज़ेशन और सेटअप चार्ज अलग से दिखाए जाते हैं।</li>',
  '<li>हर ऑर्डर पर GST टैक्स इनवॉइस जारी होता है। इनपुट टैक्स क्रेडिट लेने के लिए इनवॉइस बनने से पहले अपना सही GSTIN दें। इनवॉइस बनने के बाद उसमें बदलाव केवल उतना ही हो सकता है जितना टैक्स क़ानून अनुमति देता है।</li>',
  '</ul>',

  '<h2>4. भुगतान</h2>',
  '<ul>',
  '<li>बल्क और कस्टम ऑर्डर: ऑर्डर कन्फ़र्म करने के लिए कोटेशन में लिखा एडवांस देना होगा। जब तक हमने लिखित में क्रेडिट की शर्तें तय न की हों, बाक़ी राशि डिस्पैच से पहले देनी होगी।</li>',
  '<li>हम वही भुगतान के तरीक़े स्वीकार करते हैं जो चेकआउट या प्रोफ़ॉर्मा इनवॉइस पर दिखाए गए हैं। बैंक ट्रांसफ़र तब भुगतान माना जाएगा जब हम अपने खाते में राशि आने की पुष्टि कर लें।</li>',
  '<li>अगर बाक़ी राशि प्रोफ़ॉर्मा इनवॉइस में लिखे समय के भीतर नहीं दी जाती, तो हम माल रोक सकते हैं और लिखित सूचना देने के बाद ऑर्डर को धारा 6 के अनुसार आपकी ओर से रद्द माना जा सकता है।</li>',
  '</ul>',

  '<h2>5. ऑर्डर पर उत्पादन, सैंपल और मंज़ूरी</h2>',
  '<ul>',
  '<li>बल्क, कस्टम और प्राइवेट लेबल माल आपके ऑर्डर पर बनाया जाता है। उत्पादन तब शुरू होता है जब आप स्पेसिफ़िकेशन (फ़ैब्रिक, GSM, रंग, साइज़, आर्टवर्क और उसकी जगह) को लिखित में या कोटेशन स्वीकार करके मंज़ूर कर दें।</li>',
  '<li>जहाँ आपने सैंपल या मॉक-अप मंज़ूर किया है, वहाँ बल्क माल सामान्य मैन्युफ़ैक्चरिंग टॉलरेंस के भीतर उसी के अनुसार बनाया जाता है।</li>',
  '<li>बताया गया समय एक अनुमान है, जो ऑर्डर कन्फ़र्म होने या अंतिम मंज़ूरी, जो भी बाद में हो, से गिना जाता है। किसी भी देरी की जानकारी हम तुरंत देंगे। मंज़ूरी में देरी, बदलाव या भुगतान में देरी से समय बढ़ जाता है।</li>',
  '<li>कपड़ा लॉट में कटता है, इसलिए किसी साइज़ या रंग में डिलीवर की गई मात्रा ऑर्डर की गई मात्रा से थोड़ी अलग हो सकती है। बिल उतनी ही मात्रा का बनता है जितनी वास्तव में डिलीवर हुई।</li>',
  '</ul>',

  '<h2>6. बदलाव और रद्द करना</h2>',
  '<ul>',
  '<li><strong>उत्पादन शुरू होने से पहले:</strong> आप बल्क या कस्टम ऑर्डर लिखित में रद्द कर सकते हैं। आपके ऑर्डर पर हो चुका ख़र्च, जैसे उसके लिए खरीदा या रंगा गया कपड़ा, सैंपलिंग, प्रिंट स्क्रीन और एम्ब्रॉयडरी डिजिटाइज़िंग, काटकर एडवांस वापस किया जाएगा।</li>',
  '<li><strong>उत्पादन शुरू होने के बाद</strong> (कपड़ा कट चुका हो, या प्रिंटिंग या एम्ब्रॉयडरी शुरू हो चुकी हो): ऑर्डर रद्द नहीं किया जा सकता और दिया गया एडवांस ज़ब्त माना जाएगा।</li>',
  '<li>मंज़ूरी के बाद मात्रा, साइज़, रंग या आर्टवर्क में बदलाव तभी संभव है जब हम लिखित में सहमत हों; इससे कीमत और डिलीवरी की तारीख़ बदल सकती है।</li>',
  '<li>रिटेल ऑर्डर डिस्पैच से पहले रद्द किया जा सकता है और पूरा रिफ़ंड मिलेगा।</li>',
  '</ul>',

  '<h2>7. कस्टम ब्रांडिंग और बौद्धिक संपदा</h2>',
  '<ul>',
  '<li>आप पुष्टि करते हैं कि जो भी लोगो, नाम, डिज़ाइन और आर्टवर्क आप हमसे बनवाते हैं, उसके आप मालिक हैं या आपके पास उसका लाइसेंस है, और आपके निर्देश पर उनके इस्तेमाल से उठने वाले किसी भी दावे की ज़िम्मेदारी आपकी होगी।</li>',
  '<li>आपका दिया आर्टवर्क आपका ही रहता है। जब तक आप हमें उसे सैंपल के रूप में दिखाने की अनुमति न दें, हम उसका इस्तेमाल केवल आपका ऑर्डर बनाने के लिए करते हैं।</li>',
  '<li>हमारे अपने डिज़ाइन, पैटर्न, फ़ोटो और वेबसाइट की सामग्री हमारी है और हमारी अनुमति के बिना कॉपी नहीं की जा सकती।</li>',
  '</ul>',

  '<h2>8. साइज़, रंग और देखभाल</h2>',
  '<ul>',
  '<li>नाप में सामान्य मैन्युफ़ैक्चरिंग टॉलरेंस लागू होती है, जैसा <a href="/hi/size-guide">साइज़ गाइड</a> या आपके कोटेशन में बताया गया है।</li>',
  '<li>अलग-अलग डाई लॉट में शेड थोड़ा अलग हो सकता है और स्क्रीन पर रंग कपड़े से अलग दिखता है। ऐसा फ़र्क़ ख़राबी नहीं माना जाएगा।</li>',
  '<li>गारमेंट की धुलाई और देखभाल वॉश-केयर लेबल के अनुसार करनी होगी।</li>',
  '</ul>',

  '<h2>9. डिलीवरी</h2>',
  '<ul>',
  '<li>हम कूरियर और ट्रांसपोर्ट कंपनियों के ज़रिए भारत के भीतर डिलीवरी करते हैं। कैरियर की बताई डिलीवरी तारीख़ अनुमान होती है। पूरी जानकारी हमारी <a href="/hi/shipping">शिपिंग पॉलिसी</a> में है।</li>',
  '<li>रिटेल ऑर्डर में माल आपके पते पर डिलीवर होने तक उसकी ज़िम्मेदारी हमारी है। ट्रांसपोर्ट से भेजे गए बल्क ऑर्डर में, जब तक कोटेशन में कुछ और न लिखा हो, माल ट्रांसपोर्टर को सौंपते ही ज़िम्मेदारी आपकी हो जाती है।</li>',
  '<li>कार्टन पहुँचने पर जाँच लें। दिखने वाले नुक़सान या कमी की सूचना, फ़ोटो के साथ, कैरियर को और हमें दें, जैसा शिपिंग पॉलिसी में बताया गया है।</li>',
  '</ul>',

  '<h2>10. रिटर्न, ख़राबी और रिफ़ंड</h2>',
  '<ul>',
  '<li>कस्टम, प्राइवेट लेबल और बल्क माल ख़ास आपके लिए बनाया जाता है। मैन्युफ़ैक्चरिंग ख़राबी को छोड़कर, इसे वापस या बदला नहीं जा सकता।</li>',
  '<li>मैन्युफ़ैक्चरिंग ख़राबी का मतलब है कपड़े, सिलाई, प्रिंटिंग या नाप में तय टॉलरेंस से ज़्यादा की ख़राबी। दावा करने के लिए हमारी <a href="/hi/returns">रिटर्न पॉलिसी</a> में लिखी अवधि के भीतर ऑर्डर नंबर और साफ़ फ़ोटो या वीडियो के साथ हमें लिखें। जाँच के लिए हम पीस वापस मँगवा सकते हैं।</li>',
  '<li>दावा स्वीकार होने पर हम ख़राब पीस की मरम्मत करेंगे, उन्हें बदलेंगे या उनका रिफ़ंड देंगे। हमारी ज़िम्मेदारी उन पीस की कीमत तक सीमित है।</li>',
  '<li>रिटेल खरीद रिटर्न पॉलिसी के अनुसार वापस की जा सकती है।</li>',
  '</ul>',

  '<h2>11. ज़िम्मेदारी की सीमा</h2>',
  '<p>हम अप्रत्यक्ष या परिणामी नुक़सान, जैसे मुनाफ़े का नुक़सान, बिज़नेस का नुक़सान या किसी छूटे हुए इवेंट का ख़र्च, के लिए ज़िम्मेदार नहीं हैं। इन शर्तों की कोई भी बात भारतीय उपभोक्ता संरक्षण क़ानून के तहत आपके उन अधिकारों को सीमित नहीं करती जिन्हें हटाया नहीं जा सकता।</p>',
  '<p>हड़ताल, ट्रांसपोर्ट में रुकावट, बिजली की ख़राबी, प्राकृतिक घटनाएँ और सरकारी कार्रवाई जैसी, हमारे उचित नियंत्रण से बाहर की घटनाओं से हुई देरी या चूक के लिए हम ज़िम्मेदार नहीं हैं।</p>',

  '<h2>12. वेबसाइट का इस्तेमाल</h2>',
  '<ul>',
  '<li>अपना पासवर्ड और वन-टाइम पासवर्ड (OTP) गोपनीय रखें। आपके अकाउंट से दिए गए ऑर्डर की ज़िम्मेदारी आपकी है।</li>',
  '<li>वेबसाइट का दुरुपयोग न करें, बिना अनुमति उसमें घुसने की कोशिश न करें और उसकी सामग्री को व्यावसायिक इस्तेमाल के लिए कॉपी न करें।</li>',
  '<li>हम प्रोडक्ट, रंग और कीमत सही दिखाने की कोशिश करते हैं। ग़लती हो सकती है और पता चलते ही सुधार दी जाती है।</li>',
  '</ul>',

  '<h2>13. प्राइवेसी</h2>',
  '<p>व्यक्तिगत डेटा का इस्तेमाल हम अपनी <a href="/hi/privacy">प्राइवेसी पॉलिसी</a> के अनुसार करते हैं।</p>',

  '<h2>14. लागू क़ानून और विवाद</h2>',
  '<p>इन शर्तों पर भारत के क़ानून लागू होते हैं। उपभोक्ता आयोग में जाने के उपभोक्ता के अधिकार के अधीन, इनसे जुड़े विवादों पर {city} की अदालतों का अधिकार क्षेत्र होगा। कृपया पहले हमें लिखें; ज़्यादातर समस्याएँ सीधे बातचीत से सुलझ जाती हैं।</p>',

  '<h2>15. संपर्क और शिकायत</h2>',
  '<p>किसी ऑर्डर या इन शर्तों के बारे में सवाल या शिकायत के लिए {email} पर लिखें या {phone} पर कॉल करें। शिकायत अधिकारी: [नाम जोड़ा जाना है], {email}।</p>',

  '<h2>16. इन शर्तों में बदलाव</h2>',
  '<p>हम इन शर्तों को अपडेट कर सकते हैं। आपके ऑर्डर की तारीख़ को इस पेज पर जो संस्करण प्रकाशित था, वही उस ऑर्डर पर लागू होगा।</p>',
].join('');

export const termsPage: PageDefaults = {
  en: {
    title: 'Terms and conditions',
    seoDescription:
      'Terms and conditions for quotations, bulk and retail orders, payment, cancellation, custom branding, delivery, returns and use of the {brand} website.',
    template: 'policy',
    blocks: withIds('terms', [
      b(
        'heading',
        {
          eyebrow: 'Legal',
          title: 'Terms and conditions',
          text: 'These terms apply to every quotation, order and purchase from {brand}, and to your use of this website.',
          level: 'h1',
          showUpdated: true,
        },
        { style: { spacing: 'sm' } },
      ),
      b(
        'announcement-bar',
        {
          tone: 'notice',
          text: 'Draft – have this reviewed by a lawyer. This is a starter document for {brand} and has not yet been reviewed for legal accuracy.',
        },
        { style: { spacing: 'none' } },
      ),
      b('rich-text', { width: 'narrow', html: EN_HTML }, { style: { spacing: 'md' } }),
    ]),
  },
  hi: {
    title: 'नियम और शर्तें',
    seoDescription:
      '{brand} की वेबसाइट के इस्तेमाल और कोटेशन, बल्क व रिटेल ऑर्डर, भुगतान, रद्द करने, कस्टम ब्रांडिंग, डिलीवरी और रिटर्न से जुड़े नियम और शर्तें।',
    template: 'policy',
    blocks: withIds('terms', [
      b(
        'heading',
        {
          eyebrow: 'क़ानूनी',
          title: 'नियम और शर्तें',
          text: 'ये शर्तें {brand} के हर कोटेशन, ऑर्डर और खरीद पर, और इस वेबसाइट के आपके इस्तेमाल पर लागू होती हैं।',
          level: 'h1',
          showUpdated: true,
        },
        { style: { spacing: 'sm' } },
      ),
      b(
        'announcement-bar',
        {
          tone: 'notice',
          text: 'ड्राफ़्ट – इसे वकील से जँचवा लें। यह {brand} के लिए एक शुरुआती दस्तावेज़ है और इसकी क़ानूनी जाँच अभी नहीं हुई है।',
        },
        { style: { spacing: 'none' } },
      ),
      b('rich-text', { width: 'narrow', html: HI_HTML }, { style: { spacing: 'md' } }),
    ]),
  },
};
