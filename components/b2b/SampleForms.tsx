'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { ActionForm, FieldError, FormError, SubmitButton } from '@/components/forms/ActionForm';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import type { Locale } from '@/lib/i18n/routing';
import { requestSampleAction, respondSampleAction, submitSamplePaymentAction } from '@/lib/samples/actions';
import { AddressFields, type AddressDefaults, type SavedAddress } from './AddressFields';
import { RefFields, type QuoteRef } from './QuoteActions';

/** "Request a sample" on a quotation: product, colour / size, pieces and where to send it. */
export function SampleRequestDialog({
  quoteRef,
  locale,
  items,
  chargeNote,
  defaults,
  saved,
}: {
  quoteRef: QuoteRef;
  locale: Locale;
  items: Array<{ index: number; name: string }>;
  /** sample charge / refundable wording built on the server from Site settings */
  chargeNote: string;
  defaults: AddressDefaults;
  saved: SavedAddress[];
}) {
  const t = useTranslations('b2b.sample');
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">{t('request')}</Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl" closeLabel={t('close')}>
        <DialogHeader>
          <DialogTitle>{t('requestTitle')}</DialogTitle>
          <DialogDescription>{chargeNote}</DialogDescription>
        </DialogHeader>
        <ActionForm
          action={requestSampleAction}
          successMessage={t('requested')}
          onSuccess={() => setOpen(false)}
          className="space-y-5"
        >
          <RefFields quoteRef={quoteRef} locale={locale} />
          <div className="grid gap-4 sm:grid-cols-[1fr_7rem]">
            <div>
              <label htmlFor="sample-item" className="mb-1.5 block text-sm font-medium">
                {t('product')}
              </label>
              <NativeSelect id="sample-item" name="item_index" defaultValue={items[0]?.index ?? 0}>
                {items.map((item) => (
                  <option key={item.index} value={item.index}>
                    {item.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div>
              <label htmlFor="sample-qty" className="mb-1.5 block text-sm font-medium">
                {t('qty')}
              </label>
              <Input
                id="sample-qty"
                name="qty"
                type="number"
                inputMode="numeric"
                min={1}
                max={10}
                defaultValue={1}
                required
              />
              <FieldError name="qty" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="sample-variant" className="mb-1.5 block text-sm font-medium">
                {t('variant')}
              </label>
              <Input
                id="sample-variant"
                name="variant_label"
                maxLength={120}
                placeholder={t('variantPlaceholder')}
              />
            </div>
          </div>
          <fieldset>
            <legend className="mb-3 text-sm font-semibold">{t('sendTo')}</legend>
            <AddressFields idPrefix="sample" defaults={defaults} saved={saved} />
          </fieldset>
          <FormError />
          <SubmitButton variant="brand">{t('submitRequest')}</SubmitButton>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

function SampleRef({ sampleId, token, locale }: { sampleId: string; token?: string; locale: Locale }) {
  return (
    <>
      <input type="hidden" name="sample_id" value={sampleId} />
      {token ? <input type="hidden" name="token" value={token} /> : null}
      <input type="hidden" name="locale" value={locale} />
    </>
  );
}

/** After paying the sample charge by UPI / bank transfer: submit the UTR for verification. */
export function SamplePaymentForm({
  sampleId,
  token,
  locale,
}: {
  sampleId: string;
  token?: string;
  locale: Locale;
}) {
  const t = useTranslations('b2b.sample');
  return (
    <ActionForm action={submitSamplePaymentAction} successMessage={t('utrSubmitted')} className="space-y-3">
      <SampleRef sampleId={sampleId} token={token} locale={locale} />
      <div className="grid gap-3 sm:grid-cols-[9rem_1fr_auto] sm:items-end">
        <div>
          <label htmlFor={`sample-method-${sampleId}`} className="mb-1.5 block text-sm font-medium">
            {t('paidBy')}
          </label>
          <NativeSelect id={`sample-method-${sampleId}`} name="method" defaultValue="upi">
            <option value="upi">UPI</option>
            <option value="bank_transfer">{t('bankTransfer')}</option>
          </NativeSelect>
        </div>
        <div>
          <label htmlFor={`sample-utr-${sampleId}`} className="mb-1.5 block text-sm font-medium">
            {t('utr')}
          </label>
          <Input
            id={`sample-utr-${sampleId}`}
            name="utr"
            required
            maxLength={30}
            autoComplete="off"
            className="uppercase tabular-nums"
            aria-describedby={`sample-utr-${sampleId}-hint`}
          />
        </div>
        <SubmitButton>{t('submitUtr')}</SubmitButton>
      </div>
      <FieldError name="utr" />
      <p id={`sample-utr-${sampleId}-hint`} className="text-xs text-muted-foreground">
        {t('utrHint')}
      </p>
    </ActionForm>
  );
}

/** Approve / reject a sample once it has been received. */
export function SampleResponseForm({
  sampleId,
  token,
  locale,
}: {
  sampleId: string;
  token?: string;
  locale: Locale;
}) {
  const t = useTranslations('b2b.sample');
  // <ActionForm> builds its FormData without the clicked button, so the choice is written
  // into a hidden field synchronously on click, before the submit event fires.
  const decision = useRef<HTMLInputElement>(null);
  const choose = (value: 'approved' | 'rejected') => {
    if (decision.current) decision.current.value = value;
  };
  return (
    <ActionForm action={respondSampleAction} successMessage={t('responded')} className="space-y-3">
      <SampleRef sampleId={sampleId} token={token} locale={locale} />
      <input ref={decision} type="hidden" name="decision" defaultValue="approved" />
      <div>
        <label htmlFor={`sample-feedback-${sampleId}`} className="mb-1.5 block text-sm font-medium">
          {t('feedback')}
        </label>
        <Textarea
          id={`sample-feedback-${sampleId}`}
          name="feedback"
          maxLength={2000}
          placeholder={t('feedbackPlaceholder')}
          className="min-h-[80px]"
        />
        <FieldError name="feedback" />
      </div>
      <div className="flex flex-wrap gap-2">
        <SubmitButton variant="brand" onClick={() => choose('approved')}>
          {t('approve')}
        </SubmitButton>
        <SubmitButton variant="outline" onClick={() => choose('rejected')}>
          {t('reject')}
        </SubmitButton>
      </div>
    </ActionForm>
  );
}
