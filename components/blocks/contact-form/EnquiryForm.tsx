'use client';

import { CircleCheck, Download } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState, type ReactNode } from 'react';
import {
  ActionForm,
  BotFields,
  FormError,
  SubmitButton,
  useActionFormState,
} from '@/components/forms/ActionForm';
import { Button } from '@/components/ui/button';
import { Field, fieldAria } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { submitEnquiryAction } from '@/lib/enquiries/actions';
import { Link } from '@/lib/i18n/navigation';
import { Turnstile } from './Turnstile';
import type { ContactFormProps } from './schema';

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] as const;
/** Other scripts (e.g. analytics on the landing page) may store the first-touch UTM values here. */
const UTM_STORAGE_KEY = 'utm_params';

/**
 * Remember the utm_* parameters of the current URL for this browser tab, so they survive
 * a client-side navigation between landing on the page and sending the form.
 * Returns the remembered values.
 */
function rememberUtm(): Record<string, unknown> {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = Object.fromEntries(
      UTM_KEYS.flatMap((key) => (params.get(key) ? [[key, params.get(key)]] : [])),
    );
    if (Object.keys(fromUrl).length > 0) {
      window.sessionStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(fromUrl));
      return fromUrl;
    }
    return JSON.parse(window.sessionStorage.getItem(UTM_STORAGE_KEY) ?? '{}') as Record<string, unknown>;
  } catch {
    // storage blocked or malformed: nothing remembered, the form still works
    return {};
  }
}

/**
 * Adds where the enquiry came from: the page path and the campaign (utm_*) values.
 * Sent as ordinary form fields and re-validated on the server.
 */
function addAttribution(formData: FormData): void {
  formData.set('source', window.location.pathname);
  const utm = rememberUtm();
  for (const key of UTM_KEYS) {
    const value = utm[key];
    if (typeof value === 'string' && value) formData.set(key, value.slice(0, 120));
  }
}

/** Field + label + hint, with the server's validation message wired to aria-invalid / aria-describedby. */
function FormField({
  id,
  name,
  label,
  hint,
  required,
  className,
  children,
}: {
  id: string;
  name: string;
  label: ReactNode;
  hint?: string;
  required?: boolean;
  className?: string;
  children: (aria: ReturnType<typeof fieldAria>) => ReactNode;
}) {
  const error = useActionFormState().fieldErrors[name]?.[0] ?? null;
  return (
    <Field id={id} label={label} hint={hint} error={error} required={required} className={className}>
      {children(fieldAria(id, error, hint))}
    </Field>
  );
}

type Props = Pick<
  ContactFormProps,
  'enquiryType' | 'showBusinessFields' | 'submitLabel' | 'successMessage' | 'downloadUrl'
> & {
  /** unique per block instance → unique field ids when a page has two forms */
  formId: string;
};

export function EnquiryForm({
  formId,
  enquiryType,
  showBusinessFields,
  submitLabel,
  successMessage,
  downloadUrl,
}: Props) {
  const t = useTranslations('forms');
  const locale = useLocale();
  const [sent, setSent] = useState(false);
  // capture campaign parameters as soon as the form is on screen (no state, no re-render)
  useEffect(() => {
    rememberUtm();
  }, []);
  const isCatalog = enquiryType === 'catalog';
  const isDealership = enquiryType === 'dealership';
  const businessFields = showBusinessFields || isDealership;
  const optional = <span className="font-normal text-muted-foreground"> ({t('fields.optional')})</span>;

  if (sent) {
    const text =
      successMessage ||
      (isCatalog
        ? t(downloadUrl ? 'enquiry.successCatalogReady' : 'enquiry.successCatalogPending')
        : t('enquiry.successText'));
    return (
      <div
        role="status"
        tabIndex={-1}
        // move focus to the confirmation so keyboard and screen-reader users land on it
        ref={(element) => element?.focus()}
        className="rounded-xl border border-border bg-card p-6 text-card-foreground outline-none lg:p-8"
      >
        <CircleCheck className="size-9 text-success" strokeWidth={1.5} aria-hidden="true" />
        <p className="mt-4 font-display text-display-sm">{t('enquiry.successTitle')}</p>
        <p className="mt-2 max-w-md leading-relaxed text-muted-foreground">{text}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          {isCatalog && downloadUrl ? (
            <Button asChild variant="brand" size="lg">
              <a href={downloadUrl} target="_blank" rel="noopener noreferrer" download>
                <Download aria-hidden="true" />
                {t('enquiry.download')}
              </a>
            </Button>
          ) : (
            <Button type="button" variant="outline" onClick={() => setSent(false)}>
              {t('enquiry.another')}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <ActionForm
      id={formId}
      action={(formData) => {
        addAttribution(formData);
        return submitEnquiryAction(formData);
      }}
      onSuccess={() => setSent(true)}
      refresh={false}
      className="relative grid gap-5 sm:grid-cols-2"
    >
      <input type="hidden" name="type" value={enquiryType} />
      <input type="hidden" name="language" value={locale} />
      <BotFields />

      <FormField id={`${formId}-name`} name="name" label={t('fields.name')} required>
        {(aria) => <Input {...aria} name="name" autoComplete="name" maxLength={80} aria-required="true" />}
      </FormField>
      <FormField
        id={`${formId}-phone`}
        name="phone"
        label={t('fields.phone')}
        hint={t('fields.phoneHint')}
        required
      >
        {(aria) => (
          <Input
            {...aria}
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            maxLength={16}
            aria-required="true"
          />
        )}
      </FormField>
      <FormField
        id={`${formId}-email`}
        name="email"
        label={
          <>
            {t('fields.email')}
            {optional}
          </>
        }
        className={businessFields ? undefined : 'sm:col-span-2'}
      >
        {(aria) => (
          <Input {...aria} name="email" type="email" inputMode="email" autoComplete="email" maxLength={160} />
        )}
      </FormField>

      {businessFields ? (
        <>
          <FormField
            id={`${formId}-business`}
            name="business_name"
            label={
              <>
                {t('fields.businessName')}
                {isDealership ? null : optional}
              </>
            }
            required={isDealership}
          >
            {(aria) => (
              <Input
                {...aria}
                name="business_name"
                autoComplete="organization"
                maxLength={120}
                aria-required={isDealership || undefined}
              />
            )}
          </FormField>
          <FormField
            id={`${formId}-city`}
            name="city"
            label={
              <>
                {t('fields.city')}
                {isDealership ? null : optional}
              </>
            }
            required={isDealership}
          >
            {(aria) => (
              <Input
                {...aria}
                name="city"
                autoComplete="address-level2"
                maxLength={80}
                aria-required={isDealership || undefined}
              />
            )}
          </FormField>
          <FormField
            id={`${formId}-gst`}
            name="gst_number"
            label={
              <>
                {t('fields.gstNumber')}
                {optional}
              </>
            }
            hint={t('fields.gstHint')}
          >
            {(aria) => (
              <Input
                {...aria}
                name="gst_number"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={15}
                className="font-mono uppercase tracking-wider placeholder:normal-case"
              />
            )}
          </FormField>
        </>
      ) : null}

      {isCatalog ? null : (
        <FormField
          id={`${formId}-message`}
          name="message"
          label={t('fields.message')}
          required
          className="sm:col-span-2"
        >
          {(aria) => (
            <Textarea
              {...aria}
              name="message"
              rows={5}
              maxLength={4000}
              placeholder={t('fields.messagePlaceholder')}
              aria-required="true"
            />
          )}
        </FormField>
      )}

      <label
        htmlFor={`${formId}-consent`}
        className="flex min-h-11 cursor-pointer items-start gap-3 text-sm leading-relaxed sm:col-span-2"
      >
        <input
          id={`${formId}-consent`}
          type="checkbox"
          name="consent"
          className="mt-0.5 size-5 shrink-0 cursor-pointer accent-brand-strong"
        />
        <span>{t('enquiry.consent')}</span>
      </label>

      <div className="space-y-4 sm:col-span-2">
        <Turnstile locale={locale} />
        <FormError />
        <SubmitButton variant="brand" size="lg" className="w-full sm:w-auto">
          {submitLabel ||
            t(
              isCatalog
                ? 'enquiry.submitCatalog'
                : isDealership
                  ? 'enquiry.submitDealership'
                  : 'enquiry.submit',
            )}
        </SubmitButton>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t.rich('enquiry.privacy', {
            link: (chunks) => (
              <Link href="/privacy" className="underline underline-offset-4 hover:text-foreground">
                {chunks}
              </Link>
            ),
          })}
        </p>
      </div>
    </ActionForm>
  );
}
