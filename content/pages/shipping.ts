import { b, withIds, type PageDefaults } from './helpers';

/** Default content for /shipping. Editable in Admin → Pages. */
export const shippingPage: PageDefaults = {
  en: {
    title: 'Shipping and delivery',
    blocks: withIds('shipping', [
      b('heading', { title: 'Shipping and delivery', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
  hi: {
    title: 'शिपिंग और डिलीवरी',
    blocks: withIds('shipping', [
      b('heading', { title: 'शिपिंग और डिलीवरी', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
};
