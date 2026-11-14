'use client';

import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Copy,
  FileText,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TurnstileBox } from '@/components/b2b/TurnstileBox';
import { WhatsAppIcon } from '@/components/blocks/shared/icons';
import { Button } from '@/components/ui/button';
import { Field, fieldAria } from '@/components/ui/field';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { toast } from '@/components/ui/toaster';
import { STATE_NAMES } from '@/lib/india/states';
import { Link } from '@/lib/i18n/navigation';
import { localePath } from '@/lib/i18n/routing';
import {
  loadRfqContextAction,
  loadRfqProductAction,
  searchRfqProductsAction,
  submitQuoteRequestAction,
  uploadQuoteFileAction,
  type RfqSubmitted,
} from '@/lib/quotes/actions';
import {
  BUSINESS_TYPES,
  EMPTY_CUSTOMIZATION,
  MAX_RFQ_FILES,
  MAX_RFQ_FILE_BYTES,
  MAX_RFQ_PRODUCTS,
  RFQ_FILE_ACCEPT,
  cellKey,
  hasCustomization,
  type BusinessType,
  type QuoteCustomization,
  type QuoteFile,
  type RfqInput,
  type RfqProduct,
  type RfqProductSuggestion,
} from '@/lib/quotes/schema';
import { cn, formatDate, normalizePhone, whatsappLink } from '@/lib/utils';
import { MOBILE_REGEX, validateGstin } from '@/lib/validation/patterns';

/**
 * Multi-step request-for-quotation form (client island of the `quote-form` block).
 *
 * The page around it is static, so everything personal is loaded after hydration
 * through server actions: the signed-in buyer's details, `?product=<slug>` and the
 * bulk cart (`?from=cart`). Each step is validated here for instant, translated
 * feedback and validated again on the server with Zod when the request is saved.
 */

const STEPS = ['contact', 'products', 'quantities', 'customization', 'delivery', 'review'] as const;
type Step = (typeof STEPS)[number];

type Contact = {
  contact_name: string;
  contact_phone: string;
  contact_email: string;
  business_name: string;
  business_type: BusinessType | '';
  gst_number: string;
  city: string;
  state: string;
};
type Item = { key: string; product: RfqProduct; quantities: Record<string, number> };
type Errors = Record<string, string>;

const EMPTY_CONTACT: Contact = {
  contact_name: '',
  contact_phone: '',
  contact_email: '',
  business_name: '',
  business_type: '',
  gst_number: '',
  city: '',
  state: '',
};

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] as const;

/** Where the request came from: current URL parameters, else the first-touch values kept for this tab. */
function readUtm(): Record<string, string> {
  const params = new URLSearchParams(window.location.search);
  let stored: Record<string, unknown> = {};
  try {
    stored = JSON.parse(window.sessionStorage.getItem('utm_params') ?? '{}') as Record<string, unknown>;
  } catch {
    // storage blocked → URL values only
  }
  const utm: Record<string, string> = {};
  for (const key of UTM_KEYS) {
    const value = params.get(key) ?? stored[key];
    if (typeof value === 'string' && value) utm[key] = value.slice(0, 120);
  }
  return utm;
}

const itemTotal = (item: Item) => Object.values(item.quantities).reduce((sum, qty) => sum + (qty || 0), 0);
const randomId = () => crypto.randomUUID().replace(/-/g, '');
const tomorrow = () =>
  new Date(Date.now() + 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

function Thumb({ src }: { src: string | null }) {
  return (
    <span className="relative block size-12 shrink-0 overflow-hidden rounded-md bg-paper-300">
      {src ? (
        <Image
          src={src}
          alt=""
          fill
          sizes="48px"
          unoptimized={src.endsWith('.svg')}
          className="object-cover"
        />
      ) : null}
    </span>
  );
}

export function QuoteWizard({
  formId,
  locale,
  brandName,
  whatsappNumber,
  customizationMinQty,
  validityDays,
}: {
  formId: string;
  locale: 'en' | 'hi';
  brandName: string;
  whatsappNumber: string;
  customizationMinQty: number;
  validityDays: number;
}) {
  const t = useTranslations('b2b.rfq');
  const [step, setStep] = useState<Step>('contact');
  const [contact, setContact] = useState<Contact>(EMPTY_CONTACT);
  const [items, setItems] = useState<Item[]>([]);
  const [customization, setCustomization] = useState<QuoteCustomization>(EMPTY_CUSTOMIZATION);
  const [files, setFiles] = useState<QuoteFile[]>([]);
  const [delivery, setDelivery] = useState({ required_by_date: '', target_price: '', notes: '' });
  // Explicit opt-in: WhatsApp updates about this quote are only sent when ticked.
  const [whatsappOptIn, setWhatsappOptIn] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [prefilling, setPrefilling] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<RfqSubmitted | null>(null);
  const [session] = useState(() => ({ uploadId: randomId(), startedAt: Date.now() }));

  const honeypot = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const id = (name: string) => `${formId}-${name}`;
  const stepIndex = STEPS.indexOf(step);
  const totalPieces = useMemo(() => items.reduce((sum, item) => sum + itemTotal(item), 0), [items]);

  // Signed-in details + ?product= / ?from=cart prefill (the page itself is static).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const productSlug = params.get('product');
    const fromCart = params.get('from') === 'cart';
    let alive = true;
    void (async () => {
      if (productSlug || fromCart) setPrefilling(true);
      const context = await loadRfqContextAction({ productSlug, fromCart, locale }).catch(() => null);
      if (!alive) return;
      setPrefilling(false);
      if (!context) return;
      if (context.contact) {
        const filled = context.contact;
        // keep anything the visitor already typed while this was loading
        setContact((current) => {
          const next = { ...current };
          for (const key of Object.keys(filled) as Array<keyof Contact>) {
            if (!next[key] && filled[key]) (next as Record<keyof Contact, string>)[key] = filled[key];
          }
          return next;
        });
      }
      if (context.items.length > 0) {
        setItems((current) => [
          ...current,
          ...context.items
            .filter((entry) => !current.some((item) => item.product.id === entry.product.id))
            .map((entry) => ({ key: randomId(), product: entry.product, quantities: entry.quantities })),
        ]);
      }
    })();
    return () => {
      alive = false;
    };
  }, [locale]);

  // Move focus to the step heading after navigation so keyboard and screen-reader users follow along.
  useEffect(() => {
    if (!moved.current) return;
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
  }, [step, result]);

  /* ---- validation -------------------------------------------------------------- */

  function validate(target: Step): Errors {
    const e: Errors = {};
    if (target === 'contact') {
      if (contact.contact_name.trim().length < 2) e.contact_name = t('errors.name');
      if (!MOBILE_REGEX.test(normalizePhone(contact.contact_phone))) e.contact_phone = t('errors.phone');
      if (
        contact.contact_email.trim() &&
        !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contact.contact_email.trim())
      ) {
        e.contact_email = t('errors.email');
      }
      if (contact.gst_number.trim() && !validateGstin(contact.gst_number).valid)
        e.gst_number = t('errors.gst');
      if (contact.city.trim().length < 2) e.city = t('errors.city');
      if (!contact.state) e.state = t('errors.state');
    }
    if (target === 'products' && items.length === 0) e.items = t('errors.products');
    if (target === 'quantities') {
      for (const item of items) if (itemTotal(item) < 1) e[`qty-${item.key}`] = t('errors.quantities');
    }
    if (target === 'delivery') {
      if (delivery.required_by_date && delivery.required_by_date < tomorrow())
        e.required_by_date = t('errors.date');
      if (delivery.target_price && !(Number(delivery.target_price) >= 0))
        e.target_price = t('errors.targetPrice');
    }
    return e;
  }

  function goTo(target: Step) {
    moved.current = true;
    setErrors({});
    setStep(target);
  }

  function next() {
    const found = validate(step);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(id(first))?.focus();
      return;
    }
    const following = STEPS[stepIndex + 1];
    if (following) goTo(following);
  }

  /* ---- products ---------------------------------------------------------------- */

  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<RfqProductSuggestion[] | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [customName, setCustomName] = useState('');
  const productsOpen = step === 'products';

  useEffect(() => {
    if (!productsOpen) return;
    let alive = true;
    // debounce typing; an empty query lists featured bulk products
    const timer = window.setTimeout(
      () => {
        void searchRfqProductsAction(query, locale)
          .then((list) => alive && setSuggestions(list))
          .catch(() => alive && setSuggestions([]));
      },
      query ? 250 : 0,
    );
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query, locale, productsOpen]);

  async function addProduct(suggestion: RfqProductSuggestion) {
    if (!suggestion.slug || items.length >= MAX_RFQ_PRODUCTS) return;
    setAdding(suggestion.slug);
    const product = await loadRfqProductAction(suggestion.slug, locale).catch(() => null);
    setAdding(null);
    if (!product) {
      toast.error(t('errors.generic'));
      return;
    }
    setItems((current) =>
      current.some((item) => item.product.id === product.id)
        ? current
        : [...current, { key: randomId(), product, quantities: {} }],
    );
    setErrors({});
  }

  function addCustom() {
    const name = customName.trim();
    if (name.length < 2 || items.length >= MAX_RFQ_PRODUCTS) return;
    const product: RfqProduct = {
      id: null,
      slug: null,
      name,
      category: '',
      image: null,
      moq: 0,
      leadTimeDays: null,
      customizationAvailable: true,
      colors: [{ name: '', hex: null }],
      sizes: [''],
      combos: [],
    };
    setItems((current) => [...current, { key: randomId(), product, quantities: {} }]);
    setCustomName('');
    setErrors({});
  }

  function setQty(itemKey: string, cell: string, raw: string) {
    const qty = Math.min(Math.max(Math.floor(Number(raw.replace(/\D/g, '')) || 0), 0), 100_000);
    setItems((current) =>
      current.map((item) =>
        item.key === itemKey ? { ...item, quantities: { ...item.quantities, [cell]: qty } } : item,
      ),
    );
  }

  /* ---- files ------------------------------------------------------------------- */

  async function onFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    const room = MAX_RFQ_FILES - files.length;
    const chosen = [...list].slice(0, Math.max(room, 0));
    if (list.length > room) toast.error(t('customization.filesLimit', { count: MAX_RFQ_FILES }));
    setUploading(true);
    for (const file of chosen) {
      if (file.size > MAX_RFQ_FILE_BYTES) {
        toast.error(t('customization.fileTooLarge', { name: file.name }));
        continue;
      }
      const body = new FormData();
      body.set('file', file);
      body.set('upload_id', session.uploadId);
      body.set('locale', locale);
      const uploaded = await uploadQuoteFileAction(body).catch(() => null);
      if (uploaded?.ok) setFiles((current) => [...current, uploaded.data]);
      else toast.error(uploaded?.error ?? t('errors.generic'));
    }
    setUploading(false);
  }

  /* ---- submit ------------------------------------------------------------------ */

  async function submit() {
    for (const target of STEPS) {
      const found = validate(target);
      if (Object.keys(found).length > 0) {
        moved.current = true;
        setStep(target);
        setErrors(found);
        return;
      }
    }
    setSubmitting(true);
    const payload: RfqInput = {
      ...contact,
      business_type: contact.business_type || undefined,
      items: items.map((item) => {
        const matrix = item.product.colors.flatMap((color) =>
          item.product.sizes
            .map((size) => ({
              color: color.name,
              size,
              qty: item.quantities[cellKey(color.name, size)] ?? 0,
            }))
            .filter((cell) => cell.qty > 0),
        );
        return {
          product_id: item.product.id,
          product_name: item.product.name,
          product_slug: item.product.slug,
          matrix,
          total_qty: itemTotal(item),
          customization,
        };
      }),
      customization,
      upload_id: session.uploadId,
      files,
      required_by_date: delivery.required_by_date,
      target_price: delivery.target_price === '' ? '' : Number(delivery.target_price),
      notes: delivery.notes,
      locale,
      source: window.location.pathname,
      utm: { ...readUtm(), ...(whatsappOptIn ? { whatsapp_opt_in: 'true' } : {}) },
      company_website: honeypot.current?.value ?? '',
      form_started_at: session.startedAt,
      turnstile_token: turnstileToken || undefined,
    };
    const response = await submitQuoteRequestAction(payload).catch(() => null);
    setSubmitting(false);
    if (response?.ok) {
      moved.current = true;
      setResult(response.data);
      return;
    }
    const message = response?.error ?? t('errors.generic');
    toast.error(message);
    // Show the server's field messages on the step that owns them (contact details).
    const fieldErrors = (response && !response.ok && response.fieldErrors) || {};
    const mapped: Errors = { form: message };
    for (const [field, messages] of Object.entries(fieldErrors)) if (messages[0]) mapped[field] = messages[0];
    if (Object.keys(fieldErrors).some((field) => field in EMPTY_CONTACT)) {
      moved.current = true;
      setStep('contact');
    }
    setErrors(mapped);
    // a Turnstile token is single-use → remount the widget for a fresh one
    setTurnstileToken('');
    setAttempt((current) => current + 1);
  }

  /* ---- success ----------------------------------------------------------------- */

  if (result) {
    const privatePath = result.accessToken ? `/quote/${result.accessToken}` : null;
    // only ever rendered in the browser (after a successful submit), so `window` is safe here
    const privateUrl = privatePath ? `${window.location.origin}${localePath(locale, privatePath)}` : '';
    return (
      <div
        role="status"
        className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-soft sm:p-8"
      >
        <CircleCheck className="size-10 text-emerald-700" aria-hidden="true" />
        <h3 ref={heading} tabIndex={-1} className="mt-4 text-display-sm outline-none">
          {t('success.title')}
        </h3>
        <p className="mt-3 text-lg">
          {t.rich('success.number', {
            number: result.quoteNumber,
            b: (chunks) => <strong className="font-semibold tabular-nums">{chunks}</strong>,
          })}
        </p>
        <h4 className="mt-6 font-sans text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          {t('success.nextTitle')}
        </h4>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-[0.9375rem] leading-relaxed">
          <li>{t('success.next1')}</li>
          <li>{t('success.next2', { days: validityDays })}</li>
          <li>{t('success.next3')}</li>
        </ol>
        {privatePath ? (
          <Alert tone="info" className="mt-6" title={t('success.privateLinkTitle')}>
            <p>{t('success.privateLinkText')}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                readOnly
                aria-label={t('success.privateLinkTitle')}
                value={privateUrl}
                onFocus={(event) => event.target.select()}
                className="h-11 min-w-0 flex-1 rounded-md border border-sky-300 bg-white px-3 text-sm text-ink"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  void navigator.clipboard
                    ?.writeText(privateUrl)
                    .then(() => toast.success(t('success.copied')))
                    .catch(() => toast.error(t('errors.generic')));
                }}
              >
                <Copy aria-hidden="true" />
                {t('success.copy')}
              </Button>
            </div>
          </Alert>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-3">
          <Button asChild variant="default">
            <Link href={privatePath ?? `/account/quotes/${result.quoteId ?? ''}`}>{t('success.view')}</Link>
          </Button>
          {whatsappNumber ? (
            <Button asChild variant="whatsapp">
              <a
                href={whatsappLink(
                  whatsappNumber,
                  t('success.whatsappText', { brand: brandName, number: result.quoteNumber }),
                )}
                target="_blank"
                rel="noopener noreferrer"
              >
                <WhatsAppIcon className="size-4" />
                {t('success.whatsapp')}
              </a>
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  /* ---- step bodies ------------------------------------------------------------- */

  const text = (
    name: keyof Contact,
    label: string,
    options: {
      required?: boolean;
      hint?: string;
      type?: string;
      autoComplete?: string;
      inputMode?: 'tel' | 'email' | 'text';
      maxLength?: number;
      className?: string;
    } = {},
  ) => (
    <Field
      id={id(name)}
      label={label}
      hint={options.hint}
      error={errors[name]}
      required={options.required}
      className={options.className}
    >
      <Input
        {...fieldAria(id(name), errors[name], options.hint)}
        name={name}
        type={options.type ?? 'text'}
        inputMode={options.inputMode}
        autoComplete={options.autoComplete}
        maxLength={options.maxLength ?? 120}
        required={options.required}
        value={contact[name]}
        onChange={(event) => setContact((current) => ({ ...current, [name]: event.target.value }))}
      />
    </Field>
  );

  const optional = <span className="font-normal text-muted-foreground"> ({t('optional')})</span>;

  let body: ReactNode = null;
  if (step === 'contact') {
    body = (
      <div className="grid gap-5 sm:grid-cols-2">
        {text('contact_name', t('contact.name'), { required: true, autoComplete: 'name', maxLength: 80 })}
        {text('contact_phone', t('contact.phone'), {
          required: true,
          type: 'tel',
          inputMode: 'tel',
          autoComplete: 'tel-national',
          maxLength: 16,
          hint: t('contact.phoneHint'),
        })}
        {text('contact_email', t('contact.email'), {
          type: 'email',
          inputMode: 'email',
          autoComplete: 'email',
          maxLength: 160,
          hint: t('contact.emailHint'),
        })}
        {text('business_name', t('contact.businessName'), { autoComplete: 'organization' })}
        <Field id={id('business_type')} label={t('contact.businessType')}>
          <NativeSelect
            id={id('business_type')}
            name="business_type"
            value={contact.business_type}
            onChange={(event) =>
              setContact((current) => ({
                ...current,
                business_type: event.target.value as BusinessType | '',
              }))
            }
          >
            <option value="">{t('contact.select')}</option>
            {BUSINESS_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`businessTypes.${type}`)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field
          id={id('gst_number')}
          label={
            <>
              {t('contact.gst')}
              {optional}
            </>
          }
          hint={t('contact.gstHint')}
          error={errors.gst_number}
        >
          <Input
            {...fieldAria(id('gst_number'), errors.gst_number, true)}
            name="gst_number"
            autoCapitalize="characters"
            autoComplete="off"
            maxLength={15}
            className="uppercase"
            value={contact.gst_number}
            onChange={(event) =>
              setContact((current) => ({
                ...current,
                gst_number: event.target.value.toUpperCase().replace(/\s/g, ''),
              }))
            }
          />
        </Field>
        {text('city', t('contact.city'), { required: true, autoComplete: 'address-level2', maxLength: 60 })}
        <Field id={id('state')} label={t('contact.state')} error={errors.state} required>
          <NativeSelect
            {...fieldAria(id('state'), errors.state)}
            name="state"
            autoComplete="address-level1"
            required
            value={contact.state}
            onChange={(event) => setContact((current) => ({ ...current, state: event.target.value }))}
          >
            <option value="">{t('contact.select')}</option>
            {STATE_NAMES.map((state) => (
              <option key={state} value={state}>
                {state}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
    );
  } else if (step === 'products') {
    const full = items.length >= MAX_RFQ_PRODUCTS;
    body = (
      <div className="space-y-6">
        <Field id={id('items')} label={t('products.searchLabel')} error={errors.items}>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              {...fieldAria(id('items'), errors.items)}
              type="search"
              className="pl-10"
              placeholder={t('products.searchPlaceholder')}
              value={query}
              maxLength={80}
              onChange={(event) => setQuery(event.target.value)}
              // Enter searches; it must not submit the step
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.preventDefault();
              }}
            />
          </div>
        </Field>

        <div aria-live="polite" aria-busy={suggestions === null}>
          {suggestions === null ? (
            <p className="text-sm text-muted-foreground">{t('products.searching')}</p>
          ) : suggestions.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('products.noResults')}</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border bg-card">
              {suggestions.map((suggestion) => {
                const selected = items.some((item) => item.product.id === suggestion.id);
                return (
                  <li key={suggestion.id} className="flex items-center gap-3 p-3">
                    <Thumb src={suggestion.image} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{suggestion.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {[
                          suggestion.category,
                          suggestion.moq ? t('products.moq', { count: suggestion.moq }) : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={selected ? 'secondary' : 'outline'}
                      className="min-h-11"
                      disabled={selected || full}
                      loading={adding === suggestion.slug}
                      aria-label={t('products.addNamed', { name: suggestion.name })}
                      onClick={() => void addProduct(suggestion)}
                    >
                      {selected ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
                      {selected ? t('products.added') : t('products.add')}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="rounded-lg border border-dashed border-border p-4">
          <Field id={id('custom')} label={t('products.customTitle')} hint={t('products.customHint')}>
            <div className="flex gap-2">
              <Input
                {...fieldAria(id('custom'), null, true)}
                value={customName}
                maxLength={120}
                placeholder={t('products.customPlaceholder')}
                onChange={(event) => setCustomName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    addCustom();
                  }
                }}
              />
              <Button
                type="button"
                variant="outline"
                disabled={customName.trim().length < 2 || full}
                onClick={addCustom}
              >
                {t('products.add')}
              </Button>
            </div>
          </Field>
        </div>

        <div>
          <h4 className="font-sans text-sm font-semibold">
            {t('products.selected', { count: items.length })}
          </h4>
          {prefilling ? <p className="mt-2 text-sm text-muted-foreground">{t('products.loading')}</p> : null}
          {items.length === 0 && !prefilling ? (
            <p className="mt-2 text-sm text-muted-foreground">{t('products.none')}</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {items.map((item) => (
                <li key={item.key} className="flex items-center gap-3 rounded-lg bg-secondary/60 p-2.5">
                  <Thumb src={item.product.image} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{item.product.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {item.product.id
                        ? item.product.moq
                          ? t('products.moq', { count: item.product.moq })
                          : item.product.category
                        : t('products.customTag')}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="grid size-11 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-destructive"
                    aria-label={t('products.remove', { name: item.product.name })}
                    onClick={() => setItems((current) => current.filter((entry) => entry.key !== item.key))}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  } else if (step === 'quantities') {
    body = (
      <div className="space-y-8">
        <p className="text-sm text-muted-foreground">{t('matrix.hint')}</p>
        {items.map((item) => {
          const total = itemTotal(item);
          const { product } = item;
          const single = product.colors.length === 1 && product.sizes.length === 1;
          const error = errors[`qty-${item.key}`];
          return (
            <fieldset key={item.key} className="min-w-0">
              <legend className="mb-3 flex w-full flex-wrap items-baseline justify-between gap-2">
                <span className="font-semibold">{product.name}</span>
                <span className="text-sm tabular-nums text-muted-foreground">
                  {t('matrix.pieces', { count: total })}
                </span>
              </legend>
              {single ? (
                <div className="max-w-[12rem]">
                  <label htmlFor={id(`qty-${item.key}`)} className="mb-1.5 block text-sm font-medium">
                    {t('matrix.totalQty')}
                  </label>
                  <Input
                    id={id(`qty-${item.key}`)}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    className="tabular-nums"
                    aria-invalid={error ? true : undefined}
                    value={
                      item.quantities[cellKey(product.colors[0]?.name ?? '', product.sizes[0] ?? '')] || ''
                    }
                    onChange={(event) =>
                      setQty(
                        item.key,
                        cellKey(product.colors[0]?.name ?? '', product.sizes[0] ?? ''),
                        event.target.value,
                      )
                    }
                  />
                </div>
              ) : (
                <div className="-mx-1 overflow-x-auto px-1 pb-1">
                  <table className="border-separate border-spacing-x-1.5 border-spacing-y-1.5 text-sm">
                    <thead>
                      <tr>
                        <th
                          scope="col"
                          className="sticky left-0 z-10 bg-inherit pr-2 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                        >
                          {t('matrix.color')}
                        </th>
                        {product.sizes.map((size) => (
                          <th
                            key={size}
                            scope="col"
                            className="min-w-[3.75rem] text-center text-xs font-semibold text-muted-foreground"
                          >
                            {size || t('matrix.oneSize')}
                          </th>
                        ))}
                        <th
                          scope="col"
                          className="pl-2 text-right text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                        >
                          {t('matrix.total')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {product.colors.map((color, rowIndex) => {
                        const rowTotal = product.sizes.reduce(
                          (sum, size) => sum + (item.quantities[cellKey(color.name, size)] ?? 0),
                          0,
                        );
                        return (
                          <tr key={color.name || rowIndex}>
                            <th
                              scope="row"
                              className="sticky left-0 z-10 max-w-[8rem] bg-card pr-2 text-left font-medium"
                            >
                              <span className="flex items-center gap-2">
                                {color.hex ? (
                                  <span
                                    aria-hidden="true"
                                    className="size-4 shrink-0 rounded-full border border-foreground/20"
                                    style={{ backgroundColor: color.hex }}
                                  />
                                ) : null}
                                <span className="truncate">{color.name || t('matrix.anyColor')}</span>
                              </span>
                            </th>
                            {product.sizes.map((size, colIndex) => {
                              const key = cellKey(color.name, size);
                              const available = product.combos.length === 0 || product.combos.includes(key);
                              return (
                                <td key={size}>
                                  {available ? (
                                    <input
                                      id={
                                        rowIndex === 0 && colIndex === 0 ? id(`qty-${item.key}`) : undefined
                                      }
                                      inputMode="numeric"
                                      pattern="[0-9]*"
                                      aria-label={t('matrix.qtyFor', {
                                        color: color.name || t('matrix.anyColor'),
                                        size: size || t('matrix.oneSize'),
                                      })}
                                      aria-invalid={error ? true : undefined}
                                      className="h-11 w-[3.75rem] rounded-md border border-input bg-card px-1 text-center text-base tabular-nums shadow-sm focus-visible:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 aria-[invalid=true]:border-destructive md:text-sm"
                                      value={item.quantities[key] || ''}
                                      placeholder="0"
                                      onChange={(event) => setQty(item.key, key, event.target.value)}
                                    />
                                  ) : (
                                    <span
                                      className="grid h-11 w-[3.75rem] place-items-center text-muted-foreground"
                                      aria-hidden="true"
                                    >
                                      –
                                    </span>
                                  )}
                                </td>
                              );
                            })}
                            <td className="pl-2 text-right font-medium tabular-nums">{rowTotal}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <p
                role={error ? 'alert' : undefined}
                className={cn(
                  'mt-2 text-sm',
                  error
                    ? 'font-medium text-destructive'
                    : total > 0 && product.moq > 0 && total < product.moq
                      ? 'text-amber-800'
                      : 'text-muted-foreground',
                )}
              >
                {error
                  ? error
                  : product.moq > 0
                    ? total >= product.moq
                      ? t('matrix.meetsMoq', { count: product.moq })
                      : t('matrix.belowMoq', { count: product.moq, missing: product.moq - total })
                    : t('matrix.customQtyHint')}
              </p>
            </fieldset>
          );
        })}
        <p className="border-t border-border pt-4 text-right font-semibold tabular-nums">
          {t('matrix.grandTotal', { count: totalPieces })}
        </p>
      </div>
    );
  } else if (step === 'customization') {
    const toggle = (name: 'woven_label' | 'hang_tag' | 'custom_packaging', label: string) => (
      <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border bg-card px-4 py-2.5 has-[:checked]:border-foreground">
        <input
          type="checkbox"
          className="size-5 accent-ink"
          checked={customization[name]}
          onChange={(event) => setCustomization((current) => ({ ...current, [name]: event.target.checked }))}
        />
        <span className="text-sm font-medium">{label}</span>
      </label>
    );
    body = (
      <div className="space-y-7">
        <p className="text-sm text-muted-foreground">
          {t('customization.intro')} {t('customization.minQty', { count: customizationMinQty })}
        </p>
        <fieldset>
          <legend className="mb-2.5 text-sm font-medium">{t('customization.logo')}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {(['none', 'print', 'embroidery'] as const).map((value) => (
              <label
                key={value}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border bg-card px-4 py-2.5 has-[:checked]:border-foreground"
              >
                <input
                  type="radio"
                  name={id('logo')}
                  className="size-5 accent-ink"
                  checked={customization.logo === value}
                  onChange={() => setCustomization((current) => ({ ...current, logo: value }))}
                />
                <span className="text-sm font-medium">{t(`customization.logo_${value}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-2.5 text-sm font-medium">{t('customization.extras')}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {toggle('woven_label', t('customization.wovenLabel'))}
            {toggle('hang_tag', t('customization.hangTag'))}
            {toggle('custom_packaging', t('customization.packaging'))}
          </div>
        </fieldset>
        <Field
          id={id('custom-notes')}
          label={
            <>
              {t('customization.notes')}
              {optional}
            </>
          }
        >
          <Textarea
            id={id('custom-notes')}
            maxLength={1500}
            placeholder={t('customization.notesPlaceholder')}
            value={customization.notes}
            onChange={(event) => setCustomization((current) => ({ ...current, notes: event.target.value }))}
          />
        </Field>

        <div>
          <p className="text-sm font-medium">
            {t('customization.filesTitle')}
            {optional}
          </p>
          <p id={id('files-hint')} className="mt-1 text-xs text-muted-foreground">
            {t('customization.filesHint', {
              count: MAX_RFQ_FILES,
              size: Math.round(MAX_RFQ_FILE_BYTES / (1024 * 1024)),
            })}
          </p>
          {files.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {files.map((file) => (
                <li
                  key={file.path}
                  className="flex items-center gap-3 rounded-lg bg-secondary/60 px-3 py-1.5 text-sm"
                >
                  <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {(file.size / (1024 * 1024)).toFixed(1)} MB
                  </span>
                  <button
                    type="button"
                    className="grid size-11 place-items-center rounded-md text-muted-foreground hover:bg-foreground/5 hover:text-destructive"
                    aria-label={t('customization.removeFile', { name: file.name })}
                    onClick={() => setFiles((current) => current.filter((entry) => entry.path !== file.path))}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {files.length < MAX_RFQ_FILES ? (
            <label
              className={cn(
                'mt-3 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-foreground/25 px-4 text-sm font-semibold transition-colors focus-within:ring-2 focus-within:ring-ring/40 hover:border-foreground',
                uploading && 'pointer-events-none opacity-60',
              )}
            >
              <Upload className="size-4" aria-hidden="true" />
              {uploading ? t('customization.uploading') : t('customization.choose')}
              <input
                type="file"
                multiple
                accept={RFQ_FILE_ACCEPT}
                className="sr-only"
                aria-describedby={id('files-hint')}
                disabled={uploading}
                onChange={(event) => {
                  void onFiles(event.target.files);
                  event.target.value = '';
                }}
              />
            </label>
          ) : null}
        </div>
      </div>
    );
  } else if (step === 'delivery') {
    body = (
      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          id={id('required_by_date')}
          label={
            <>
              {t('delivery.date')}
              {optional}
            </>
          }
          hint={t('delivery.dateHint')}
          error={errors.required_by_date}
        >
          <Input
            {...fieldAria(id('required_by_date'), errors.required_by_date, true)}
            type="date"
            min={tomorrow()}
            value={delivery.required_by_date}
            onChange={(event) =>
              setDelivery((current) => ({ ...current, required_by_date: event.target.value }))
            }
          />
        </Field>
        <Field
          id={id('target_price')}
          label={
            <>
              {t('delivery.targetPrice')}
              {optional}
            </>
          }
          hint={t('delivery.targetPriceHint')}
          error={errors.target_price}
        >
          <Input
            {...fieldAria(id('target_price'), errors.target_price, true)}
            inputMode="decimal"
            maxLength={9}
            className="tabular-nums"
            value={delivery.target_price}
            onChange={(event) =>
              setDelivery((current) => ({
                ...current,
                target_price: event.target.value.replace(/[^\d.]/g, ''),
              }))
            }
          />
        </Field>
        <Field
          id={id('notes')}
          label={
            <>
              {t('delivery.notes')}
              {optional}
            </>
          }
          className="sm:col-span-2"
        >
          <Textarea
            id={id('notes')}
            maxLength={2000}
            placeholder={t('delivery.notesPlaceholder')}
            value={delivery.notes}
            onChange={(event) => setDelivery((current) => ({ ...current, notes: event.target.value }))}
          />
        </Field>
      </div>
    );
  } else {
    const row = (label: string, value: ReactNode, target: Step) => (
      <div className="grid gap-1 border-b border-border py-4 last:border-0 sm:grid-cols-[10rem_1fr_auto] sm:gap-4">
        <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</dt>
        <dd className="min-w-0 text-sm leading-relaxed">{value}</dd>
        <dd>
          <button
            type="button"
            className="min-h-11 text-sm font-semibold text-brand-strong underline-offset-4 hover:underline sm:min-h-0"
            onClick={() => goTo(target)}
          >
            {t('review.edit')}
            <span className="sr-only"> {label}</span>
          </button>
        </dd>
      </div>
    );
    const customLines = [
      customization.logo !== 'none' ? t(`customization.logo_${customization.logo}`) : '',
      customization.woven_label ? t('customization.wovenLabel') : '',
      customization.hang_tag ? t('customization.hangTag') : '',
      customization.custom_packaging ? t('customization.packaging') : '',
    ].filter(Boolean);
    body = (
      <div>
        <dl>
          {row(
            t('steps.contact'),
            <>
              {contact.contact_name} · {normalizePhone(contact.contact_phone)}
              {contact.contact_email ? ` · ${contact.contact_email}` : ''}
              <br />
              {[
                contact.business_name,
                contact.business_type ? t(`businessTypes.${contact.business_type}`) : '',
                contact.gst_number,
              ]
                .filter(Boolean)
                .join(' · ')}
              {contact.business_name || contact.business_type || contact.gst_number ? <br /> : null}
              {contact.city}, {contact.state}
            </>,
            'contact',
          )}
          {row(
            t('steps.products'),
            <ul className="space-y-1">
              {items.map((item) => (
                <li key={item.key} className="flex justify-between gap-4">
                  <span className="min-w-0 truncate">{item.product.name}</span>
                  <span className="shrink-0 tabular-nums">
                    {t('matrix.pieces', { count: itemTotal(item) })}
                  </span>
                </li>
              ))}
              <li className="flex justify-between gap-4 pt-1 font-semibold">
                <span>{t('matrix.total')}</span>
                <span className="tabular-nums">{t('matrix.pieces', { count: totalPieces })}</span>
              </li>
            </ul>,
            'quantities',
          )}
          {row(
            t('steps.customization'),
            <>
              {hasCustomization(customization)
                ? customLines.join(' · ') || t('review.notesOnly')
                : t('review.none')}
              {customization.notes ? (
                <span className="mt-1 block text-muted-foreground">{customization.notes}</span>
              ) : null}
              {files.length > 0 ? (
                <span className="mt-1 block text-muted-foreground">
                  {t('review.files', { count: files.length })}: {files.map((file) => file.name).join(', ')}
                </span>
              ) : null}
            </>,
            'customization',
          )}
          {row(
            t('steps.delivery'),
            <>
              {delivery.required_by_date
                ? t('review.requiredBy', { date: formatDate(delivery.required_by_date, locale, 'long') })
                : t('review.noDate')}
              {delivery.target_price ? (
                <span className="block">{t('review.targetPrice', { price: delivery.target_price })}</span>
              ) : null}
              {delivery.notes ? (
                <span className="mt-1 block text-muted-foreground">{delivery.notes}</span>
              ) : null}
            </>,
            'delivery',
          )}
        </dl>
        <label className="mt-5 flex min-h-11 cursor-pointer items-start gap-3 text-sm">
          <input
            type="checkbox"
            checked={whatsappOptIn}
            onChange={(event) => setWhatsappOptIn(event.target.checked)}
            className="mt-0.5 size-5 shrink-0 rounded border-input accent-[rgb(var(--ink-900))]"
          />
          <span>{t('review.whatsappOptIn')}</span>
        </label>
        <TurnstileBox key={attempt} locale={locale} onToken={setTurnstileToken} className="mt-5" />
        <p className="mt-5 text-xs leading-relaxed text-muted-foreground">
          {t.rich('review.consent', {
            link: (chunks) => (
              <Link href="/privacy" className="underline underline-offset-2 hover:text-foreground">
                {chunks}
              </Link>
            ),
          })}
        </p>
      </div>
    );
  }

  return (
    <form
      noValidate
      aria-labelledby={id('step-title')}
      className="relative rounded-xl border border-border bg-card p-5 text-card-foreground shadow-soft sm:p-8"
      onSubmit={(event) => {
        event.preventDefault();
        if (step === 'review') void submit();
        else next();
      }}
    >
      {/* honeypot: real people never see or fill this (lib/security/bot.ts) */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Company website
          <input
            ref={honeypot}
            type="text"
            name="company_website"
            tabIndex={-1}
            autoComplete="off"
            defaultValue=""
          />
        </label>
      </div>

      <ol className="mb-6 flex gap-1.5" aria-label={t('progress')}>
        {STEPS.map((name, index) => (
          <li
            key={name}
            aria-current={index === stepIndex ? 'step' : undefined}
            className={cn('h-1 flex-1 rounded-full', index <= stepIndex ? 'bg-brand' : 'bg-foreground/10')}
          >
            <span className="sr-only">
              {t(`steps.${name}`)}
              {index < stepIndex ? ` (${t('done')})` : ''}
            </span>
          </li>
        ))}
      </ol>
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {t('stepOf', { step: stepIndex + 1, total: STEPS.length })}
      </p>
      <h3
        id={id('step-title')}
        ref={heading}
        tabIndex={-1}
        className="mb-6 mt-1.5 scroll-mt-28 text-display-sm outline-none"
      >
        {t(`titles.${step}`)}
      </h3>

      {body}

      {errors.form ? (
        <Alert tone="danger" role="alert" className="mt-6">
          {errors.form}
        </Alert>
      ) : null}

      <div className="mt-8 flex items-center justify-between gap-3 border-t border-border pt-5">
        {stepIndex > 0 ? (
          <Button
            type="button"
            variant="ghost"
            disabled={submitting}
            onClick={() => goTo(STEPS[stepIndex - 1] ?? 'contact')}
          >
            <ChevronLeft aria-hidden="true" />
            {t('back')}
          </Button>
        ) : (
          <span />
        )}
        {step === 'review' ? (
          <Button type="submit" variant="brand" size="lg" loading={submitting}>
            {t('submit')}
          </Button>
        ) : (
          <Button type="submit" variant="default" disabled={uploading}>
            {t('next')}
            <ChevronRight aria-hidden="true" />
          </Button>
        )}
      </div>
    </form>
  );
}
