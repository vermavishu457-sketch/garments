'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/toaster';
import { resendCodOtpAction, verifyCodOtpAction } from '@/lib/checkout/actions';
import { getPathname } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';

/**
 * Cash-on-delivery confirmation: the 6-digit code we sent proves the phone / e-mail is real.
 * If the code never arrives the order simply waits and our team confirms it by phone.
 */
export function CodConfirm({ orderId, token }: { orderId: string; token: string | null }) {
  const t = useTranslations('checkout');
  const locale = useLocale() as Locale;
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [verifying, startVerify] = useTransition();
  const [resending, startResend] = useTransition();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (verifying || code.length !== 6) return;
    setError(null);
    startVerify(async () => {
      const result = await verifyCodOtpAction({ orderId, token, code }).catch(() => null);
      if (!result) return setError(t('errors.generic'));
      if (!result.ok) return setError(result.error);
      if (result.message) toast.success(result.message);
      window.location.assign(getPathname({ href: result.data.confirmationUrl, locale }));
    });
  }

  function onResend() {
    setError(null);
    startResend(async () => {
      const result = await resendCodOtpAction({ orderId, token }).catch(() => null);
      if (!result) return setError(t('errors.generic'));
      if (!result.ok) return setError(result.error);
      setCode('');
      toast.success(result.message ?? t('cod.resent'));
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-3">
      <label htmlFor="cod-code" className="block text-sm font-medium">
        {t('cod.codeLabel')}
      </label>
      <div className="flex flex-wrap gap-3">
        <Input
          id="cod-code"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'cod-code-error' : 'cod-code-hint'}
          className="h-12 w-44 text-center text-lg font-semibold tracking-[0.4em]"
          disabled={verifying}
        />
        <Button type="submit" size="lg" loading={verifying} disabled={code.length !== 6}>
          {t('cod.confirm')}
        </Button>
      </div>
      {error ? (
        <p id="cod-code-error" role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : (
        <p id="cod-code-hint" className="text-sm text-muted-foreground">
          {t('cod.hint')}
        </p>
      )}
      <Button type="button" variant="link" onClick={onResend} loading={resending} className="min-h-11">
        {t('cod.resend')}
      </Button>
    </form>
  );
}
