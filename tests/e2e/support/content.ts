/**
 * Text the demo-mode specs look for. It mirrors content/pages/home.ts (the built-in
 * home page) — only sections that render WITHOUT real business data are listed:
 * stats, client logos and testimonials stay hidden until the owner enters real ones.
 */
export const HOME = {
  en: {
    path: '/',
    htmlLang: 'en-IN',
    h1: /Garment Manufacturer in/i,
    heroCta: /Get a bulk quote/i,
    sectionHeadings: [
      'Made to order, in every size run',
      'From fabric roll to finished garment',
      'The advantages of buying from the factory',
      'Your brand on every piece',
      'How a bulk order works',
      'Fabrics we work with',
      'Featured products',
      'Questions buyers ask us',
      'Tell us what you need. Get a written quote.',
    ],
  },
  hi: {
    path: '/hi',
    htmlLang: 'hi-IN',
    h1: /में गारमेंट निर्माता/,
    heroCta: /बल्क कोटेशन लें/,
    sectionHeadings: [
      'ऑर्डर पर, हर साइज़ में',
      'कपड़े के रोल से तैयार गारमेंट तक',
      'फ़ैक्टरी से सीधे खरीदने के फ़ायदे',
      'हर पीस पर आपका ब्रांड',
      'बल्क ऑर्डर कैसे होता है',
      'हम किन फ़ैब्रिक में काम करते हैं',
      'चुनिंदा प्रोडक्ट',
      'खरीदार हमसे क्या पूछते हैं',
      'अपनी ज़रूरत बताएँ। लिखित कोटेशन पाएँ।',
    ],
  },
} as const;

/** Any Devanagari character: proves a page / label is really in Hindi. */
export const DEVANAGARI = /[\u0900-\u097F]/;

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Turn literal copy into a whitespace-tolerant, case-insensitive pattern (headings are split into word spans). */
export function textPattern(text: string): RegExp {
  return new RegExp(escapeRegExp(text.trim()).replace(/\s+/g, '\\s+'), 'i');
}
