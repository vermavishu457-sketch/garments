import { b, withIds, type PageDefaults } from './helpers';

/** Default content for /uniforms. Editable in Admin → Pages. */
export const uniformsPage: PageDefaults = {
  en: {
    title: 'Uniforms',
    blocks: withIds('uniforms', [
      b('heading', { title: 'Uniforms', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
  hi: {
    title: 'यूनिफ़ॉर्म',
    blocks: withIds('uniforms', [
      b('heading', { title: 'यूनिफ़ॉर्म', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
};
