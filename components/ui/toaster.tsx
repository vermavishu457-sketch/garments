'use client';

import { Toaster as Sonner, toast } from 'sonner';

/** Toasts for form feedback. Announced politely to screen readers by sonner. */
function Toaster() {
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

export { toast, Toaster };
