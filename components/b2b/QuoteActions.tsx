'use client';

import { Paperclip } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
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
import { Input, Textarea } from '@/components/ui/input';
import { toast } from '@/components/ui/toaster';
import { localePath, type Locale } from '@/lib/i18n/routing';
import { acceptQuoteAction, rejectQuoteAction, sendQuoteMessageAction } from '@/lib/quotes/buyer-actions';
import { MAX_RFQ_FILE_BYTES, RFQ_FILE_ACCEPT } from '@/lib/quotes/schema';
import { AddressFields, type AddressDefaults, type SavedAddress } from './AddressFields';

/** How the server finds the quote: the owner's quote id (account) or the guest's private token. */
export type QuoteRef = { quoteId?: string; token?: string };

export function RefFields({ quoteRef, locale }: { quoteRef: QuoteRef; locale: Locale }) {
  return (
    <>
      {quoteRef.token ? (
        <input type="hidden" name="token" value={quoteRef.token} />
      ) : (
        <input type="hidden" name="quote_id" value={quoteRef.quoteId ?? ''} />
      )}
      <input type="hidden" name="locale" value={locale} />
    </>
  );
}

/** Accept → confirm delivery + billing address → order + proforma → advance payment page. */
export function AcceptQuoteDialog({
  quoteRef,
  locale,
  summary,
  defaults,
  saved,
  businessName,
  gstNumber,
}: {
  quoteRef: QuoteRef;
  locale: Locale;
  /** "Order total ₹… · advance …" line, formatted on the server */
  summary: string;
  defaults: AddressDefaults;
  saved: SavedAddress[];
  businessName: string;
  gstNumber: string;
}) {
  const t = useTranslations('b2b.accept');
  const [billingSame, setBillingSame] = useState(true);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="brand" size="lg">
          {t('button')}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl" closeLabel={t('close')}>
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{summary}</DialogDescription>
        </DialogHeader>
        <ActionForm
          action={acceptQuoteAction}
          refresh={false}
          redirectTo={(data) => localePath(locale, data.next)}
          successMessage={t('success')}
          className="space-y-6"
        >
          <RefFields quoteRef={quoteRef} locale={locale} />
          <fieldset className="space-y-4">
            <legend className="mb-3 text-sm font-semibold">{t('delivery')}</legend>
            <AddressFields idPrefix="accept" defaults={defaults} saved={saved} />
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 text-sm font-semibold">{t('invoice')}</legend>
            <div>
              <label htmlFor="accept-business" className="mb-1.5 block text-sm font-medium">
                {t('businessName')}
              </label>
              <Input
                id="accept-business"
                name="business_name"
                maxLength={120}
                defaultValue={businessName}
                autoComplete="organization"
              />
            </div>
            <div>
              <label htmlFor="accept-gst" className="mb-1.5 block text-sm font-medium">
                {t('gst')}
              </label>
              <Input
                id="accept-gst"
                name="gst_number"
                maxLength={15}
                defaultValue={gstNumber}
                className="uppercase"
                autoComplete="off"
              />
              <FieldError name="gst_number" />
            </div>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 sm:col-span-2">
              <input
                type="checkbox"
                name="billing_same"
                className="size-5 accent-ink"
                checked={billingSame}
                onChange={(event) => setBillingSame(event.target.checked)}
              />
              <span className="text-sm">{t('billingSame')}</span>
            </label>
          </fieldset>
          {billingSame ? null : (
            <fieldset>
              <legend className="mb-3 text-sm font-semibold">{t('billing')}</legend>
              <AddressFields idPrefix="accept" prefix="billing_" withPhone={false} />
            </fieldset>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">{t('note')}</p>
          <FormError />
          <SubmitButton variant="brand" size="lg" className="w-full sm:w-auto">
            {t('confirm')}
          </SubmitButton>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

export function RejectQuoteDialog({
  quoteRef,
  locale,
  withdraw = false,
}: {
  quoteRef: QuoteRef;
  locale: Locale;
  /** before a quotation exists the buyer withdraws the request instead of declining a price */
  withdraw?: boolean;
}) {
  const t = useTranslations('b2b.reject');
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost">{withdraw ? t('withdrawButton') : t('button')}</Button>
      </DialogTrigger>
      <DialogContent closeLabel={t('close')}>
        <DialogHeader>
          <DialogTitle>{withdraw ? t('withdrawTitle') : t('title')}</DialogTitle>
          <DialogDescription>{t('text')}</DialogDescription>
        </DialogHeader>
        <ActionForm
          action={rejectQuoteAction}
          successMessage={withdraw ? t('withdrawn') : t('success')}
          onSuccess={() => setOpen(false)}
          className="space-y-4"
        >
          <RefFields quoteRef={quoteRef} locale={locale} />
          <div>
            <label htmlFor="reject-reason" className="mb-1.5 block text-sm font-medium">
              {t('reason')}
            </label>
            <Textarea
              id="reject-reason"
              name="reason"
              maxLength={1000}
              placeholder={t('reasonPlaceholder')}
            />
          </div>
          <FormError />
          <SubmitButton variant="destructive">{withdraw ? t('withdrawConfirm') : t('confirm')}</SubmitButton>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

/** Negotiation thread composer. The page refreshes after sending (no realtime needed). */
export function QuoteMessageForm({ quoteRef, locale }: { quoteRef: QuoteRef; locale: Locale }) {
  const t = useTranslations('b2b.thread');
  const [names, setNames] = useState<string[]>([]);
  return (
    <ActionForm
      action={sendQuoteMessageAction}
      resetOnSuccess
      successMessage={t('sent')}
      onSuccess={() => setNames([])}
      className="space-y-3"
    >
      <RefFields quoteRef={quoteRef} locale={locale} />
      <div>
        <label htmlFor="quote-message" className="mb-1.5 block text-sm font-medium">
          {t('label')}
        </label>
        <Textarea
          id="quote-message"
          name="body"
          required
          maxLength={5000}
          placeholder={t('placeholder')}
          className="min-h-[96px]"
        />
        <FieldError name="body" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm font-medium text-muted-foreground focus-within:ring-2 focus-within:ring-ring/40 hover:text-foreground">
          <Paperclip className="size-4" aria-hidden="true" />
          {names.length > 0 ? names.join(', ') : t('attach')}
          <input
            type="file"
            name="files"
            multiple
            accept={RFQ_FILE_ACCEPT}
            className="sr-only"
            onChange={(event) => {
              const chosen = [...(event.target.files ?? [])];
              // the whole request must fit in one Server Action body
              const tooBig = chosen.reduce((sum, file) => sum + file.size, 0) > MAX_RFQ_FILE_BYTES;
              if (chosen.length > 3 || tooBig) {
                toast.error(t('attachLimit', { size: Math.round(MAX_RFQ_FILE_BYTES / (1024 * 1024)) }));
                event.target.value = '';
                setNames([]);
                return;
              }
              setNames(chosen.map((file) => file.name));
            }}
          />
        </label>
        <SubmitButton>{t('send')}</SubmitButton>
      </div>
    </ActionForm>
  );
}
