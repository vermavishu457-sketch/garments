'use client';

import { useRouter } from 'next/navigation';
import {
  createContext,
  useContext,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
} from 'react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { toast } from '@/components/ui/toaster';
import type { ActionResult } from '@/lib/utils';

type FormState = { pending: boolean; fieldErrors: Record<string, string[]>; error: string | null };
const FormContext = createContext<FormState>({ pending: false, fieldErrors: {}, error: null });

export function useActionFormState(): FormState {
  return useContext(FormContext);
}

/**
 * <ActionForm action={serverAction}> … <SubmitButton>Save</SubmitButton></ActionForm>
 *
 * Runs a Server Action that returns `ActionResult`, shows a toast, exposes field
 * errors to <FieldError name="…">, and refreshes the route so server-rendered
 * data updates. Works for both admin and customer forms.
 */
export function ActionForm<T>({
  action,
  children,
  className,
  onSuccess,
  successMessage,
  resetOnSuccess = false,
  refresh = true,
  redirectTo,
  confirm,
  id,
}: {
  action: (formData: FormData) => Promise<ActionResult<T>>;
  children: ReactNode;
  className?: string;
  onSuccess?: (data: T) => void;
  successMessage?: string;
  resetOnSuccess?: boolean;
  refresh?: boolean;
  redirectTo?: string | ((data: T) => string);
  /** ask before submitting (destructive actions) */
  confirm?: string;
  id?: string;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (confirm && !window.confirm(confirm)) return;
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      let result: ActionResult<T>;
      try {
        result = await action(formData);
      } catch {
        result = { ok: false, error: 'Something went wrong. Please try again.' };
      }
      if (result.ok) {
        setFieldErrors({});
        setError(null);
        const message = result.message ?? successMessage;
        if (message) toast.success(message);
        if (resetOnSuccess) formRef.current?.reset();
        onSuccess?.(result.data);
        if (redirectTo) router.push(typeof redirectTo === 'function' ? redirectTo(result.data) : redirectTo);
        else if (refresh) router.refresh();
      } else {
        setFieldErrors(result.fieldErrors ?? {});
        setError(result.error);
        toast.error(result.error);
        const first = Object.keys(result.fieldErrors ?? {})[0];
        if (first) formRef.current?.querySelector<HTMLElement>(`[name="${CSS.escape(first)}"]`)?.focus();
      }
    });
  }

  return (
    <FormContext.Provider value={{ pending, fieldErrors, error }}>
      <form ref={formRef} id={id} onSubmit={onSubmit} className={className} noValidate>
        {children}
      </form>
    </FormContext.Provider>
  );
}

export function SubmitButton({ children, ...props }: ButtonProps) {
  const { pending } = useActionFormState();
  return (
    <Button type="submit" loading={pending} {...props}>
      {children}
    </Button>
  );
}

export function FieldError({ name }: { name: string }) {
  const { fieldErrors } = useActionFormState();
  const message = fieldErrors[name]?.[0];
  if (!message) return null;
  return (
    <p role="alert" className="mt-1 text-xs font-medium text-destructive">
      {message}
    </p>
  );
}

export function FormError() {
  const { error } = useActionFormState();
  if (!error) return null;
  return (
    <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
      {error}
    </p>
  );
}

/** One-click server action button (status changes, delete …) with optional confirmation. */
export function ActionButton<T>({
  action,
  children,
  confirm,
  successMessage,
  onSuccess,
  refresh = true,
  ...props
}: Omit<ButtonProps, 'onClick'> & {
  action: () => Promise<ActionResult<T>>;
  confirm?: string;
  successMessage?: string;
  onSuccess?: (data: T) => void;
  refresh?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      loading={pending}
      {...props}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        startTransition(async () => {
          let result: ActionResult<T>;
          try {
            result = await action();
          } catch {
            result = { ok: false, error: 'Something went wrong. Please try again.' };
          }
          if (result.ok) {
            const message = result.message ?? successMessage;
            if (message) toast.success(message);
            onSuccess?.(result.data);
            if (refresh) router.refresh();
          } else {
            toast.error(result.error);
          }
        });
      }}
    >
      {children}
    </Button>
  );
}

/** Hidden anti-bot fields for public forms (see lib/security/bot.ts). */
export function BotFields() {
  const [startedAt] = useState(() => Date.now());
  return (
    <>
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Company website
          <input type="text" name="company_website" tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>
      <input type="hidden" name="form_started_at" value={startedAt} />
    </>
  );
}
