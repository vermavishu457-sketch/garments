import { b, withIds, type PageDefaults } from './helpers';

/** Default content for /factory. Editable in Admin → Pages. */
export const factoryPage: PageDefaults = {
  en: {
    title: 'Our factory',
    blocks: withIds('factory', [
      b('heading', { title: 'Our factory', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
  hi: {
    title: 'हमारी फ़ैक्टरी',
    blocks: withIds('factory', [
      b('heading', { title: 'हमारी फ़ैक्टरी', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
};
