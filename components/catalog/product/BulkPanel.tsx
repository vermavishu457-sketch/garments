'use client';

import { Check, FileText, Paperclip, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, useTransition, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toaster';
import { addBulkMatrixAction, uploadCartFileAction } from '@/lib/cart/actions';
import type { CartCustomization } from '@/lib/cart/customization';
import { EMPTY_CUSTOMIZATION } from '@/lib/cart/customization-defaults';
import { emitCartUpdated } from '@/lib/cart/events';
import { Link } from '@/lib/i18n/navigation';
import { customizationCost, sortTiers, tierFor, tierLabel, type PriceTier } from '@/lib/pricing/tiers';
import { cn, formatINR } from '@/lib/utils';
import { getWholesaleAccessAction, type WholesaleAccess } from '../actions';
import { uniqueColors, uniqueSizes, type BuyProduct, type CustomizationConfig } from './types';

const MAX_CELL = 100_000;
const MAX_FILES = 5;
// Server Actions accept 12 MB per request (next.config.ts) → keep uploads comfortably below.
const MAX_FILE_BYTES = 10 * 1024 * 1024;

/**
 * "Buy in bulk": MOQ, tier prices (as far as this visitor may see them), a
 * size × colour quantity matrix with live totals, customization and file upload.
 * Prices shown here are a preview; the server prices the cart from the database.
 */
export function BulkPanel({
  product,
  customization: config,
  active,
  barSlot,
}: {
  product: BuyProduct;
  customization: CustomizationConfig;
  active: boolean;
  barSlot: HTMLElement | null;
}) {
  const t = useTranslations('catalog');
  const uid = useId();
  const { variants, tierInfo, moq } = product;

  /* ---- who is looking: approved B2B buyers / staff get the full tier table ---- */
  const [viewer, setViewer] = useState<WholesaleAccess | null>(null);
  const requested = useRef(false);
  const restricted = tierInfo.visibility !== 'public';
  useEffect(() => {
    // Asked once, and only when the bulk tab is actually opened.
    if (!active || !restricted || requested.current) return;
    requested.current = true;
    getWholesaleAccessAction(product.id)
      .then((result) => {
        if (result.ok) setViewer(result.data);
      })
      .catch(() => undefined);
  }, [active, restricted, product.id]);

  const tiers: PriceTier[] | null =
    tierInfo.visibility === 'public'
      ? tierInfo.tiers.length > 0
        ? sortTiers(tierInfo.tiers)
        : null
      : viewer?.tiers && viewer.tiers.length > 0
        ? sortTiers(viewer.tiers)
        : null;

  /* ---- matrix ----------------------------------------------------------------- */
  const colors = uniqueColors(variants);
  const sizes = uniqueSizes(variants);
  const cell = (color: string, size: string) => variants.find((v) => v.color === color && v.size === size);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [custom, setCustom] = useState<CartCustomization>(EMPTY_CUSTOMIZATION);
  const [uploading, setUploading] = useState(false);
  const [added, setAdded] = useState(false);
  const [pending, startTransition] = useTransition();

  const total = Object.values(qty).reduce((sum, n) => sum + n, 0);
  const short = Math.max(0, moq - total);
  const tier = tiers ? tierFor(tiers, total) : null;
  const nextTier = tiers?.find((x) => x.min_qty > total) ?? null;
  const extras = customizationCost(custom, config.charges);
  const setupTotal = extras.setup.reduce((sum, s) => sum + s.amount, 0);
  const estimate = tier ? total * (Number(tier.price_per_piece) + extras.perPiece) + setupTotal : null;
  const paidCustom =
    custom.logo !== 'none' || custom.woven_label || custom.hang_tag || custom.custom_packaging;
  const customShort = paidCustom ? Math.max(0, config.minQty - total) : 0;
  const canAdd = total > 0 && short === 0 && customShort === 0 && !uploading;

  function setCell(variantId: string, raw: string) {
    const n = Math.min(Math.max(Math.floor(Number(raw) || 0), 0), MAX_CELL);
    setAdded(false);
    setQty((prev) => {
      const next = { ...prev };
      if (n > 0) next[variantId] = n;
      else delete next[variantId];
      return next;
    });
  }

  async function onFiles(event: ChangeEvent<HTMLInputElement>) {
    const picked = [...(event.target.files ?? [])].slice(0, MAX_FILES - custom.files.length);
    event.target.value = '';
    if (picked.length === 0) return;
    setUploading(true);
    for (const file of picked) {
      if (file.size > MAX_FILE_BYTES) {
        toast.error(t('bulk.fileTooLarge', { name: file.name }));
        continue;
      }
      const formData = new FormData();
      formData.set('file', file);
      const result = await uploadCartFileAction(formData).catch(() => null);
      if (!result?.ok) {
        toast.error(result?.error ?? t('buy.error'));
        continue;
      }
      setCustom((prev) => ({ ...prev, files: [...prev.files, result.data] }));
    }
    setUploading(false);
  }

  function add() {
    if (!canAdd) return;
    startTransition(async () => {
      const result = await addBulkMatrixAction({
        productId: product.id,
        lines: Object.entries(qty).map(([variantId, n]) => ({ variantId, qty: n })),
        customization: product.customizationAvailable ? custom : undefined,
      }).catch(() => null);
      if (!result?.ok) {
        toast.error(result?.error ?? t('buy.error'));
        return;
      }
      emitCartUpdated(result.data);
      toast.success(result.message ?? t('bulk.added'));
      setQty({});
      setAdded(true);
    });
  }

  const charge = (key: keyof CustomizationConfig['charges']) => {
    const { per_piece, setup } = config.charges[key];
    const parts = [
      per_piece > 0 ? t('bulk.perPiece', { amount: formatINR(per_piece) }) : null,
      setup > 0 ? t('bulk.setup', { amount: formatINR(setup) }) : null,
    ].filter(Boolean);
    return parts.length > 0 ? (
      <span className="text-xs text-muted-foreground"> ({parts.join(' + ')})</span>
    ) : null;
  };
  const check = 'size-5 shrink-0 rounded border-input accent-[rgb(var(--ink-900))]';
  const loginHref = `/login?next=${encodeURIComponent(product.href)}`;
  const quoteHref = `/bulk-order?product=${product.slug}#quote`;

  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border text-sm">
        <div className="bg-card p-4">
          <dt className="text-xs uppercase tracking-wider text-muted-foreground">{t('bulk.moq')}</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums">{t('table.pieces', { count: moq })}</dd>
        </div>
        <div className="bg-card p-4">
          <dt className="text-xs uppercase tracking-wider text-muted-foreground">{t('table.leadTime')}</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums">
            {t('table.days', { count: product.leadTimeDays })}
          </dd>
        </div>
      </dl>

      {/* ---- wholesale price: table / range / login prompt, per the admin setting ---- */}
      <div>
        <h3 className="font-sans text-sm font-semibold tracking-normal">{t('bulk.priceTitle')}</h3>
        {tiers ? (
          <>
            <table className="mt-3 w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-foreground/30 text-xs uppercase tracking-wider text-muted-foreground">
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    {t('bulk.tierQty')}
                  </th>
                  <th scope="col" className="py-2 text-right font-semibold">
                    {t('bulk.tierPrice')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {tiers.map((row) => (
                  <tr
                    key={row.min_qty}
                    aria-current={tier?.min_qty === row.min_qty ? 'true' : undefined}
                    className="border-b border-border transition-colors aria-[current=true]:bg-brand-soft aria-[current=true]:font-semibold"
                  >
                    <th scope="row" className="py-2.5 pl-2 pr-4 font-[inherit] tabular-nums">
                      {t('table.pieces', { count: tierLabel(row) })}
                    </th>
                    <td className="py-2.5 pr-2 text-right tabular-nums">
                      {formatINR(Number(row.price_per_piece))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-muted-foreground">
              {t('bulk.exGst', { gst: product.gstPercent })}
            </p>
          </>
        ) : tierInfo.visibility === 'public' ? (
          <p className="mt-2 text-sm text-muted-foreground">{t('bulk.onQuote')}</p>
        ) : tierInfo.visibility === 'range' && !viewer?.approved ? (
          <p className="mt-2 text-sm">
            {tierInfo.range ? (
              <>
                <span className="text-2xl font-semibold tabular-nums tracking-tight">
                  {formatINR(tierInfo.range.min)}–{formatINR(tierInfo.range.max)}
                </span>{' '}
                <span className="text-muted-foreground">{t('bulk.rangeUnit')}</span>
                <span className="mt-1 block text-xs text-muted-foreground">{t('bulk.rangeNote')}</span>
              </>
            ) : (
              <span className="text-muted-foreground">{t('bulk.onQuote')}</span>
            )}
          </p>
        ) : viewer?.approved ? (
          <p className="mt-2 text-sm text-muted-foreground">{t('bulk.onQuote')}</p>
        ) : tierInfo.visibility === 'login' && !viewer?.signedIn ? (
          <p className="mt-2 text-sm">
            <Link href={loginHref} className="font-semibold text-brand-strong underline underline-offset-4">
              {t('bulk.loginForPrice')}
            </Link>
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            {t('bulk.approvedOnly')}{' '}
            <Link
              href="/account/business"
              className="font-semibold text-brand-strong underline underline-offset-4"
            >
              {t('bulk.registerBusiness')}
            </Link>
            {!viewer?.signedIn ? (
              <>
                {' · '}
                <Link href={loginHref} className="font-semibold text-foreground underline underline-offset-4">
                  {t('bulk.login')}
                </Link>
              </>
            ) : null}
          </p>
        )}
      </div>

      {/* ---- size × colour matrix ---------------------------------------------------- */}
      <div>
        <h3 id={`${uid}-matrix`} className="font-sans text-sm font-semibold tracking-normal">
          {t('bulk.matrixTitle')}
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">{t('bulk.matrixHint', { count: moq })}</p>
        <div className="mt-3 overflow-x-auto rounded-lg border border-border" data-lenis-prevent>
          <table aria-labelledby={`${uid}-matrix`} className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border bg-secondary text-xs uppercase tracking-wider text-muted-foreground">
                <th
                  scope="col"
                  className="sticky left-0 z-10 bg-secondary px-3 py-2.5 text-left font-semibold"
                >
                  {t('bulk.colour')}
                </th>
                {sizes.map((size) => (
                  <th key={size} scope="col" className="px-1.5 py-2.5 text-center font-semibold">
                    {size}
                  </th>
                ))}
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                  {t('bulk.rowTotal')}
                </th>
              </tr>
            </thead>
            <tbody>
              {colors.map((color) => {
                const rowTotal = sizes.reduce(
                  (sum, size) => sum + (qty[cell(color.name, size)?.id ?? ''] ?? 0),
                  0,
                );
                return (
                  <tr key={color.name} className="border-b border-border last:border-0">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 max-w-[7.5rem] bg-card px-3 py-2 text-left font-medium"
                    >
                      <span className="flex items-center gap-2">
                        {color.hex ? (
                          <span
                            aria-hidden="true"
                            className="size-3.5 shrink-0 rounded-full border border-foreground/20"
                            style={{ backgroundColor: color.hex }}
                          />
                        ) : null}
                        <span className="truncate">{color.name}</span>
                      </span>
                    </th>
                    {sizes.map((size) => {
                      const variant = cell(color.name, size);
                      return (
                        <td key={size} className="px-1 py-1.5 text-center">
                          {variant ? (
                            <input
                              type="number"
                              inputMode="numeric"
                              min={0}
                              max={MAX_CELL}
                              step={1}
                              value={qty[variant.id] ?? ''}
                              onChange={(event) => setCell(variant.id, event.target.value)}
                              placeholder="0"
                              aria-label={t('bulk.cellLabel', { color: color.name, size })}
                              className="h-11 w-14 rounded-md border border-input bg-card text-center text-base tabular-nums [appearance:textfield] placeholder:text-ink-300 focus-visible:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 md:text-sm [&::-webkit-inner-spin-button]:appearance-none"
                            />
                          ) : (
                            <span aria-hidden="true" className="text-ink-300">
                              —
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{rowTotal || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* ---- live total, tier and MOQ check ---- */}
        <div aria-live="polite" className="mt-3 rounded-lg bg-secondary p-4 text-sm">
          <p className="flex items-baseline justify-between gap-4">
            <span className="text-muted-foreground">{t('bulk.totalPieces')}</span>
            <span className="text-xl font-semibold tabular-nums">{t('table.pieces', { count: total })}</span>
          </p>
          {tier ? (
            <>
              <p className="mt-1.5 flex items-baseline justify-between gap-4">
                <span className="text-muted-foreground">
                  {t('bulk.yourPrice', { tier: tierLabel(tier) })}
                </span>
                <span className="font-semibold tabular-nums">
                  {t('bulk.perPiece', { amount: formatINR(Number(tier.price_per_piece)) })}
                </span>
              </p>
              {extras.perPiece > 0 || setupTotal > 0 ? (
                <p className="mt-1.5 flex items-baseline justify-between gap-4">
                  <span className="text-muted-foreground">{t('bulk.customCharges')}</span>
                  <span className="tabular-nums">{formatINR(total * extras.perPiece + setupTotal)}</span>
                </p>
              ) : null}
              <p className="mt-2 flex items-baseline justify-between gap-4 border-t border-border pt-2">
                <span className="font-semibold">{t('bulk.estimate')}</span>
                <span className="text-lg font-semibold tabular-nums">{formatINR(estimate ?? 0)}</span>
              </p>
              <p className="mt-0.5 text-right text-xs text-muted-foreground">{t('bulk.plusGst')}</p>
            </>
          ) : null}
          {short > 0 && total > 0 ? (
            <p className="mt-2 font-medium text-destructive">{t('bulk.moqShort', { count: short, moq })}</p>
          ) : null}
          {short === 0 && customShort > 0 ? (
            <p className="mt-2 font-medium text-destructive">
              {t('bulk.customMin', { count: config.minQty })}
            </p>
          ) : null}
          {short === 0 && nextTier && tier ? (
            <p className="mt-2 text-xs text-muted-foreground">
              {t('bulk.nextTier', {
                count: nextTier.min_qty - total,
                amount: formatINR(Number(nextTier.price_per_piece)),
              })}
            </p>
          ) : null}
        </div>
      </div>

      {/* ---- customization (only when the product offers it) ---- */}
      {product.customizationAvailable ? (
        <details className="group rounded-lg border border-border">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
            {t('bulk.customTitle')}
            <span className="text-xs font-normal text-muted-foreground group-open:hidden">
              {t('bulk.customSummary')}
            </span>
          </summary>
          <div className="space-y-5 border-t border-border p-4 text-sm">
            <fieldset>
              <legend className="mb-2 font-medium">{t('bulk.logo')}</legend>
              <div className="space-y-1">
                {(['none', 'print', 'embroidery'] as const).map((value) => (
                  <label key={value} className="flex min-h-10 cursor-pointer items-center gap-3">
                    <input
                      type="radio"
                      name={`${uid}-logo`}
                      checked={custom.logo === value}
                      onChange={() => setCustom((prev) => ({ ...prev, logo: value }))}
                      className="size-5 shrink-0 accent-[rgb(var(--ink-900))]"
                    />
                    <span>
                      {t(`bulk.logo_${value}`)}
                      {value === 'print' ? charge('logo_print') : null}
                      {value === 'embroidery' ? charge('logo_embroidery') : null}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-2 font-medium">{t('bulk.branding')}</legend>
              <div className="space-y-1">
                {(['woven_label', 'hang_tag', 'custom_packaging'] as const).map((key) => (
                  <label key={key} className="flex min-h-10 cursor-pointer items-center gap-3">
                    <input
                      type="checkbox"
                      checked={custom[key]}
                      onChange={(event) => setCustom((prev) => ({ ...prev, [key]: event.target.checked }))}
                      className={check}
                    />
                    <span>
                      {t(`bulk.${key}`)}
                      {charge(key)}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div>
              <label htmlFor={`${uid}-notes`} className="mb-1.5 block font-medium">
                {t('bulk.notes')}
              </label>
              <textarea
                id={`${uid}-notes`}
                value={custom.notes}
                onChange={(event) =>
                  setCustom((prev) => ({ ...prev, notes: event.target.value.slice(0, 1000) }))
                }
                rows={3}
                placeholder={t('bulk.notesPlaceholder')}
                className="w-full rounded-md border border-input bg-card px-3.5 py-2.5 text-base placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 md:text-sm"
              />
            </div>
            <div>
              <p className="mb-1.5 font-medium">{t('bulk.files')}</p>
              {custom.files.length > 0 ? (
                <ul className="mb-2 space-y-1.5">
                  {custom.files.map((file) => (
                    <li
                      key={file.path}
                      className="flex items-center gap-2 rounded-md bg-secondary py-1 pl-3 pr-1 text-xs"
                    >
                      <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{file.name}</span>
                      <button
                        type="button"
                        aria-label={t('bulk.removeFile', { name: file.name })}
                        onClick={() =>
                          setCustom((prev) => ({
                            ...prev,
                            files: prev.files.filter((f) => f.path !== file.path),
                          }))
                        }
                        className="grid size-9 place-items-center rounded hover:bg-foreground/10"
                      >
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {custom.files.length < MAX_FILES ? (
                <label
                  className={cn(
                    'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-dashed border-foreground/30 px-4 text-sm font-semibold transition-colors focus-within:ring-2 focus-within:ring-ring hover:border-foreground',
                    uploading && 'pointer-events-none opacity-60',
                  )}
                >
                  <Paperclip className="size-4" aria-hidden="true" />
                  {uploading ? t('bulk.uploading') : t('bulk.upload')}
                  <input
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,.webp,.pdf,.svg,.ai,.zip"
                    onChange={onFiles}
                    disabled={uploading}
                    className="sr-only"
                  />
                </label>
              ) : null}
              <p className="mt-1.5 text-xs text-muted-foreground">{t('bulk.filesHint')}</p>
            </div>
            <p className="text-xs text-muted-foreground">{t('bulk.customNote', { count: config.minQty })}</p>
          </div>
        </details>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          variant="brand"
          size="lg"
          className="min-w-44 flex-1"
          disabled={!canAdd}
          loading={pending}
          onClick={add}
        >
          {t('bulk.addToCart')}
        </Button>
        <Button asChild variant="outline" size="lg" className="min-w-44 flex-1">
          <Link href={quoteHref}>{t('bulk.requestQuote')}</Link>
        </Button>
      </div>

      {added ? (
        <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="flex items-center gap-1.5 font-medium text-success">
            <Check className="size-4" aria-hidden="true" />
            {t('bulk.added')}
          </span>
          <Link
            href="/cart?tab=bulk"
            className="font-semibold underline underline-offset-4 hover:text-brand-strong"
          >
            {t('bulk.viewCart')}
          </Link>
        </p>
      ) : null}

      {active && barSlot
        ? createPortal(
            <div className="flex items-center gap-3 border-t border-border bg-card px-4 py-2.5 shadow-[0_-8px_24px_-12px_rgb(20_22_26/0.25)]">
              <p className="min-w-0 flex-1 leading-tight">
                <span className="block text-base font-semibold tabular-nums">
                  {t('table.pieces', { count: total })}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {estimate !== null && total > 0
                    ? `${formatINR(estimate)} ${t('bulk.plusGst')}`
                    : t('card.moq', { count: moq })}
                </span>
              </p>
              {canAdd ? (
                <Button type="button" variant="brand" loading={pending} onClick={add}>
                  {t('bulk.addToCart')}
                </Button>
              ) : (
                <Button asChild variant="brand">
                  <a href={`#${uid}-matrix`}>{t('bulk.enterQty')}</a>
                </Button>
              )}
            </div>,
            barSlot,
          )
        : null}
    </div>
  );
}
