'use client';

import { Star } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { CheckboxField, SelectField, TextareaField } from '@/components/auth/fields';
import { ActionForm, FieldError, SubmitButton } from '@/components/forms/ActionForm';
import type { ReturnKind } from '@/lib/account/order-rules';
import {
  cancelOrderAction,
  requestReturnAction,
  submitOrderFeedbackAction,
} from '@/lib/orders/customer-actions';
import { cn, type ActionResult } from '@/lib/utils';

/** Cancel before production / dispatch. The server action re-checks ownership and status. */
export function CancelOrderForm({ orderId }: { orderId: string }) {
  const t = useTranslations('account');
  return (
    <ActionForm
      action={(formData) => cancelOrderAction(orderId, String(formData.get('reason') ?? '').trim())}
      confirm={t('order.cancel.confirm')}
      className="space-y-4"
    >
      <TextareaField
        idPrefix="cancel"
        name="reason"
        required
        minLength={3}
        maxLength={500}
        rows={3}
        label={t('order.cancel.reason')}
        hint={t('order.cancel.hint')}
        className="[&_textarea]:min-h-[84px]"
      />
      <SubmitButton variant="destructive">{t('order.cancel.submit')}</SubmitButton>
    </ActionForm>
  );
}

/* Server Actions accept 12 MB per request (next.config.ts); stay safely below it. */
const MAX_PHOTOS = 4;
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

export type ReturnableItem = { id: string; name: string; variantLabel: string | null; qty: number };

/**
 * Return / exchange / defect claim with photos.
 * Posts: order_id, type, reason, items (JSON [{ order_item_id, qty }]), photos (File[]).
 */
export function ReturnRequestForm({
  orderId,
  kinds,
  items,
}: {
  orderId: string;
  kinds: ReturnKind[];
  items: ReturnableItem[];
}) {
  const t = useTranslations('account');
  // one-line orders: the item is preselected
  const [selected, setSelected] = useState<Record<string, number>>(() =>
    items.length === 1 && items[0] ? { [items[0].id]: items[0].qty } : {},
  );
  const payload = Object.entries(selected).map(([order_item_id, qty]) => ({ order_item_id, qty }));

  async function action(formData: FormData): Promise<ActionResult<{ id: string }>> {
    if (payload.length === 0) return { ok: false, error: t('order.return.pickItems') };
    const photos = formData.getAll('photos').filter((p): p is File => p instanceof File && p.size > 0);
    const totalBytes = photos.reduce((sum, file) => sum + file.size, 0);
    if (photos.length > MAX_PHOTOS || totalBytes > MAX_PHOTO_BYTES) {
      return { ok: false, error: t('order.return.photosTooLarge', { max: MAX_PHOTOS }) };
    }
    return requestReturnAction(formData);
  }

  return (
    <ActionForm action={action} resetOnSuccess className="space-y-5">
      <input type="hidden" name="order_id" value={orderId} />
      <input type="hidden" name="items" value={JSON.stringify(payload)} />

      <SelectField
        idPrefix="return"
        name="type"
        required
        label={t('order.return.type')}
        defaultValue={kinds[0]}
      >
        {kinds.map((kind) => (
          <option key={kind} value={kind}>
            {t(`order.return.kinds.${kind}`)}
          </option>
        ))}
      </SelectField>

      <fieldset>
        <legend className="text-sm font-medium">{t('order.return.items')}</legend>
        <ul className="mt-2 divide-y divide-border rounded-md border border-border">
          {items.map((item) => {
            const checked = item.id in selected;
            return (
              <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
                <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(event) =>
                      setSelected((prev) => {
                        const next = { ...prev };
                        if (event.target.checked) next[item.id] = item.qty;
                        else delete next[item.id];
                        return next;
                      })
                    }
                    className="size-5 shrink-0 rounded border-input accent-ink"
                  />
                  <span className="min-w-0">
                    <span className="block font-medium">{item.name}</span>
                    {item.variantLabel ? (
                      <span className="block text-xs text-muted-foreground">{item.variantLabel}</span>
                    ) : null}
                  </span>
                </label>
                {checked && item.qty > 1 ? (
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    {t('order.return.qty')}
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={item.qty}
                      value={selected[item.id]}
                      onChange={(event) => {
                        const qty = Math.min(
                          item.qty,
                          Math.max(1, Math.floor(Number(event.target.value) || 1)),
                        );
                        setSelected((prev) => ({ ...prev, [item.id]: qty }));
                      }}
                      className="h-11 w-20 rounded-md border border-input bg-card px-2 text-center text-sm text-foreground"
                    />
                    <span>/ {item.qty}</span>
                  </label>
                ) : null}
              </li>
            );
          })}
        </ul>
        <FieldError name="items" />
      </fieldset>

      <TextareaField
        idPrefix="return"
        name="reason"
        required
        minLength={10}
        maxLength={1000}
        rows={4}
        label={t('order.return.reason')}
        hint={t('order.return.reasonHint')}
      />

      <div className="space-y-1.5">
        <label htmlFor="return-photos" className="block text-sm font-medium">
          {t('order.return.photos')}
        </label>
        <input
          id="return-photos"
          name="photos"
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          aria-describedby="return-photos-hint"
          className="block w-full text-sm text-muted-foreground file:mr-3 file:h-11 file:cursor-pointer file:rounded-md file:border file:border-solid file:border-foreground/25 file:bg-transparent file:px-4 file:text-sm file:font-semibold file:text-foreground"
        />
        <p id="return-photos-hint" className="text-xs text-muted-foreground">
          {t('order.return.photosHint', { max: MAX_PHOTOS })}
        </p>
        <FieldError name="photos" />
      </div>

      <SubmitButton>{t('order.return.submit')}</SubmitButton>
    </ActionForm>
  );
}

/** 1–5 star radio group: real radios (keyboard + screen reader), stars are the visual. */
function RatingField({
  name,
  legend,
  required = false,
  starLabel,
}: {
  name: string;
  legend: string;
  required?: boolean;
  starLabel: (value: number) => string;
}) {
  const [value, setValue] = useState(0);
  return (
    <fieldset>
      <legend className="text-sm font-medium">
        {legend}
        {required ? (
          <span className="ml-0.5 text-brand-strong" aria-hidden="true">
            *
          </span>
        ) : null}
      </legend>
      <div className="mt-1 flex">
        {[1, 2, 3, 4, 5].map((star) => (
          <label
            key={star}
            className="grid size-11 cursor-pointer place-items-center rounded-md has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring"
          >
            <input
              type="radio"
              name={name}
              value={star}
              required={required}
              checked={value === star}
              onChange={() => setValue(star)}
              className="sr-only"
            />
            <Star
              className={cn('size-7', star <= value ? 'fill-brand text-brand' : 'text-ink-300')}
              aria-hidden="true"
            />
            <span className="sr-only">{starLabel(star)}</span>
          </label>
        ))}
      </div>
      <FieldError name={name} />
    </fieldset>
  );
}

/** Delivery feedback (once per order, after delivery). */
export function FeedbackForm({ orderId }: { orderId: string }) {
  const t = useTranslations('account');
  const starLabel = (value: number) => t('order.feedback.stars', { count: value });
  return (
    <ActionForm action={submitOrderFeedbackAction} className="space-y-5">
      <input type="hidden" name="order_id" value={orderId} />
      <RatingField name="rating" legend={t('order.feedback.overall')} required starLabel={starLabel} />
      <div className="grid gap-5 sm:grid-cols-2">
        <RatingField name="quality_rating" legend={t('order.feedback.quality')} starLabel={starLabel} />
        <RatingField name="delivery_rating" legend={t('order.feedback.delivery')} starLabel={starLabel} />
      </div>
      <TextareaField
        idPrefix="feedback"
        name="comments"
        maxLength={1000}
        rows={3}
        label={t('order.feedback.comments')}
        className="[&_textarea]:min-h-[84px]"
      />
      <CheckboxField
        idPrefix="feedback"
        name="allow_testimonial"
        label={t('order.feedback.allowTestimonial')}
        hint={t('order.feedback.allowTestimonialHint')}
      />
      <SubmitButton>{t('order.feedback.submit')}</SubmitButton>
    </ActionForm>
  );
}
