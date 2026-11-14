'use client';

import { useState } from 'react';
import { Panel } from '@/components/admin/ui';
import { ActionForm, FieldError, FormError, SubmitButton } from '@/components/forms/ActionForm';
import { Switch } from '@/components/ui/controls';
import { Input, NativeSelect } from '@/components/ui/input';
import { saveCoupon } from '@/lib/admin/catalog/marketing-actions';
import { toIstInput } from '@/lib/admin/catalog/schemas';
import type { Tables } from '@/types/database';

type Coupon = Tables<'coupons'>;

function Row({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      <FieldError name={id} />
    </div>
  );
}

function Toggle({
  name,
  label,
  hint,
  defaultChecked,
}: {
  name: string;
  label: string;
  hint: string;
  defaultChecked: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-lg border border-border p-3.5">
      <div>
        <label htmlFor={name} className="block text-sm font-medium">
          {label}
        </label>
        <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      </div>
      {/* Radix renders a hidden checkbox, so the value is part of the FormData ("on" when checked) */}
      <Switch id={name} name={name} defaultChecked={defaultChecked} />
    </div>
  );
}

/** Coupon create / edit. Plain FormData through <ActionForm> → saveCoupon (Zod on the server). */
export function CouponForm({ coupon }: { coupon: Coupon | null }) {
  const [type, setType] = useState<Coupon['type']>(coupon?.type ?? 'percent');
  return (
    <ActionForm
      action={saveCoupon}
      redirectTo={coupon ? undefined : (saved) => `/admin/coupons/${saved.id}`}
      className="space-y-6"
    >
      <input type="hidden" name="id" value={coupon?.id ?? ''} />
      <Panel title="Discount">
        <div className="grid gap-4 md:grid-cols-2">
          <Row id="code" label="Code" hint="What the customer types at checkout. A–Z, 0–9, - and _.">
            <Input
              id="code"
              name="code"
              defaultValue={coupon?.code ?? ''}
              required
              maxLength={30}
              autoCapitalize="characters"
              className="font-mono uppercase"
            />
          </Row>
          <Row id="description" label="Internal note" hint="Only staff see this.">
            <Input
              id="description"
              name="description"
              defaultValue={coupon?.description ?? ''}
              maxLength={300}
            />
          </Row>
          <Row id="type" label="Type">
            <NativeSelect
              id="type"
              name="type"
              value={type}
              onChange={(event) => setType(event.target.value as Coupon['type'])}
            >
              <option value="percent">Percentage off</option>
              <option value="flat">Flat amount off (₹)</option>
              <option value="free_shipping">Free shipping</option>
            </NativeSelect>
          </Row>
          {type !== 'free_shipping' ? (
            <Row id="value" label={type === 'percent' ? 'Discount (%)' : 'Discount (₹)'}>
              <Input
                id="value"
                name="value"
                type="number"
                inputMode="decimal"
                min={0}
                max={type === 'percent' ? 100 : undefined}
                step="0.01"
                defaultValue={coupon && coupon.type !== 'free_shipping' ? Number(coupon.value) : ''}
                required
              />
            </Row>
          ) : null}
          {type === 'percent' ? (
            <Row id="max_discount" label="Maximum discount (₹)" hint="Optional cap, e.g. 10% off up to ₹500.">
              <Input
                id="max_discount"
                name="max_discount"
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                defaultValue={coupon?.max_discount ?? ''}
              />
            </Row>
          ) : null}
          <Row id="min_order_value" label="Minimum order value (₹)" hint="0 = no minimum.">
            <Input
              id="min_order_value"
              name="min_order_value"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              defaultValue={coupon ? Number(coupon.min_order_value) : 0}
            />
          </Row>
        </div>
      </Panel>

      <Panel title="Limits">
        <div className="grid gap-4 md:grid-cols-2">
          <Row id="usage_limit" label="Total uses allowed" hint="Blank = unlimited.">
            <Input
              id="usage_limit"
              name="usage_limit"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              defaultValue={coupon?.usage_limit ?? ''}
            />
          </Row>
          <Row id="per_user_limit" label="Uses per customer">
            <Input
              id="per_user_limit"
              name="per_user_limit"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              defaultValue={coupon?.per_user_limit ?? 1}
            />
          </Row>
          <Row id="channel" label="Channel">
            <NativeSelect id="channel" name="channel" defaultValue={coupon?.channel ?? ''}>
              <option value="">Retail and B2B</option>
              <option value="d2c">Retail (D2C) only</option>
              <option value="b2b">B2B only</option>
            </NativeSelect>
          </Row>
          <Toggle
            name="first_order_only"
            label="First order only"
            hint="Valid only for customers who have never ordered before."
            defaultChecked={coupon?.first_order_only ?? false}
          />
          <Row id="starts_at" label="Starts (IST)" hint="Blank = valid immediately.">
            <Input
              id="starts_at"
              name="starts_at"
              type="datetime-local"
              defaultValue={toIstInput(coupon?.starts_at)}
            />
          </Row>
          <Row id="ends_at" label="Ends (IST)" hint="Blank = no end date.">
            <Input
              id="ends_at"
              name="ends_at"
              type="datetime-local"
              defaultValue={toIstInput(coupon?.ends_at)}
            />
          </Row>
          <Toggle
            name="is_active"
            label="Active"
            hint="Switch off to stop the code working without deleting its history."
            defaultChecked={coupon?.is_active ?? true}
          />
        </div>
      </Panel>

      <FormError />
      <div className="flex justify-end">
        <SubmitButton variant="brand">{coupon ? 'Save coupon' : 'Create coupon'}</SubmitButton>
      </div>
    </ActionForm>
  );
}
