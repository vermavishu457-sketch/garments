'use client';

import { useState, type ReactNode } from 'react';
import { ActionForm, SubmitButton } from '@/components/forms/ActionForm';
import { Button, type ButtonProps } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import type { ActionResult } from '@/lib/utils';
import { cn } from '@/lib/utils';

/**
 * Button → dialog → server-action form. The dialog closes itself when the action
 * succeeds; field errors stay inside it. `children` are the form fields (they can
 * be rendered by a server component).
 */
export function DialogForm<T>({
  trigger,
  triggerVariant = 'outline',
  triggerSize = 'sm',
  triggerClassName,
  title,
  description,
  action,
  confirm,
  submitLabel,
  submitVariant = 'default',
  wide = false,
  children,
}: {
  trigger: ReactNode;
  triggerVariant?: ButtonProps['variant'];
  triggerSize?: ButtonProps['size'];
  triggerClassName?: string;
  title: string;
  description?: ReactNode;
  action: (formData: FormData) => Promise<ActionResult<T>>;
  confirm?: string;
  submitLabel: string;
  submitVariant?: ButtonProps['variant'];
  wide?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant={triggerVariant} size={triggerSize} className={triggerClassName}>
          {trigger}
        </Button>
      </DialogTrigger>
      <DialogContent className={cn(wide && 'max-w-2xl')}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <ActionForm action={action} confirm={confirm} onSuccess={() => setOpen(false)} className="space-y-4">
          {children}
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
              Close
            </Button>
            <SubmitButton size="sm" variant={submitVariant}>
              {submitLabel}
            </SubmitButton>
          </DialogFooter>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

/** Hidden uuid generated once per mount: the idempotency key of a money-moving form. */
export function IdempotencyKey({ name }: { name: string }) {
  const [key] = useState(() => crypto.randomUUID());
  return <input type="hidden" name={name} value={key} />;
}
