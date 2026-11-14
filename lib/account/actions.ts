'use server';

/**
 * Customer account actions: addresses, profile, password, business (B2B) application.
 * All of them run through `userAction` (signed-in user, verified on the server) and
 * write with the user's own Supabase client, so RLS limits every statement to their rows.
 */
import { z } from 'zod';
import { userAction } from '@/lib/actions';
import { getLoginMethods } from '@/lib/account/data';
import { actionI18n, parseForm } from '@/lib/account/i18n';
import {
  MAX_ADDRESSES,
  addressFormSchema,
  businessSchema,
  changePasswordSchema,
  profileSchema,
} from '@/lib/account/schemas';
import { authErrorKey } from '@/lib/auth/schemas';
import type { Locale } from '@/lib/i18n/routing';
import { notify } from '@/lib/notifications';
import { LIMITS, rateLimit } from '@/lib/security/rate-limit';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, type ActionResult } from '@/lib/utils';

/* ---- addresses -------------------------------------------------------------------------- */

/** Action arguments come from the browser: never pass a non-uuid to a uuid column. */
function isUuid(value: unknown): value is string {
  return z.string().uuid().safeParse(value).success;
}

export async function saveAddressAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return userAction(async (user) => {
    const { t } = await actionI18n('account', formData.get('locale'));
    const input = parseForm(addressFormSchema, formData, t);
    if (!input.ok) return input.error;
    const { id, ...address } = input.data;

    const supabase = await createClient();
    const { data: existing, error: readError } = await supabase
      .from('addresses')
      .select('id, is_default')
      .eq('user_id', user.id);
    if (readError) return fail(t('errors.generic'));
    if (id && !existing.some((row) => row.id === id)) return fail(t('addresses.notFound'));
    if (!id && existing.length >= MAX_ADDRESSES) return fail(t('addresses.limit', { max: MAX_ADDRESSES }));

    // The first address is always the default, and an edit may not leave the user without one.
    const othersHaveDefault = existing.some((row) => row.id !== id && row.is_default);
    const isDefault = address.is_default || !othersHaveDefault;
    if (isDefault && othersHaveDefault) {
      // unique index `addresses_one_default_idx`: clear the old default BEFORE setting the new one
      const { error } = await supabase
        .from('addresses')
        .update({ is_default: false })
        .eq('user_id', user.id)
        .eq('is_default', true);
      if (error) return fail(t('errors.generic'));
    }

    const row = { ...address, line2: address.line2 || null, is_default: isDefault, country: 'IN' };
    const result = id
      ? await supabase.from('addresses').update(row).eq('id', id).eq('user_id', user.id).select('id').single()
      : await supabase
          .from('addresses')
          .insert({ ...row, user_id: user.id })
          .select('id')
          .single();
    if (result.error) {
      console.error('[account] save address:', result.error.message);
      return fail(t('errors.generic'));
    }
    return ok({ id: result.data.id }, t('addresses.saved'));
  });
}

export async function deleteAddressAction(id: string): Promise<ActionResult> {
  return userAction(async (user) => {
    const { t } = await actionI18n('account');
    if (!isUuid(id)) return fail(t('addresses.notFound'));
    const supabase = await createClient();
    const { data: deleted, error } = await supabase
      .from('addresses')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id)
      .select('is_default')
      .maybeSingle();
    if (error) return fail(t('errors.generic'));
    if (!deleted) return fail(t('addresses.notFound'));

    if (deleted.is_default) {
      // keep one default: promote the most recently added address
      const { data: nextDefault } = await supabase
        .from('addresses')
        .select('id')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (nextDefault) await supabase.from('addresses').update({ is_default: true }).eq('id', nextDefault.id);
    }
    return ok(undefined, t('addresses.deleted'));
  });
}

export async function setDefaultAddressAction(id: string): Promise<ActionResult> {
  return userAction(async (user) => {
    const { t } = await actionI18n('account');
    if (!isUuid(id)) return fail(t('addresses.notFound'));
    const supabase = await createClient();
    const { data: target } = await supabase
      .from('addresses')
      .select('id')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();
    if (!target) return fail(t('addresses.notFound'));

    const cleared = await supabase
      .from('addresses')
      .update({ is_default: false })
      .eq('user_id', user.id)
      .eq('is_default', true);
    if (cleared.error) return fail(t('errors.generic'));
    const { error } = await supabase.from('addresses').update({ is_default: true }).eq('id', target.id);
    if (error) return fail(t('errors.generic'));
    return ok(undefined, t('addresses.defaultSet'));
  });
}

/* ---- profile ------------------------------------------------------------------------------ */

export async function updateProfileAction(formData: FormData): Promise<ActionResult<{ locale: Locale }>> {
  return userAction(async (user) => {
    const { t } = await actionI18n('account', formData.get('locale'));
    const input = parseForm(profileSchema, formData, t);
    if (!input.ok) return input.error;
    const { phone, ...rest } = input.data;

    const supabase = await createClient();
    const { error } = await supabase
      .from('profiles')
      .update({ ...rest, phone: phone ?? null })
      .eq('id', user.id);
    if (error) {
      console.error('[account] update profile:', error.message);
      return fail(t('errors.generic'));
    }
    // answer in the language the customer just chose
    const { t: tNew } = await actionI18n('account', rest.preferred_language);
    return ok({ locale: rest.preferred_language }, tNew('profile.saved'));
  });
}

export async function changePasswordAction(formData: FormData): Promise<ActionResult> {
  return userAction(async (user) => {
    const { t } = await actionI18n('account', formData.get('locale'));
    const input = parseForm(changePasswordSchema, formData, t);
    if (!input.ok) return input.error;
    const { current_password, password } = input.data;

    const supabase = await createClient();
    const { hasPassword } = await getLoginMethods();
    if (hasPassword) {
      // A stolen session must not be enough to take over the account: prove the current password.
      if (!current_password) {
        return fail(t('errors.checkFields'), { current_password: [t('errors.currentPasswordRequired')] });
      }
      if (!user.email) return fail(t('errors.generic'));
      const limited = await rateLimit('password-change', { ...LIMITS.login, identifier: user.id });
      if (!limited.ok) return fail(t('errors.rateLimited'));
      const check = await supabase.auth.signInWithPassword({ email: user.email, password: current_password });
      if (check.error) {
        return fail(t('errors.checkFields'), { current_password: [t('errors.currentPasswordWrong')] });
      }
    }

    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      const key = authErrorKey(error);
      return fail(t(t.has(key) ? key : 'errors.generic'));
    }
    return ok(undefined, t('profile.passwordSaved'));
  });
}

/* ---- business (B2B) application -------------------------------------------------------------- */

/**
 * "Register as Business / Retailer". Saves the business details and moves
 * `b2b_status` none|rejected → pending. The role stays `customer` until an admin
 * approves: the DB trigger `protect_profile_columns` ignores any attempt to change
 * role / status / credit from here, so this action cannot grant wholesale access.
 */
export async function applyForBusinessAction(formData: FormData): Promise<ActionResult> {
  return userAction(async (user) => {
    const { t } = await actionI18n('account', formData.get('locale'));
    const status = user.profile.b2b_status;
    if (status === 'pending') return fail(t('business.alreadyPending'));
    if (status === 'approved') return fail(t('business.alreadyApproved'));

    const input = parseForm(businessSchema, formData, t);
    if (!input.ok) return input.error;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('profiles')
      .update({ ...input.data, pan: input.data.pan ?? null, b2b_status: 'pending' })
      .eq('id', user.id)
      .select('b2b_status')
      .maybeSingle();
    if (error || data?.b2b_status !== 'pending') {
      if (error) console.error('[account] business application:', error.message);
      return fail(t('errors.generic'));
    }

    await notify({ type: 'b2b.applied', userId: user.id });
    return ok(undefined, t('business.submitted'));
  });
}
