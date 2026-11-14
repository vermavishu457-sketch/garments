import { b, withIds, type PageDefaults } from './helpers';

/** Default content for /catalog. Editable in Admin → Pages. */
export const catalogPage: PageDefaults = {
  en: {
    title: 'Download catalog',
    blocks: withIds('catalog', [
      b('heading', { title: 'Download catalog', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
  hi: {
    title: 'कैटलॉग डाउनलोड करें',
    blocks: withIds('catalog', [
      b('heading', { title: 'कैटलॉग डाउनलोड करें', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
};
