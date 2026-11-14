'use client';

import { Lock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/misc';
import { startPaymentAction } from '@/lib/checkout/actions';
import { Link } from '@/lib/i18n/navigation';
import { useRazorpay } from './useRazorpay';

/**
 * "Pay online" on the pay page: asks the server for a fresh Razorpay order for the
 * amount due now (the server decides the amount), then opens Razorpay Checkout.
 */
export function PayOnline({
  orderId,
  token,
  label,
  confirmationUrl,
}: {
  orderId: string;
  token: string | null;
  label: string;
  confirmationUrl: string;
}) {
  const t = useTranslations('checkout');
  const [starting, startTransition] = useTransition();
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const razorpay = useRazorpay({ loadFailed: t('pay.errors.load'), failed: t('pay.errors.failed') });

  function onPay() {
    setFailure(null);
    setNotice(null);
    startTransition(async () => {
      const result = await startPaymentAction({ orderId, token }).catch(() => null);
      if (!result) return setFailure(t('pay.errors.start'));
      if (!result.ok) return setFailure(result.error);
      const { razorpay: data, state } = result.data;
      // keep using the access token this page was opened with (e-mail link of a signed-out owner)
      if (data) return razorpay.pay({ ...data, token });
      // nothing to open: already paid, or an earlier payment is still being confirmed
      if (state.status === 'paid') return razorpay.go(state.confirmationUrl);
      setNotice(result.message ?? t('pay.confirming'));
      await razorpay.waitForPayment({ orderId, token });
    });
  }

  const busy = starting || razorpay.phase === 'opening' || razorpay.phase === 'confirming';
  return (
    <div className="space-y-3">
      <Button type="button" variant="brand" size="xl" className="w-full" onClick={onPay} loading={busy}>
        <Lock aria-hidden="true" />
        {label}
      </Button>
      <p className="text-center text-xs text-muted-foreground">{t('place.secureNote')}</p>
      {failure || razorpay.error ? (
        <Alert tone="danger" role="alert">
          {failure ?? razorpay.error}
        </Alert>
      ) : null}
      {razorpay.phase === 'confirming' ? (
        <Alert tone="info" role="status" title={t('pay.confirmingTitle')}>
          {notice ?? t('pay.confirmingText')}
        </Alert>
      ) : null}
      {razorpay.phase === 'timeout' ? (
        <Alert tone="warning" role="status" title={t('pay.timeoutTitle')}>
          {t('pay.timeoutText')}{' '}
          <Link href={confirmationUrl} className="font-semibold underline">
            {t('pay.viewOrder')}
          </Link>
        </Alert>
      ) : null}
    </div>
  );
}
