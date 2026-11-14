import { b, withIds, type PageDefaults } from './helpers';

/** Default content for /terms. Editable in Admin → Pages. */
export const termsPage: PageDefaults = {
  en: {
    title: 'Terms and conditions',
    blocks: withIds('terms', [
      b('heading', { title: 'Terms and conditions', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
  hi: {
    title: 'नियम और शर्तें',
    blocks: withIds('terms', [
      b('heading', { title: 'नियम और शर्तें', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
};
