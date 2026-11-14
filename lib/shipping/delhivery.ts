import 'server-only';

import { manualProvider } from './manual';
import type { ShippingProvider } from './provider';

/** Placeholder – replaced by the real delhivery adapter. */
export const delhiveryProvider: ShippingProvider = { ...manualProvider, name: 'delhivery', automated: true };
