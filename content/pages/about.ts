import { b, withIds, type PageDefaults } from './helpers';

/** Default content for /about. Editable in Admin → Pages. */
export const aboutPage: PageDefaults = {
  en: {
    title: 'About us',
    blocks: withIds('about', [
      b('heading', { title: 'About us', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
  hi: {
    title: 'हमारे बारे में',
    blocks: withIds('about', [
      b('heading', { title: 'हमारे बारे में', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
};
