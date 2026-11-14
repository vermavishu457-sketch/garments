/**
 * Cookie-consent state (client only, a few hundred bytes).
 *
 * The choice is kept in a first-party cookie (readable by the server if it is ever
 * needed) and mirrored in localStorage with a timestamp, so browsers that cap
 * script-written cookies to 7 days do not ask again every week. It is asked
 * again after CONSENT_DAYS.
 *
 * IDs are read from process.env directly instead of `lib/env` on purpose:
 * `lib/env` pulls in Zod, and this file is part of the JavaScript every public
 * page ships. They are public identifiers, not secrets.
 */
export const GA_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() || '';
export const PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim() || '';
/** Nothing is asked and nothing loads unless at least one ID is configured. */
export const ANALYTICS_CONFIGURED = Boolean(GA_ID || PIXEL_ID);

export type ConsentChoice = 'granted' | 'denied';

export const CONSENT_KEY = 'cookie_consent';
export const CONSENT_OPEN_EVENT = 'consent:open';
export const CONSENT_CHANGE_EVENT = 'consent:change';
const CONSENT_DAYS = 180;

const isChoice = (value: unknown): value is ConsentChoice => value === 'granted' || value === 'denied';

export function readConsent(): ConsentChoice | null {
  if (typeof document === 'undefined') return null;
  const cookie = new RegExp(`(?:^|;\\s*)${CONSENT_KEY}=(granted|denied)`).exec(document.cookie)?.[1];
  if (isChoice(cookie)) return cookie;
  try {
    const [choice, at] = (window.localStorage.getItem(CONSENT_KEY) ?? '').split(':');
    if (isChoice(choice) && Date.now() - Number(at) < CONSENT_DAYS * 86_400_000) return choice;
  } catch {
    // storage blocked (private mode): the cookie is the only source
  }
  return null;
}

export function writeConsent(choice: ConsentChoice): void {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${CONSENT_KEY}=${choice}; Max-Age=${CONSENT_DAYS * 86_400}; Path=/; SameSite=Lax${secure}`;
  try {
    window.localStorage.setItem(CONSENT_KEY, `${choice}:${Date.now()}`);
  } catch {
    // ignore: the cookie still holds the choice
  }
  window.dispatchEvent(new CustomEvent<ConsentChoice>(CONSENT_CHANGE_EVENT, { detail: choice }));
}

export function hasAnalyticsConsent(): boolean {
  return ANALYTICS_CONFIGURED && readConsent() === 'granted';
}

/** Re-open the consent banner (footer "Cookie settings" link). */
export function openCookieSettings(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CONSENT_OPEN_EVENT));
}
