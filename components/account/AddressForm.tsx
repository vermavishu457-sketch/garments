'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { CheckboxField, PhoneField, SelectField, TextField } from '@/components/auth/fields';
import { ActionButton, ActionForm, SubmitButton } from '@/components/forms/ActionForm';
import { Button } from '@/components/ui/button';
import { deleteAddressAction, saveAddressAction, setDefaultAddressAction } from '@/lib/account/actions';
import { Link, useRouter } from '@/lib/i18n/navigation';
import { STATE_NAMES, guessStateFromPincode } from '@/lib/india/states';
import type { Tables } from '@/types/database';

/** Stored as English text (shared with checkout / admin); shown translated. */
const ADDRESS_LABELS = ['Home', 'Office', 'Shop', 'Warehouse', 'Other'] as const;

export type AddressFormValue = Pick<
  Tables<'addresses'>,
  | 'id'
  | 'label'
  | 'name'
  | 'phone'
  | 'line1'
  | 'line2'
  | 'city'
  | 'state'
  | 'pincode'
  | 'is_billing'
  | 'is_default'
>;

/** Add / edit a saved address: Indian state list, 6-digit PIN (pre-fills the state), 10-digit mobile. */
export function AddressForm({ address }: { address: AddressFormValue | null }) {
  const t = useTranslations('account');
  const locale = useLocale();
  const router = useRouter();
  const [state, setState] = useState(address?.state ?? '');
  const labels: string[] = [...ADDRESS_LABELS];
  // keep a custom label saved elsewhere (e.g. at checkout) selectable
  if (address?.label && !labels.includes(address.label)) labels.unshift(address.label);

  return (
    <ActionForm
      action={saveAddressAction}
      refresh={false}
      onSuccess={() => {
        router.push('/account/addresses');
        router.refresh();
      }}
      className="grid gap-4 sm:grid-cols-2"
    >
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="id" value={address?.id ?? ''} />
      <SelectField
        idPrefix="addr"
        name="label"
        label={t('addresses.fields.label')}
        defaultValue={address?.label ?? 'Home'}
      >
        {labels.map((label) => (
          <option key={label} value={label}>
            {t.has(`addresses.labels.${label}`) ? t(`addresses.labels.${label}`) : label}
          </option>
        ))}
      </SelectField>
      <TextField
        idPrefix="addr"
        name="name"
        required
        autoComplete="name"
        maxLength={80}
        defaultValue={address?.name ?? ''}
        label={t('addresses.fields.name')}
      />
      <PhoneField
        idPrefix="addr"
        name="phone"
        required
        defaultValue={address?.phone ?? ''}
        label={t('addresses.fields.phone')}
      />
      <TextField
        idPrefix="addr"
        name="pincode"
        required
        inputMode="numeric"
        autoComplete="postal-code"
        pattern="[1-9][0-9]{5}"
        maxLength={6}
        defaultValue={address?.pincode ?? ''}
        label={t('addresses.fields.pincode')}
        onBlur={(event) => {
          // convenience only: the customer can change the state afterwards
          const guess = guessStateFromPincode(event.target.value.trim());
          if (guess && !state) setState(guess);
        }}
      />
      <TextField
        idPrefix="addr"
        name="line1"
        required
        autoComplete="address-line1"
        maxLength={120}
        defaultValue={address?.line1 ?? ''}
        label={t('addresses.fields.line1')}
        className="sm:col-span-2"
      />
      <TextField
        idPrefix="addr"
        name="line2"
        autoComplete="address-line2"
        maxLength={120}
        defaultValue={address?.line2 ?? ''}
        label={t('addresses.fields.line2')}
        className="sm:col-span-2"
      />
      <TextField
        idPrefix="addr"
        name="city"
        required
        autoComplete="address-level2"
        maxLength={60}
        defaultValue={address?.city ?? ''}
        label={t('addresses.fields.city')}
      />
      <SelectField
        idPrefix="addr"
        name="state"
        required
        autoComplete="address-level1"
        value={state}
        onChange={(event) => setState(event.target.value)}
        label={t('addresses.fields.state')}
      >
        <option value="">{t('addresses.fields.statePlaceholder')}</option>
        {STATE_NAMES.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </SelectField>
      <CheckboxField
        idPrefix="addr"
        name="is_default"
        defaultChecked={address?.is_default ?? false}
        label={t('addresses.fields.isDefault')}
      />
      <CheckboxField
        idPrefix="addr"
        name="is_billing"
        defaultChecked={address?.is_billing ?? false}
        label={t('addresses.fields.isBilling')}
      />
      <div className="flex flex-wrap gap-3 sm:col-span-2">
        <SubmitButton variant="brand">{t('addresses.save')}</SubmitButton>
        <Button asChild variant="ghost">
          <Link href="/account/addresses">{t('addresses.cancel')}</Link>
        </Button>
      </div>
    </ActionForm>
  );
}

/** Edit / make default / delete buttons under a saved address. */
export function AddressCardActions({ id, isDefault }: { id: string; isDefault: boolean }) {
  const t = useTranslations('account');
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      <Button asChild variant="outline" size="sm" className="h-11 sm:h-9">
        <Link href={`/account/addresses?edit=${id}#address-form`}>{t('addresses.edit')}</Link>
      </Button>
      {!isDefault ? (
        <ActionButton
          variant="ghost"
          size="sm"
          className="h-11 sm:h-9"
          action={() => setDefaultAddressAction(id)}
        >
          {t('addresses.makeDefault')}
        </ActionButton>
      ) : null}
      <ActionButton
        variant="ghost"
        size="sm"
        className="h-11 text-destructive hover:bg-destructive/10 sm:h-9"
        confirm={t('addresses.deleteConfirm')}
        action={() => deleteAddressAction(id)}
      >
        {t('addresses.delete')}
      </ActionButton>
    </div>
  );
}
