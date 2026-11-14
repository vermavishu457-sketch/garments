'use client';

import { Check, Copy } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field, fieldAria } from '@/components/ui/field';
import { Input, NativeSelect } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { toast } from '@/components/ui/toaster';
import { submitBankTransferAction } from '@/lib/checkout/actions';
import { getPathname } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';

/** Copy an account number / IFSC / UPI ID without retyping it into the banking app. */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => {
        void navigator.clipboard
          ?.writeText(value)
          .then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          })
          .catch(() => undefined);
      }}
      className="grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
    >
      {copied ? (
        <Check className="size-4 text-emerald-700" aria-hidden="true" />
      ) : (
        <Copy className="size-4" aria-hidden="true" />
      )}
    </button>
  );
}

/**
 * "I have paid": UTR / reference number, amount and an optional screenshot.
 * The order then waits in "verifying payment" until staff match it with the bank statement.
 */
export function BankTransferForm({
  orderId,
  token,
  amountDue,
  defaultMethod,
  hasUpi,
  hasBank,
}: {
  orderId: string;
  token: string | null;
  amountDue: number;
  defaultMethod: 'upi' | 'bank_transfer';
  hasUpi: boolean;
  hasBank: boolean;
}) {
  const t = useTranslations('checkout');
  const locale = useLocale() as Locale;
  const [pending, startTransition] = useTransition();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const error = (name: string) => fieldErrors[name]?.[0] ?? null;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const result = await submitBankTransferAction(formData).catch(() => null);
      if (!result) return setFormError(t('errors.generic'));
      if (!result.ok) {
        setFieldErrors(result.fieldErrors ?? {});
        setFormError(result.error);
        return;
      }
      if (result.message) toast.success(result.message);
      window.location.assign(getPathname({ href: result.data.confirmationUrl, locale }));
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <input type="hidden" name="order_id" value={orderId} />
      <input type="hidden" name="token" value={token ?? ''} />
      <input type="hidden" name="locale" value={locale} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="bt-method" label={t('bank.form.method')} required>
          <NativeSelect id="bt-method" name="method" defaultValue={defaultMethod} disabled={pending}>
            {hasUpi ? <option value="upi">{t('bank.form.methodUpi')}</option> : null}
            {hasBank ? <option value="bank_transfer">{t('bank.form.methodBank')}</option> : null}
          </NativeSelect>
        </Field>
        <Field id="bt-amount" label={t('bank.form.amount')} required error={error('amount')}>
          <Input
            {...fieldAria('bt-amount', error('amount'))}
            name="amount"
            type="number"
            inputMode="decimal"
            min="1"
            step="0.01"
            defaultValue={amountDue}
            disabled={pending}
            required
          />
        </Field>
        <Field
          id="bt-utr"
          label={t('bank.form.utr')}
          hint={t('bank.form.utrHint')}
          required
          error={error('utr')}
          className="sm:col-span-2"
        >
          <Input
            {...fieldAria('bt-utr', error('utr'), true)}
            name="utr"
            autoComplete="off"
            autoCapitalize="characters"
            maxLength={30}
            disabled={pending}
            className="uppercase"
            required
          />
        </Field>
        <Field
          id="bt-proof"
          label={t('bank.form.proof')}
          hint={t('bank.form.proofHint')}
          error={error('proof')}
          className="sm:col-span-2"
        >
          <Input
            {...fieldAria('bt-proof', error('proof'), true)}
            name="proof"
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            disabled={pending}
            className="h-auto py-2"
          />
        </Field>
      </div>
      {formError ? (
        <Alert tone="danger" role="alert">
          {formError}
        </Alert>
      ) : null}
      <Button type="submit" size="lg" className="w-full sm:w-auto" loading={pending}>
        {t('bank.form.submit')}
      </Button>
    </form>
  );
}
