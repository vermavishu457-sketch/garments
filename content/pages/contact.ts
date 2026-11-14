import { b, withIds, type PageDefaults } from './helpers';

/** Default content for /contact. Editable in Admin → Pages. */
export const contactPage: PageDefaults = {
  en: {
    title: 'Contact',
    blocks: withIds('contact', [
      b('heading', { title: 'Contact', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
  hi: {
    title: 'संपर्क',
    blocks: withIds('contact', [b('heading', { title: 'संपर्क', level: 'h1' }, { style: { spacing: 'md' } })]),
  },
};
