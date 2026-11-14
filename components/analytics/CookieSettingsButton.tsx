'use client';

import { ANALYTICS_CONFIGURED, openCookieSettings } from './consent';

/**
 * "Cookie settings" control that re-opens the consent banner (e.g. in the footer's legal row).
 * Renders nothing when no analytics ID is configured, because there is then nothing to choose.
 *
 *   <CookieSettingsButton label={t('consent.settings')} className="hover:text-paper" />   // t = howto namespace
 */
export function CookieSettingsButton({ label, className }: { label: string; className?: string }) {
  if (!ANALYTICS_CONFIGURED) return null;
  return (
    <button type="button" onClick={openCookieSettings} className={className}>
      {label}
    </button>
  );
}
