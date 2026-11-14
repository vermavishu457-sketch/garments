import { MapPin, Plus } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AddressCardActions, AddressForm } from '@/components/account/AddressForm';
import { AccountPageHeader, Section } from '@/components/account/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/misc';
import { listAddresses } from '@/lib/account/data';
import { MAX_ADDRESSES } from '@/lib/account/schemas';
import { requireUser } from '@/lib/auth/session';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { formatAddress } from '@/lib/validation/india';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: 'account' });
  return { title: t('addresses.title') };
}

/**
 * /account/addresses — saved delivery / billing addresses (own rows only, via RLS).
 * The form opens from the URL (`?new=1` or `?edit=<id>`), so it works without client state.
 */
export default async function AddressesPage({ params, searchParams }: Props) {
  const { locale: rawLocale } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const [user, query, t] = await Promise.all([requireUser(), searchParams, getTranslations('account')]);
  const addresses = await listAddresses(user.id);
  const editing = typeof query.edit === 'string' ? addresses.find((a) => a.id === query.edit) : undefined;
  const canAdd = addresses.length < MAX_ADDRESSES;
  const showForm = Boolean(editing) || (canAdd && (query.new === '1' || addresses.length === 0));

  return (
    <>
      <AccountPageHeader
        title={t('addresses.title')}
        description={t('addresses.intro')}
        action={
          canAdd && !showForm ? (
            <Button asChild variant="brand">
              <Link href="/account/addresses?new=1#address-form">
                <Plus aria-hidden="true" />
                {t('addresses.add')}
              </Link>
            </Button>
          ) : null
        }
      />

      {addresses.length > 0 ? (
        <ul className="grid gap-4 md:grid-cols-2">
          {addresses.map((address) => (
            <li key={address.id} className="rounded-xl border border-border bg-card p-5 shadow-soft">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold">
                  {t.has(`addresses.labels.${address.label}`)
                    ? t(`addresses.labels.${address.label}`)
                    : address.label}
                </p>
                {address.is_default ? <Badge variant="soft">{t('addresses.default')}</Badge> : null}
                {address.is_billing ? <Badge variant="neutral">{t('addresses.billing')}</Badge> : null}
              </div>
              <address className="mt-3 text-sm not-italic leading-relaxed">
                <p className="font-medium">{address.name}</p>
                <p className="text-muted-foreground">{formatAddress(address)}</p>
                <p className="text-muted-foreground">+91 {address.phone}</p>
              </address>
              <AddressCardActions id={address.id} isDefault={address.is_default} />
            </li>
          ))}
        </ul>
      ) : !showForm ? (
        <EmptyState icon={<MapPin aria-hidden="true" />} title={t('addresses.emptyTitle')} />
      ) : null}

      {!canAdd && !editing ? (
        <p className="mt-4 text-sm text-muted-foreground">{t('addresses.limit', { max: MAX_ADDRESSES })}</p>
      ) : null}

      {showForm ? (
        <Section
          id="address-form"
          className="mt-8"
          title={editing ? t('addresses.editTitle') : t('addresses.addTitle')}
        >
          {/* key: switching between addresses must reset the uncontrolled inputs */}
          <AddressForm key={editing?.id ?? 'new'} address={editing ?? null} />
        </Section>
      ) : null}
    </>
  );
}
