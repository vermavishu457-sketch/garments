'use client';

import { Minus, Plus, Trash2 } from 'lucide-react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { toast } from '@/components/ui/toaster';
import { removeLineAction, updateQtyAction } from '@/lib/cart/actions';
import { emitCartUpdated, type CartCounts } from '@/lib/cart/events';
import { Link, useRouter } from '@/lib/i18n/navigation';
import { cn, formatINR, type ActionResult } from '@/lib/utils';

export type CartLineItem = {
  id: string;
  variantLabel: string;
  qty: number;
  /** null → no visible price (bulk line that needs a quote) */
  unitPrice: number | null;
  /** highest quantity that can be ordered (ready stock), null = no limit */
  max: number | null;
  /** ready stock dropped below the quantity in the cart */
  stockIssue: boolean;
};

export type CartGroup = {
  productId: string;
  name: string;
  href: string;
  image: string | null;
  totalQty: number;
  moq: number;
  belowMoq: boolean;
  /** already translated customization summary ("Logo printing", "2 files" …) */
  customization: string[];
  lines: CartLineItem[];
};

function Thumb({ image, className }: { image: string | null; className?: string }) {
  return (
    <span className={cn('relative block shrink-0 overflow-hidden rounded-md bg-paper-200', className)}>
      {image ? (
        <Image
          src={image}
          alt=""
          fill
          sizes="96px"
          unoptimized={image.endsWith('.svg')}
          className="object-cover"
        />
      ) : null}
    </span>
  );
}

/** − [n] + with a typeable number; commits on blur / Enter / button press. */
function QtyControl({
  qty,
  max,
  disabled,
  labels,
  onCommit,
}: {
  qty: number;
  max: number | null;
  disabled: boolean;
  labels: { decrease: string; increase: string; quantity: string };
  onCommit: (qty: number) => void;
}) {
  const [value, setValue] = useState(String(qty));
  const limit = max ?? 100_000;
  const commit = (raw: number) => {
    const next = Math.min(Math.max(Math.floor(raw) || 1, 1), Math.max(limit, 1));
    setValue(String(next));
    if (next !== qty) onCommit(next);
  };
  const button = 'grid h-full w-10 place-items-center disabled:opacity-40';
  return (
    <div className="inline-flex h-11 items-center rounded-md border border-input bg-card">
      <button
        type="button"
        className={button}
        disabled={disabled || qty <= 1}
        aria-label={labels.decrease}
        onClick={() => commit(qty - 1)}
      >
        <Minus className="size-4" aria-hidden="true" />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={limit}
        value={value}
        disabled={disabled}
        aria-label={labels.quantity}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => commit(Number(value))}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
        className="h-full w-12 bg-transparent text-center text-base font-semibold tabular-nums [appearance:textfield] focus-visible:outline-none md:text-sm [&::-webkit-inner-spin-button]:appearance-none"
      />
      <button
        type="button"
        className={button}
        disabled={disabled || qty >= limit}
        aria-label={labels.increase}
        onClick={() => commit(qty + 1)}
      >
        <Plus className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Cart lines with quantity steppers and remove buttons. Every change goes to a
 * server action (which re-checks stock / MOQ), then the route is refreshed so the
 * server-rendered prices, GST and summary are always the server's numbers.
 */
export function CartLines({ kind, groups }: { kind: 'retail' | 'bulk'; groups: CartGroup[] }) {
  const t = useTranslations('cart');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // bumped after every action so the quantity inputs remount with the server's numbers,
  // including when a change was rejected and the quantity did not change
  const [version, setVersion] = useState(0);
  const bulk = kind === 'bulk';

  function run(action: () => Promise<ActionResult<CartCounts>>) {
    startTransition(async () => {
      const result = await action().catch(() => null);
      if (!result?.ok) {
        toast.error(result?.error ?? t('errors.generic'));
      } else {
        emitCartUpdated(result.data);
      }
      router.refresh();
      setVersion((v) => v + 1);
    });
  }

  const qtyLabels = { decrease: t('decrease'), increase: t('increase'), quantity: t('quantity') };

  return (
    <ul className={cn('space-y-4', pending && 'opacity-60 transition-opacity')} aria-busy={pending}>
      {groups.map((group) => (
        <li key={group.productId} className="rounded-xl border border-border bg-card p-4 sm:p-5">
          <div className="flex gap-4">
            <Link href={group.href} aria-hidden="true" tabIndex={-1}>
              <Thumb image={group.image} className="h-24 w-[4.75rem] sm:h-28 sm:w-[5.5rem]" />
            </Link>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-sans text-[0.9375rem] font-semibold leading-snug tracking-normal">
                  <Link href={group.href} className="hover:text-brand-strong">
                    {group.name}
                  </Link>
                </h3>
                {bulk ? (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      run(() => removeLineAction({ lineId: group.lines[0]!.id, wholeProduct: true }))
                    }
                    className="-mr-2 -mt-2 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-muted-foreground transition-colors hover:text-destructive"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                    {t('removeProduct')}
                  </button>
                ) : null}
              </div>

              {bulk ? (
                <>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t('bulkTotal', { count: group.totalQty, moq: group.moq })}
                    {group.lines[0]?.unitPrice != null
                      ? ` · ${t('perPiece', { amount: formatINR(group.lines[0].unitPrice) })}`
                      : ` · ${t('priceOnQuote')}`}
                  </p>
                  {group.belowMoq ? (
                    <p className="mt-1 text-sm font-medium text-destructive">
                      {t('belowMoq', { count: group.moq })}
                    </p>
                  ) : null}
                  {group.customization.length > 0 ? (
                    <ul className="mt-2 flex flex-wrap gap-1.5">
                      {group.customization.map((label) => (
                        <li
                          key={label}
                          className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground"
                        >
                          {label}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : null}

              <ul className={cn(bulk && 'mt-3 divide-y divide-border border-t border-border')}>
                {group.lines.map((line) => (
                  <li
                    key={line.id}
                    className={cn('flex flex-wrap items-center gap-x-4 gap-y-2', bulk ? 'py-2.5' : 'mt-1')}
                  >
                    <div className="min-w-[6rem] flex-1">
                      <p className={cn('text-sm', bulk ? 'font-medium' : 'text-muted-foreground')}>
                        {line.variantLabel}
                      </p>
                      {!bulk && line.unitPrice !== null ? (
                        <p className="text-sm tabular-nums text-muted-foreground">
                          {formatINR(line.unitPrice)}
                        </p>
                      ) : null}
                      {line.stockIssue ? (
                        <p className="text-xs font-medium text-destructive">
                          {line.max ? t('stockIssue', { count: line.max }) : t('outOfStock')}
                        </p>
                      ) : null}
                    </div>
                    <QtyControl
                      key={`${line.id}:${line.qty}:${version}`}
                      qty={line.qty}
                      max={line.max}
                      disabled={pending}
                      labels={qtyLabels}
                      onCommit={(qty) => run(() => updateQtyAction({ lineId: line.id, qty }))}
                    />
                    <p className="w-24 text-right text-sm font-semibold tabular-nums">
                      {line.unitPrice !== null ? formatINR(line.unitPrice * line.qty) : '—'}
                    </p>
                    <button
                      type="button"
                      disabled={pending}
                      aria-label={t('removeLine', { name: `${group.name} ${line.variantLabel}` })}
                      onClick={() => run(() => removeLineAction({ lineId: line.id }))}
                      className="-mr-2 grid size-11 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-destructive"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
