import 'server-only';

import { unstable_cache } from 'next/cache';
import { CACHE_TAGS } from '@/lib/cache';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { createPublicClient } from '@/lib/supabase/public';
import {
  PRIVATE_SETTINGS_SCHEMAS,
  parseSettings,
  type PrivateSettingsKey,
  type SiteSettings,
} from './settings-schema';
import type { z } from 'zod';

const loadPublicSettings = unstable_cache(
  async (): Promise<Array<{ key: string; value: unknown }>> => {
    const supabase = createPublicClient();
    if (!supabase) return [];
    const { data, error } = await supabase.from('site_settings').select('key, value').eq('is_public', true);
    if (error) {
      console.error('[settings] failed to load site_settings:', error.message);
      return [];
    }
    return data;
  },
  ['site-settings'],
  { tags: [CACHE_TAGS.settings], revalidate: 3600 },
);

/** Public site settings (brand, contact, GSTIN, bank details, shipping rules …), cached + tag-revalidated. */
export async function getSiteSettings(): Promise<SiteSettings> {
  return parseSettings(await loadPublicSettings());
}

/** Staff-only settings (alert e-mails, API toggles). Service role; never cached into public pages. */
export async function getPrivateSetting<K extends PrivateSettingsKey>(
  key: K,
): Promise<z.infer<(typeof PRIVATE_SETTINGS_SCHEMAS)[K]>> {
  const schema = PRIVATE_SETTINGS_SCHEMAS[key];
  if (!isAdminClientConfigured()) return schema.parse({});
  const { data } = await createAdminClient()
    .from('site_settings')
    .select('value')
    .eq('key', key)
    .maybeSingle();
  const parsed = schema.safeParse(data?.value ?? {});
  return parsed.success ? parsed.data : schema.parse({});
}

/** "City, State" with graceful handling of unset placeholders. */
export function brandLocation(settings: SiteSettings): string {
  return [settings.brand.city, settings.brand.state].filter(Boolean).join(', ');
}
