/**
 * UI strings of the notifications module (bell, preferences page, unsubscribe page), English + Hindi.
 * They live here instead of messages/<locale>/account.json because that file belongs to the
 * account module; the shape matches a next-intl namespace so they can be moved there verbatim.
 */
export type NotificationLocale = 'en' | 'hi';

const en = {
  bell: {
    label: 'Notifications',
    unread: (count: number) => `Notifications, ${count} unread`,
    empty: 'No notifications yet',
    emptyHint: 'Order, payment and quote updates will appear here.',
    markAll: 'Mark all as read',
    settings: 'Notification settings',
    newBadge: 'New',
    justNow: 'Just now',
  },
  prefs: {
    title: 'Notifications',
    intro: 'Choose how we keep you informed about your orders, quotes and payments.',
    channels: 'How we contact you',
    emailTitle: 'Order and payment e-mails',
    emailText:
      'Order confirmations, payment receipts, GST invoices, quotations, dispatch and tracking details, and one-time codes. These are part of the service, so they are always on.',
    emailTo: (email: string) => `Sent to ${email}`,
    emailMissing: 'Add an e-mail address in your profile to receive these.',
    alwaysOn: 'Always on',
    whatsappTitle: 'WhatsApp updates',
    whatsappText:
      'Get order, payment, dispatch and quotation updates on WhatsApp. By switching this on you agree to receive these messages from us on WhatsApp at the number below. You can switch it off here at any time.',
    whatsappTo: (phone: string) => `Messages go to ${phone}`,
    whatsappMissing: 'Add your mobile number in your profile first.',
    marketingTitle: 'Offers and reminders by e-mail',
    marketingText:
      'New collections, price lists, cart reminders and review requests. Optional — every such e-mail has an unsubscribe link.',
    inAppTitle: 'Notifications on this website',
    inAppText: 'Show updates under the bell icon in your account.',
    save: 'Save preferences',
    saved: 'Your notification preferences are saved.',
    needPhone: 'Add your mobile number in your profile before switching on WhatsApp updates.',
    failed: 'We could not save your preferences. Please try again.',
    profileLink: 'Edit profile',
    recent: 'Recent notifications',
    recentEmpty: 'Nothing here yet.',
  },
  unsubscribe: {
    title: 'E-mail preferences',
    manageHeading: (email: string) => `E-mail preferences for ${email}`,
    subscribedText:
      'Offers, cart reminders and review requests are optional. You can stop them for this address with one click.',
    alreadyOff: 'You are not subscribed to offers and reminders.',
    transactionalNote:
      'E-mails about your orders, payments, quotations and enquiries are part of the service and will still be sent.',
    unsubscribeButton: 'Unsubscribe from offers and reminders',
    doneHeading: 'You have been unsubscribed',
    doneText: (email: string) =>
      `We will no longer send offers, cart reminders or review requests to ${email}.`,
    resubscribeButton: 'Subscribe again',
    resubscribedHeading: 'You are subscribed again',
    resubscribedText: (email: string) => `Offers and reminders will be sent to ${email}.`,
    invalidHeading: 'This link is no longer valid',
    invalidText:
      'The link is incomplete or has expired. Sign in to change your notification settings, or use the link in a more recent e-mail.',
    errorHeading: 'Something went wrong',
    errorText: 'We could not update your preferences just now. Please try again in a few minutes.',
    accountLink: 'Open notification settings',
    homeLink: 'Back to home',
  },
};

type Copy = typeof en;

const hi: Copy = {
  bell: {
    label: 'सूचनाएँ',
    unread: (count) => `सूचनाएँ, ${count} बिना पढ़ी`,
    empty: 'अभी कोई सूचना नहीं है',
    emptyHint: 'ऑर्डर, भुगतान और कोटेशन की जानकारी यहाँ दिखेगी।',
    markAll: 'सभी को पढ़ा हुआ करें',
    settings: 'सूचना सेटिंग',
    newBadge: 'नई',
    justNow: 'अभी-अभी',
  },
  prefs: {
    title: 'सूचनाएँ',
    intro: 'चुनें कि हम आपको ऑर्डर, कोटेशन और भुगतान की जानकारी कैसे दें।',
    channels: 'हम आपसे कैसे संपर्क करें',
    emailTitle: 'ऑर्डर और भुगतान के ई-मेल',
    emailText:
      'ऑर्डर कन्फ़र्मेशन, भुगतान की रसीद, GST इनवॉइस, कोटेशन, डिस्पैच व ट्रैकिंग की जानकारी और OTP। ये सेवा का हिस्सा हैं, इसलिए हमेशा चालू रहते हैं।',
    emailTo: (email) => `${email} पर भेजे जाते हैं`,
    emailMissing: 'ये ई-मेल पाने के लिए अपनी प्रोफ़ाइल में ई-मेल पता जोड़ें।',
    alwaysOn: 'हमेशा चालू',
    whatsappTitle: 'WhatsApp अपडेट',
    whatsappText:
      'ऑर्डर, भुगतान, डिस्पैच और कोटेशन की जानकारी WhatsApp पर पाएँ। इसे चालू करके आप नीचे दिए नंबर पर हमसे WhatsApp संदेश पाने की सहमति देते हैं। आप इसे कभी भी यहीं से बंद कर सकते हैं।',
    whatsappTo: (phone) => `संदेश ${phone} पर भेजे जाएँगे`,
    whatsappMissing: 'पहले अपनी प्रोफ़ाइल में मोबाइल नंबर जोड़ें।',
    marketingTitle: 'ऑफ़र और रिमाइंडर के ई-मेल',
    marketingText:
      'नए कलेक्शन, रेट लिस्ट, कार्ट रिमाइंडर और रिव्यू के अनुरोध। यह वैकल्पिक है — ऐसे हर ई-मेल में अनसब्सक्राइब लिंक होता है।',
    inAppTitle: 'इस वेबसाइट पर सूचनाएँ',
    inAppText: 'अपने अकाउंट में घंटी के आइकन के नीचे अपडेट दिखाएँ।',
    save: 'सेटिंग सेव करें',
    saved: 'आपकी सूचना सेटिंग सेव हो गई हैं।',
    needPhone: 'WhatsApp अपडेट चालू करने से पहले अपनी प्रोफ़ाइल में मोबाइल नंबर जोड़ें।',
    failed: 'हम आपकी सेटिंग सेव नहीं कर सके। कृपया दोबारा कोशिश करें।',
    profileLink: 'प्रोफ़ाइल बदलें',
    recent: 'हाल की सूचनाएँ',
    recentEmpty: 'अभी यहाँ कुछ नहीं है।',
  },
  unsubscribe: {
    title: 'ई-मेल सेटिंग',
    manageHeading: (email) => `${email} के लिए ई-मेल सेटिंग`,
    subscribedText: 'ऑफ़र, कार्ट रिमाइंडर और रिव्यू के अनुरोध वैकल्पिक हैं। आप इस पते के लिए इन्हें एक क्लिक में बंद कर सकते हैं।',
    alreadyOff: 'आप ऑफ़र और रिमाइंडर के लिए सब्सक्राइब नहीं हैं।',
    transactionalNote: 'आपके ऑर्डर, भुगतान, कोटेशन और पूछताछ से जुड़े ई-मेल सेवा का हिस्सा हैं और आगे भी भेजे जाएँगे।',
    unsubscribeButton: 'ऑफ़र और रिमाइंडर बंद करें',
    doneHeading: 'आप अनसब्सक्राइब हो गए हैं',
    doneText: (email) => `अब हम ${email} पर ऑफ़र, कार्ट रिमाइंडर या रिव्यू के अनुरोध नहीं भेजेंगे।`,
    resubscribeButton: 'दोबारा सब्सक्राइब करें',
    resubscribedHeading: 'आप दोबारा सब्सक्राइब हो गए हैं',
    resubscribedText: (email) => `ऑफ़र और रिमाइंडर ${email} पर भेजे जाएँगे।`,
    invalidHeading: 'यह लिंक अब मान्य नहीं है',
    invalidText:
      'लिंक अधूरा है या इसकी समय-सीमा समाप्त हो गई है। अपनी सूचना सेटिंग बदलने के लिए साइन इन करें, या किसी नए ई-मेल का लिंक इस्तेमाल करें।',
    errorHeading: 'कुछ गड़बड़ हो गई',
    errorText: 'हम अभी आपकी सेटिंग नहीं बदल सके। कृपया कुछ मिनट बाद दोबारा कोशिश करें।',
    accountLink: 'सूचना सेटिंग खोलें',
    homeLink: 'होम पर वापस जाएँ',
  },
};

export const notificationCopy: Record<NotificationLocale, Copy> = { en, hi };
