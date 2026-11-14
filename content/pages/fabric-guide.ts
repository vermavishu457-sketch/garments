/**
 * FABRIC GUIDE — default content. Editable in Admin → Pages.
 * This is general textile knowledge (what each knit is, what GSM means), written so
 * that it is true of the fabric type, not a claim about this factory's stock. GSM
 * ranges are labelled "typical"; what is actually offered is on each product page.
 */
import { b, img, withIds, type PageDefaults } from './helpers';

const row = (cells: string[]) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`;
const table = (head: string[], rows: string[][]) =>
  `<table><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(row).join('')}</tbody></table>`;

const en = withIds('fabric-guide', [
  b(
    'heading',
    {
      eyebrow: 'Fabric guide',
      title: 'Choosing the right fabric and GSM',
      text: 'A plain-language guide to the knitted fabrics used for t-shirts, polos, hoodies, track suits and sportswear, and to what GSM means for weight, feel and price.',
      level: 'h1',
      showUpdated: true,
    },
    { style: { spacing: 'sm' } },
  ),
  b(
    'image-text',
    {
      eyebrow: 'GSM explained',
      title: 'What GSM tells you, and what it does not',
      body: '<p>GSM means grams per square metre: the weight of one square metre of the fabric. A higher GSM fabric is heavier and usually thicker; a lower GSM fabric is lighter and cooler to wear.</p><p>GSM is not a quality grade. A 180 GSM t-shirt in fine combed cotton can feel better and last longer than a 220 GSM one in coarse yarn. Choose the GSM for the season and the use, then compare yarn and finish.</p>',
      bullets: [
        { text: 'Under 160 GSM: light, for summer and promotions' },
        { text: '160–200 GSM: everyday t-shirts and polos' },
        { text: '200–260 GSM: heavy t-shirts, light sweatshirts' },
        { text: '280 GSM and above: hoodies and winter wear' },
      ],
      image: img('fabric-1', 'Close-up of knitted fabric'),
      imagePosition: 'right',
      imageRatio: 'landscape',
    },
    { animation: 'mask-reveal', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'Fabrics at a glance',
      title: 'Six fabrics, and what each is good for',
      intro:
        'GSM ranges below are typical for each fabric type. The fabrics and weights available for a particular product are listed on its product page.',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'shirt',
          title: 'Cotton single jersey',
          text: 'The smooth, breathable knit of most round-neck t-shirts. Combed and bio-washed versions feel softer and pill less. Typically 160–220 GSM.',
        },
        {
          icon: 'layers',
          title: 'Cotton pique',
          text: 'A textured, honeycomb-like knit that holds its shape and hides sweat marks. The standard fabric for polo t-shirts and many uniforms. Typically 180–240 GSM.',
        },
        {
          icon: 'thermometer',
          title: 'Fleece',
          text: 'A knit brushed on the inside into a soft, warm pile. Used for hoodies, sweatshirts and winter track suits. Typically 280–340 GSM.',
        },
        {
          icon: 'droplets',
          title: 'Loop knit / French terry',
          text: 'Smooth outside, small loops inside. Lighter and more breathable than fleece. Used for sweatshirts, joggers and shorts. Typically 220–300 GSM.',
        },
        {
          icon: 'wind',
          title: 'Dri-fit polyester',
          text: 'A polyester knit that moves sweat away from the skin and dries quickly. Used for sportswear and event t-shirts; suited to sublimation printing. Typically 130–180 GSM.',
        },
        {
          icon: 'gauge',
          title: 'Lycra blends',
          text: 'Cotton or polyester with a small share of elastane (lycra) for stretch and recovery. Used for fitted t-shirts, track pants, leggings and capris. Typically 180–240 GSM.',
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'rich-text',
    {
      width: 'narrow',
      html: `<h2>Which fabric for which garment</h2><p>A starting point, not a rule. The figures are typical ranges used in the trade.</p>${table(
        ['Garment', 'Common fabric', 'Typical GSM'],
        [
          ['Round-neck t-shirt', 'Cotton single jersey', '160–200'],
          ['Polo t-shirt', 'Cotton pique', '200–240'],
          ['Sports or event t-shirt', 'Dri-fit polyester', '130–160'],
          ['Hoodie or sweatshirt', 'Fleece or French terry', '260–340'],
          ['Track pants and lowers', 'Terry, lycra blends or polyester knits', '180–280'],
          ['Shorts and capris', 'Single jersey, terry or lycra blends', '160–240'],
        ],
      )}`,
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'image-text',
    {
      eyebrow: 'Fibre',
      title: 'Cotton, polyester or a blend?',
      body: '<p><strong>Cotton</strong> is soft, breathable and comfortable in heat, and takes most kinds of printing well. It can shrink and fade more than synthetics.</p><p><strong>Polyester</strong> is strong, holds colour, resists creasing and dries fast. It is less breathable than cotton unless it is knitted for moisture management.</p><p><strong>Blends</strong> such as cotton-polyester sit in between: less shrinkage and a lower price than pure cotton, with a softer feel than pure polyester.</p>',
      image: img('fabric-2', 'Fabric rolls in different colours'),
      imagePosition: 'left',
      imageRatio: 'landscape',
    },
    { animation: 'mask-reveal', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'Glossary',
      title: 'Terms you will hear from a manufacturer',
      columns: '2',
      variant: 'lines',
      items: [
        {
          icon: 'sparkles',
          title: 'Combed cotton',
          text: 'Cotton that has been combed to remove short fibres, giving a smoother and stronger yarn.',
        },
        {
          icon: 'droplets',
          title: 'Bio-wash',
          text: 'An enzyme wash that removes surface fuzz, so the fabric feels smoother and pills less.',
        },
        {
          icon: 'ruler',
          title: 'Compacting (pre-shrunk)',
          text: 'A finishing process that reduces how much a knitted fabric shrinks after washing.',
        },
        {
          icon: 'palette',
          title: 'Colour fastness',
          text: 'How well a colour resists washing, rubbing and sunlight.',
        },
        {
          icon: 'gauge',
          title: 'Shrinkage',
          text: 'The change in size after washing. Knitted cotton shrinks more than polyester.',
        },
        {
          icon: 'layers',
          title: 'Pilling',
          text: 'Small balls of fibre that form on the surface with wear. Better yarn and finishing reduce it.',
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'image-text',
    {
      eyebrow: 'Before you order',
      title: 'Ask for swatches',
      body: '<p>Photographs cannot show how a fabric feels in the hand or its exact shade. For a bulk order, ask for fabric swatches or a sample before you confirm. The fabric, GSM and colour agreed are written on your quotation.</p>',
      image: img('fabric-3', 'Fabric swatches'),
      imagePosition: 'right',
      imageRatio: 'landscape',
      primaryCta: { label: 'Request a quote', href: '/bulk-order#quote' },
      secondaryLink: { label: 'Size guide', href: '/size-guide' },
    },
    { animation: 'mask-reveal', style: { spacing: 'md' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'FAQ',
      title: 'Fabric questions',
      source: 'custom',
      items: [
        {
          question: 'What GSM is best for a t-shirt?',
          answer:
            'For everyday round-neck t-shirts, 160–180 GSM is the most common choice. Go up to 200–220 GSM for a heavier feel, and down to 140–150 GSM for light promotional t-shirts.',
        },
        {
          question: 'Does a higher GSM mean better quality?',
          answer:
            'No. GSM is only the weight of the fabric. Yarn quality, knitting and finishing decide how it feels and how long it lasts.',
        },
        {
          question: 'Which fabric is best for printing?',
          answer:
            'Cotton single jersey suits most print methods. Sublimation printing needs polyester. Tell us your design and we will suggest a fabric and method.',
        },
        {
          question: 'Will a cotton t-shirt shrink?',
          answer:
            'All cotton knits shrink a little. Compacted and pre-washed fabrics shrink less. Washing in cold water and drying on a line keeps the size best.',
        },
        {
          question: 'What is the difference between fleece and French terry?',
          answer:
            'Both are sweatshirt fabrics. Fleece is brushed on the inside, so it is warmer and softer. French terry keeps its loops, so it is lighter and suits milder weather.',
        },
      ],
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'Tell us the garment. We will suggest the fabric.',
      text: 'Share the use, the season and your budget per piece with your quote request.',
      primaryCta: { label: 'Get a bulk quote', href: '/bulk-order#quote' },
      secondaryCta: { label: 'Browse products', href: '/products' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

const hi = withIds('fabric-guide', [
  b(
    'heading',
    {
      eyebrow: 'फ़ैब्रिक गाइड',
      title: 'सही फ़ैब्रिक और GSM कैसे चुनें',
      text: 'टी-शर्ट, पोलो, हुडी, ट्रैक सूट और स्पोर्ट्सवियर में इस्तेमाल होने वाले निटेड फ़ैब्रिक की आसान भाषा में जानकारी, और GSM का वज़न, एहसास और कीमत से क्या संबंध है।',
      level: 'h1',
      showUpdated: true,
    },
    { style: { spacing: 'sm' } },
  ),
  b(
    'image-text',
    {
      eyebrow: 'GSM क्या है',
      title: 'GSM क्या बताता है, और क्या नहीं',
      body: '<p>GSM का मतलब है ग्राम प्रति वर्ग मीटर, यानी एक वर्ग मीटर कपड़े का वज़न। ज़्यादा GSM वाला कपड़ा भारी और आमतौर पर मोटा होता है; कम GSM वाला हल्का और पहनने में ठंडा रहता है।</p><p>GSM क्वालिटी का पैमाना नहीं है। बारीक कॉम्ब्ड कॉटन की 180 GSM टी-शर्ट, मोटे धागे की 220 GSM टी-शर्ट से बेहतर लग सकती है और ज़्यादा चल सकती है। पहले मौसम और इस्तेमाल के हिसाब से GSM चुनें, फिर धागे और फ़िनिश की तुलना करें।</p>',
      bullets: [
        { text: '160 GSM से कम: हल्का, गर्मी और प्रमोशन के लिए' },
        { text: '160–200 GSM: रोज़ की टी-शर्ट और पोलो' },
        { text: '200–260 GSM: भारी टी-शर्ट, हल्की स्वेटशर्ट' },
        { text: '280 GSM और ऊपर: हुडी और विंटर वियर' },
      ],
      image: img('fabric-1', 'निटेड फ़ैब्रिक का क्लोज़-अप'),
      imagePosition: 'right',
      imageRatio: 'landscape',
    },
    { animation: 'mask-reveal', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'एक नज़र में फ़ैब्रिक',
      title: 'छह फ़ैब्रिक, और हर एक किस काम के लिए अच्छा है',
      intro:
        'नीचे दी गई GSM रेंज हर फ़ैब्रिक के लिए आम तौर पर चलने वाली रेंज है। किसी प्रोडक्ट में कौन-से फ़ैब्रिक और वज़न उपलब्ध हैं, यह उसके प्रोडक्ट पेज पर लिखा है।',
      columns: '3',
      variant: 'cards',
      items: [
        {
          icon: 'shirt',
          title: 'कॉटन सिंगल जर्सी',
          text: 'ज़्यादातर राउंड-नेक टी-शर्ट का चिकना, हवादार निट। कॉम्ब्ड और बायो-वॉश्ड कपड़ा ज़्यादा मुलायम लगता है और उस पर रोएँ कम बनते हैं। आमतौर पर 160–220 GSM।',
        },
        {
          icon: 'layers',
          title: 'कॉटन पीके',
          text: 'मधुमक्खी के छत्ते जैसी बनावट वाला निट, जो अपना आकार बनाए रखता है और पसीने के निशान छिपाता है। पोलो टी-शर्ट और कई यूनिफ़ॉर्म का स्टैंडर्ड फ़ैब्रिक। आमतौर पर 180–240 GSM।',
        },
        {
          icon: 'thermometer',
          title: 'फ़्लीस',
          text: 'अंदर से ब्रश किया हुआ निट, जिससे मुलायम और गर्म सतह बनती है। हुडी, स्वेटशर्ट और सर्दियों के ट्रैक सूट में इस्तेमाल होता है। आमतौर पर 280–340 GSM।',
        },
        {
          icon: 'droplets',
          title: 'लूप निट / फ़्रेंच टेरी',
          text: 'बाहर से चिकना, अंदर छोटे लूप। फ़्लीस से हल्का और ज़्यादा हवादार। स्वेटशर्ट, जॉगर और शॉर्ट्स में इस्तेमाल होता है। आमतौर पर 220–300 GSM।',
        },
        {
          icon: 'wind',
          title: 'ड्राई-फ़िट पॉलिएस्टर',
          text: 'पॉलिएस्टर निट जो पसीने को त्वचा से दूर ले जाता है और जल्दी सूखता है। स्पोर्ट्सवियर और इवेंट टी-शर्ट में चलता है; सब्लिमेशन प्रिंटिंग के लिए सही है। आमतौर पर 130–180 GSM।',
        },
        {
          icon: 'gauge',
          title: 'लाइक्रा ब्लेंड',
          text: 'कॉटन या पॉलिएस्टर में थोड़ा इलास्टेन (लाइक्रा), जिससे कपड़ा खिंचता है और वापस अपने आकार में आ जाता है। फ़िटेड टी-शर्ट, ट्रैक पैंट, लेगिंग और कैप्री में इस्तेमाल होता है। आमतौर पर 180–240 GSM।',
        },
      ],
    },
    { animation: 'stagger', style: { spacing: 'md' } },
  ),
  b(
    'rich-text',
    {
      width: 'narrow',
      html: `<h2>किस गारमेंट के लिए कौन-सा फ़ैब्रिक</h2><p>यह शुरुआत के लिए एक अंदाज़ा है, कोई नियम नहीं। आँकड़े इंडस्ट्री में आम तौर पर चलने वाली रेंज हैं।</p>${table(
        ['गारमेंट', 'आम फ़ैब्रिक', 'आम GSM'],
        [
          ['राउंड-नेक टी-शर्ट', 'कॉटन सिंगल जर्सी', '160–200'],
          ['पोलो टी-शर्ट', 'कॉटन पीके', '200–240'],
          ['स्पोर्ट्स या इवेंट टी-शर्ट', 'ड्राई-फ़िट पॉलिएस्टर', '130–160'],
          ['हुडी या स्वेटशर्ट', 'फ़्लीस या फ़्रेंच टेरी', '260–340'],
          ['ट्रैक पैंट और लोअर', 'टेरी, लाइक्रा ब्लेंड या पॉलिएस्टर निट', '180–280'],
          ['शॉर्ट्स और कैप्री', 'सिंगल जर्सी, टेरी या लाइक्रा ब्लेंड', '160–240'],
        ],
      )}`,
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'image-text',
    {
      eyebrow: 'फ़ाइबर',
      title: 'कॉटन, पॉलिएस्टर या ब्लेंड?',
      body: '<p><strong>कॉटन</strong> मुलायम और हवादार होता है, गर्मी में आरामदायक रहता है और उस पर ज़्यादातर तरह की प्रिंटिंग अच्छी आती है। सिंथेटिक के मुक़ाबले यह ज़्यादा सिकुड़ सकता है और इसका रंग ज़्यादा फीका पड़ सकता है।</p><p><strong>पॉलिएस्टर</strong> मज़बूत होता है, रंग पकड़े रखता है, कम सिलवटें पड़ती हैं और जल्दी सूखता है। जब तक उसे पसीना सोखने के लिए न बुना गया हो, वह कॉटन से कम हवादार होता है।</p><p><strong>ब्लेंड</strong>, जैसे कॉटन-पॉलिएस्टर, इन दोनों के बीच का रास्ता है: शुद्ध कॉटन से कम सिकुड़न और कम कीमत, और शुद्ध पॉलिएस्टर से मुलायम एहसास।</p>',
      image: img('fabric-2', 'अलग-अलग रंगों के फ़ैब्रिक रोल'),
      imagePosition: 'left',
      imageRatio: 'landscape',
    },
    { animation: 'mask-reveal', style: { spacing: 'md' } },
  ),
  b(
    'feature-grid',
    {
      eyebrow: 'शब्दावली',
      title: 'निर्माता से बात करते समय सुनाई देने वाले शब्द',
      columns: '2',
      variant: 'lines',
      items: [
        {
          icon: 'sparkles',
          title: 'कॉम्ब्ड कॉटन',
          text: 'वह कॉटन जिसमें कंघी करके छोटे रेशे निकाल दिए जाते हैं, जिससे धागा ज़्यादा चिकना और मज़बूत बनता है।',
        },
        {
          icon: 'droplets',
          title: 'बायो-वॉश',
          text: 'एंज़ाइम वॉश, जो सतह के रोएँ हटा देता है; कपड़ा ज़्यादा चिकना लगता है और उस पर गोलियाँ कम बनती हैं।',
        },
        {
          icon: 'ruler',
          title: 'कॉम्पैक्टिंग (प्री-श्रंक)',
          text: 'फ़िनिशिंग की वह प्रक्रिया जो धुलाई के बाद निटेड कपड़े की सिकुड़न कम करती है।',
        },
        {
          icon: 'palette',
          title: 'कलर फ़ास्टनेस (रंग की पक्काई)',
          text: 'धुलाई, रगड़ और धूप में रंग कितना टिकता है।',
        },
        {
          icon: 'gauge',
          title: 'श्रिंकेज (सिकुड़न)',
          text: 'धुलाई के बाद साइज़ में आने वाला बदलाव। निटेड कॉटन, पॉलिएस्टर से ज़्यादा सिकुड़ता है।',
        },
        {
          icon: 'layers',
          title: 'पिलिंग',
          text: 'पहनने से कपड़े की सतह पर बनने वाली रेशों की छोटी गोलियाँ। अच्छे धागे और फ़िनिशिंग से ये कम बनती हैं।',
        },
      ],
    },
    { animation: 'stagger', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'image-text',
    {
      eyebrow: 'ऑर्डर से पहले',
      title: 'स्वॉच ज़रूर माँगें',
      body: '<p>फ़ोटो से यह पता नहीं चलता कि कपड़ा हाथ में कैसा लगता है या उसका शेड ठीक-ठीक कैसा है। बल्क ऑर्डर कन्फ़र्म करने से पहले फ़ैब्रिक के स्वॉच या सैंपल माँगें। तय किया गया फ़ैब्रिक, GSM और रंग आपके कोटेशन में लिखा जाता है।</p>',
      image: img('fabric-3', 'फ़ैब्रिक स्वॉच'),
      imagePosition: 'right',
      imageRatio: 'landscape',
      primaryCta: { label: 'कोटेशन माँगें', href: '/bulk-order#quote' },
      secondaryLink: { label: 'साइज़ गाइड', href: '/size-guide' },
    },
    { animation: 'mask-reveal', style: { spacing: 'md' } },
  ),
  b(
    'faq',
    {
      eyebrow: 'सवाल-जवाब',
      title: 'फ़ैब्रिक से जुड़े सवाल',
      source: 'custom',
      items: [
        {
          question: 'टी-शर्ट के लिए कौन-सा GSM सबसे अच्छा है?',
          answer:
            'रोज़ की राउंड-नेक टी-शर्ट के लिए 160–180 GSM सबसे आम है। भारी एहसास चाहिए तो 200–220 GSM लें, और हल्की प्रमोशनल टी-शर्ट के लिए 140–150 GSM।',
        },
        {
          question: 'क्या ज़्यादा GSM का मतलब बेहतर क्वालिटी है?',
          answer:
            'नहीं। GSM सिर्फ़ कपड़े का वज़न है। कपड़ा कैसा लगेगा और कितना चलेगा, यह धागे की क्वालिटी, बुनाई और फ़िनिशिंग से तय होता है।',
        },
        {
          question: 'प्रिंटिंग के लिए कौन-सा फ़ैब्रिक सबसे अच्छा है?',
          answer:
            'कॉटन सिंगल जर्सी पर ज़्यादातर तरह की प्रिंटिंग अच्छी आती है। सब्लिमेशन प्रिंटिंग के लिए पॉलिएस्टर चाहिए। अपना डिज़ाइन बताएँ, हम फ़ैब्रिक और तरीक़ा सुझा देंगे।',
        },
        {
          question: 'क्या कॉटन टी-शर्ट सिकुड़ती है?',
          answer:
            'हर कॉटन निट थोड़ा सिकुड़ता है। कॉम्पैक्टेड और प्री-वॉश्ड कपड़ा कम सिकुड़ता है। ठंडे पानी में धोने और तार पर सुखाने से साइज़ सबसे अच्छा बना रहता है।',
        },
        {
          question: 'फ़्लीस और फ़्रेंच टेरी में क्या फ़र्क़ है?',
          answer:
            'दोनों स्वेटशर्ट के फ़ैब्रिक हैं। फ़्लीस अंदर से ब्रश किया होता है, इसलिए ज़्यादा गर्म और मुलायम होता है। फ़्रेंच टेरी में लूप बने रहते हैं, इसलिए वह हल्का होता है और हल्की सर्दी के लिए ठीक रहता है।',
        },
      ],
    },
    { animation: 'fade-up', style: { background: 'tint', spacing: 'md' } },
  ),
  b(
    'cta-banner',
    {
      title: 'गारमेंट बताइए, फ़ैब्रिक हम सुझाएँगे।',
      text: 'कोटेशन माँगते समय इस्तेमाल, मौसम और प्रति पीस बजट बताएँ।',
      primaryCta: { label: 'बल्क कोटेशन लें', href: '/bulk-order#quote' },
      secondaryCta: { label: 'प्रोडक्ट देखें', href: '/products' },
      showWhatsApp: true,
    },
    { animation: 'fade-up', style: { background: 'brand', spacing: 'md' } },
  ),
]);

export const fabricGuidePage: PageDefaults = {
  en: {
    title: 'Fabric guide',
    seoTitle: 'Fabric Guide: Cotton Jersey, Pique, Fleece, Terry, Dri-Fit, Lycra & GSM | {brand}',
    seoDescription:
      'What GSM means and how to choose between cotton single jersey, pique, fleece, French terry, dri-fit polyester and lycra blends for t-shirts, polos, hoodies and track wear.',
    blocks: en,
  },
  hi: {
    title: 'फ़ैब्रिक गाइड',
    seoTitle: 'फ़ैब्रिक गाइड: कॉटन जर्सी, पीके, फ़्लीस, टेरी, ड्राई-फ़िट, लाइक्रा और GSM | {brand}',
    seoDescription:
      'GSM का मतलब क्या है और टी-शर्ट, पोलो, हुडी और ट्रैक वियर के लिए कॉटन सिंगल जर्सी, पीके, फ़्लीस, फ़्रेंच टेरी, ड्राई-फ़िट पॉलिएस्टर और लाइक्रा ब्लेंड में से कैसे चुनें।',
    blocks: hi,
  },
};
