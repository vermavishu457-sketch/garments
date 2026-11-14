'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { useActionFormState } from '@/components/forms/ActionForm';
import { Field, fieldAria } from '@/components/ui/field';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * Labelled inputs for <ActionForm>: the server's translated field error is shown
 * under the control and wired with aria-invalid / aria-describedby. `name` doubles
 * as the element id suffix, `idPrefix` keeps ids unique when a page has two forms.
 */
type Base = { name: string; label: ReactNode; hint?: ReactNode; className?: string; idPrefix?: string };

function useField({ name, idPrefix }: Pick<Base, 'name' | 'idPrefix'>, hint?: ReactNode) {
  const { fieldErrors } = useActionFormState();
  const id = `${idPrefix ?? 'f'}-${name}`;
  const error = fieldErrors[name]?.[0] ?? null;
  return { id, error, aria: fieldAria(id, error, hint) };
}

export function TextField({
  name,
  label,
  hint,
  className,
  idPrefix,
  ...props
}: Base & Omit<InputHTMLAttributes<HTMLInputElement>, 'name' | 'id' | 'className'>) {
  const { id, error, aria } = useField({ name, idPrefix }, hint);
  return (
    <Field id={id} label={label} hint={hint} error={error} required={props.required} className={className}>
      <Input name={name} {...aria} {...props} />
    </Field>
  );
}

/** Password input with a show / hide toggle (44px target, announced state). */
export function PasswordField({
  name,
  label,
  hint,
  className,
  idPrefix,
  showLabel,
  hideLabel,
  ...props
}: Base & { showLabel: string; hideLabel: string } & Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'name' | 'id' | 'className' | 'type'
  >) {
  const { id, error, aria } = useField({ name, idPrefix }, hint);
  const [visible, setVisible] = useState(false);
  return (
    <Field id={id} label={label} hint={hint} error={error} required={props.required} className={className}>
      <div className="relative">
        <Input name={name} type={visible ? 'text' : 'password'} className="pr-12" {...aria} {...props} />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? hideLabel : showLabel}
          aria-pressed={visible}
          disabled={props.disabled}
          className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-md text-muted-foreground hover:text-foreground disabled:opacity-50"
        >
          {visible ? (
            <EyeOff className="size-4" aria-hidden="true" />
          ) : (
            <Eye className="size-4" aria-hidden="true" />
          )}
        </button>
      </div>
    </Field>
  );
}

/** 10-digit Indian mobile with a fixed +91 prefix. */
export function PhoneField({
  name,
  label,
  hint,
  className,
  idPrefix,
  ...props
}: Base & Omit<InputHTMLAttributes<HTMLInputElement>, 'name' | 'id' | 'className' | 'type'>) {
  const { id, error, aria } = useField({ name, idPrefix }, hint);
  return (
    <Field id={id} label={label} hint={hint} error={error} required={props.required} className={className}>
      <div className="flex">
        <span
          aria-hidden="true"
          className="grid h-11 place-items-center rounded-l-md border border-r-0 border-input bg-secondary px-3 text-sm font-medium text-muted-foreground"
        >
          +91
        </span>
        <Input
          name={name}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          maxLength={16}
          className="rounded-l-none"
          {...aria}
          {...props}
        />
      </div>
    </Field>
  );
}

export function SelectField({
  name,
  label,
  hint,
  className,
  idPrefix,
  children,
  ...props
}: Base & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'name' | 'id' | 'className'>) {
  const { id, error, aria } = useField({ name, idPrefix }, hint);
  return (
    <Field id={id} label={label} hint={hint} error={error} required={props.required} className={className}>
      <NativeSelect name={name} {...aria} {...props}>
        {children}
      </NativeSelect>
    </Field>
  );
}

export function TextareaField({
  name,
  label,
  hint,
  className,
  idPrefix,
  ...props
}: Base & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'name' | 'id' | 'className'>) {
  const { id, error, aria } = useField({ name, idPrefix }, hint);
  return (
    <Field id={id} label={label} hint={hint} error={error} required={props.required} className={className}>
      <Textarea name={name} {...aria} {...props} />
    </Field>
  );
}

/** Native checkbox (posts "on"), whole row is the 44px touch target. */
export function CheckboxField({
  name,
  label,
  hint,
  className,
  idPrefix,
  ...props
}: Base & Omit<InputHTMLAttributes<HTMLInputElement>, 'name' | 'id' | 'className' | 'type'>) {
  const id = `${idPrefix ?? 'f'}-${name}`;
  return (
    <div className={cn('flex min-h-11 items-start gap-3', className)}>
      <input
        id={id}
        name={name}
        type="checkbox"
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="mt-0.5 size-5 shrink-0 rounded border-input accent-ink"
        {...props}
      />
      <div className="text-sm leading-snug">
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        {hint ? (
          <p id={`${id}-hint`} className="mt-0.5 text-xs text-muted-foreground">
            {hint}
          </p>
        ) : null}
      </div>
    </div>
  );
}
