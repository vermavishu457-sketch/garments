'use client';

import { Tag, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toaster';
import { applyCouponAction, removeCouponAction } from '@/lib/cart/actions';
import { emitCartUpdated } from '@/lib/cart/events';
import { useRouter } from '@/lib/i18n/navigation';

/** Apply / remove a coupon. The server validates it; the summary re-renders with the server's discount. */
export function CouponForm({
  kind,
  applied,
  problem,
}: {
  kind: 'retail' | 'bulk';
  /** coupon currently saved on the cart */
  applied: string | null;
  /** translated reason the saved coupon no longer applies */
  problem: string | null;
}) {
  const t = useTranslations('cart.coupon');
  const router = useRouter();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function apply(event: FormEvent) {
    event.preventDefault();
    if (!code.trim()) return;
    startTransition(async () => {
      const result = await applyCouponAction({ kind, code }).catch(() => null);
      if (!result?.ok) {
        setError(result?.error ?? t('errors.not_found'));
        return;
      }
      setError(null);
      setCode('');
      emitCartUpdated(result.data);
      if (result.message) toast.success(result.message);
      router.refresh();
    });
  }

  function remove() {
    startTransition(async () => {
      const result = await removeCouponAction({ kind }).catch(() => null);
      if (result?.ok) emitCartUpdated(result.data);
      router.refresh();
    });
  }

  if (applied) {
    return (
      <div>
        <p className="flex items-center justify-between gap-3 rounded-md bg-secondary py-1 pl-3 pr-1 text-sm">
          <span className="flex min-w-0 items-center gap-2 font-semibold">
            <Tag className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{applied}</span>
          </span>
          <button
            type="button"
            onClick={remove}
            disabled={pending}
            aria-label={t('remove', { code: applied })}
            className="grid size-9 shrink-0 place-items-center rounded hover:bg-foreground/10"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </p>
        {problem ? (
          <p role="alert" className="mt-1.5 text-xs font-medium text-destructive">
            {problem}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <form onSubmit={apply} noValidate>
      <label htmlFor={`coupon-${kind}`} className="mb-1.5 block text-sm font-medium">
        {t('label')}
      </label>
      <div className="flex gap-2">
        <input
          id={`coupon-${kind}`}
          value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase().slice(0, 30))}
          placeholder={t('placeholder')}
          autoComplete="off"
          autoCapitalize="characters"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `coupon-${kind}-error` : undefined}
          className="h-11 min-w-0 flex-1 rounded-md border border-input bg-card px-3.5 text-base uppercase tracking-wider placeholder:normal-case placeholder:tracking-normal placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 aria-[invalid=true]:border-destructive md:text-sm"
        />
        <Button type="submit" variant="outline" loading={pending} disabled={!code.trim()}>
          {t('apply')}
        </Button>
      </div>
      {error ? (
        <p id={`coupon-${kind}-error`} role="alert" className="mt-1.5 text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  );
}
