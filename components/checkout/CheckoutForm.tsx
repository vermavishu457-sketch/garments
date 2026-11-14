'use client';

import { Banknote, Building2, CreditCard, Lock, MapPin, Tag, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
} from 'react';
import { trackAddPaymentInfo, trackBeginCheckout, type AnalyticsItem } from '@/components/analytics/track';
import { BotFields } from '@/components/forms/ActionForm';
import { Button } from '@/components/ui/button';
import { Field, fieldAria } from '@/components/ui/field';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { toast } from '@/components/ui/toaster';
import {
  applyCheckoutCouponAction,
  getCheckoutSummaryAction,
  placeOrderAction,
  removeCheckoutCouponAction,
  saveCheckoutContactAction,
  type SummaryResponse,
} from '@/lib/checkout/actions';
import type { CheckoutPaymentMethod } from '@/lib/checkout/calc';
import type { CheckoutSummary } from '@/lib/checkout/types';
import { STATE_NAMES } from '@/lib/india/states';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { cn, formatINR } from '@/lib/utils';
import { ShippingMethod, SummaryItems, SummaryTotals, TaxBreakup } from './SummaryParts';
import { Turnstile } from './Turnstile';
import { useRazorpay } from './useRazorpay';

export type SavedAddress = {
  id: string;
  label: string;
  name: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  pincode: string;
  isDefault: boolean;
};

type AddressFields = {
  name: string;
  phone: string;
  email: string;
  pincode: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
};

const money = (value: number) => formatINR(value, { paise: !Number.isInteger(value) });
const PIN_RE = /^[1-9][0-9]{5}$/;

function Section({
  step,
  title,
  children,
  aside,
}: {
  step: number;
  title: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-soft sm:p-6">
      <div className="mb-5 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-3 font-sans text-lg font-semibold tracking-normal">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ink text-xs font-semibold text-paper">
            {step}
          </span>
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function CheckoutForm({
  kind,
  initial,
  user,
  addresses,
  methods,
  reconcileHours,
  bulkTerms,
}: {
  kind: 'retail' | 'bulk';
  initial: SummaryResponse;
  user: { name: string; email: string; phone: string; gstin: string; businessName: string } | null;
  addresses: SavedAddress[];
  /** which online / manual methods are configured (COD comes from the live summary) */
  methods: { razorpay: boolean; bank_transfer: boolean };
  reconcileHours: number;
  bulkTerms: string;
}) {
  const t = useTranslations('checkout');
  const locale = useLocale() as Locale;
  const b2b = kind === 'bulk';
  const defaultAddress = addresses.find((a) => a.isDefault) ?? addresses[0] ?? null;

  const [summary, setSummary] = useState<CheckoutSummary>(initial.summary);
  const [addressId, setAddressId] = useState<string | null>(defaultAddress?.id ?? null);
  const [fields, setFields] = useState<AddressFields>({
    name: user?.name ?? '',
    phone: user?.phone ?? '',
    email: user?.email ?? '',
    pincode: '',
    line1: '',
    line2: '',
    city: '',
    state: '',
  });
  const [showBusiness, setShowBusiness] = useState(b2b || Boolean(user?.gstin));
  const [billingSame, setBillingSame] = useState(true);
  const [consent, setConsent] = useState(false);
  const [method, setMethod] = useState<CheckoutPaymentMethod | null>(
    methods.razorpay ? 'razorpay' : methods.bank_transfer ? 'bank_transfer' : null,
  );
  const [couponInput, setCouponInput] = useState('');
  const [couponOpen, setCouponOpen] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pinStatus, setPinStatus] = useState<'idle' | 'checking' | 'ok' | 'blocked'>('idle');
  const [captchaKey, setCaptchaKey] = useState(0);
  const [placed, setPlaced] = useState<{ payUrl: string; confirmationUrl: string } | null>(null);
  const [refreshing, startRefresh] = useTransition();
  const [placing, startPlacing] = useTransition();
  const requestId = useRef(0);
  const cityAutoFilled = useRef(true);
  const razorpay = useRazorpay({ loadFailed: t('pay.errors.load'), failed: t('pay.errors.failed') });

  // Analytics (no-ops until the visitor has accepted analytics cookies).
  const analyticsItems = useCallback(
    (): AnalyticsItem[] =>
      summary.lines.map((l) => ({
        id: l.id,
        name: l.name,
        variant: l.variantLabel,
        price: l.unitPrice,
        quantity: l.qty,
      })),
    [summary.lines],
  );
  const began = useRef(false);
  useEffect(() => {
    if (began.current) return;
    began.current = true;
    trackBeginCheckout(analyticsItems(), summary.coupon?.code);
  }, [analyticsItems, summary.coupon]);

  const saved = addressId ? (addresses.find((a) => a.id === addressId) ?? null) : null;
  const activePincode = saved ? saved.pincode : fields.pincode;
  const activeState = saved ? saved.state : fields.state;
  const activePhone = saved ? saved.phone : fields.phone;
  const codOffered = !b2b && (summary.cod.available || summary.cod.reason !== 'disabled');
  const anyMethod = methods.razorpay || methods.bank_transfer || summary.cod.available;
  const error = (name: string) => fieldErrors[name]?.[0] ?? null;

  /** Re-price on the server. `overrides` carry values that React state has not committed yet. */
  const refresh = useCallback(
    (
      overrides: {
        pincode?: string;
        state?: string | null;
        method?: CheckoutPaymentMethod | null;
        fill?: boolean;
      } = {},
    ) => {
      const id = ++requestId.current;
      const pincode = overrides.pincode ?? activePincode;
      const state = overrides.state === undefined ? activeState : overrides.state;
      const paymentMethod = overrides.method === undefined ? method : overrides.method;
      if (overrides.fill) setPinStatus('checking');
      startRefresh(async () => {
        const result = await getCheckoutSummaryAction({
          kind,
          pincode: PIN_RE.test(pincode) ? pincode : undefined,
          state: state || undefined,
          paymentMethod,
          phone: activePhone,
          email: fields.email,
        }).catch(() => null);
        if (id !== requestId.current) return; // a newer request is on its way
        if (!result?.ok) {
          if (overrides.fill) setPinStatus('idle');
          if (result) toast.error(result.error);
          return;
        }
        const next = result.data.summary;
        setSummary(next);
        if (next.paymentMethod !== paymentMethod) setMethod(next.paymentMethod);
        if (overrides.fill) {
          const found = result.data.address;
          // "We deliver here" is only claimed for a PIN code we could actually place on the map.
          setPinStatus(!next.shipping.serviceable ? 'blocked' : found?.state ? 'ok' : 'idle');
          if (found) {
            setFields((current) => ({
              ...current,
              state: found.state ?? current.state,
              city: found.city && (cityAutoFilled.current || !current.city) ? found.city : current.city,
            }));
            setFieldErrors((current) => ({ ...current, pincode: [], state: [], city: [] }));
          }
        } else if (next.tax.placeOfSupply && !saved && next.tax.placeOfSupply !== state) {
          // the PIN lookup is authoritative for the state
          setFields((current) => ({ ...current, state: next.tax.placeOfSupply ?? current.state }));
        }
      });
    },
    [activePincode, activeState, activePhone, fields.email, kind, method, saved],
  );

  const set = (key: keyof AddressFields) => (value: string) => {
    setFields((current) => ({ ...current, [key]: value }));
    if (fieldErrors[key]?.length) setFieldErrors((current) => ({ ...current, [key]: [] }));
  };

  function onPincode(raw: string) {
    const pincode = raw.replace(/\D/g, '').slice(0, 6);
    set('pincode')(pincode);
    if (PIN_RE.test(pincode)) refresh({ pincode, state: null, fill: true });
    else setPinStatus('idle');
  }

  function chooseAddress(id: string | null) {
    setAddressId(id);
    setPinStatus('idle');
    const address = id ? addresses.find((a) => a.id === id) : null;
    if (address) refresh({ pincode: address.pincode, state: address.state });
    else refresh({ pincode: fields.pincode, state: fields.state || null });
  }

  function chooseMethod(next: CheckoutPaymentMethod) {
    setMethod(next);
    trackAddPaymentInfo(analyticsItems(), next);
    refresh({ method: next });
  }

  function saveContact(nextConsent: boolean) {
    void saveCheckoutContactAction({
      kind,
      consent: nextConsent,
      email: fields.email || null,
      phone: activePhone || null,
    }).catch(() => undefined);
  }

  function applyCoupon() {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    startRefresh(async () => {
      const result = await applyCheckoutCouponAction({
        kind,
        code,
        pincode: PIN_RE.test(activePincode) ? activePincode : undefined,
        state: activeState || undefined,
        paymentMethod: method,
        phone: activePhone,
        email: fields.email,
      }).catch(() => null);
      if (!result?.ok) {
        toast.error(result ? result.error : t('errors.generic'));
        return;
      }
      requestId.current++;
      setSummary(result.data.summary);
      setCouponInput('');
      setCouponOpen(false);
      if (result.message) toast.success(result.message);
    });
  }

  function removeCoupon() {
    startRefresh(async () => {
      const result = await removeCheckoutCouponAction({
        kind,
        pincode: PIN_RE.test(activePincode) ? activePincode : undefined,
        state: activeState || undefined,
        paymentMethod: method,
        phone: activePhone,
        email: fields.email,
      }).catch(() => null);
      if (result?.ok) {
        requestId.current++;
        setSummary(result.data.summary);
      }
    });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (placing || placed) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    setFormError(null);
    startPlacing(async () => {
      const result = await placeOrderAction(formData).catch(() => null);
      if (!result) {
        setFormError(t('errors.generic'));
        return;
      }
      if (!result.ok) {
        const errors = result.fieldErrors ?? {};
        setFieldErrors(errors);
        setFormError(result.error);
        setCaptchaKey((key) => key + 1);
        toast.error(result.error);
        if (errors.expected_total) refresh();
        const first = Object.keys(errors).find((name) => errors[name]?.length);
        if (first) form.querySelector<HTMLElement>(`[name="${CSS.escape(first)}"]`)?.focus();
        return;
      }
      const order = result.data;
      setPlaced({ payUrl: order.payUrl, confirmationUrl: order.confirmationUrl });
      if (result.message) toast.success(result.message);
      if (order.next === 'razorpay' && order.razorpay) {
        // Closing Razorpay without paying keeps the order: the pay page lets them retry or switch method.
        await razorpay.pay(order.razorpay, { onDismiss: () => razorpay.go(order.payUrl) });
        return;
      }
      razorpay.go(order.next === 'pay' ? order.payUrl : order.confirmationUrl);
    });
  }

  const blocker = summary.blockers[0] ?? null;
  const busy = placing || Boolean(placed);
  const canPlace = !blocker && Boolean(method) && anyMethod && !refreshing;
  const payLabel =
    method === 'cod'
      ? t('place.cod', { amount: money(summary.total) })
      : method === 'bank_transfer'
        ? t('place.bank')
        : b2b && summary.advanceDue < summary.total
          ? t('place.advance', { amount: money(summary.payNow) })
          : t('place.pay', { amount: money(summary.payNow || summary.total) });

  // Rendered twice (phone accordion + desktop sidebar), so ids are scoped.
  const couponBox = (scope: 'm' | 'd') => (
    <div className="border-t border-border pt-4">
      {summary.coupon ? (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-emerald-50 px-3 py-2.5 text-sm text-emerald-950">
          <span className="flex items-center gap-2 font-medium">
            <Tag className="size-4" aria-hidden="true" />
            {summary.coupon.freeShipping
              ? t('coupon.freeShipping', { code: summary.coupon.code })
              : t('coupon.saving', { code: summary.coupon.code, amount: money(summary.coupon.discount) })}
          </span>
          <button
            type="button"
            onClick={removeCoupon}
            disabled={busy}
            aria-label={t('coupon.remove')}
            className="grid size-9 place-items-center rounded-md hover:bg-emerald-100"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <>
          {summary.couponError && summary.couponCode ? (
            <div className="mb-3 flex items-start justify-between gap-3 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-950">
              <span>
                <span className="font-semibold">{summary.couponCode}:</span>{' '}
                {t(`coupon.errors.${summary.couponError}`)}
              </span>
              <button type="button" onClick={removeCoupon} className="shrink-0 font-semibold underline">
                {t('coupon.remove')}
              </button>
            </div>
          ) : null}
          {couponOpen ? (
            <div className="flex gap-2">
              <label htmlFor={`coupon-code-${scope}`} className="sr-only">
                {t('coupon.label')}
              </label>
              <Input
                id={`coupon-code-${scope}`}
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyCoupon();
                  }
                }}
                placeholder={t('coupon.placeholder')}
                autoComplete="off"
                autoCapitalize="characters"
                maxLength={30}
                className="uppercase"
              />
              <Button
                type="button"
                variant="outline"
                onClick={applyCoupon}
                loading={refreshing}
                disabled={busy || !couponInput.trim()}
              >
                {t('coupon.apply')}
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setCouponOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand-strong underline-offset-4 hover:underline"
            >
              <Tag className="size-4" aria-hidden="true" />
              {t('coupon.have')}
            </button>
          )}
        </>
      )}
    </div>
  );

  const summaryPanel = (scope: 'm' | 'd') => (
    <div className="space-y-4">
      <SummaryItems summary={summary} />
      {couponBox(scope)}
      <div className={cn('border-t border-border pt-4 transition-opacity', refreshing && 'opacity-60')}>
        <SummaryTotals summary={summary} />
      </div>
    </div>
  );

  const methodCard = (
    value: CheckoutPaymentMethod,
    icon: ReactNode,
    title: string,
    description: string,
    disabledReason?: string | null,
  ) => {
    const disabled = Boolean(disabledReason) || busy;
    return (
      <label
        key={value}
        className={cn(
          'flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors',
          method === value ? 'border-ink bg-paper-100/60' : 'border-border hover:border-foreground/40',
          disabledReason && 'cursor-not-allowed opacity-60',
        )}
      >
        <input
          type="radio"
          name="payment_method"
          value={value}
          checked={method === value}
          disabled={disabled}
          onChange={() => chooseMethod(value)}
          className="mt-1 size-4 shrink-0 accent-ink"
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 font-semibold">
            {icon}
            {title}
          </span>
          <span className="mt-0.5 block text-sm text-muted-foreground">{disabledReason ?? description}</span>
        </span>
      </label>
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-10">
      <BotFields />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="expected_total" value={summary.total} />
      {billingSame ? <input type="hidden" name="billing_same" value="on" /> : null}
      {consent ? <input type="hidden" name="reminder_consent" value="on" /> : null}

      {/* Phones: the order summary is one tap away at the top, collapsed so the form starts above the fold. */}
      <details className="rounded-xl border border-border bg-card shadow-soft lg:hidden">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-5 font-semibold [&::-webkit-details-marker]:hidden">
          <span>{t('summary.toggle', { count: summary.itemCount })}</span>
          <span className="tabular-nums">{money(summary.total)}</span>
        </summary>
        <div className="border-t border-border p-5">{summaryPanel('m')}</div>
      </details>

      <div className="min-w-0 space-y-6">
        {/* 1 · contact + address */}
        <Section
          step={1}
          title={t('steps.address')}
          aside={
            user ? null : (
              <Link
                href="/login?next=/checkout"
                className="text-sm font-semibold text-brand-strong hover:underline"
              >
                {t('contact.signIn')}
              </Link>
            )
          }
        >
          {addresses.length > 0 ? (
            <fieldset className="mb-5 grid gap-3 sm:grid-cols-2">
              <legend className="sr-only">{t('address.saved')}</legend>
              {addresses.map((address) => (
                <label
                  key={address.id}
                  className={cn(
                    'flex cursor-pointer gap-3 rounded-lg border p-4 text-sm transition-colors',
                    addressId === address.id
                      ? 'border-ink bg-paper-100/60'
                      : 'border-border hover:border-foreground/40',
                  )}
                >
                  <input
                    type="radio"
                    name="address_choice"
                    checked={addressId === address.id}
                    onChange={() => chooseAddress(address.id)}
                    disabled={busy}
                    className="mt-1 size-4 shrink-0 accent-ink"
                  />
                  <span className="min-w-0">
                    <span className="block font-semibold">
                      {address.name}{' '}
                      <span className="font-normal text-muted-foreground">· {address.label}</span>
                    </span>
                    <span className="block text-muted-foreground">
                      {[address.line1, address.line2, address.city].filter(Boolean).join(', ')}
                    </span>
                    <span className="block text-muted-foreground">
                      {address.state} {address.pincode} · {address.phone}
                    </span>
                  </span>
                </label>
              ))}
              <label
                className={cn(
                  'flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border p-4 text-sm font-semibold transition-colors',
                  addressId === null ? 'border-ink bg-paper-100/60' : 'border-dashed border-border',
                )}
              >
                <input
                  type="radio"
                  name="address_choice"
                  checked={addressId === null}
                  onChange={() => chooseAddress(null)}
                  disabled={busy}
                  className="size-4 shrink-0 accent-ink"
                />
                <MapPin className="size-4" aria-hidden="true" />
                {t('address.new')}
              </label>
            </fieldset>
          ) : null}

          {saved ? (
            <>
              {/* The server re-reads a saved address from the database; these only satisfy validation. */}
              <input type="hidden" name="address_id" value={saved.id} />
              <input type="hidden" name="name" value={saved.name} />
              <input type="hidden" name="phone" value={saved.phone} />
              <input type="hidden" name="line1" value={saved.line1} />
              <input type="hidden" name="line2" value={saved.line2 ?? ''} />
              <input type="hidden" name="city" value={saved.city} />
              <input type="hidden" name="state" value={saved.state} />
              <input type="hidden" name="pincode" value={saved.pincode} />
              <Field
                id="co-email"
                label={t('fields.email')}
                hint={t('fields.emailHint')}
                error={error('email')}
              >
                <Input
                  {...fieldAria('co-email', error('email'), true)}
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={fields.email}
                  onChange={(e) => set('email')(e.target.value)}
                  onBlur={() => consent && saveContact(true)}
                  disabled={busy}
                />
              </Field>
            </>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="co-name" label={t('fields.name')} required error={error('name')}>
                <Input
                  {...fieldAria('co-name', error('name'))}
                  name="name"
                  autoComplete="name"
                  value={fields.name}
                  onChange={(e) => set('name')(e.target.value)}
                  disabled={busy}
                  required
                />
              </Field>
              <Field
                id="co-phone"
                label={t('fields.phone')}
                required
                hint={t('fields.phoneHint')}
                error={error('phone')}
              >
                <Input
                  {...fieldAria('co-phone', error('phone'), true)}
                  name="phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  maxLength={14}
                  value={fields.phone}
                  onChange={(e) => set('phone')(e.target.value)}
                  onBlur={() => consent && saveContact(true)}
                  disabled={busy}
                  required
                />
              </Field>
              <Field
                id="co-email"
                label={t('fields.email')}
                hint={t('fields.emailHint')}
                error={error('email')}
                className="sm:col-span-2"
              >
                <Input
                  {...fieldAria('co-email', error('email'), true)}
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={fields.email}
                  onChange={(e) => set('email')(e.target.value)}
                  onBlur={() => consent && saveContact(true)}
                  disabled={busy}
                />
              </Field>
              <Field
                id="co-pincode"
                label={t('fields.pincode')}
                required
                error={error('pincode') ?? (pinStatus === 'blocked' ? t('errors.unserviceable') : null)}
                hint={
                  pinStatus === 'checking'
                    ? t('fields.pincodeChecking')
                    : pinStatus === 'ok'
                      ? t('fields.pincodeOk')
                      : t('fields.pincodeHint')
                }
              >
                <Input
                  {...fieldAria(
                    'co-pincode',
                    error('pincode') ?? (pinStatus === 'blocked' ? 'blocked' : null),
                    true,
                  )}
                  name="pincode"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  maxLength={6}
                  value={fields.pincode}
                  onChange={(e) => onPincode(e.target.value)}
                  disabled={busy}
                  required
                />
              </Field>
              <Field id="co-state" label={t('fields.state')} required error={error('state')}>
                <NativeSelect
                  {...fieldAria('co-state', error('state'))}
                  name="state"
                  autoComplete="address-level1"
                  value={fields.state}
                  onChange={(e) => {
                    set('state')(e.target.value);
                    refresh({ state: e.target.value || null });
                  }}
                  disabled={busy}
                  required
                >
                  <option value="">{t('fields.statePlaceholder')}</option>
                  {STATE_NAMES.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field
                id="co-line1"
                label={t('fields.line1')}
                required
                error={error('line1')}
                className="sm:col-span-2"
              >
                <Input
                  {...fieldAria('co-line1', error('line1'))}
                  name="line1"
                  autoComplete="address-line1"
                  value={fields.line1}
                  onChange={(e) => set('line1')(e.target.value)}
                  disabled={busy}
                  required
                />
              </Field>
              <Field id="co-line2" label={t('fields.line2')} error={error('line2')}>
                <Input
                  {...fieldAria('co-line2', error('line2'))}
                  name="line2"
                  autoComplete="address-line2"
                  value={fields.line2}
                  onChange={(e) => set('line2')(e.target.value)}
                  disabled={busy}
                />
              </Field>
              <Field id="co-city" label={t('fields.city')} required error={error('city')}>
                <Input
                  {...fieldAria('co-city', error('city'))}
                  name="city"
                  autoComplete="address-level2"
                  value={fields.city}
                  onChange={(e) => {
                    cityAutoFilled.current = false;
                    set('city')(e.target.value);
                  }}
                  disabled={busy}
                  required
                />
              </Field>
            </div>
          )}

          <div className="mt-5 space-y-4 border-t border-border pt-5">
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
              <input
                type="checkbox"
                checked={showBusiness}
                onChange={(e) => setShowBusiness(e.target.checked)}
                disabled={busy}
                className="size-5 shrink-0 rounded accent-ink"
              />
              {t('business.toggle')}
            </label>
            {showBusiness ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="co-business" label={t('business.name')} error={error('business_name')}>
                  <Input
                    {...fieldAria('co-business', error('business_name'))}
                    name="business_name"
                    autoComplete="organization"
                    defaultValue={user?.businessName ?? ''}
                    disabled={busy}
                  />
                </Field>
                <Field
                  id="co-gstin"
                  label={t('business.gstin')}
                  hint={t('business.gstinHint')}
                  error={error('gstin')}
                >
                  <Input
                    {...fieldAria('co-gstin', error('gstin'), true)}
                    name="gstin"
                    autoComplete="off"
                    autoCapitalize="characters"
                    maxLength={15}
                    defaultValue={user?.gstin ?? ''}
                    disabled={busy}
                    className="uppercase"
                  />
                </Field>
              </div>
            ) : null}

            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
              <input
                type="checkbox"
                checked={billingSame}
                onChange={(e) => setBillingSame(e.target.checked)}
                disabled={busy}
                className="size-5 shrink-0 rounded accent-ink"
              />
              {t('billing.same')}
            </label>
            {!billingSame ? (
              <fieldset className="grid gap-4 sm:grid-cols-2">
                <legend className="mb-3 text-sm font-semibold">{t('billing.title')}</legend>
                <Field
                  id="co-bname"
                  label={t('billing.name')}
                  required
                  error={error('billing_name')}
                  className="sm:col-span-2"
                >
                  <Input
                    {...fieldAria('co-bname', error('billing_name'))}
                    name="billing_name"
                    disabled={busy}
                    required
                  />
                </Field>
                <Field
                  id="co-bline1"
                  label={t('fields.line1')}
                  required
                  error={error('billing_line1')}
                  className="sm:col-span-2"
                >
                  <Input
                    {...fieldAria('co-bline1', error('billing_line1'))}
                    name="billing_line1"
                    disabled={busy}
                    required
                  />
                </Field>
                <Field id="co-bline2" label={t('fields.line2')} error={error('billing_line2')}>
                  <Input
                    {...fieldAria('co-bline2', error('billing_line2'))}
                    name="billing_line2"
                    disabled={busy}
                  />
                </Field>
                <Field id="co-bcity" label={t('fields.city')} required error={error('billing_city')}>
                  <Input
                    {...fieldAria('co-bcity', error('billing_city'))}
                    name="billing_city"
                    disabled={busy}
                    required
                  />
                </Field>
                <Field id="co-bstate" label={t('fields.state')} required error={error('billing_state')}>
                  <NativeSelect
                    {...fieldAria('co-bstate', error('billing_state'))}
                    name="billing_state"
                    defaultValue=""
                    disabled={busy}
                    required
                  >
                    <option value="">{t('fields.statePlaceholder')}</option>
                    {STATE_NAMES.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field id="co-bpincode" label={t('fields.pincode')} required error={error('billing_pincode')}>
                  <Input
                    {...fieldAria('co-bpincode', error('billing_pincode'))}
                    name="billing_pincode"
                    inputMode="numeric"
                    maxLength={6}
                    disabled={busy}
                    required
                  />
                </Field>
              </fieldset>
            ) : null}
          </div>
        </Section>

        {/* 2 · shipping */}
        <Section step={2} title={t('steps.shipping')}>
          <ShippingMethod summary={summary} />
        </Section>

        {/* 3 · payment */}
        <Section step={3} title={t('steps.payment')}>
          {!anyMethod ? (
            <Alert tone="warning" title={t('payment.noneTitle')}>
              {t('payment.noneText')}
            </Alert>
          ) : (
            <div className="grid gap-3" role="radiogroup" aria-label={t('steps.payment')}>
              {methods.razorpay
                ? methodCard(
                    'razorpay',
                    <CreditCard className="size-4" aria-hidden="true" />,
                    t('payment.online'),
                    t(b2b ? 'payment.onlineTextB2b' : 'payment.onlineText'),
                  )
                : null}
              {methods.bank_transfer
                ? methodCard(
                    'bank_transfer',
                    <Building2 className="size-4" aria-hidden="true" />,
                    t('payment.bank'),
                    t('payment.bankText', { hours: reconcileHours }),
                  )
                : null}
              {codOffered
                ? methodCard(
                    'cod',
                    <Banknote className="size-4" aria-hidden="true" />,
                    summary.cod.available && summary.cod.fee > 0
                      ? t('payment.codWithFee', { fee: money(summary.cod.fee) })
                      : t('payment.cod'),
                    t('payment.codText'),
                    summary.cod.available ? null : t(`payment.codBlocked.${summary.cod.reason ?? 'pincode'}`),
                  )
                : null}
            </div>
          )}
          {error('payment_method') ? (
            <p role="alert" className="mt-2 text-xs font-medium text-destructive">
              {error('payment_method')}
            </p>
          ) : null}
        </Section>

        {/* 4 · review */}
        <Section step={4} title={t('steps.review')}>
          <div className="space-y-5">
            <TaxBreakup summary={summary} />

            <Field id="co-notes" label={t('fields.notes')} error={error('notes')}>
              <Textarea
                {...fieldAria('co-notes', error('notes'))}
                name="notes"
                maxLength={500}
                rows={2}
                className="min-h-[72px]"
                disabled={busy}
              />
            </Field>

            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => {
                  setConsent(e.target.checked);
                  saveContact(e.target.checked);
                }}
                disabled={busy}
                className="mt-0.5 size-5 shrink-0 rounded accent-ink"
              />
              <span className="text-muted-foreground">{t('consent.reminder')}</span>
            </label>

            {b2b && bulkTerms ? <p className="text-xs text-muted-foreground">{bulkTerms}</p> : null}

            {blocker ? (
              <Alert tone="warning" role="alert">
                {t(`blockers.${blocker}`)}{' '}
                <Link href={b2b ? '/cart?tab=bulk' : '/cart'} className="font-semibold underline">
                  {t('blockers.backToCart')}
                </Link>
              </Alert>
            ) : null}
            {formError ? (
              <Alert tone="danger" role="alert">
                {formError}
              </Alert>
            ) : null}
            {razorpay.error ? (
              <Alert tone="danger" role="alert">
                {razorpay.error}
              </Alert>
            ) : null}
            {razorpay.phase === 'confirming' ? (
              <Alert tone="info" role="status" title={t('pay.confirmingTitle')}>
                {t('pay.confirmingText')}
              </Alert>
            ) : null}
            {razorpay.phase === 'timeout' && placed ? (
              <Alert tone="warning" role="status" title={t('pay.timeoutTitle')}>
                {t('pay.timeoutText')}{' '}
                <Link href={placed.confirmationUrl} className="font-semibold underline">
                  {t('pay.viewOrder')}
                </Link>
              </Alert>
            ) : null}

            <Turnstile key={captchaKey} />

            <div>
              <Button
                type="submit"
                variant="brand"
                size="xl"
                className="w-full"
                loading={placing || razorpay.phase === 'opening' || razorpay.phase === 'confirming'}
                disabled={!canPlace || Boolean(placed)}
              >
                <Lock aria-hidden="true" />
                {payLabel}
              </Button>
              <p className="mt-3 text-center text-xs text-muted-foreground">
                {method === 'razorpay' ? t('place.secureNote') : t('place.reviewNote')}
              </p>
            </div>
          </div>
        </Section>
      </div>

      {/* Desktop: sticky summary. */}
      <aside className="hidden lg:block">
        <div className="sticky top-28 rounded-xl border border-border bg-card p-6 shadow-soft">
          <h2 className="mb-4 font-sans text-lg font-semibold tracking-normal">{t('summary.title')}</h2>
          {summaryPanel('d')}
        </div>
      </aside>
    </form>
  );
}
