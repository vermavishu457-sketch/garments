'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ActionForm, BotFields, SubmitButton } from '@/components/forms/ActionForm';
import { requestPhoneOtpAction, verifyPhoneOtpAction } from '@/lib/auth/actions';
import { PhoneField, TextField } from './fields';
import { readOtpPhone, rememberOtpPhone } from './otp-storage';
import { Turnstile } from './Turnstile';

const RESEND_SECONDS = 30;
const noopSubscribe = () => () => {};

/**
 * Phone OTP, step 2. The number comes from the login form (sessionStorage); when
 * the page is opened directly it first asks for the number and sends a code.
 */
export function OtpForm({ next, disabled }: { next: string | null; disabled: boolean }) {
  const t = useTranslations('auth');
  const locale = useLocale();
  // sessionStorage is client-only: null on the server and during hydration, then the stored number
  const stored = useSyncExternalStore(noopSubscribe, readOtpPhone, () => null);
  const [override, setOverride] = useState<string | null | undefined>(undefined);
  const phone = override === undefined ? stored : override;

  const [sentAt, setSentAt] = useState(() => Date.now());
  const [now, setNow] = useState(sentAt);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const wait = Math.max(0, RESEND_SECONDS - Math.floor((now - sentAt) / 1000));

  const onSent = (data: { phone: string }) => {
    rememberOtpPhone(data.phone);
    setOverride(data.phone);
    setSentAt(Date.now());
    setNow(Date.now());
  };

  if (!phone) {
    return (
      <ActionForm action={requestPhoneOtpAction} refresh={false} onSuccess={onSent}>
        <fieldset disabled={disabled} className="space-y-4">
          <input type="hidden" name="locale" value={locale} />
          <BotFields />
          <PhoneField
            idPrefix="otp"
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
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        {t('otp.sentTo', { phone: `+91 ${phone.slice(0, 5)} ${phone.slice(5)}` })}{' '}
        <button
          type="button"
          onClick={() => {
            rememberOtpPhone(null);
            setOverride(null);
          }}
          className="font-semibold text-brand-strong underline-offset-4 hover:underline"
        >
          {t('otp.changeNumber')}
        </button>
      </p>

      <ActionForm
        action={verifyPhoneOtpAction}
        refresh={false}
        redirectTo={(data) => data.redirectTo}
        onSuccess={() => rememberOtpPhone(null)}
      >
        <fieldset disabled={disabled} className="space-y-4">
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="next" value={next ?? ''} />
          <input type="hidden" name="phone" value={phone} />
          <TextField
            idPrefix="otp"
            name="token"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            autoFocus
            label={t('otp.codeLabel')}
            hint={t('otp.codeHint')}
            className="[&_input]:text-center [&_input]:font-mono [&_input]:text-xl [&_input]:tracking-[0.5em]"
          />
          <SubmitButton variant="brand" size="lg" className="w-full">
            {t('otp.verify')}
          </SubmitButton>
        </fieldset>
      </ActionForm>

      <ActionForm action={requestPhoneOtpAction} refresh={false} onSuccess={onSent}>
        <fieldset disabled={disabled} className="space-y-3">
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="phone" value={phone} />
          <BotFields />
          <Turnstile />
          <SubmitButton variant="ghost" className="w-full" disabled={wait > 0}>
            {wait > 0 ? t('otp.resendIn', { seconds: wait }) : t('otp.resend')}
          </SubmitButton>
        </fieldset>
      </ActionForm>
    </div>
  );
}
