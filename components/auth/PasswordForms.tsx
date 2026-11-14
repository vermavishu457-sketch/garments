'use client';

import { MailCheck } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ActionForm, BotFields, SubmitButton } from '@/components/forms/ActionForm';
import { requestPasswordResetAction, updatePasswordAction } from '@/lib/auth/actions';
import { PASSWORD_MAX, PASSWORD_MIN } from '@/lib/auth/schemas';
import { PasswordField, TextField } from './fields';
import { Turnstile } from './Turnstile';

/** Ask for a reset link. The confirmation is identical whether or not the address is registered. */
export function ForgotPasswordForm({ disabled }: { disabled: boolean }) {
  const t = useTranslations('auth');
  const locale = useLocale();
  const [sent, setSent] = useState(false);

  if (sent) {
    return (
      <div role="status" className="rounded-xl border border-border bg-card p-6 text-center shadow-soft">
        <MailCheck className="mx-auto size-9 text-brand-strong" aria-hidden="true" />
        <p className="mt-4 text-lg font-semibold">{t('forgot.sentTitle')}</p>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t('forgot.sent')}</p>
        <button
          type="button"
          onClick={() => setSent(false)}
          className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-brand-strong underline-offset-4 hover:underline"
        >
          {t('forgot.tryAgain')}
        </button>
      </div>
    );
  }

  return (
    <ActionForm action={requestPasswordResetAction} refresh={false} onSuccess={() => setSent(true)}>
      <fieldset disabled={disabled} className="space-y-4">
        <input type="hidden" name="locale" value={locale} />
        <BotFields />
        <TextField
          idPrefix="forgot"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          required
          label={t('fields.email')}
        />
        <Turnstile />
        <SubmitButton variant="brand" size="lg" className="w-full">
          {t('forgot.submit')}
        </SubmitButton>
      </fieldset>
    </ActionForm>
  );
}

/** Choose a new password after opening the recovery link (the link signed the visitor in). */
export function ResetPasswordForm() {
  const t = useTranslations('auth');
  const locale = useLocale();
  return (
    <ActionForm action={updatePasswordAction} refresh={false} redirectTo={(data) => data.redirectTo}>
      <div className="space-y-4">
        <input type="hidden" name="locale" value={locale} />
        <PasswordField
          idPrefix="reset"
          name="password"
          autoComplete="new-password"
          required
          minLength={PASSWORD_MIN}
          maxLength={PASSWORD_MAX}
          label={t('fields.newPassword')}
          hint={t('fields.passwordHint', { min: PASSWORD_MIN })}
          showLabel={t('fields.showPassword')}
          hideLabel={t('fields.hidePassword')}
        />
        <PasswordField
          idPrefix="reset"
          name="confirm_password"
          autoComplete="new-password"
          required
          label={t('fields.confirmPassword')}
          showLabel={t('fields.showPassword')}
          hideLabel={t('fields.hidePassword')}
        />
        <SubmitButton variant="brand" size="lg" className="w-full">
          {t('reset.submit')}
        </SubmitButton>
      </div>
    </ActionForm>
  );
}
