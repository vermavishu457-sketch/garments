import { b, withIds, type PageDefaults } from './helpers';

/** Default content for /dealership. Editable in Admin → Pages. */
export const dealershipPage: PageDefaults = {
  en: {
    title: 'Become a reseller',
    blocks: withIds('dealership', [
      b('heading', { title: 'Become a reseller', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
  hi: {
    title: 'रीसेलर बनें',
    blocks: withIds('dealership', [
      b('heading', { title: 'रीसेलर बनें', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
};
