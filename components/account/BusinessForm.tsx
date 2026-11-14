'use client';

import { CircleCheck } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { SelectField, TextField } from '@/components/auth/fields';
import { ActionForm, SubmitButton } from '@/components/forms/ActionForm';
import { applyForBusinessAction } from '@/lib/account/actions';
import { BUSINESS_TYPES, MONTHLY_VOLUMES } from '@/lib/account/schemas';
import { STATE_NAMES } from '@/lib/india/states';
import { validateGstin } from '@/lib/validation/patterns';

export type BusinessFormValue = {
  business_name: string | null;
  gst_number: string | null;
  pan: string | null;
  business_type: string | null;
  city: string | null;
  state: string | null;
  expected_monthly_volume: string | null;
};

/**
 * "Register as Business / Retailer". The GSTIN is checked as it is typed (format,
 * state code, checksum — the same function the server uses) and the registered
 * state + PAN are filled in from it. The server validates everything again.
 */
export function BusinessForm({ initial, reapply }: { initial: BusinessFormValue; reapply: boolean }) {
  const t = useTranslations('account');
  const locale = useLocale();
  const [gstin, setGstin] = useState(initial.gst_number ?? '');
  const [state, setState] = useState(initial.state ?? '');
  const [pan, setPan] = useState(initial.pan ?? '');
  const check = gstin.trim().length === 15 ? validateGstin(gstin) : null;

  return (
    <ActionForm action={applyForBusinessAction} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="locale" value={locale} />
      <TextField
        idPrefix="biz"
        name="business_name"
        required
        autoComplete="organization"
        maxLength={120}
        defaultValue={initial.business_name ?? ''}
        label={t('business.fields.name')}
        className="sm:col-span-2"
      />
      <div>
        <TextField
          idPrefix="biz"
          name="gst_number"
          required
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          maxLength={15}
          value={gstin}
          onChange={(event) => {
            const value = event.target.value.toUpperCase().replace(/\s/g, '');
            setGstin(value);
            const result = value.length === 15 ? validateGstin(value) : null;
            if (result?.valid) {
              if (result.stateName) setState(result.stateName);
              if (!pan) setPan(result.pan);
            }
          }}
          label={t('business.fields.gstin')}
          hint={t('business.fields.gstinHint')}
          className="[&_input]:font-mono [&_input]:uppercase [&_input]:tracking-wider"
        />
        {/* live result of the checksum check; announced politely */}
        <p aria-live="polite" className="mt-1.5 min-h-5 text-xs font-medium">
          {check?.valid ? (
            <span className="inline-flex items-center gap-1 text-emerald-800">
              <CircleCheck className="size-3.5" aria-hidden="true" />
              {check.stateName
                ? t('business.gstinValidState', { state: check.stateName })
                : t('business.gstinValid')}
            </span>
          ) : check ? (
            <span className="text-destructive">{t(`business.gstinInvalid.${check.reason}`)}</span>
          ) : null}
        </p>
      </div>
      <TextField
        idPrefix="biz"
        name="pan"
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        maxLength={10}
        value={pan}
        onChange={(event) => setPan(event.target.value.toUpperCase().replace(/\s/g, ''))}
        label={
          <>
            {t('business.fields.pan')}{' '}
            <span className="font-normal text-muted-foreground">({t('business.fields.optional')})</span>
          </>
        }
        className="[&_input]:font-mono [&_input]:uppercase [&_input]:tracking-wider"
      />
      <SelectField
        idPrefix="biz"
        name="business_type"
        required
        defaultValue={initial.business_type ?? ''}
        label={t('business.fields.type')}
      >
        <option value="">{t('business.fields.choose')}</option>
        {BUSINESS_TYPES.map((type) => (
          <option key={type} value={type}>
            {t(`business.types.${type}`)}
          </option>
        ))}
      </SelectField>
      <SelectField
        idPrefix="biz"
        name="expected_monthly_volume"
        required
        defaultValue={initial.expected_monthly_volume ?? ''}
        label={t('business.fields.volume')}
      >
        <option value="">{t('business.fields.choose')}</option>
        {MONTHLY_VOLUMES.map((volume) => (
          <option key={volume.value} value={volume.value}>
            {t(`business.volumes.${volume.key}`)}
          </option>
        ))}
      </SelectField>
      <TextField
        idPrefix="biz"
        name="city"
        required
        autoComplete="address-level2"
        maxLength={60}
        defaultValue={initial.city ?? ''}
        label={t('business.fields.city')}
      />
      <SelectField
        idPrefix="biz"
        name="state"
        required
        autoComplete="address-level1"
        value={state}
        onChange={(event) => setState(event.target.value)}
        label={t('business.fields.state')}
      >
        <option value="">{t('business.fields.choose')}</option>
        {STATE_NAMES.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </SelectField>
      <div className="sm:col-span-2">
        <p className="mb-4 text-xs leading-relaxed text-muted-foreground">{t('business.consent')}</p>
        <SubmitButton variant="brand" size="lg">
          {reapply ? t('business.resubmit') : t('business.submit')}
        </SubmitButton>
      </div>
    </ActionForm>
  );
}
