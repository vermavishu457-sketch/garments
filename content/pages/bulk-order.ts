import { b, withIds, type PageDefaults } from './helpers';

/** Default content for /bulk-order. Editable in Admin → Pages. */
export const bulkOrderPage: PageDefaults = {
  en: {
    title: 'Bulk orders',
    blocks: withIds('bulk-order', [
      b('heading', { title: 'Bulk orders', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
  hi: {
    title: 'बल्क ऑर्डर',
    blocks: withIds('bulk-order', [
      b('heading', { title: 'बल्क ऑर्डर', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
};
