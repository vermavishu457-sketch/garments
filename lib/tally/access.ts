/**
 * Who may open /admin/tally.
 *
 * TALLY_PUBLIC = true  → PUBLIC FOR NOW (owner's request): the page opens without
 *   signing in. Anonymous visitors work in LOCAL mode only (books stored in their
 *   own browser); the cloud copy stays protected by RLS (`tally_records` read and
 *   `tally_push` both require the 'accounts' permission), so nothing leaks.
 *   Signed-in admins / staff with 'accounts' still get CLOUD sync.
 *
 * To make it private: set TALLY_PUBLIC = false. Then proxy.ts sends anonymous
 * users to /login and the page requires the 'accounts' permission.
 */
export const TALLY_PUBLIC = true;

export const TALLY_PATH = '/admin/tally';

/**
 * IndexedDB namespace of the books on this browser (`tally-books:<key>`):
 *   cloud mode            → the user id (a cache of the cloud copy; wiped on sign-out)
 *   signed in, no access  → `local:<user id>` (local books of that person only)
 *   anonymous             → 'local'
 * so one person's local books are never listed for another person on a shared PC.
 */
export function tallyUserKey(userId: string | null | undefined, cloud: boolean): string {
  if (!userId) return 'local';
  return cloud ? userId : localBooksKeyFor(userId);
}

/** Local-mode namespace of a signed-in user without cloud access. */
export function localBooksKeyFor(userId: string): string {
  return `local:${userId}`;
}
