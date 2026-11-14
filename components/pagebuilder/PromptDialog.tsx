'use client';

import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

export type PromptRequest = {
  title: string;
  description?: string;
  label: string;
  initial?: string;
  placeholder?: string;
  submitLabel: string;
  /** allow submitting an empty value (e.g. clearing a version label) */
  optional?: boolean;
  onSubmit: (value: string) => void | Promise<void>;
};

/** One small "type a name" dialog shared by Save version, Rename version and Save as reusable section. */
export function PromptDialog({ request, onClose }: { request: PromptRequest | null; onClose: () => void }) {
  return (
    <Dialog open={request !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-w-md">
        {request ? <PromptForm key={request.title} request={request} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function PromptForm({ request, onClose }: { request: PromptRequest; onClose: () => void }) {
  const id = useId();
  const [value, setValue] = useState(request.initial ?? '');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || (!request.optional && value.trim() === '')) return;
    setBusy(true);
    try {
      await request.onSubmit(value.trim());
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{request.title}</DialogTitle>
        {request.description ? <DialogDescription>{request.description}</DialogDescription> : null}
      </DialogHeader>
      <div className="space-y-1.5">
        <label htmlFor={id} className="block text-sm font-medium">
          {request.label}
        </label>
        <Input
          id={id}
          autoFocus
          maxLength={120}
          value={value}
          placeholder={request.placeholder}
          onChange={(e) => setValue(e.target.value)}
        />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={busy} disabled={!request.optional && value.trim() === ''}>
          {request.submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}
