import { b, withIds, type PageDefaults } from './helpers';

/** Default content for /payments. Editable in Admin → Pages. */
export const paymentsPage: PageDefaults = {
  en: {
    title: 'Payment methods',
    blocks: withIds('payments', [
      b('heading', { title: 'Payment methods', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
  hi: {
    title: 'भुगतान के तरीके',
    blocks: withIds('payments', [
      b('heading', { title: 'भुगतान के तरीके', level: 'h1' }, { style: { spacing: 'md' } }),
    ]),
  },
};
