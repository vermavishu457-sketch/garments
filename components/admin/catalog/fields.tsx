'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useState, useTransition, type ReactNode } from 'react';
import { Switch } from '@/components/ui/controls';
import { Field, fieldAria } from '@/components/ui/field';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { toast } from '@/components/ui/toaster';
import { cn, type ActionResult } from '@/lib/utils';

/* Small form kit for the catalog editors (controlled inputs + server-side field errors). */

export type FieldErrors = Record<string, string[]>;

/**
 * Run a server action that takes the editor's JSON payload: pending state, toast,
 * field errors from Zod, and a refresh so server-rendered data is current.
 */
export function useSave() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<FieldErrors>({});

  const run = useCallback(
    <T,>(
      action: () => Promise<ActionResult<T>>,
      options: {
        onSuccess?: (data: T) => void;
        onError?: (fieldErrors: FieldErrors) => void;
        redirectTo?: (data: T) => string | null;
        refresh?: boolean;
      } = {},
    ) => {
      startTransition(async () => {
        let result: ActionResult<T>;
        try {
          result = await action();
        } catch {
          result = { ok: false, error: 'Something went wrong. Please try again.' };
        }
        if (!result.ok) {
          setErrors(result.fieldErrors ?? {});
          toast.error(result.error);
          options.onError?.(result.fieldErrors ?? {});
          return;
        }
        setErrors({});
        if (result.message) toast.success(result.message);
        options.onSuccess?.(result.data);
        const target = options.redirectTo?.(result.data);
        if (target) router.push(target);
        else if (options.refresh !== false) router.refresh();
      });
    },
    [router],
  );
  return { pending, errors, setErrors, run };
}

type BaseProps = {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  className?: string;
};

export function TextField({
  id,
  label,
  hint,
  error,
  required,
  className,
  value,
  onChange,
  max,
  ...input
}: BaseProps & {
  value: string;
  onChange: (value: string) => void;
  /** shows a live character counter */
  max?: number;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'id' | 'max'>) {
  return (
    <Field
      id={id}
      label={label}
      hint={max ? <CharCount value={value} max={max} hint={hint} /> : hint}
      error={error}
      required={required}
      className={className}
    >
      <Input
        {...fieldAria(id, error, hint ?? max)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        {...input}
      />
    </Field>
  );
}

export function TextAreaField({
  id,
  label,
  hint,
  error,
  required,
  className,
  value,
  onChange,
  max,
  rows = 3,
  ...input
}: BaseProps & {
  value: string;
  onChange: (value: string) => void;
  max?: number;
  rows?: number;
} & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange' | 'id' | 'rows'>) {
  return (
    <Field
      id={id}
      label={label}
      hint={max ? <CharCount value={value} max={max} hint={hint} /> : hint}
      error={error}
      required={required}
      className={className}
    >
      <Textarea
        {...fieldAria(id, error, hint ?? max)}
        value={value}
        rows={rows}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-0"
        {...input}
      />
    </Field>
  );
}

export function SelectField({
  id,
  label,
  hint,
  error,
  required,
  className,
  value,
  onChange,
  children,
}: BaseProps & { value: string; onChange: (value: string) => void; children: ReactNode }) {
  return (
    <Field id={id} label={label} hint={hint} error={error} required={required} className={className}>
      <NativeSelect
        {...fieldAria(id, error, hint)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {children}
      </NativeSelect>
    </Field>
  );
}

/** Switch with a label and a one-line explanation of what turning it on does. */
export function ToggleField({
  id,
  label,
  description,
  checked,
  onChange,
  className,
}: {
  id: string;
  label: ReactNode;
  description?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex items-start justify-between gap-4 rounded-lg border border-border p-3.5',
        className,
      )}
    >
      <div className="min-w-0">
        <label htmlFor={id} className="block text-sm font-medium">
          {label}
        </label>
        {description ? (
          <p id={`${id}-hint`} className="mt-0.5 text-xs text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        aria-describedby={description ? `${id}-hint` : undefined}
      />
    </div>
  );
}

/** "42 / 60" counter that turns amber past the recommended length (a guide, not a hard limit). */
export function CharCount({ value, max, hint }: { value: string; max: number; hint?: ReactNode }) {
  const over = value.length > max;
  return (
    <span className="flex justify-between gap-3">
      <span>{hint}</span>
      <span className={cn('shrink-0 tabular-nums', over && 'font-semibold text-amber-700')}>
        {value.length} / {max}
      </span>
    </span>
  );
}

/** Errors that belong to a whole section (variants, tiers, images …) rather than one input. */
export function ErrorList({ errors }: { errors?: string[] }) {
  if (!errors?.length) return null;
  return (
    <ul
      role="alert"
      className="space-y-1 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
    >
      {errors.map((message) => (
        <li key={message}>{message}</li>
      ))}
    </ul>
  );
}
