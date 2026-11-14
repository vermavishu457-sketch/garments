import { b, withIds, type PageDefaults } from './helpers';

/** Default content for /private-label. Editable in Admin → Pages. */
export const privateLabelPage: PageDefaults = {
  en: {
    title: 'Private label / OEM',
    blocks: withIds('private-label', [
      b('heading', { title: 'Private label / OEM', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
  hi: {
    title: 'प्राइवेट लेबल / OEM',
    blocks: withIds('private-label', [
      b('heading', { title: 'प्राइवेट लेबल / OEM', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
};
