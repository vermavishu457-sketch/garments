import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { TallyApp } from '@/components/tally/TallyApp';
import { TALLY_PUBLIC, tallyUserKey } from '@/lib/tally/access';
import { can } from '@/lib/auth/permissions';
import { getSessionUser, requirePermission } from '@/lib/auth/session';
import { getSiteSettings } from '@/lib/data/settings';
import { isSupabaseConfigured } from '@/lib/env';
import { ForgetCloudCopy } from './ForgetCloudCopy';

export const metadata: Metadata = {
  title: 'Accounts',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

/**
 * /admin/tally — Tally-style accounts books (full-screen, keyboard-first).
 *
 * Lives in its own route group so it does NOT get the admin shell layout.
 * Access: see lib/tally/access.ts. Signed-in admins / staff with the 'accounts'
 * permission work in CLOUD mode (local copy + Supabase sync). Everyone else
 * (only while TALLY_PUBLIC is on, or in demo mode) works in LOCAL mode: the
 * books live in this browser only and nothing is read from or sent to the server.
 */
export default async function TallyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  let user = isSupabaseConfigured ? await getSessionUser() : null;
  if (isSupabaseConfigured && !TALLY_PUBLIC) {
    user = await requirePermission('accounts');
  }
  const cloud = Boolean(isSupabaseConfigured && user && can(user.profile, 'accounts'));
  const settings = await getSiteSettings();

  return (
    <>
      {/* Signed in without cloud access: their cached cloud copy (if any) must not stay on this device. */}
      {user && !cloud ? <ForgetCloudCopy userId={user.id} /> : null}
      <TallyApp
        userKey={tallyUserKey(user?.id, cloud)}
        mode={cloud ? 'cloud' : 'local'}
        brand={settings.brand.name}
        user={{
          name: user?.profile.full_name || user?.email || 'Guest',
          email: user?.email ?? '',
        }}
      />
    </>
  );
}
