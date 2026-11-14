import { b, withIds, type PageDefaults } from './helpers';

/** Default content for /how-to-order. Editable in Admin → Pages. */
export const howToOrderPage: PageDefaults = {
  en: {
    title: 'How to order and pay',
    blocks: withIds('how-to-order', [
      b('heading', { title: 'How to order and pay', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
  hi: {
    title: 'ऑर्डर और भुगतान कैसे करें',
    blocks: withIds('how-to-order', [
      b('heading', { title: 'ऑर्डर और भुगतान कैसे करें', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
};
