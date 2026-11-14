import { FieldError } from '@/components/forms/ActionForm';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect } from '@/components/ui/input';
import { CREDIT_TERMS, creditTermsLabel } from '@/lib/admin/customers';

/** Credit limit + payment terms inputs, shared by the approval form and the credit editor. */
export function CreditFields({
  idPrefix,
  limit = 0,
  terms = 0,
}: {
  idPrefix: string;
  limit?: number;
  terms?: number;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field id={`${idPrefix}-limit`} label="Credit limit (₹)" hint="0 = no credit">
        <Input
          id={`${idPrefix}-limit`}
          name="credit_limit"
          type="number"
          inputMode="decimal"
          min={0}
          step="1"
          defaultValue={limit}
        />
        <FieldError name="credit_limit" />
      </Field>
      <Field id={`${idPrefix}-terms`} label="Payment terms">
        <NativeSelect id={`${idPrefix}-terms`} name="credit_terms_days" defaultValue={String(terms)}>
          {CREDIT_TERMS.map((days) => (
            <option key={days} value={days}>
              {creditTermsLabel(days)}
            </option>
          ))}
        </NativeSelect>
        <FieldError name="credit_terms_days" />
      </Field>
    </div>
  );
}
