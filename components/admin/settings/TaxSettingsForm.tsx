'use client';

import { useState } from 'react';
import { ActionForm, FieldError, FormError, SubmitButton } from '@/components/forms/ActionForm';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect } from '@/components/ui/input';
import { INDIAN_STATES, stateNameOfCode } from '@/lib/india/states';
import { saveTaxSettings } from '@/lib/admin/settings/actions';

export type TaxValues = {
  legal_name: string;
  state: string;
  gstin: string;
  pan: string;
  invoice_prefix: string;
  proforma_prefix: string;
  credit_note_prefix: string;
};

export function TaxSettingsForm({
  values,
  year,
  disabled,
}: {
  values: TaxValues;
  year: number;
  disabled: boolean;
}) {
  const [gstin, setGstin] = useState(values.gstin);
  const [state, setState] = useState(values.state);
  const [prefixes, setPrefixes] = useState({
    invoice_prefix: values.invoice_prefix,
    proforma_prefix: values.proforma_prefix,
    credit_note_prefix: values.credit_note_prefix,
  });
  // the first two digits of a GSTIN are the state code: help the user keep both in step
  const gstState = gstin.length >= 2 ? stateNameOfCode(gstin.slice(0, 2)) : null;
  const mismatch = gstState !== null && state !== '' && gstState !== state;

  return (
    <ActionForm action={saveTaxSettings} className="space-y-6">
      <FormError />
      <div className="grid gap-x-5 gap-y-4 md:grid-cols-2">
        <Field id="tax-legal-name" label="Legal name (as on the GST certificate)" required>
          <Input id="tax-legal-name" name="legal_name" defaultValue={values.legal_name} maxLength={160} />
          <FieldError name="legal_name" />
        </Field>
        <Field
          id="tax-state"
          label="State of registration"
          required
          hint="Orders delivered inside this state are charged CGST + SGST; all other states IGST."
        >
          <NativeSelect
            id="tax-state"
            name="state"
            value={state}
            onChange={(event) => setState(event.target.value)}
          >
            <option value="">Select a state…</option>
            {INDIAN_STATES.map((item) => (
              <option key={item.code} value={item.name}>
                {item.name} ({item.code})
              </option>
            ))}
          </NativeSelect>
          <FieldError name="state" />
        </Field>
        <Field
          id="tax-gstin"
          label="GSTIN"
          hint={
            mismatch
              ? undefined
              : gstState
                ? `State code ${gstin.slice(0, 2)} = ${gstState}`
                : 'Leave empty only if you are not registered yet: invoices will then carry no GSTIN.'
          }
          error={mismatch ? `This GSTIN belongs to ${gstState}, but the state above is ${state}.` : null}
        >
          <Input
            id="tax-gstin"
            name="gstin"
            value={gstin}
            onChange={(event) =>
              setGstin(
                event.target.value
                  .toUpperCase()
                  .replace(/[^0-9A-Z]/g, '')
                  .slice(0, 15),
              )
            }
            placeholder="22AAAAA0000A1Z5"
            className="font-mono"
            autoComplete="off"
            spellCheck={false}
          />
          <FieldError name="gstin" />
        </Field>
        <Field id="tax-pan" label="PAN" hint="Characters 3–12 of the GSTIN.">
          <Input
            id="tax-pan"
            name="pan"
            defaultValue={values.pan}
            maxLength={10}
            className="font-mono uppercase"
            autoComplete="off"
            spellCheck={false}
          />
          <FieldError name="pan" />
        </Field>
      </div>

      <fieldset className="border-t border-border pt-5">
        <legend className="sr-only">Document number prefixes</legend>
        <h3 className="font-sans text-sm font-semibold">Document number prefixes</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Numbers run in an unbroken series per calendar year. Changing a prefix affects only documents issued
          from now on; numbers already issued never change.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {(
            [
              ['invoice_prefix', 'Tax invoice'],
              ['proforma_prefix', 'Proforma invoice'],
              ['credit_note_prefix', 'Credit note'],
            ] as const
          ).map(([name, label]) => (
            <Field
              key={name}
              id={`tax-${name}`}
              label={label}
              hint={`Next: ${prefixes[name] || '…'}-${year}-…`}
            >
              <Input
                id={`tax-${name}`}
                name={name}
                value={prefixes[name]}
                onChange={(event) =>
                  setPrefixes((current) => ({
                    ...current,
                    [name]: event.target.value
                      .toUpperCase()
                      .replace(/[^0-9A-Z]/g, '')
                      .slice(0, 8),
                  }))
                }
                className="font-mono"
                autoComplete="off"
                spellCheck={false}
              />
              <FieldError name={name} />
            </Field>
          ))}
        </div>
      </fieldset>

      <SubmitButton variant="brand" disabled={disabled}>
        Save tax settings
      </SubmitButton>
    </ActionForm>
  );
}
