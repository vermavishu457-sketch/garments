import { useId, type ReactNode } from 'react';
import { FieldError } from '@/components/forms/ActionForm';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { STATE_NAMES } from '@/lib/india/states';
import { cn } from '@/lib/utils';

/* Compact labelled controls for admin action forms (work in server and client components). */

function Wrap({
  id,
  label,
  hint,
  name,
  required,
  className,
  children,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  name: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('space-y-1', className)}>
      <label htmlFor={id} className="block text-xs font-semibold text-foreground">
        {label}
        {required ? (
          <span className="ml-0.5 text-brand-strong" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      <FieldError name={name} />
    </div>
  );
}

type Common = { name: string; label: string; hint?: ReactNode; required?: boolean; className?: string };

export function TextField({
  name,
  label,
  hint,
  required,
  className,
  ...props
}: Common & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'name' | 'className' | 'id'>) {
  const id = useId();
  return (
    <Wrap id={id} name={name} label={label} hint={hint} required={required} className={className}>
      <Input id={id} name={name} required={required} className="h-10" {...props} />
    </Wrap>
  );
}

export function TextareaField({
  name,
  label,
  hint,
  required,
  className,
  ...props
}: Common & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'name' | 'className' | 'id'>) {
  const id = useId();
  return (
    <Wrap id={id} name={name} label={label} hint={hint} required={required} className={className}>
      <Textarea id={id} name={name} required={required} className="min-h-[76px]" {...props} />
    </Wrap>
  );
}

export function SelectField({
  name,
  label,
  hint,
  required,
  className,
  options,
  placeholder,
  ...props
}: Common &
  Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'name' | 'className' | 'id'> & {
    options: Array<{ value: string; label: string }>;
    placeholder?: string;
  }) {
  const id = useId();
  return (
    <Wrap id={id} name={name} label={label} hint={hint} required={required} className={className}>
      <NativeSelect id={id} name={name} required={required} className="h-10" {...props}>
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
    </Wrap>
  );
}

export function CheckField({
  name,
  label,
  hint,
  defaultChecked,
}: {
  name: string;
  label: string;
  hint?: ReactNode;
  defaultChecked?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start gap-2.5">
      <input
        id={id}
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="mt-0.5 size-4 shrink-0 rounded border-input accent-[rgb(var(--ink-900))]"
      />
      <label htmlFor={id} className="text-sm leading-snug">
        {label}
        {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
      </label>
    </div>
  );
}

/** Indian delivery address fields (names match the Zod schemas in the admin actions). */
export function AddressFields({
  defaults,
}: {
  defaults?: {
    name?: string | null;
    phone?: string | null;
    line1?: string | null;
    line2?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
  } | null;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <TextField
        name="name"
        label="Contact name"
        required
        defaultValue={defaults?.name ?? ''}
        autoComplete="off"
      />
      <TextField
        name="phone"
        label="Mobile"
        required
        inputMode="tel"
        defaultValue={defaults?.phone ?? ''}
        autoComplete="off"
      />
      <TextField
        name="line1"
        label="Address line 1"
        required
        className="sm:col-span-2"
        defaultValue={defaults?.line1 ?? ''}
      />
      <TextField
        name="line2"
        label="Address line 2"
        className="sm:col-span-2"
        defaultValue={defaults?.line2 ?? ''}
      />
      <TextField name="city" label="City" required defaultValue={defaults?.city ?? ''} />
      <TextField
        name="pincode"
        label="PIN code"
        required
        inputMode="numeric"
        maxLength={6}
        defaultValue={defaults?.pincode ?? ''}
      />
      <SelectField
        name="state"
        label="State"
        required
        className="sm:col-span-2"
        placeholder="Select a state"
        defaultValue={defaults?.state ?? ''}
        options={STATE_NAMES.map((s) => ({ value: s, label: s }))}
      />
    </div>
  );
}
