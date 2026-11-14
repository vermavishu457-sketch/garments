import 'server-only';

import { manualProvider } from './manual';
import type { ShippingProvider } from './provider';

/** Placeholder – replaced by the real shiprocket adapter. */
export const shiprocketProvider: ShippingProvider = {
  ...manualProvider,
  name: 'shiprocket',
  automated: true,
};
