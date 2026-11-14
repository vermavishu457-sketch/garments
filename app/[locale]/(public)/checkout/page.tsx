import { ShieldCheck, ShoppingBag } from 'lucide-react';
import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { CheckoutForm, type SavedAddress } from '@/components/checkout/CheckoutForm';
import { Button } from '@/components/ui/button';
import { Alert, EmptyState } from '@/components/ui/misc';
import { getSessionUser, isApprovedB2B } from '@/lib/auth/session';
import { paymentMethodsFor } from '@/lib/checkout/methods';
import { priceCheckout, toCheckoutSummary } from '@/lib/checkout/pricing';
import { getSiteSettings } from '@/lib/data/settings';
import { isSupabaseConfigured } from '@/lib/env';
import { pickMessages } from '@/lib/i18n/messages';
import { Link, redirect } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { noindexMetadata } from '@/lib/seo/metadata';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { normalizePhone } from '@/lib/utils';

/**
 * /checkout (retail cart) and /checkout?cart=bulk (approved B2B buyers only).
 * One page, per-visitor, never cached, never indexed. The server prices the cart
 * for the first paint; the client island only edits the address / payment method
 * and asks the server to price again (lib/checkout/pricing.ts → priceCheckout).
 */
type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ cart?: string | string[] }>;
};

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'checkout' });
  return noindexMetadata(t('meta.title'));
}

async function loadAddresses(userId: string): Promise<SavedAddress[]> {
  const { data } = await createAdminClient()
    .from('addresses')
    .select('*')
    .eq('user_id', userId)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(10);
  return (data ?? []).map((a) => ({
    id: a.id,
    label: a.label,
    name: a.name,
    phone: a.phone,
    line1: a.line1,
    line2: a.line2,
    city: a.city,
    state: a.state,
    pincode: a.pincode,
    isDefault: a.is_default,
  }));
}

export default async function CheckoutPage({ params, searchParams }: Props) {
  const [{ locale: rawLocale }, sp] = await Promise.all([params, searchParams]);
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const kind = (Array.isArray(sp.cart) ? sp.cart[0] : sp.cart) === 'bulk' ? 'bulk' : 'retail';
  const [t, tCommon] = await Promise.all([getTranslations('checkout'), getTranslations('common')]);

  const shell = (children: React.ReactNode) => (
    <div className="container py-section-sm">
      <header className="mb-8 max-w-2xl">
        <p className="eyebrow">{t(kind === 'bulk' ? 'meta.eyebrowBulk' : 'meta.eyebrow')}</p>
        <h1 className="mt-3 text-display-md">{t('meta.title')}</h1>
      </header>
      {children}
    </div>
  );

  // Demo mode: no database → no cart, no orders. Say so instead of failing.
  if (!isSupabaseConfigured || !isAdminClientConfigured()) {
    return shell(
      <Alert tone="warning" title={t('demo.title')}>
        {tCommon('demo.mode')}
        <div className="mt-4">
          <Button asChild variant="outline">
            <Link href="/products">{tCommon('browseCatalog')}</Link>
          </Button>
        </div>
      </Alert>,
    );
  }

  const user = await getSessionUser();
  // Wholesale checkout is for approved business accounts only; everyone else goes back to the cart
  // (which explains how to request a quote or apply for a business account).
  if (kind === 'bulk' && !isApprovedB2B(user)) redirect({ href: '/cart?tab=bulk', locale });

  const [settings, addresses] = await Promise.all([
    getSiteSettings(),
    user ? loadAddresses(user.id) : Promise.resolve([]),
  ]);
  const methods = paymentMethodsFor(settings, false);
  const defaultAddress = addresses.find((a) => a.isDefault) ?? addresses[0] ?? null;
  const priced = await priceCheckout({
    kind,
    user,
    pincode: defaultAddress?.pincode ?? null,
    state: defaultAddress?.state ?? null,
    paymentMethod: methods.razorpay ? 'razorpay' : methods.bank_transfer ? 'bank_transfer' : null,
  });

  if (priced.cart.lines.length === 0) {
    return shell(
      <EmptyState
        icon={<ShoppingBag aria-hidden="true" />}
        title={t('empty.title')}
        description={t('empty.text')}
        action={
          <Button asChild variant="brand">
            <Link href="/products">{tCommon('browseCatalog')}</Link>
          </Button>
        }
      />,
    );
  }

  const messages = pickMessages(await getMessages(), ['common', 'checkout']);
  return shell(
    <>
      <p className="-mt-4 mb-8 flex items-center gap-2 text-sm text-muted-foreground">
        <ShieldCheck className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
        {t(methods.razorpay ? 'meta.secure' : 'meta.secureNoGateway')}
      </p>
      <NextIntlClientProvider locale={locale} messages={messages}>
        <CheckoutForm
          kind={kind}
          initial={{
            summary: toCheckoutSummary(priced),
            address: priced.lookup ? { city: priced.lookup.city, state: priced.state } : null,
          }}
          user={
            user
              ? {
                  name: user.profile.full_name ?? '',
                  email: user.email ?? user.profile.email ?? '',
                  phone: normalizePhone(user.profile.phone ?? user.phone),
                  gstin: user.profile.gst_number ?? '',
                  businessName: user.profile.business_name ?? '',
                }
              : null
          }
          addresses={addresses}
          methods={{ razorpay: methods.razorpay, bank_transfer: methods.bank_transfer }}
          reconcileHours={settings.commerce.payment_reconcile_hours}
          bulkTerms={kind === 'bulk' ? settings.commerce.bulk_terms : ''}
        />
      </NextIntlClientProvider>
    </>,
  );
}
