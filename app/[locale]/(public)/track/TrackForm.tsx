'use client';

import { Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { BotFields } from '@/components/forms/ActionForm';
import { Button } from '@/components/ui/button';
import { Field, fieldAria } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { trackOrderAction } from '@/lib/checkout/track-action';

/**
 * Order number + phone → the order's timeline, rendered on the server and streamed back
 * by the action. Nothing about any order is in the page until the form is submitted.
 */
export function TrackForm() {
  const t = useTranslations('tracking');
  const locale = useLocale();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ReactNode>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const resultRef = useRef<HTMLDivElement>(null);
  const orderRef = useRef<HTMLInputElement>(null);

  // Order messages link to /track?order=ORD-…: pre-fill the number without making the page dynamic.
  useEffect(() => {
    const order = new URLSearchParams(window.location.search).get('order');
    if (order && orderRef.current && !orderRef.current.value)
      orderRef.current.value = order.trim().toUpperCase().slice(0, 30);
  }, []);
  const fieldError = (name: string) => fieldErrors[name]?.[0] ?? null;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const response = await trackOrderAction(formData).catch(() => null);
      if (!response) {
        setError(t('errors.generic'));
        return;
      }
      if (!response.ok) {
        setResult(null);
        setError(response.error);
        setFieldErrors(response.fieldErrors ?? {});
        return;
      }
      setError(null);
      setFieldErrors({});
      setResult(response.data.node);
      requestAnimationFrame(() => resultRef.current?.focus());
    });
  }

  return (
    <div className="space-y-8">
      <form
        onSubmit={onSubmit}
        noValidate
        className="relative grid gap-4 rounded-xl border border-border bg-card p-5 shadow-soft sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-start sm:p-6"
      >
        <BotFields />
        <input type="hidden" name="locale" value={locale} />
        <Field
          id="track-order"
          label={t('form.orderNumber')}
          hint={t('form.orderNumberHint')}
          required
          error={fieldError('order_number')}
        >
          <Input
            {...fieldAria('track-order', fieldError('order_number'), true)}
            ref={orderRef}
            name="order_number"
            placeholder="ORD-2026-00001"
            autoComplete="off"
            autoCapitalize="characters"
            maxLength={30}
            className="uppercase placeholder:normal-case"
            required
          />
        </Field>
        <Field
          id="track-phone"
          label={t('form.phone')}
          hint={t('form.phoneHint')}
          required
          error={fieldError('phone')}
        >
          <Input
            {...fieldAria('track-phone', fieldError('phone'), true)}
            name="phone"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            maxLength={14}
            required
          />
        </Field>
        <Button type="submit" variant="brand" size="default" loading={pending} className="sm:mt-[1.625rem]">
          <Search aria-hidden="true" />
          {t('form.submit')}
        </Button>
      </form>

      {error ? (
        <Alert tone="danger" role="alert">
          {error}
        </Alert>
      ) : null}

      <div ref={resultRef} tabIndex={-1} aria-live="polite" className="outline-none">
        {result}
      </div>
    </div>
  );
}
