import { b, withIds, type PageDefaults } from './helpers';

/** Default content for /fabric-guide. Editable in Admin → Pages. */
export const fabricGuidePage: PageDefaults = {
  en: {
    title: 'Fabric guide',
    blocks: withIds('fabric-guide', [
      b('heading', { title: 'Fabric guide', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
  hi: {
    title: 'फ़ैब्रिक गाइड',
    blocks: withIds('fabric-guide', [
      b('heading', { title: 'फ़ैब्रिक गाइड', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
};
