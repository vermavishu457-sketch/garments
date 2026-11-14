'use client';

import { Check, Minus, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toaster';
import { addToCartAction } from '@/lib/cart/actions';
import { emitCartUpdated } from '@/lib/cart/events';
import type { VariantView } from '@/lib/data/catalog';
import { Link, useRouter } from '@/lib/i18n/navigation';
import { cn, formatINR } from '@/lib/utils';
import { PincodeCheck } from './PincodeCheck';
import { uniqueColors, type BuyProduct } from './types';

const MAX_QTY = 99;

/** "Buy for myself": colour + size → one variant, its price / stock, quantity, add to cart / buy now. */
export function RetailPanel({
  product,
  active,
  barSlot,
}: {
  product: BuyProduct;
  /** this tab is the visible one (controls the mobile sticky bar) */
  active: boolean;
  barSlot: HTMLElement | null;
}) {
  const t = useTranslations('catalog');
  const router = useRouter();
  const { variants, madeToOrder } = product;
  const purchasable = (v: VariantView) => madeToOrder || v.stock_qty > 0;
  const initial = variants.find(purchasable) ?? variants[0];

  const [color, setColor] = useState(initial?.color ?? '');
  const [size, setSize] = useState(initial?.size ?? '');
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const [pending, startTransition] = useTransition();

  const colors = uniqueColors(variants);
  const sizesOfColor = variants.filter((v) => v.color === color);
  const variant = sizesOfColor.find((v) => v.size === size) ?? null;
  const canBuy = variant !== null && purchasable(variant);
  const max = variant && !madeToOrder ? Math.min(variant.stock_qty, MAX_QTY) : MAX_QTY;
  const quantity = Math.max(1, Math.min(qty, max));
  const discount =
    variant?.mrp && variant.mrp > variant.retail_price
      ? Math.round(((variant.mrp - variant.retail_price) / variant.mrp) * 100)
      : 0;

  function pickColor(next: string) {
    setColor(next);
    setAdded(false);
    // keep the chosen size when this colour has it in stock, otherwise the first one that is
    const list = variants.filter((v) => v.color === next);
    if (!list.some((v) => v.size === size && purchasable(v))) {
      setSize((list.find(purchasable) ?? list[0])?.size ?? '');
    }
  }

  function add(buyNow: boolean) {
    if (!variant || !canBuy) return;
    startTransition(async () => {
      const result = await addToCartAction({ variantId: variant.id, qty: quantity }).catch(() => null);
      if (!result?.ok) {
        toast.error(result?.error ?? t('buy.error'));
        return;
      }
      emitCartUpdated(result.data);
      if (buyNow) {
        router.push('/checkout');
        return;
      }
      toast.success(result.message ?? t('buy.added'));
      setAdded(true);
    });
  }

  if (!initial) return <p className="text-sm text-muted-foreground">{t('buy.noVariants')}</p>;

  const stockLabel = !variant
    ? t('stock.unavailable')
    : madeToOrder
      ? t('stock.madeToOrder', { days: product.leadTimeDays })
      : variant.stock_qty <= 0
        ? t('stock.out')
        : product.showStockCounts
          ? t('stock.count', { count: variant.stock_qty })
          : t('stock.in');
  const option = (selected: boolean, disabled = false) =>
    cn(
      'inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border px-3.5 text-sm font-medium transition-colors',
      selected ? 'border-ink bg-ink text-paper' : 'border-input bg-card hover:border-foreground',
      disabled && !selected && 'text-muted-foreground line-through decoration-1',
    );

  return (
    <div className="space-y-6">
      <div>
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-3xl font-semibold tabular-nums tracking-tight">
            {formatINR(variant?.retail_price ?? initial.retail_price)}
          </span>
          {variant?.mrp && discount > 0 ? (
            <>
              <span className="text-base text-muted-foreground">
                <span className="sr-only">{t('retail.mrp')} </span>
                <s className="tabular-nums">{formatINR(variant.mrp)}</s>
              </span>
              <span className="text-sm font-semibold text-brand-strong">
                {t('retail.off', { percent: discount })}
              </span>
            </>
          ) : null}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {t('retail.inclusive', { gst: product.gstPercent })}
        </p>
      </div>

      <div role="radiogroup" aria-label={t('retail.colour')}>
        <p className="mb-2.5 text-sm">
          <span className="text-muted-foreground">{t('retail.colour')}:</span>{' '}
          <span className="font-semibold">{color}</span>
        </p>
        <div className="flex flex-wrap gap-2">
          {colors.map((c) => (
            <button
              key={c.name}
              type="button"
              role="radio"
              aria-checked={c.name === color}
              onClick={() => pickColor(c.name)}
              className={option(c.name === color)}
            >
              {c.hex ? (
                <span
                  aria-hidden="true"
                  className="size-4 rounded-full border border-foreground/20"
                  style={{ backgroundColor: c.hex }}
                />
              ) : null}
              {c.name}
            </button>
          ))}
        </div>
      </div>

      <div role="radiogroup" aria-label={t('retail.size')}>
        <p className="mb-2.5 text-sm">
          <span className="text-muted-foreground">{t('retail.size')}:</span>{' '}
          <span className="font-semibold">{size}</span>
        </p>
        <div className="flex flex-wrap gap-2">
          {sizesOfColor.map((v) => (
            <button
              key={v.id}
              type="button"
              role="radio"
              aria-checked={v.size === size}
              aria-label={purchasable(v) ? v.size : `${v.size} – ${t('stock.out')}`}
              onClick={() => {
                setSize(v.size);
                setAdded(false);
              }}
              className={option(v.size === size, !purchasable(v))}
            >
              {v.size}
            </button>
          ))}
        </div>
        <p
          aria-live="polite"
          className={cn(
            'mt-3 flex items-center gap-1.5 text-sm font-medium',
            canBuy ? 'text-success' : 'text-destructive',
          )}
        >
          {canBuy ? <Check className="size-4" aria-hidden="true" /> : null}
          {stockLabel}
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div>
          <p id="retail-qty-label" className="mb-2 text-sm text-muted-foreground">
            {t('retail.quantity')}
          </p>
          <div
            role="group"
            aria-labelledby="retail-qty-label"
            className="inline-flex h-[3.25rem] items-center rounded-md border border-input bg-card"
          >
            <button
              type="button"
              onClick={() => setQty(quantity - 1)}
              disabled={quantity <= 1}
              aria-label={t('retail.decrease')}
              className="grid h-full w-11 place-items-center disabled:opacity-40"
            >
              <Minus className="size-4" aria-hidden="true" />
            </button>
            <output aria-live="polite" className="w-9 text-center text-base font-semibold tabular-nums">
              {quantity}
            </output>
            <button
              type="button"
              onClick={() => setQty(quantity + 1)}
              disabled={quantity >= max}
              aria-label={t('retail.increase')}
              className="grid h-full w-11 place-items-center disabled:opacity-40"
            >
              <Plus className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        <Button
          type="button"
          variant="brand"
          size="lg"
          className="min-w-40 flex-1"
          disabled={!canBuy}
          loading={pending}
          onClick={() => add(false)}
        >
          {t('retail.addToCart')}
        </Button>
        <Button
          type="button"
          size="lg"
          className="min-w-40 flex-1"
          disabled={!canBuy || pending}
          onClick={() => add(true)}
        >
          {t('retail.buyNow')}
        </Button>
      </div>

      {added ? (
        <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="flex items-center gap-1.5 font-medium text-success">
            <Check className="size-4" aria-hidden="true" />
            {t('buy.added')}
          </span>
          <Link href="/cart" className="font-semibold underline underline-offset-4 hover:text-brand-strong">
            {t('buy.viewCart')}
          </Link>
        </p>
      ) : null}

      <PincodeCheck
        orderValue={(variant?.retail_price ?? initial.retail_price) * quantity}
        weightGrams={(variant?.weight_grams ?? initial.weight_grams) * quantity}
        madeToOrderDays={madeToOrder ? product.leadTimeDays : undefined}
      />

      {/* Mobile sticky bar: rendered into the page's CSS-sticky slot (no scroll listeners). */}
      {active && barSlot
        ? createPortal(
            <div className="flex items-center gap-3 border-t border-border bg-card px-4 py-2.5 shadow-[0_-8px_24px_-12px_rgb(20_22_26/0.25)]">
              <p className="min-w-0 flex-1 leading-tight">
                <span className="block text-base font-semibold tabular-nums">
                  {formatINR(variant?.retail_price ?? initial.retail_price)}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {color} / {size}
                </span>
              </p>
              <Button
                type="button"
                variant="brand"
                disabled={!canBuy}
                loading={pending}
                onClick={() => add(false)}
              >
                {canBuy ? t('retail.addToCart') : t('stock.out')}
              </Button>
            </div>,
            barSlot,
          )
        : null}
    </div>
  );
}
