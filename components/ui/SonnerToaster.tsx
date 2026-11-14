'use client';

import { Toaster as Sonner } from 'sonner';

/** The toast container. Loaded lazily by LazyToaster (after idle), never in the initial JS. */
export function SonnerToaster() {
  return (
    <Sonner
      position="top-center"
      toastOptions={{
        classNames: {
          toast: 'group !rounded-lg !border !border-border !bg-card !text-foreground !shadow-lift !font-sans',
          description: '!text-muted-foreground',
          actionButton: '!bg-ink !text-paper',
        },
      }}
    />
  );
}
