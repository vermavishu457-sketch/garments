'use client';

import { useState } from 'react';
import { CheckField, TextField } from '@/components/admin/orders/fields';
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
import { Alert } from '@/components/ui/misc';
import { manualShipmentAction } from '@/lib/admin/dispatch-actions';
import { cn, formatINR } from '@/lib/utils';

const fileInput =
  'block w-full text-xs file:mr-2 file:rounded-md file:border file:border-border file:bg-card file:px-2.5 file:py-1.5 file:text-xs file:font-semibold';

/**
 * Shipment entered by hand for one order: a courier parcel (courier + AWB + tracking
 * link) or a transport consignment for bulk orders (transporter + LR number + LR copy
 * + e-way bill). Files go to the private `documents` bucket.
 */
export function ManualShipmentDialog({
  order,
  trigger,
  triggerVariant = 'outline',
  defaultMode,
}: {
  order: { id: string; orderNumber: string; total: number; weightGrams: number; destination: string };
  trigger: string;
  triggerVariant?: ButtonProps['variant'];
  defaultMode: 'courier' | 'transport';
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'courier' | 'transport'>(defaultMode);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant={triggerVariant} size="sm">
          {trigger}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Shipment for {order.orderNumber}</DialogTitle>
          <DialogDescription>
            To {order.destination} · invoice value {formatINR(order.total)}
          </DialogDescription>
        </DialogHeader>
        <ActionForm action={manualShipmentAction} onSuccess={() => setOpen(false)} className="space-y-4">
          <input type="hidden" name="order_id" value={order.id} />
          <input type="hidden" name="mode" value={mode} />

          <div role="radiogroup" aria-label="How is it going?" className="grid grid-cols-2 gap-2">
            {(
              [
                ['courier', 'Courier', 'Parcel with an AWB number'],
                ['transport', 'Transport', 'Bulk consignment with an LR'],
              ] as const
            ).map(([value, label, hint]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={mode === value}
                onClick={() => setMode(value)}
                className={cn(
                  'rounded-lg border px-3 py-2.5 text-left text-sm transition-colors',
                  mode === value
                    ? 'border-foreground bg-foreground/5'
                    : 'border-border hover:border-foreground/40',
                )}
              >
                <span className="block font-semibold">{label}</span>
                <span className="block text-xs text-muted-foreground">{hint}</span>
              </button>
            ))}
          </div>

          {mode === 'courier' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                name="courier"
                label="Courier"
                required
                placeholder="e.g. Delhivery, DTDC, Blue Dart"
              />
              <TextField name="awb" label="AWB / tracking number" required />
              <TextField
                name="tracking_url"
                label="Tracking link"
                type="url"
                className="sm:col-span-2"
                placeholder="https://…"
                hint="Optional. For the common couriers a link is added automatically."
              />
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField name="transporter_name" label="Transporter" required />
              <TextField name="lr_number" label="LR (lorry receipt) number" required />
              <label className="space-y-1 text-xs font-semibold">
                LR copy
                <input
                  type="file"
                  name="lr_copy"
                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                  className={cn(fileInput, 'font-normal')}
                />
              </label>
              <TextField
                name="tracking_url"
                label="Tracking link"
                type="url"
                placeholder="https://…"
                hint="Optional"
              />
            </div>
          )}

          <Alert tone="warning" title="E-way bill">
            An e-way bill is required when the consignment value is above the legal threshold (this invoice is{' '}
            {formatINR(order.total)}). The threshold and exemptions change — check the current rules with your
            CA.
          </Alert>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              name="eway_bill_number"
              label="E-way bill number"
              inputMode="numeric"
              hint="12 digits"
            />
            <label className="space-y-1 text-xs font-semibold">
              E-way bill file
              <input
                type="file"
                name="eway_bill"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                className={cn(fileInput, 'font-normal')}
              />
            </label>
            <TextField
              name="weight_kg"
              label="Packed weight (kg)"
              type="number"
              min="0"
              step="0.01"
              defaultValue={order.weightGrams ? (order.weightGrams / 1000).toFixed(2) : ''}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            PDF or photo, up to 5 MB each. Stored in the private documents bucket.
          </p>

          <CheckField
            name="dispatch_now"
            label="It has already left — mark dispatched now"
            hint="Issues the tax invoice number and sends the tracking details to the customer."
          />
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
              Close
            </Button>
            <SubmitButton size="sm">Save shipment</SubmitButton>
          </DialogFooter>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
