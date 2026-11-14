import { b, withIds, type PageDefaults } from './helpers';

/** Default content for /privacy. Editable in Admin → Pages. */
export const privacyPage: PageDefaults = {
  en: {
    title: 'Privacy policy',
    blocks: withIds('privacy', [
      b('heading', { title: 'Privacy policy', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
  hi: {
    title: 'प्राइवेसी पॉलिसी',
    blocks: withIds('privacy', [
      b('heading', { title: 'प्राइवेसी पॉलिसी', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
};
