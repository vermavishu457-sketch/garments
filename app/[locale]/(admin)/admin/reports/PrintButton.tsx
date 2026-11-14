'use client';

import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Opens the browser print dialog; the page ships a print stylesheet, so "Save as PDF" gives a clean report. */
export function PrintButton() {
  return (
    <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
      <Printer aria-hidden="true" />
      Print / Save as PDF
    </Button>
  );
}
