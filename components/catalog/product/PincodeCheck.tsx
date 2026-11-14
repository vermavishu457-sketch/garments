'use client';

import { MapPin, Truck } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState, useTransition, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { checkPincodeAction, type PincodeCheck as PincodeResult } from '@/lib/shipping/actions';
import { cn, formatDate, formatINR } from '@/lib/utils';
import { PINCODE_REGEX } from '@/lib/validation/patterns';

const STORAGE_KEY = 'delivery_pincode';

/** PIN code delivery check: estimated delivery window, shipping charge and COD availability. */
export function PincodeCheck({
  orderValue,
  weightGrams,
  madeToOrderDays,
}: {
  orderValue: number;
  weightGrams: number;
  /** production days added before dispatch for made-to-order styles */
  madeToOrderDays?: number;
}) {
  const t = useTranslations('catalog.pincode');
  const locale = useLocale() === 'hi' ? 'hi' : 'en';
  const id = useId();
  const [pincode, setPincode] = useState('');
  const [result, setResult] = useState<PincodeResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function restore() {
    // Offer the PIN code used last time (convenience only; nothing is sent until "Check").
    if (pincode) return;
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved && PINCODE_REGEX.test(saved)) setPincode(saved);
    } catch {
      // storage blocked – ignore
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!PINCODE_REGEX.test(pincode)) {
      setResult(null);
      setError(t('invalid'));
      return;
    }
    startTransition(async () => {
      const response = await checkPincodeAction(pincode, { orderValue, weightGrams, madeToOrderDays }).catch(
        () => null,
      );
      if (!response?.ok) {
        setResult(null);
        setError(response?.error || t('failed'));
        return;
      }
      setError(null);
      setResult(response.data);
      try {
        window.localStorage.setItem(STORAGE_KEY, pincode);
      } catch {
        // ignore
      }
    });
  }

  const place = result ? [result.city, result.state].filter(Boolean).join(', ') : '';

  return (
    <div className="rounded-lg border border-border p-4">
      <form onSubmit={onSubmit} noValidate>
        <label htmlFor={id} className="flex items-center gap-2 text-sm font-semibold">
          <MapPin className="size-4" aria-hidden="true" />
          {t('label')}
        </label>
        <div className="mt-2.5 flex gap-2">
          <input
            id={id}
            value={pincode}
            onChange={(event) => setPincode(event.target.value.replace(/\D/g, '').slice(0, 6))}
            onFocus={restore}
            inputMode="numeric"
            autoComplete="postal-code"
            placeholder={t('placeholder')}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-result`}
            className="h-11 min-w-0 flex-1 rounded-md border border-input bg-card px-3.5 text-base tabular-nums tracking-wider placeholder:tracking-normal placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 aria-[invalid=true]:border-destructive md:text-sm"
          />
          <Button type="submit" variant="outline" loading={pending}>
            {t('check')}
          </Button>
        </div>
      </form>
      <div id={`${id}-result`} aria-live="polite" className={cn((result || error) && 'mt-3', 'text-sm')}>
        {error ? <p className="font-medium text-destructive">{error}</p> : null}
        {result && !result.serviceable ? (
          <p className="font-medium text-destructive">{t('notServiceable')}</p>
        ) : null}
        {result?.serviceable ? (
          <ul className="space-y-1.5">
            <li className="flex gap-2">
              <Truck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
              <span>
                {t('eta', {
                  from: formatDate(result.etaMin, locale, 'medium'),
                  to: formatDate(result.etaMax, locale, 'medium'),
                })}
                {place ? <span className="text-muted-foreground"> · {place}</span> : null}
              </span>
            </li>
            <li className="pl-6 text-muted-foreground">
              {result.isFree
                ? t('freeShipping')
                : t('charge', { amount: formatINR(result.charge) }) +
                  (result.freeAbove ? ` · ${t('freeAbove', { amount: formatINR(result.freeAbove) })}` : '')}
            </li>
            <li className="pl-6 text-muted-foreground">{result.codAvailable ? t('cod') : t('noCod')}</li>
          </ul>
        ) : null}
      </div>
    </div>
  );
}
