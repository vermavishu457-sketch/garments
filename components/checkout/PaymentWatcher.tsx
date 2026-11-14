'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/misc';
import { getPaymentStatusAction } from '@/lib/checkout/actions';

/**
 * Shown on the confirmation page while an online payment has not been matched yet
 * ("money deducted but order pending"). Checks every few seconds — asking Razorpay
 * directly on every third try — and refreshes the page the moment the order is paid.
 */
const INTERVAL_MS = 4000;
const ATTEMPTS = 30;

export function PaymentWatcher({ orderId, token }: { orderId: string; token: string | null }) {
  const t = useTranslations('checkout');
  const router = useRouter();
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (cancelled) return;
      const result = await getPaymentStatusAction({ orderId, token, deep: attempt % 3 === 0 }).catch(
        () => null,
      );
      if (cancelled) return;
      if (result?.ok && result.data.status === 'paid') return router.refresh();
      attempt += 1;
      if (attempt >= ATTEMPTS) return setGaveUp(true);
      timer = setTimeout(tick, INTERVAL_MS);
    };
    timer = setTimeout(tick, 1500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [orderId, token, router]);

  return gaveUp ? (
    <Alert tone="warning" role="status" title={t('pay.timeoutTitle')}>
      {t('pay.timeoutText')}
    </Alert>
  ) : (
    <Alert tone="info" role="status" title={t('pay.confirmingTitle')}>
      {t('pay.confirmingText')}
    </Alert>
  );
}
