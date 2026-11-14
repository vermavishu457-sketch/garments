'use client';

import { MailCheck } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ActionForm, BotFields, SubmitButton } from '@/components/forms/ActionForm';
import { signUpAction } from '@/lib/auth/actions';
import { PASSWORD_MAX, PASSWORD_MIN } from '@/lib/auth/schemas';
import { PasswordField, PhoneField, TextField } from './fields';
import { GoogleButton } from './GoogleButton';
import { Turnstile } from './Turnstile';

/**
 * Create an account with e-mail + password. The page language is saved as the
 * profile's preferred language. With e-mail confirmation on (Supabase default)
 * the form is replaced by a "check your inbox" panel.
 */
export function SignupForm({ next, disabled }: { next: string | null; disabled: boolean }) {
  const t = useTranslations('auth');
  const locale = useLocale();
  const router = useRouter();
  const [sentTo, setSentTo] = useState<string | null>(null);

  if (sentTo) {
    return (
      <div role="status" className="rounded-xl border border-border bg-card p-6 text-center shadow-soft">
        <MailCheck className="mx-auto size-9 text-brand-strong" aria-hidden="true" />
        <p className="mt-4 text-lg font-semibold">{t('signup.checkInboxTitle')}</p>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {t('signup.checkInboxText', { email: sentTo })}
        </p>
        <button
          type="button"
          onClick={() => setSentTo(null)}
          className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-brand-strong underline-offset-4 hover:underline"
        >
          {t('signup.useDifferentEmail')}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ActionForm
        action={signUpAction}
        refresh={false}
        onSuccess={(data) => {
          // redirectTo already carries the locale prefix → plain router
          if (data.redirectTo) router.push(data.redirectTo);
          else setSentTo(data.email);
        }}
      >
        <fieldset disabled={disabled} className="space-y-4">
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="next" value={next ?? ''} />
          <BotFields />
          <TextField
            idPrefix="signup"
            name="full_name"
            autoComplete="name"
            required
            maxLength={80}
            label={t('fields.fullName')}
          />
          <TextField
            idPrefix="signup"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            label={t('fields.email')}
          />
          <PhoneField
            idPrefix="signup"
            name="phone"
            label={
              <>
                {t('fields.phone')}{' '}
                <span className="font-normal text-muted-foreground">({t('fields.optional')})</span>
              </>
            }
            hint={t('signup.phoneHint')}
          />
          <PasswordField
            idPrefix="signup"
            name="password"
            autoComplete="new-password"
            required
            minLength={PASSWORD_MIN}
            maxLength={PASSWORD_MAX}
            label={t('fields.password')}
            hint={t('fields.passwordHint', { min: PASSWORD_MIN })}
            showLabel={t('fields.showPassword')}
            hideLabel={t('fields.hidePassword')}
          />
          <Turnstile />
          <SubmitButton variant="brand" size="lg" className="w-full">
            {t('signup.submit')}
          </SubmitButton>
        </fieldset>
      </ActionForm>

      <div className="flex items-center gap-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        {t('login.or')}
        <span className="h-px flex-1 bg-border" />
      </div>

      <GoogleButton
        next={next}
        label={t('login.google')}
        errorLabel={t('errors.generic')}
        disabled={disabled}
      />
    </div>
  );
}
