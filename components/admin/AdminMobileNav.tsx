'use client';

import { Menu } from 'lucide-react';
import { useState } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/dialog';
import type { AdminNavGroup } from '@/lib/admin/nav';
import { AdminNav } from './AdminNav';

export function AdminMobileNav({
  groups,
  counts,
  brand,
}: {
  groups: AdminNavGroup[];
  counts: Record<string, number>;
  brand: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        className="grid size-10 place-items-center rounded-md hover:bg-foreground/5 lg:hidden"
        aria-label="Open menu"
      >
        <Menu className="size-5" aria-hidden="true" />
      </SheetTrigger>
      <SheetContent side="left" className="section-ink gap-0 border-0 p-0">
        <SheetTitle className="px-6 pt-5 font-display text-xl font-medium">{brand} admin</SheetTitle>
        <SheetDescription className="sr-only">Admin navigation</SheetDescription>
        <AdminNav groups={groups} counts={counts} onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
