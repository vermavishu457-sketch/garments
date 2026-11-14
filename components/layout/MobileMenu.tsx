'use client';

import { Menu } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/dialog';

/**
 * Simple mobile drawer. The menu markup is rendered on the server and passed as
 * children; this island only opens/closes it (and closes on link click).
 */
export function MobileMenu({
  children,
  label,
  title,
  closeLabel,
}: {
  children: ReactNode;
  label: string;
  title: string;
  closeLabel: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        className="grid size-11 place-items-center rounded-md transition-colors hover:bg-foreground/5 lg:hidden"
        aria-label={label}
      >
        <Menu className="size-6" aria-hidden="true" />
      </SheetTrigger>
      <SheetContent side="left" closeLabel={closeLabel} className="gap-0 p-0">
        <SheetTitle className="border-b border-border px-5 py-4 font-display text-xl font-medium">
          {title}
        </SheetTitle>
        <SheetDescription className="sr-only">{label}</SheetDescription>
        <div
          className="flex-1 overflow-y-auto"
          onClick={(event) => {
            if ((event.target as HTMLElement).closest('a')) setOpen(false);
          }}
        >
          {children}
        </div>
      </SheetContent>
    </Sheet>
  );
}
