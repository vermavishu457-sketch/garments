import 'server-only';

import { unstable_cache } from 'next/cache';
import { CACHE_TAGS } from '@/lib/cache';
import { getSiteSettings } from '@/lib/data/settings';
import { createPublicClient } from '@/lib/supabase/public';
import type { ShippingSettings, ShippingZone } from './rules';

export type ShippingConfig = { settings: ShippingSettings; zones: ShippingZone[] };

const loadZones = unstable_cache(
  async (): Promise<ShippingZone[]> => {
    const supabase = createPublicClient();
    if (!supabase) return []; // demo mode → global settings only
    const { data, error } = await supabase
      .from('shipping_zones')
      .select(
        'id, name, states, base_rate, per_500g_rate, free_above, cod_available, eta_min_days, eta_max_days, is_active',
      )
      .eq('is_active', true)
      .order('sort_order', { ascending: true });
    if (error) {
      console.error('[shipping] failed to load zones:', error.message);
      return [];
    }
    return data.map((zone) => ({
      ...zone,
      base_rate: Number(zone.base_rate),
      per_500g_rate: Number(zone.per_500g_rate),
      free_above: zone.free_above === null ? null : Number(zone.free_above),
    }));
  },
  ['shipping-zones'],
  { tags: [CACHE_TAGS.shipping], revalidate: 3600 },
);

/**
 * Shipping rules used everywhere a charge / ETA is quoted: the global rules from
 * Admin → Settings → Shipping plus the active state-wise zones. Cached; admin
 * mutations call invalidate(CACHE_TAGS.shipping / CACHE_TAGS.settings).
 */
export async function getShippingConfig(): Promise<ShippingConfig> {
  const [settings, zones] = await Promise.all([getSiteSettings(), loadZones()]);
  const s = settings.shipping;
  return {
    settings: {
      mode: s.mode,
      flat_rate: s.flat_rate,
      free_above: s.free_above,
      cod_enabled: s.cod_enabled,
      cod_fee: s.cod_fee,
      cod_max_order: s.cod_max_order,
      default_eta_min_days: s.default_eta_min_days,
      default_eta_max_days: s.default_eta_max_days,
      dispatch_days: s.dispatch_days,
    },
    zones,
  };
}
