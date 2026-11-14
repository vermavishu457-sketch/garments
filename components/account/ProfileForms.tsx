'use client';

import { useLocale, useTranslations } from 'next-intl';
import { CheckboxField, PasswordField, PhoneField, SelectField, TextField } from '@/components/auth/fields';
import { ActionForm, SubmitButton } from '@/components/forms/ActionForm';
import { changePasswordAction, updateProfileAction } from '@/lib/account/actions';
import { PASSWORD_MAX, PASSWORD_MIN } from '@/lib/auth/schemas';
import { useRouter } from '@/lib/i18n/navigation';
import { localeNames, locales } from '@/lib/i18n/routing';

export type ProfileFormValue = {
  full_name: string | null;
  phone: string | null;
  preferred_language: 'en' | 'hi';
  whatsapp_opt_in: boolean;
  marketing_opt_in: boolean;
};

/** Name, phone, language and messaging consent. Changing the language reloads the page in it. */
export function ProfileForm({ profile }: { profile: ProfileFormValue }) {
  const t = useTranslations('account');
  const locale = useLocale();
  const router = useRouter();
  return (
    <ActionForm
      action={updateProfileAction}
      refresh={false}
      onSuccess={(data) => {
        if (data.locale !== locale) router.replace('/account/profile', { locale: data.locale });
        else router.refresh();
      }}
      className="grid gap-4 sm:grid-cols-2"
    >
      <input type="hidden" name="locale" value={locale} />
      <TextField
        idPrefix="profile"
        name="full_name"
        required
        autoComplete="name"
        maxLength={80}
        defaultValue={profile.full_name ?? ''}
        label={t('profile.fields.name')}
      />
      <PhoneField
        idPrefix="profile"
        name="phone"
        defaultValue={profile.phone ?? ''}
        label={t('profile.fields.phone')}
        hint={t('profile.fields.phoneHint')}
      />
      <SelectField
        idPrefix="profile"
        name="preferred_language"
        defaultValue={profile.preferred_language}
        label={t('profile.fields.language')}
        hint={t('profile.fields.languageHint')}
      >
        {locales.map((code) => (
          <option key={code} value={code}>
            {localeNames[code]}
          </option>
        ))}
      </SelectField>
      <div className="space-y-3 sm:col-span-2">
        <CheckboxField
          idPrefix="profile"
          name="whatsapp_opt_in"
          defaultChecked={profile.whatsapp_opt_in}
          label={t('profile.fields.whatsapp')}
          hint={t('profile.fields.whatsappHint')}
        />
        <CheckboxField
          idPrefix="profile"
          name="marketing_opt_in"
          defaultChecked={profile.marketing_opt_in}
          label={t('profile.fields.marketing')}
          hint={t('profile.fields.marketingHint')}
        />
      </div>
      <div className="sm:col-span-2">
        <SubmitButton variant="brand">{t('profile.save')}</SubmitButton>
      </div>
    </ActionForm>
  );
}

/** `hasPassword` false (Google / phone-only account) → this sets a first password, no current one asked. */
export function ChangePasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const t = useTranslations('account');
  const locale = useLocale();
  const toggle = { showLabel: t('profile.password.show'), hideLabel: t('profile.password.hide') };
  return (
    <ActionForm action={changePasswordAction} resetOnSuccess className="grid max-w-md gap-4">
      <input type="hidden" name="locale" value={locale} />
      {hasPassword ? (
        <PasswordField
          idPrefix="pw"
          name="current_password"
          required
          autoComplete="current-password"
          label={t('profile.password.current')}
          {...toggle}
        />
      ) : null}
      <PasswordField
        idPrefix="pw"
        name="password"
        required
        autoComplete="new-password"
        minLength={PASSWORD_MIN}
        maxLength={PASSWORD_MAX}
        label={t('profile.password.new')}
        hint={t('profile.password.hint', { min: PASSWORD_MIN })}
        {...toggle}
      />
      <PasswordField
        idPrefix="pw"
        name="confirm_password"
        required
        autoComplete="new-password"
        label={t('profile.password.confirm')}
        {...toggle}
      />
      <div>
        <SubmitButton>{hasPassword ? t('profile.password.change') : t('profile.password.set')}</SubmitButton>
      </div>
    </ActionForm>
  );
}
