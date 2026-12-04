'use client';

import { useEffect } from 'react';
import { dbName } from '@/lib/tally/store/idb';

/**
 * Rendered when a signed-in user does NOT get cloud mode (the Accounts permission was
 * removed): delete this browser's cached copy of the cloud books for that user
 * (`tally-books:<user id>`). It can no longer be synced and must not stay readable here.
 * Their local-mode books live in a different namespace and are kept.
 */
export function ForgetCloudCopy({ userId }: { userId: string }) {
  useEffect(() => {
    try {
      indexedDB.deleteDatabase(dbName(userId));
    } catch {
      // IndexedDB unavailable (private mode): nothing is stored.
    }
  }, [userId]);
  return null;
}
