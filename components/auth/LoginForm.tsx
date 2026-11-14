'use client';

import { Mail, Smartphone } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { ActionForm, BotFields, SubmitButton } from '@/components/forms/ActionForm';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { requestPhoneOtpAction, signInWithPasswordAction } from '@/lib/auth/actions';
import { Link, useRouter } from '@/lib/i18n/navigation';
import { PasswordField, PhoneField, TextField } from './fields';
import { GoogleButton } from './GoogleButton';
import { rememberOtpPhone } from './otp-storage';
import { Turnstile } from './Turnstile';

/**
 * Sign-in: "Email" (password) and "Phone OTP" tabs + Google.
 * `next` is the already-validated return path; `disabled` = demo mode (no Supabase).
 */
export function LoginForm({
  next,
  disabled,
  defaultTab = 'email',
}: {
  next: string | null;
  disabled: boolean;
  defaultTab?: 'email' | 'phone';
}) {
  const t = useTranslations('auth');
  const locale = useLocale();
  const router = useRouter();
  const nextQuery = next ? `?next=${encodeURIComponent(next)}` : '';

  return (
    <div className="space-y-6">
      <Tabs defaultValue={defaultTab}>
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="email">
            <Mail className="size-4" aria-hidden="true" />
            {t('login.tabEmail')}
          </TabsTrigger>
          <TabsTrigger value="phone">
            <Smartphone className="size-4" aria-hidden="true" />
            {t('login.tabPhone')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="email">
          <ActionForm
            action={signInWithPasswordAction}
            redirectTo={(data) => data.redirectTo}
            refresh={false}
          >
            <fieldset disabled={disabled} className="space-y-4">
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="next" value={next ?? ''} />
              <TextField
                idPrefix="login"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                required
                label={t('fields.email')}
              />
              <PasswordField
                idPrefix="login"
                name="password"
                autoComplete="current-password"
                required
                label={t('fields.password')}
                showLabel={t('fields.showPassword')}
                hideLabel={t('fields.hidePassword')}
              />
              <p className="text-right text-sm">
                <Link
                  href="/forgot-password"
                  className="inline-flex min-h-11 items-center font-medium text-brand-strong underline-offset-4 hover:underline"
                >
                  {t('login.forgot')}
                </Link>
              </p>
              <SubmitButton variant="brand" size="lg" className="w-full">
                {t('login.submit')}
              </SubmitButton>
            </fieldset>
          </ActionForm>
        </TabsContent>

        <TabsContent value="phone">
          <ActionForm
            action={requestPhoneOtpAction}
            refresh={false}
            onSuccess={(data) => {
              rememberOtpPhone(data.phone);
              router.push(`/otp${nextQuery}`);
            }}
          >
            <fieldset disabled={disabled} className="space-y-4">
              <input type="hidden" name="locale" value={locale} />
              <BotFields />
              <PhoneField
                idPrefix="login"
                name="phone"
                required
                label={t('fields.phone')}
                hint={t('login.phoneHint')}
              />
              <Turnstile />
              <SubmitButton variant="brand" size="lg" className="w-full">
                {t('login.sendOtp')}
              </SubmitButton>
            </fieldset>
          </ActionForm>
        </TabsContent>
      </Tabs>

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
