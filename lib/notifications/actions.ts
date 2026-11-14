'use server';

import { z } from 'zod';
import { notificationCopy } from '@/components/notifications/copy';
import { parseInput, userAction } from '@/lib/actions';
import { getSessionUser } from '@/lib/auth/session';
import { isSupabaseConfigured } from '@/lib/env';
import { createClient } from '@/lib/supabase/server';
import { fail, isRecord, ok, type ActionResult } from '@/lib/utils';
import type { Json, Tables } from '@/types/database';
import { parsePrefs, toWhatsAppNumber } from './routing';
import { setMarketingSubscription } from './suppression';

export type BellNotification = Pick<
  Tables<'notifications'>,
  'id' | 'type' | 'title' | 'body' | 'href' | 'read_at' | 'created_at'
>;

const BELL_LIMIT = 20;

/**
 * Initial data for the customer bell: the signed-in user's latest notifications + unread count.
 * Runs as the user (RLS: own rows only). Returns an empty feed instead of throwing so the bell
 * simply stays quiet when Supabase is unavailable or the visitor is signed out.
 */
export async function getMyNotifications(): Promise<{ items: BellNotification[]; unread: number }> {
  const empty = { items: [], unread: 0 };
  if (!isSupabaseConfigured) return empty;
  try {
    const user = await getSessionUser();
    if (!user) return empty;
    const supabase = await createClient();
    // staff also see the staff feed through RLS; the customer bell shows personal rows only
    const [list, unread] = await Promise.all([
      supabase
        .from('notifications')
        .select('id, type, title, body, href, read_at, created_at')
        .eq('user_id', user.id)
        .eq('audience', 'user')
        .order('created_at', { ascending: false })
        .limit(BELL_LIMIT),
      supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('audience', 'user')
        .is('read_at', null),
    ]);
    return { items: list.data ?? [], unread: unread.count ?? 0 };
  } catch {
    return empty;
  }
}

const preferencesSchema = z.object({
  locale: z.enum(['en', 'hi']).catch('en'),
  // unchecked switches are simply absent from the FormData
  whatsapp: z.boolean().default(false),
  marketing: z.boolean().default(false),
  in_app: z.boolean().default(false),
});

/**
 * Save the customer's own notification preferences (profiles.whatsapp_opt_in, marketing_opt_in,
 * notification_prefs) through their own Supabase session — RLS only lets them touch their row.
 * Transactional e-mail cannot be switched off, so `email` is always stored as true.
 */
export async function saveNotificationPreferences(formData: FormData): Promise<ActionResult> {
  return userAction(async (user) => {
    const input = parseInput(preferencesSchema, formData);
    if (!input.ok) return input.error;
    const { locale, whatsapp, marketing, in_app } = input.data;
    const t = notificationCopy[locale].prefs;

    // WhatsApp consent is meaningless without a number to send to.
    if (whatsapp && !toWhatsAppNumber(user.profile.phone ?? user.phone)) {
      return fail(t.needPhone, { whatsapp: [t.needPhone] });
    }

    const current = user.profile.notification_prefs;
    const prefs: Json = {
      ...(isRecord(current) ? (current as { [key: string]: Json }) : {}),
      ...parsePrefs(current),
      email: true,
      whatsapp,
      in_app,
    };
    const supabase = await createClient();
    const { error } = await supabase
      .from('profiles')
      .update({ whatsapp_opt_in: whatsapp, marketing_opt_in: marketing, notification_prefs: prefs })
      .eq('id', user.id);
    if (error) {
      console.error('[notifications] could not save preferences', error.message);
      return fail(t.failed);
    }

    // Opting back in clears an earlier "unsubscribe" — only for the address verified by Supabase Auth
    // (profiles.email is user-editable, so it must never be used to lift someone else's suppression).
    // Opting out needs nothing more: the dispatcher checks marketing_opt_in before every send.
    if (marketing && user.email) await setMarketingSubscription(user.email, true);

    return ok(undefined, t.saved);
  });
}
