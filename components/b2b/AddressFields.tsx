'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FieldError } from '@/components/forms/ActionForm';
import { Input, NativeSelect } from '@/components/ui/input';
import { STATE_NAMES } from '@/lib/india/states';

export type AddressDefaults = {
  name?: string | null;
  phone?: string | null;
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
};
export type SavedAddress = AddressDefaults & { id: string; label: string };

type Key = keyof AddressDefaults;
const EMPTY: Record<Key, string> = {
  name: '',
  phone: '',
  line1: '',
  line2: '',
  city: '',
  state: '',
  pincode: '',
};

const fill = (source: AddressDefaults | undefined): Record<Key, string> => ({
  name: source?.name ?? '',
  phone: (source?.phone ?? '').replace(/\D/g, '').slice(-10),
  line1: source?.line1 ?? '',
  line2: source?.line2 ?? '',
  city: source?.city ?? '',
  state: source?.state && STATE_NAMES.includes(source.state) ? source.state : '',
  pincode: source?.pincode ?? '',
});

/**
 * Address inputs for <ActionForm> (accept quotation, sample request). Field names
 * are `<prefix>name`, `<prefix>line1`… so one form can hold shipping + billing.
 * Signed-in buyers can start from an address saved in their account.
 */
export function AddressFields({
  idPrefix,
  prefix = '',
  defaults,
  saved = [],
  withPhone = true,
}: {
  idPrefix: string;
  prefix?: string;
  defaults?: AddressDefaults;
  saved?: SavedAddress[];
  withPhone?: boolean;
}) {
  const t = useTranslations('b2b.address');
  const [values, setValues] = useState<Record<Key, string>>(() => ({ ...EMPTY, ...fill(defaults) }));
  const set = (key: Key) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [key]: event.target.value }));
  const id = (key: string) => `${idPrefix}-${prefix}${key}`;
  const label = (key: Key, text: string, required = true) => (
    <label htmlFor={id(key)} className="mb-1.5 block text-sm font-medium">
      {text}
      {required ? (
        <span className="ml-0.5 text-brand-strong" aria-hidden="true">
          *
        </span>
      ) : null}
    </label>
  );

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {saved.length > 0 ? (
        <div className="sm:col-span-2">
          <label htmlFor={id('saved')} className="mb-1.5 block text-sm font-medium">
            {t('saved')}
          </label>
          <NativeSelect
            id={id('saved')}
            defaultValue=""
            onChange={(event) => {
              const chosen = saved.find((address) => address.id === event.target.value);
              if (chosen) setValues(fill(chosen));
            }}
          >
            <option value="">{t('savedPlaceholder')}</option>
            {saved.map((address) => (
              <option key={address.id} value={address.id}>
                {[address.label, address.name, address.city].filter(Boolean).join(' · ')}
              </option>
            ))}
          </NativeSelect>
        </div>
      ) : null}
      <div>
        {label('name', t('name'))}
        <Input
          id={id('name')}
          name={`${prefix}name`}
          autoComplete="name"
          maxLength={80}
          required
          value={values.name}
          onChange={set('name')}
        />
        <FieldError name={`${prefix}name`} />
      </div>
      {withPhone ? (
        <div>
          {label('phone', t('phone'))}
          <Input
            id={id('phone')}
            name={`${prefix}phone`}
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            maxLength={16}
            required
            value={values.phone}
            onChange={set('phone')}
          />
          <FieldError name={`${prefix}phone`} />
        </div>
      ) : null}
      <div className="sm:col-span-2">
        {label('line1', t('line1'))}
        <Input
          id={id('line1')}
          name={`${prefix}line1`}
          autoComplete="address-line1"
          maxLength={120}
          required
          value={values.line1}
          onChange={set('line1')}
        />
        <FieldError name={`${prefix}line1`} />
      </div>
      <div className="sm:col-span-2">
        {label('line2', t('line2'), false)}
        <Input
          id={id('line2')}
          name={`${prefix}line2`}
          autoComplete="address-line2"
          maxLength={120}
          value={values.line2}
          onChange={set('line2')}
        />
      </div>
      <div>
        {label('city', t('city'))}
        <Input
          id={id('city')}
          name={`${prefix}city`}
          autoComplete="address-level2"
          maxLength={60}
          required
          value={values.city}
          onChange={set('city')}
        />
        <FieldError name={`${prefix}city`} />
      </div>
      <div>
        {label('pincode', t('pincode'))}
        <Input
          id={id('pincode')}
          name={`${prefix}pincode`}
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={6}
          required
          value={values.pincode}
          onChange={(event) =>
            setValues((current) => ({ ...current, pincode: event.target.value.replace(/\D/g, '') }))
          }
        />
        <FieldError name={`${prefix}pincode`} />
      </div>
      <div className={withPhone ? 'sm:col-span-2' : undefined}>
        {label('state', t('state'))}
        <NativeSelect
          id={id('state')}
          name={`${prefix}state`}
          autoComplete="address-level1"
          required
          value={values.state}
          onChange={set('state')}
        >
          <option value="">{t('statePlaceholder')}</option>
          {STATE_NAMES.map((state) => (
            <option key={state} value={state}>
              {state}
            </option>
          ))}
        </NativeSelect>
        <FieldError name={`${prefix}state`} />
      </div>
    </div>
  );
}
