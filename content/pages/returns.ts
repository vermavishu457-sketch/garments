import { b, withIds, type PageDefaults } from './helpers';

/** Default content for /returns. Editable in Admin → Pages. */
export const returnsPage: PageDefaults = {
  en: {
    title: 'Returns and refunds',
    blocks: withIds('returns', [
      b('heading', { title: 'Returns and refunds', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
  hi: {
    title: 'रिटर्न और रिफ़ंड',
    blocks: withIds('returns', [
      b('heading', { title: 'रिटर्न और रिफ़ंड', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
};
