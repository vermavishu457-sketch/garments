'use client';

import { Calculator, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, useTransition, type ReactNode } from 'react';
import { useRun } from '@/components/admin/content/hooks';
import { Panel } from '@/components/admin/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/controls';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/toaster';
import {
  deletePincodeRule,
  deleteShippingZone,
  savePincodeRules,
  saveShippingZone,
  testShippingQuote,
  type ShippingTestResult,
} from '@/lib/admin/settings/actions';
import { INDIAN_STATES } from '@/lib/india/states';
import { cn, formatINR } from '@/lib/utils';
import type { Tables } from '@/types/database';
import { RowsEditor } from './RowsEditor';
import { SettingsSection, type FieldSpec, type SectionValue } from './SettingsSection';

type Zone = Tables<'shipping_zones'>;
type PincodeRule = Tables<'pincode_rules'>;

/* ---- global rules ------------------------------------------------------------------ */

const GLOBAL_FIELDS: FieldSpec[] = [
  {
    name: 'mode',
    label: 'How shipping is charged',
    type: 'select',
    wide: true,
    options: [
      { value: 'flat', label: 'Flat rate per order (a zone’s base rate replaces it when set)' },
      { value: 'weight', label: 'By weight: zone base rate for the first 500 g + rate per extra 500 g' },
    ],
  },
  {
    name: 'flat_rate',
    label: 'Flat rate',
    type: 'number',
    prefix: '₹',
    hint: 'Used when no zone rate applies.',
  },
  {
    name: 'free_above',
    label: 'Free shipping above',
    type: 'number',
    prefix: '₹',
    nullable: true,
    placeholder: 'Never free',
    hint: 'Order value from which shipping is free. A zone can set its own threshold.',
  },
  {
    name: 'cod_enabled',
    label: 'Cash on delivery (COD) for retail orders',
    type: 'bool',
    wide: true,
    hint: 'Off = online payment only.',
  },
  { name: 'cod_fee', label: 'COD fee', type: 'number', prefix: '₹' },
  {
    name: 'cod_max_order',
    label: 'COD allowed up to order value',
    type: 'number',
    prefix: '₹',
    hint: 'Orders above this must be prepaid. With 0, no order qualifies for COD.',
  },
  {
    name: 'dispatch_days',
    label: 'Dispatch time',
    type: 'number',
    suffix: 'days',
    step: 1,
    hint: 'Working days to pack and hand over; added to every delivery estimate.',
  },
  {
    name: 'default_eta_min_days',
    label: 'Transit time: from',
    type: 'number',
    suffix: 'days',
    step: 1,
    hint: 'Used where no zone matches.',
  },
  { name: 'default_eta_max_days', label: 'Transit time: to', type: 'number', suffix: 'days', step: 1 },
];

const asRows = (value: unknown): Array<Record<string, unknown>> =>
  Array.isArray(value) ? (value as Array<Record<string, unknown>>) : [];

export function ShippingRulesSection({ initial, saved }: { initial: SectionValue; saved: boolean }) {
  return (
    <SettingsSection
      id="shipping"
      title="Global rules"
      description="Apply to every retail order unless a zone below overrides them. These are business decisions: confirm them with your courier rates before launch."
      saved={saved}
      initial={initial}
      fields={GLOBAL_FIELDS}
      serialize={(value: SectionValue) => ({
        ...value,
        // half-filled rows of the regions table are dropped rather than published as blanks
        regions: asRows(value.regions).filter(
          (row) => String(row.region_en ?? '').trim() !== '' && String(row.days ?? '').trim() !== '',
        ),
      })}
    >
      {({ value, set }) => (
        <div className="space-y-3 border-t border-border pt-5">
          <div>
            <h3 className="font-sans text-sm font-semibold">Delivery time by region</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              The table buyers read on the Shipping and How-to-order pages. Text only: it does not change the
              calculation above.
            </p>
          </div>
          <RowsEditor
            rows={asRows(value.regions)}
            onChange={(rows) => set('regions', rows)}
            columns={[
              {
                key: 'region_en',
                label: 'Region (English)',
                placeholder: 'e.g. Delhi NCR',
                span: 'lg:col-span-4',
              },
              { key: 'region_hi', label: 'Region (Hindi)', lang: 'hi', span: 'lg:col-span-4' },
              { key: 'days', label: 'Delivery time', placeholder: '2–4 days', span: 'lg:col-span-3' },
            ]}
            newRow={() => ({ region_en: '', region_hi: '', days: '' })}
            addLabel="Add region"
            emptyText="No regions listed. The delivery-time table is hidden."
          />
        </div>
      )}
    </SettingsSection>
  );
}

/* ---- zones ----------------------------------------------------------------------------- */

type ZoneDraft = {
  id?: string;
  name: string;
  states: string[];
  base_rate: string;
  per_500g_rate: string;
  free_above: string;
  cod_available: boolean;
  eta_min_days: string;
  eta_max_days: string;
  is_active: boolean;
};

const toDraft = (zone: Zone | null): ZoneDraft => ({
  id: zone?.id,
  name: zone?.name ?? '',
  states: zone?.states ?? [],
  base_rate: String(zone?.base_rate ?? 0),
  per_500g_rate: String(zone?.per_500g_rate ?? 0),
  free_above: zone?.free_above === null || zone?.free_above === undefined ? '' : String(zone.free_above),
  cod_available: zone?.cod_available ?? true,
  eta_min_days: String(zone?.eta_min_days ?? 3),
  eta_max_days: String(zone?.eta_max_days ?? 7),
  is_active: zone?.is_active ?? true,
});

export function ShippingZones({ zones }: { zones: Zone[] }) {
  const [editing, setEditing] = useState<Zone | 'new' | null>(null);
  const { run } = useRun();

  return (
    <Panel
      title="State-wise zones"
      description="Group states that cost the same to ship to. One zone with no states acts as “rest of India”."
      actions={
        <Button type="button" size="sm" onClick={() => setEditing('new')}>
          <Plus aria-hidden="true" />
          Add zone
        </Button>
      }
      padded={false}
    >
      {zones.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-muted-foreground">
          No zones: every order uses the global flat rate and transit time.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Zone</TableHead>
              <TableHead className="text-right">Base (first 500 g)</TableHead>
              <TableHead className="text-right">Per extra 500 g</TableHead>
              <TableHead className="text-right">Free above</TableHead>
              <TableHead>COD</TableHead>
              <TableHead>Transit</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {zones.map((zone) => (
              <TableRow key={zone.id} className={zone.is_active ? undefined : 'opacity-60'}>
                <TableCell className="max-w-xs">
                  <p className="font-semibold">
                    {zone.name} {!zone.is_active ? <Badge variant="neutral">Inactive</Badge> : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {zone.states.length === 0
                      ? 'Rest of India (all states not in another zone)'
                      : zone.states.join(', ')}
                  </p>
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatINR(Number(zone.base_rate))}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatINR(Number(zone.per_500g_rate))}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {zone.free_above === null ? 'Global' : formatINR(Number(zone.free_above))}
                </TableCell>
                <TableCell>{zone.cod_available ? 'Yes' : 'No'}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {zone.eta_min_days}–{zone.eta_max_days} days
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit zone ${zone.name}`}
                      onClick={() => setEditing(zone)}
                    >
                      <Pencil aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="text-destructive hover:bg-red-50"
                      aria-label={`Delete zone ${zone.name}`}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Delete the zone “${zone.name}”? Its states fall back to the rest-of-India zone or the global rules.`,
                          )
                        ) {
                          run(() => deleteShippingZone(zone.id));
                        }
                      }}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Dialog open={editing !== null} onOpenChange={(open) => (open ? null : setEditing(null))}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{editing === 'new' ? 'Add zone' : 'Edit zone'}</DialogTitle>
            <DialogDescription>
              In flat mode only the base rate is used (0 = use the global flat rate). In weight mode: base
              rate for the first 500 g plus the extra rate for every further 500 g.
            </DialogDescription>
          </DialogHeader>
          {editing ? (
            <ZoneForm
              key={editing === 'new' ? 'new' : editing.id}
              zone={editing === 'new' ? null : editing}
              others={zones.filter((zone) => editing === 'new' || zone.id !== editing.id)}
              onDone={() => setEditing(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

function ZoneForm({ zone, others, onDone }: { zone: Zone | null; others: Zone[]; onDone: () => void }) {
  const [draft, setDraft] = useState<ZoneDraft>(() => toDraft(zone));
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const { run, pending } = useRun();
  const patch = (next: Partial<ZoneDraft>) => setDraft((current) => ({ ...current, ...next }));
  // a state can belong to one active zone only: show where the others already are
  const takenBy = new Map<string, string>();
  for (const other of others.filter((o) => o.is_active))
    for (const state of other.states) takenBy.set(state, other.name);

  function submit() {
    setErrors({});
    run(
      async () => {
        const result = await saveShippingZone({
          ...draft,
          free_above: draft.free_above === '' ? null : draft.free_above,
        });
        if (!result.ok) setErrors(result.fieldErrors ?? {});
        return result;
      },
      { onSuccess: onDone },
    );
  }

  const number = (
    key: 'base_rate' | 'per_500g_rate' | 'free_above' | 'eta_min_days' | 'eta_max_days',
    label: string,
    options: { prefix?: boolean; hint?: string; placeholder?: string } = {},
  ) => (
    <Field id={`zone-${key}`} label={label} hint={options.hint} error={errors[key]?.[0]}>
      <div className="relative">
        {options.prefix ? (
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
            ₹
          </span>
        ) : null}
        <Input
          id={`zone-${key}`}
          type="number"
          inputMode="decimal"
          min={0}
          step={options.prefix ? 'any' : 1}
          value={draft[key]}
          onChange={(event) => patch({ [key]: event.target.value })}
          placeholder={options.placeholder}
          className={options.prefix ? 'pl-8' : undefined}
        />
      </div>
    </Field>
  );

  return (
    <div className="space-y-5">
      <Field id="zone-name" label="Zone name" required error={errors.name?.[0]}>
        <Input
          id="zone-name"
          value={draft.name}
          onChange={(event) => patch({ name: event.target.value })}
          placeholder="e.g. North India"
          maxLength={60}
        />
      </Field>

      <fieldset>
        <legend className="text-sm font-medium">
          States in this zone{' '}
          <span className="font-normal text-muted-foreground">
            ({draft.states.length === 0 ? 'none selected = rest of India' : `${draft.states.length} selected`}
            )
          </span>
        </legend>
        <div className="mt-2 grid max-h-60 grid-cols-1 gap-x-4 gap-y-1 overflow-y-auto rounded-lg border border-border p-3 sm:grid-cols-2 md:grid-cols-3">
          {INDIAN_STATES.map((state) => {
            const owner = takenBy.get(state.name);
            const checked = draft.states.includes(state.name);
            return (
              <label
                key={state.code}
                className={cn(
                  'flex items-start gap-2 py-1 text-sm',
                  owner && !checked && 'text-muted-foreground',
                )}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={Boolean(owner) && !checked}
                  onChange={(event) =>
                    patch({
                      states: event.target.checked
                        ? [...draft.states, state.name]
                        : draft.states.filter((name) => name !== state.name),
                    })
                  }
                  className="mt-0.5 size-4 shrink-0 accent-[rgb(var(--ink-900))]"
                />
                <span>
                  {state.name}
                  {owner ? <span className="block text-xs text-muted-foreground">in “{owner}”</span> : null}
                </span>
              </label>
            );
          })}
        </div>
        {errors.states ? (
          <p role="alert" className="mt-1 text-xs font-medium text-destructive">
            {errors.states[0]}
          </p>
        ) : null}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-3">
        {number('base_rate', 'Base rate', { prefix: true, hint: 'First 500 g (or the flat charge).' })}
        {number('per_500g_rate', 'Per extra 500 g', { prefix: true, hint: 'Weight mode only.' })}
        {number('free_above', 'Free shipping above', {
          prefix: true,
          placeholder: 'Use global',
          hint: 'Empty = global threshold.',
        })}
        {number('eta_min_days', 'Transit: from (days)')}
        {number('eta_max_days', 'Transit: to (days)')}
      </div>

      <div className="flex flex-wrap gap-x-8 gap-y-3">
        <label className="flex items-center gap-2.5 text-sm font-medium">
          <Switch
            checked={draft.cod_available}
            onCheckedChange={(checked) => patch({ cod_available: checked })}
          />
          COD available in this zone
        </label>
        <label className="flex items-center gap-2.5 text-sm font-medium">
          <Switch checked={draft.is_active} onCheckedChange={(checked) => patch({ is_active: checked })} />
          Zone is active
        </label>
      </div>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="button" variant="brand" loading={pending} onClick={submit}>
          Save zone
        </Button>
      </div>
    </div>
  );
}

/* ---- pincode rules ---------------------------------------------------------------------- */

export function PincodeRules({
  rules,
  total,
  query,
}: {
  rules: PincodeRule[];
  total: number;
  query: string;
}) {
  const [pincodes, setPincodes] = useState('');
  const [codBlocked, setCodBlocked] = useState(true);
  const [deliveryBlocked, setDeliveryBlocked] = useState(false);
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState<string[]>([]);
  const { run, pending } = useRun();

  function submit() {
    run(
      () =>
        savePincodeRules({ pincodes, cod_blocked: codBlocked, delivery_blocked: deliveryBlocked, reason }),
      {
        onSuccess: (data) => {
          setInvalid(data.invalid);
          setPincodes('');
        },
      },
    );
  }

  return (
    <Panel
      title="PIN code rules"
      description="Refuse COD (high return-to-origin areas) or delivery altogether for specific PIN codes."
    >
      <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
        <div className="space-y-4">
          <Field
            id="pin-list"
            label="PIN codes"
            hint="Paste any number of 6-digit PIN codes separated by commas, spaces or new lines. Existing ones are updated."
          >
            <Textarea
              id="pin-list"
              value={pincodes}
              onChange={(event) => setPincodes(event.target.value)}
              rows={5}
              placeholder={'110001, 110002\n400001'}
              className="font-mono"
              spellCheck={false}
            />
          </Field>
          <div className="space-y-2 text-sm">
            <label className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={codBlocked}
                onChange={(event) => setCodBlocked(event.target.checked)}
                className="size-5 accent-[rgb(var(--ink-900))]"
              />
              Block COD (prepaid orders still accepted)
            </label>
            <label className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={deliveryBlocked}
                onChange={(event) => setDeliveryBlocked(event.target.checked)}
                className="size-5 accent-[rgb(var(--ink-900))]"
              />
              Block delivery (not serviceable)
            </label>
          </div>
          <Field id="pin-reason" label="Reason (internal)">
            <Input
              id="pin-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={200}
              placeholder="e.g. High RTO, courier does not serve"
            />
          </Field>
          <Button
            type="button"
            size="sm"
            loading={pending}
            disabled={!pincodes.trim() || (!codBlocked && !deliveryBlocked)}
            onClick={submit}
          >
            Save rules
          </Button>
          {invalid.length > 0 ? (
            <Alert tone="warning" role="status">
              Ignored (not valid PIN codes): {invalid.join(', ')}
            </Alert>
          ) : null}
        </div>

        <div className="min-w-0">
          <form method="get" className="mb-3 flex items-center gap-2">
            <Input
              type="search"
              name="pin"
              defaultValue={query}
              placeholder="Find a PIN code…"
              aria-label="Find a PIN code"
              inputMode="numeric"
              className="h-10 max-w-[14rem]"
            />
            <Button type="submit" variant="secondary" size="sm" className="h-10">
              Search
            </Button>
          </form>
          {rules.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
              {query
                ? 'No rule for this PIN code.'
                : 'No PIN code rules. Every PIN code follows the zone and global rules.'}
            </p>
          ) : (
            <>
              <div className="max-h-96 overflow-y-auto rounded-lg border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>PIN code</TableHead>
                      <TableHead>Blocked</TableHead>
                      <TableHead>Reason</TableHead>
                      <TableHead>
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rules.map((rule) => (
                      <TableRow key={rule.pincode}>
                        <TableCell className="font-mono">{rule.pincode}</TableCell>
                        <TableCell>
                          <span className="flex flex-wrap gap-1">
                            {rule.delivery_blocked ? <Badge variant="danger">Delivery</Badge> : null}
                            {rule.cod_blocked ? <Badge variant="warning">COD</Badge> : null}
                          </span>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{rule.reason ?? '—'}</TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="text-destructive hover:bg-red-50"
                            aria-label={`Remove the rule for ${rule.pincode}`}
                            onClick={() => {
                              if (window.confirm(`Remove the rule for PIN ${rule.pincode}?`)) {
                                run(() => deletePincodeRule(rule.pincode));
                              }
                            }}
                          >
                            <Trash2 aria-hidden="true" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Showing {rules.length} of {total} rule{total === 1 ? '' : 's'}
                {total > rules.length ? '. Search to find a specific PIN code.' : '.'}
              </p>
            </>
          )}
        </div>
      </div>
    </Panel>
  );
}

/* ---- calculator ---------------------------------------------------------------------------- */

const COD_REASON: Record<string, string> = {
  disabled: 'COD is switched off in the global rules',
  limit: 'order value is above the COD limit',
  zone: 'COD is not available in this zone',
  pincode: 'COD is blocked for this PIN code',
};

export function ShippingCalculator() {
  const [pincode, setPincode] = useState('');
  const [state, setState] = useState('');
  const [orderValue, setOrderValue] = useState('999');
  const [weight, setWeight] = useState('500');
  const [result, setResult] = useState<ShippingTestResult | null>(null);
  const [pending, startTransition] = useTransition();

  function calculate() {
    startTransition(async () => {
      const response = await testShippingQuote({ pincode, state, orderValue, weightGrams: weight });
      if (response.ok) setResult(response.data);
      else {
        setResult(null);
        toast.error(response.error);
      }
    });
  }

  return (
    <Panel
      title="Test the rules"
      description="Checks a delivery address against the saved rules, exactly as the cart and checkout do. Save your changes first."
    >
      <form
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_1.4fr_1fr_1fr_auto] lg:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          calculate();
        }}
      >
        <Field id="calc-pin" label="PIN code">
          <Input
            id="calc-pin"
            value={pincode}
            onChange={(event) => setPincode(event.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            placeholder="110001"
            className="font-mono"
          />
        </Field>
        <Field id="calc-state" label="State">
          <NativeSelect id="calc-state" value={state} onChange={(event) => setState(event.target.value)}>
            <option value="">Guess from the PIN code</option>
            {INDIAN_STATES.map((item) => (
              <option key={item.code} value={item.name}>
                {item.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="calc-value" label="Order value (₹)">
          <Input
            id="calc-value"
            type="number"
            min={0}
            value={orderValue}
            onChange={(event) => setOrderValue(event.target.value)}
          />
        </Field>
        <Field id="calc-weight" label="Weight (grams)">
          <Input
            id="calc-weight"
            type="number"
            min={0}
            value={weight}
            onChange={(event) => setWeight(event.target.value)}
          />
        </Field>
        <Button type="submit" loading={pending} disabled={pincode.length !== 6}>
          <Calculator aria-hidden="true" />
          Calculate
        </Button>
      </form>

      {result ? (
        <div className="mt-5 rounded-lg border border-border bg-paper-200/50 p-4" role="status">
          {result.quote.serviceable ? (
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <Result label="Shipping charge">
                <span className="text-lg font-semibold tabular-nums">
                  {result.quote.isFree ? 'Free' : formatINR(result.quote.charge)}
                </span>
                {result.quote.freeAbove !== null && !result.quote.isFree ? (
                  <span className="block text-xs text-muted-foreground">
                    Free above {formatINR(result.quote.freeAbove)}
                  </span>
                ) : null}
              </Result>
              <Result label="Zone">
                {result.quote.zone ?? 'No zone (global rules)'}
                <span className="block text-xs text-muted-foreground">
                  {result.state
                    ? `${result.state}${result.stateGuessed ? ' (guessed from the PIN code)' : ''}`
                    : 'State unknown'}
                </span>
              </Result>
              <Result label="Estimated delivery">
                {result.quote.etaMinDays}–{result.quote.etaMaxDays} days
                <span className="block text-xs text-muted-foreground">including dispatch time</span>
              </Result>
              <Result label="COD">
                {result.quote.cod.available ? (
                  <>Available · fee {formatINR(result.quote.cod.fee)}</>
                ) : (
                  <>
                    Not available
                    <span className="block text-xs text-muted-foreground">
                      {COD_REASON[result.quote.cod.reason ?? ''] ?? ''}
                    </span>
                  </>
                )}
              </Result>
            </dl>
          ) : (
            <p className="text-sm font-semibold text-destructive">
              Not serviceable: delivery is blocked for this PIN code
              {result.pincodeRule?.reason ? ` (${result.pincodeRule.reason})` : ''}.
            </p>
          )}
        </div>
      ) : null}
    </Panel>
  );
}

function Result({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}
