/**
 * PRIVACY POLICY — STARTER DRAFT written around India's Digital Personal Data
 * Protection Act, 2023 (DPDP Act). Editable in Admin → Pages.
 *
 * ⚠️  Not legal advice. The page opens with a visible "Draft – have this reviewed by a
 * lawyer" notice; remove that block only after a lawyer has reviewed the text.
 * Service providers are described by category, not by name, and no retention period
 * is stated as a number: the owner must confirm both (docs/CONTENT-CHECKLIST.md).
 * "[name to be added]" is a visible placeholder for the grievance officer.
 */
import { b, withIds, type PageDefaults } from './helpers';

const EN_HTML = [
  '<h2>1. Who is responsible for your data</h2>',
  '<p>{brand}, a garment manufacturer in {city}, India, decides why and how your personal data is used on this website and in our order process. Under the Digital Personal Data Protection Act, 2023 (the "DPDP Act") we are the Data Fiduciary and you are the Data Principal. You can reach us at {email} or {phone}.</p>',

  '<h2>2. What we collect</h2>',
  '<ul>',
  '<li><strong>Contact and account details:</strong> name, mobile number, e-mail address, language preference and, if you create an account, a password that is stored only in protected (hashed) form.</li>',
  '<li><strong>Business details:</strong> business name, GSTIN, billing and delivery addresses.</li>',
  '<li><strong>Order details:</strong> products, sizes, quantities, artwork and files you upload, quotations, invoices, and delivery and return records.</li>',
  "<li><strong>Payment details:</strong> the payment method, transaction reference and status. Card numbers, UPI PINs and banking passwords are entered on the payment provider's page and are never seen or stored by us.</li>",
  '<li><strong>Messages:</strong> enquiries, e-mails, WhatsApp chats and notes of calls with our team.</li>',
  '<li><strong>Technical data:</strong> IP address, device and browser type, pages viewed and, where you agree, analytics and advertising cookies. The campaign link that brought you to the site may be saved with your enquiry.</li>',
  '</ul>',

  '<h2>3. Why we use it</h2>',
  '<ul>',
  '<li>To reply to your enquiries and prepare quotations.</li>',
  '<li>To create your account, verify your mobile number or e-mail address, and keep the account secure.</li>',
  '<li>To process, produce, bill, deliver and support your orders, including returns and refunds.</li>',
  '<li>To meet our legal duties, such as issuing GST invoices and keeping tax and accounting records.</li>',
  '<li>To prevent fraud and misuse of the website.</li>',
  '<li>To send you updates about your order. Marketing messages, such as offers and new products, are sent only if you have opted in.</li>',
  '<li>To understand how the website is used and to improve it, if you have accepted analytics cookies.</li>',
  '</ul>',

  '<h2>4. Consent and lawful use</h2>',
  '<p>We process personal data with your consent, or for the legitimate uses that the DPDP Act permits: for example, when you give us your details in order to get a quotation or place an order, and where a law requires us to keep records. Where we rely on consent, we ask for it in clear words at the point where the data is collected, and separately for marketing. You can withdraw consent at any time (see section 8). Withdrawal does not affect what was done before it, or data that we must keep by law.</p>',

  '<h2>5. Who we share it with</h2>',
  '<p>We do not sell personal data. We share only what is needed with:</p>',
  '<ul>',
  '<li>payment providers and banks, to collect and refund payments;</li>',
  '<li>courier and transport companies, to deliver your order (name, address and phone number);</li>',
  '<li>providers of website hosting, database, e-mail, SMS and WhatsApp messaging services, who process data on our instructions;</li>',
  '<li>analytics and advertising providers, only if you have accepted those cookies;</li>',
  '<li>our accountants, auditors and legal advisers; and</li>',
  '<li>government, tax or law-enforcement authorities, when the law requires it.</li>',
  '</ul>',
  '<p>Some of these providers may process data on servers outside India. We use them only as Indian law permits.</p>',

  '<h2>6. Cookies</h2>',
  "<p>Essential cookies keep you signed in, remember your cart and language, and protect our forms. Analytics and advertising cookies are used only after you accept them in the cookie notice. You can withdraw that permission at any time by clearing this site's cookies in your browser; the notice will then ask you again.</p>",

  '<h2>7. How long we keep it</h2>',
  '<p>We keep personal data only for as long as it is needed for the purpose it was collected for. Invoices and accounting records are kept for the period that tax and company law require. Enquiries that do not become orders, and accounts that are no longer used, are deleted or anonymised after a reasonable period. When you ask us to erase your data we do so, unless a law requires us to keep it.</p>',

  '<h2>8. Your rights</h2>',
  '<p>Under the DPDP Act you may:</p>',
  '<ul>',
  '<li>ask for a summary of the personal data we hold about you and how it is being processed;</li>',
  '<li>ask us to correct, complete or update it;</li>',
  '<li>ask us to erase it when it is no longer needed and no law requires us to keep it;</li>',
  '<li>withdraw your consent, including for marketing messages and non-essential cookies;</li>',
  '<li>nominate another person to exercise your rights if you die or become unable to act; and</li>',
  '<li>raise a grievance with us and, if you are not satisfied with our response, with the Data Protection Board of India.</li>',
  '</ul>',
  '<p>To use any of these rights, write to {email} or call {phone}. We may need to confirm your identity first. Many details can also be changed from your account.</p>',

  '<h2>9. Children</h2>',
  '<p>This website and our services are meant for adults and businesses. We do not knowingly collect personal data from anyone under 18 without verifiable consent from a parent or guardian, and we do not track children or target advertising at them. School uniform orders are placed by the school or by parents.</p>',

  '<h2>10. Security</h2>',
  '<p>We use reasonable technical and organisational safeguards, including encrypted connections (HTTPS) and staff access limited by role. No system is completely secure. If a personal data breach that affects you occurs, we will inform you and the Data Protection Board of India as the law requires.</p>',

  '<h2>11. Grievance officer</h2>',
  '<p>Grievance officer: [name to be added]. E-mail: {email}. Phone: {phone}. Our postal address is on the <a href="/contact">contact page</a>. We acknowledge complaints promptly and respond within the time the law requires.</p>',

  '<h2>12. Changes to this policy</h2>',
  '<p>We may update this policy. The date at the top of the page shows when it was last changed. Important changes will be announced on this page or sent to you by message.</p>',
].join('');

const HI_HTML = [
  '<h2>1. आपके डेटा के लिए कौन ज़िम्मेदार है</h2>',
  '<p>{brand}, {city}, भारत में स्थित गारमेंट निर्माता, यह तय करता है कि इस वेबसाइट और हमारी ऑर्डर प्रक्रिया में आपका व्यक्तिगत डेटा क्यों और कैसे इस्तेमाल होगा। डिजिटल व्यक्तिगत डेटा संरक्षण अधिनियम, 2023 ("DPDP Act") के तहत हम डेटा फ़िड्यूशरी हैं और आप डेटा प्रिंसिपल हैं। आप हमसे {email} या {phone} पर संपर्क कर सकते हैं।</p>',

  '<h2>2. हम क्या जानकारी लेते हैं</h2>',
  '<ul>',
  '<li><strong>संपर्क और अकाउंट की जानकारी:</strong> नाम, मोबाइल नंबर, ई-मेल पता, भाषा की पसंद और, अगर आप अकाउंट बनाते हैं, तो पासवर्ड, जो केवल सुरक्षित (हैश किए हुए) रूप में रखा जाता है।</li>',
  '<li><strong>बिज़नेस की जानकारी:</strong> बिज़नेस का नाम, GSTIN, बिलिंग और डिलीवरी के पते।</li>',
  '<li><strong>ऑर्डर की जानकारी:</strong> प्रोडक्ट, साइज़, मात्रा, आपका अपलोड किया आर्टवर्क और फ़ाइलें, कोटेशन, इनवॉइस, और डिलीवरी व रिटर्न का रिकॉर्ड।</li>',
  '<li><strong>भुगतान की जानकारी:</strong> भुगतान का तरीक़ा, ट्रांज़ैक्शन रेफ़रेंस और स्थिति। कार्ड नंबर, UPI PIN और बैंकिंग पासवर्ड पेमेंट प्रोवाइडर के पेज पर डाले जाते हैं; हम उन्हें न देखते हैं, न रखते हैं।</li>',
  '<li><strong>संदेश:</strong> पूछताछ, ई-मेल, WhatsApp चैट और हमारी टीम से हुई कॉल के नोट।</li>',
  '<li><strong>तकनीकी डेटा:</strong> IP पता, डिवाइस और ब्राउज़र का प्रकार, देखे गए पेज और, आपकी सहमति होने पर, एनालिटिक्स और विज्ञापन की कुकी। जिस कैंपेन लिंक से आप साइट पर आए, वह आपकी पूछताछ के साथ सेव हो सकता है।</li>',
  '</ul>',

  '<h2>3. हम इसका इस्तेमाल क्यों करते हैं</h2>',
  '<ul>',
  '<li>आपकी पूछताछ का जवाब देने और कोटेशन तैयार करने के लिए।</li>',
  '<li>आपका अकाउंट बनाने, मोबाइल नंबर या ई-मेल की पुष्टि करने और अकाउंट को सुरक्षित रखने के लिए।</li>',
  '<li>आपके ऑर्डर को प्रोसेस करने, बनाने, बिल करने, डिलीवर करने और उसमें मदद करने के लिए, जिसमें रिटर्न और रिफ़ंड शामिल हैं।</li>',
  '<li>क़ानूनी ज़िम्मेदारियाँ निभाने के लिए, जैसे GST इनवॉइस जारी करना और टैक्स व अकाउंटिंग का रिकॉर्ड रखना।</li>',
  '<li>धोखाधड़ी और वेबसाइट के दुरुपयोग को रोकने के लिए।</li>',
  '<li>आपको ऑर्डर के अपडेट भेजने के लिए। ऑफ़र और नए प्रोडक्ट जैसे मार्केटिंग संदेश तभी भेजे जाते हैं जब आपने इसके लिए सहमति दी हो।</li>',
  '<li>यह समझने के लिए कि वेबसाइट कैसे इस्तेमाल होती है और उसे बेहतर बनाने के लिए, अगर आपने एनालिटिक्स कुकी स्वीकार की हैं।</li>',
  '</ul>',

  '<h2>4. सहमति और वैध उपयोग</h2>',
  '<p>हम व्यक्तिगत डेटा आपकी सहमति से, या उन वैध उपयोगों के लिए प्रोसेस करते हैं जिनकी DPDP Act अनुमति देता है: जैसे, जब आप कोटेशन पाने या ऑर्डर देने के लिए अपनी जानकारी देते हैं, और जहाँ कोई क़ानून हमसे रिकॉर्ड रखने को कहता है। जहाँ हम सहमति पर निर्भर हैं, वहाँ डेटा लेते समय साफ़ शब्दों में सहमति माँगते हैं, और मार्केटिंग के लिए अलग से। आप कभी भी सहमति वापस ले सकते हैं (धारा 8 देखें)। सहमति वापस लेने से उससे पहले हुई प्रोसेसिंग पर, या उस डेटा पर जिसे रखना क़ानूनन ज़रूरी है, असर नहीं पड़ता।</p>',

  '<h2>5. हम इसे किसके साथ साझा करते हैं</h2>',
  '<p>हम व्यक्तिगत डेटा बेचते नहीं हैं। हम केवल ज़रूरी जानकारी इनके साथ साझा करते हैं:</p>',
  '<ul>',
  '<li>पेमेंट प्रोवाइडर और बैंक, भुगतान लेने और रिफ़ंड करने के लिए;</li>',
  '<li>कूरियर और ट्रांसपोर्ट कंपनियाँ, आपका ऑर्डर पहुँचाने के लिए (नाम, पता और फ़ोन नंबर);</li>',
  '<li>वेबसाइट होस्टिंग, डेटाबेस, ई-मेल, SMS और WhatsApp मैसेजिंग सेवा देने वाली कंपनियाँ, जो हमारे निर्देश पर डेटा प्रोसेस करती हैं;</li>',
  '<li>एनालिटिक्स और विज्ञापन सेवा देने वाली कंपनियाँ, केवल तब जब आपने वे कुकी स्वीकार की हों;</li>',
  '<li>हमारे अकाउंटेंट, ऑडिटर और क़ानूनी सलाहकार; और</li>',
  '<li>सरकारी, टैक्स या क़ानून लागू करने वाली एजेंसियाँ, जब क़ानून इसकी माँग करे।</li>',
  '</ul>',
  '<p>इनमें से कुछ सेवा प्रदाता भारत के बाहर के सर्वर पर डेटा प्रोसेस कर सकते हैं। हम उनका इस्तेमाल उतना ही करते हैं जितनी भारतीय क़ानून अनुमति देता है।</p>',

  '<h2>6. कुकी</h2>',
  '<p>ज़रूरी कुकी आपको साइन-इन रखती हैं, आपका कार्ट और भाषा याद रखती हैं और हमारे फ़ॉर्म को सुरक्षित रखती हैं। एनालिटिक्स और विज्ञापन की कुकी तभी इस्तेमाल होती हैं जब आप कुकी नोटिस में उन्हें स्वीकार करें। आप अपने ब्राउज़र में इस साइट की कुकी हटाकर यह अनुमति कभी भी वापस ले सकते हैं; इसके बाद नोटिस आपसे दोबारा पूछेगा।</p>',

  '<h2>7. हम इसे कब तक रखते हैं</h2>',
  '<p>हम व्यक्तिगत डेटा उतने ही समय तक रखते हैं जितना उस उद्देश्य के लिए ज़रूरी है जिसके लिए वह लिया गया था। इनवॉइस और अकाउंटिंग रिकॉर्ड उतनी अवधि तक रखे जाते हैं जितनी टैक्स और कंपनी क़ानून में ज़रूरी है। जो पूछताछ ऑर्डर में नहीं बदलती और जो अकाउंट अब इस्तेमाल में नहीं हैं, उन्हें उचित अवधि के बाद हटा दिया जाता है या उनकी पहचान मिटा दी जाती है। जब आप अपना डेटा मिटाने को कहते हैं तो हम ऐसा करते हैं, जब तक कोई क़ानून उसे रखने को न कहे।</p>',

  '<h2>8. आपके अधिकार</h2>',
  '<p>DPDP Act के तहत आप:</p>',
  '<ul>',
  '<li>हमारे पास मौजूद अपने व्यक्तिगत डेटा और उसकी प्रोसेसिंग का सारांश माँग सकते हैं;</li>',
  '<li>उसे सही करने, पूरा करने या अपडेट करने को कह सकते हैं;</li>',
  '<li>जब उसकी ज़रूरत न रहे और कोई क़ानून उसे रखने को न कहे, तो उसे मिटाने को कह सकते हैं;</li>',
  '<li>अपनी सहमति वापस ले सकते हैं, मार्केटिंग संदेशों और ग़ैर-ज़रूरी कुकी के लिए भी;</li>',
  '<li>किसी दूसरे व्यक्ति को नामित कर सकते हैं, जो आपकी मृत्यु या अक्षमता की स्थिति में आपके अधिकारों का इस्तेमाल करे; और</li>',
  '<li>हमारे पास शिकायत कर सकते हैं और, हमारे जवाब से संतुष्ट न होने पर, भारतीय डेटा संरक्षण बोर्ड के पास जा सकते हैं।</li>',
  '</ul>',
  '<p>इनमें से किसी भी अधिकार के लिए {email} पर लिखें या {phone} पर कॉल करें। पहले हमें आपकी पहचान की पुष्टि करनी पड़ सकती है। कई जानकारियाँ आप अपने अकाउंट से भी बदल सकते हैं।</p>',

  '<h2>9. बच्चे</h2>',
  '<p>यह वेबसाइट और हमारी सेवाएँ वयस्कों और बिज़नेस के लिए हैं। माता-पिता या अभिभावक की प्रमाणित सहमति के बिना हम जान-बूझकर 18 साल से कम उम्र के किसी व्यक्ति का व्यक्तिगत डेटा नहीं लेते, और हम बच्चों को ट्रैक नहीं करते, न उन्हें लक्ष्य बनाकर विज्ञापन दिखाते हैं। स्कूल यूनिफ़ॉर्म के ऑर्डर स्कूल या अभिभावक देते हैं।</p>',

  '<h2>10. सुरक्षा</h2>',
  '<p>हम उचित तकनीकी और संगठनात्मक सुरक्षा उपाय अपनाते हैं, जिनमें एन्क्रिप्टेड कनेक्शन (HTTPS) और भूमिका के अनुसार सीमित स्टाफ़ एक्सेस शामिल हैं। कोई भी सिस्टम पूरी तरह सुरक्षित नहीं होता। अगर आपके व्यक्तिगत डेटा से जुड़ी कोई सेंध लगती है, तो हम क़ानून के अनुसार आपको और भारतीय डेटा संरक्षण बोर्ड को सूचित करेंगे।</p>',

  '<h2>11. शिकायत अधिकारी</h2>',
  '<p>शिकायत अधिकारी: [नाम जोड़ा जाना है]। ई-मेल: {email}। फ़ोन: {phone}। हमारा डाक पता <a href="/hi/contact">संपर्क पेज</a> पर दिया गया है। हम शिकायत मिलने की सूचना तुरंत देते हैं और क़ानून में तय समय के भीतर जवाब देते हैं।</p>',

  '<h2>12. इस पॉलिसी में बदलाव</h2>',
  '<p>हम इस पॉलिसी को अपडेट कर सकते हैं। पेज के ऊपर दी गई तारीख़ बताती है कि इसे आख़िरी बार कब बदला गया। ज़रूरी बदलावों की सूचना इस पेज पर या संदेश से दी जाएगी।</p>',
].join('');

export const privacyPage: PageDefaults = {
  en: {
    title: 'Privacy policy',
    seoDescription:
      'How {brand} collects, uses, shares and protects personal data, and the rights you have under the Digital Personal Data Protection Act, 2023.',
    template: 'policy',
    blocks: withIds('privacy', [
      b(
        'heading',
        {
          eyebrow: 'Legal',
          title: 'Privacy policy',
          text: 'How {brand} collects, uses, shares and protects your personal data, and the rights you have under the Digital Personal Data Protection Act, 2023.',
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
    title: 'प्राइवेसी पॉलिसी',
    seoDescription:
      '{brand} व्यक्तिगत डेटा कैसे लेता है, इस्तेमाल करता है, साझा करता है और सुरक्षित रखता है, और डिजिटल व्यक्तिगत डेटा संरक्षण अधिनियम, 2023 के तहत आपके क्या अधिकार हैं।',
    template: 'policy',
    blocks: withIds('privacy', [
      b(
        'heading',
        {
          eyebrow: 'क़ानूनी',
          title: 'प्राइवेसी पॉलिसी',
          text: '{brand} आपका व्यक्तिगत डेटा कैसे लेता है, इस्तेमाल करता है, साझा करता है और सुरक्षित रखता है, और डिजिटल व्यक्तिगत डेटा संरक्षण अधिनियम, 2023 के तहत आपके क्या अधिकार हैं।',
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
