import { b, withIds, type PageDefaults } from './helpers';

/** Default content for /size-guide. Editable in Admin → Pages. */
export const sizeGuidePage: PageDefaults = {
  en: {
    title: 'Size guide',
    blocks: withIds('size-guide', [
      b('heading', { title: 'Size guide', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
  hi: {
    title: 'साइज़ गाइड',
    blocks: withIds('size-guide', [
      b('heading', { title: 'साइज़ गाइड', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
};
