import 'server-only';

import type { z } from 'zod';
import {
  PRIVATE_SETTINGS_SCHEMAS,
  SETTINGS_SCHEMAS,
  parseSettings,
  type SettingsKey,
  type SiteSettings,
} from '@/lib/data/settings-schema';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';

export type NotificationSettings = z.infer<(typeof PRIVATE_SETTINGS_SCHEMAS)['notifications']>;

export type AdminSettings = {
  settings: SiteSettings;
  notifications: NotificationSettings;
  /** sections that have been saved at least once (the others still show defaults) */
  savedKeys: string[];
  /**
   * per section: string fields that still hold the built-in sample value
   * (e.g. "Your Brand", "+91 00000 00000") and must be replaced before launch
   */
  placeholders: Record<string, string[]>;
  configured: boolean;
};

/** Sections whose built-in text values are samples the client must replace. */
const SAMPLE_SECTIONS: SettingsKey[] = ['brand', 'contact'];

/**
 * Fresh, uncached settings for the admin forms (service role, includes the private
 * `notifications` row). Public pages keep using the cached getSiteSettings().
 */
export async function loadAdminSettings(): Promise<AdminSettings> {
  const configured = isAdminClientConfigured();
  let rows: Array<{ key: string; value: unknown }> = [];
  if (configured) {
    const { data } = await createAdminClient().from('site_settings').select('key, value');
    rows = data ?? [];
  }
  const settings = parseSettings(rows);
  const notificationsRow = rows.find((row) => row.key === 'notifications')?.value ?? {};
  const parsedNotifications = PRIVATE_SETTINGS_SCHEMAS.notifications.safeParse(notificationsRow);

  const placeholders: Record<string, string[]> = {};
  for (const key of SAMPLE_SECTIONS) {
    const defaults = SETTINGS_SCHEMAS[key].parse({}) as Record<string, unknown>;
    const current = settings[key] as Record<string, unknown>;
    placeholders[key] = Object.keys(defaults).filter(
      (field) =>
        typeof defaults[field] === 'string' && defaults[field] !== '' && current[field] === defaults[field],
    );
  }

  return {
    settings,
    notifications: parsedNotifications.success
      ? parsedNotifications.data
      : PRIVATE_SETTINGS_SCHEMAS.notifications.parse({}),
    savedKeys: rows.map((row) => row.key),
    placeholders,
    configured,
  };
}
