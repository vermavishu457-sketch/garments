'use client';

import { Lock, Plus, Trash, WandSparkles, X } from 'lucide-react';
import { memo, useCallback, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/controls';
import { Input, NativeSelect } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { HEX_PATTERN, sizeSkuToken, skuToken } from '@/lib/admin/catalog/schemas';
import type { EditorVariant } from '@/lib/admin/catalog/types';
import { cn, uid } from '@/lib/utils';
import { ErrorList } from './fields';

type Colour = { name: string; hex: string };
type Updater = (update: (variants: EditorVariant[]) => EditorVariant[]) => void;
type BulkField = 'retail_price' | 'mrp' | 'stock_qty' | 'weight_grams';

const SIZE_PRESETS: Array<{ label: string; sizes: string[] }> = [
  { label: 'S – XXL', sizes: ['S', 'M', 'L', 'XL', 'XXL'] },
  { label: 'XS – 3XL', sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'] },
  { label: 'Waist 28 – 44', sizes: ['28', '30', '32', '34', '36', '38', '40', '42', '44'] },
  { label: 'Kids (age)', sizes: ['2-3Y', '4-5Y', '6-7Y', '8-9Y', '10-11Y', '12-13Y', '14-15Y'] },
];

const BULK_FIELDS: Array<{ value: BulkField; label: string }> = [
  { value: 'retail_price', label: 'Price ₹' },
  { value: 'mrp', label: 'MRP ₹' },
  { value: 'stock_qty', label: 'Stock' },
  { value: 'weight_grams', label: 'Weight (g)' },
];

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const combo = (color: string, size: string) => `${color.trim().toLowerCase()}|${size.trim().toLowerCase()}`;

/** "classic-cotton-tee" → "CCT", "hoodie" → "HOOD". */
export function autoSkuPrefix(slug: string): string {
  const words = slug.split('-').filter(Boolean);
  if (words.length === 0) return 'SKU';
  if (words.length === 1) return words[0]!.slice(0, 4).toUpperCase();
  return words
    .map((word) => word[0])
    .join('')
    .slice(0, 6)
    .toUpperCase();
}

/** One SKU token per colour, made unique when two colours shorten to the same letters. */
function colourTokens(colours: Colour[]): Map<string, string> {
  const used = new Set<string>();
  const out = new Map<string, string>();
  for (const colour of colours) {
    const base = skuToken(colour.name);
    let token = base;
    for (let n = 2; used.has(token); n++) token = `${base}${n}`;
    used.add(token);
    out.set(colour.name.toLowerCase(), token);
  }
  return out;
}

/**
 * Variants = colours × sizes. The generator adds the missing combinations with a SKU
 * pattern; every row stays editable afterwards. Variants that appear in past orders
 * are locked: they can be switched off but never deleted (the server enforces it too).
 */
export const VariantMatrix = memo(function VariantMatrix({
  variants,
  onChange,
  slug,
  madeToOrder,
  errors,
}: {
  variants: EditorVariant[];
  onChange: Updater;
  slug: string;
  madeToOrder: boolean;
  errors?: string[];
}) {
  const [colours, setColours] = useState<Colour[]>(() => {
    const seen = new Map<string, Colour>();
    for (const v of variants)
      if (!seen.has(v.color.toLowerCase()))
        seen.set(v.color.toLowerCase(), { name: v.color, hex: v.color_hex || '#888888' });
    return [...seen.values()];
  });
  const [sizes, setSizes] = useState<string[]>(() => [...new Set(variants.map((v) => v.size))]);
  // null = follow the slug; a saved product keeps the prefix its SKUs already use
  const [prefix, setPrefix] = useState<string | null>(() => variants[0]?.sku.split('-')[0] ?? null);
  const [colourName, setColourName] = useState('');
  const [colourHex, setColourHex] = useState('#1f2937');
  const [customSize, setCustomSize] = useState('');
  const [defaults, setDefaults] = useState({ retail_price: '', mrp: '', stock_qty: '0', weight_grams: '' });
  const [bulk, setBulk] = useState<{ field: BulkField; value: string; scope: string }>({
    field: 'retail_price',
    value: '',
    scope: '',
  });

  // the input may be empty while typing; generation then falls back to the automatic prefix
  const shownPrefix = (prefix ?? autoSkuPrefix(slug)).toUpperCase();
  const effectivePrefix = (prefix || autoSkuPrefix(slug)).toUpperCase();
  const existing = useMemo(() => new Set(variants.map((v) => combo(v.color, v.size))), [variants]);
  const missing = colours.reduce(
    (n, colour) => n + sizes.filter((size) => !existing.has(combo(colour.name, size))).length,
    0,
  );
  const rowColours = useMemo(() => [...new Set(variants.map((v) => v.color))], [variants]);
  const totalStock = variants.reduce((n, v) => n + (v.is_active ? Number(v.stock_qty) || 0 : 0), 0);
  const unsaved = variants.filter((v) => !v.id).length;

  const addColour = () => {
    const name = colourName.trim();
    if (!name || colours.some((c) => same(c.name, name))) return;
    setColours([...colours, { name, hex: HEX_PATTERN.test(colourHex) ? colourHex : '#888888' }]);
    setColourName('');
  };
  const setHex = (name: string, hex: string) => {
    setColours(colours.map((c) => (c.name === name ? { ...c, hex } : c)));
    // one colour = one swatch: existing rows of that colour follow
    onChange((rows) => rows.map((v) => (same(v.color, name) ? { ...v, color_hex: hex } : v)));
  };
  const addSizes = (list: string[]) =>
    setSizes((current) => [...current, ...list.filter((size) => !current.some((s) => same(s, size)))]);
  const addCustomSize = () => {
    const parts = customSize
      .split(',')
      .map((part) => part.trim().toUpperCase())
      .filter(Boolean);
    if (parts.length) addSizes(parts);
    setCustomSize('');
  };

  const buildSku = (colour: string, size: string, tokens: Map<string, string>, used: Set<string>) => {
    const base = `${effectivePrefix}-${tokens.get(colour.toLowerCase()) ?? skuToken(colour)}-${sizeSkuToken(size)}`;
    let sku = base;
    for (let n = 2; used.has(sku.toUpperCase()); n++) sku = `${base}-${n}`;
    used.add(sku.toUpperCase());
    return sku;
  };

  const generate = () => {
    const tokens = colourTokens(colours);
    onChange((rows) => {
      const have = new Set(rows.map((v) => combo(v.color, v.size)));
      const used = new Set(rows.map((v) => v.sku.toUpperCase()));
      const added: EditorVariant[] = [];
      for (const colour of colours) {
        for (const size of sizes) {
          if (have.has(combo(colour.name, size))) continue;
          added.push({
            key: uid('var'),
            id: null,
            sku: buildSku(colour.name, size, tokens, used),
            color: colour.name,
            color_hex: colour.hex,
            size,
            retail_price: defaults.retail_price,
            mrp: defaults.mrp,
            stock_qty: defaults.stock_qty || '0',
            weight_grams: defaults.weight_grams,
            barcode: '',
            is_active: true,
            locked: false,
          });
        }
      }
      // keep the table grouped: colour order, then size order (rows outside the lists stay at the end)
      const rank = (list: string[], value: string) => {
        const index = list.findIndex((item) => same(item, value));
        return index === -1 ? list.length : index;
      };
      const colourNames = colours.map((c) => c.name);
      return [...rows, ...added]
        .map((row, index) => ({ row, index }))
        .sort(
          (a, b) =>
            rank(colourNames, a.row.color) - rank(colourNames, b.row.color) ||
            rank(sizes, a.row.size) - rank(sizes, b.row.size) ||
            a.index - b.index,
        )
        .map(({ row }) => row);
    });
  };

  const rebuildUnsavedSkus = () => {
    const tokens = colourTokens(colours);
    onChange((rows) => {
      const used = new Set(rows.filter((v) => v.id).map((v) => v.sku.toUpperCase()));
      return rows.map((v) => (v.id ? v : { ...v, sku: buildSku(v.color, v.size, tokens, used) }));
    });
  };

  const applyBulk = () => {
    if (bulk.value.trim() === '') return;
    onChange((rows) =>
      rows.map((v) =>
        !bulk.scope || same(v.color, bulk.scope) ? { ...v, [bulk.field]: bulk.value.trim() } : v,
      ),
    );
  };

  // stable callbacks so memoised rows only re-render when their own data changes
  const patchRow = useCallback(
    (key: string, patch: Partial<EditorVariant>) =>
      onChange((rows) => rows.map((v) => (v.key === key ? { ...v, ...patch } : v))),
    [onChange],
  );
  const removeRow = useCallback(
    (key: string) => onChange((rows) => rows.filter((v) => v.key !== key)),
    [onChange],
  );

  return (
    <div className="space-y-6">
      <ErrorList errors={errors} />

      {/* ---- generator ---------------------------------------------------------------- */}
      <div className="rounded-lg border border-border bg-foreground/[0.02] p-4">
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <p className="text-sm font-semibold">1. Colours</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {colours.map((colour) => (
                <li
                  key={colour.name}
                  className="flex items-center gap-2 rounded-full border border-border bg-card py-1 pl-1.5 pr-1 text-sm"
                >
                  <input
                    type="color"
                    value={HEX_PATTERN.test(colour.hex) ? colour.hex : '#888888'}
                    onChange={(event) => setHex(colour.name, event.target.value)}
                    aria-label={`Swatch colour for ${colour.name}`}
                    className="size-6 cursor-pointer rounded-full border-0 bg-transparent p-0"
                  />
                  {colour.name}
                  <button
                    type="button"
                    onClick={() => setColours(colours.filter((c) => c.name !== colour.name))}
                    aria-label={`Remove ${colour.name} from the generator`}
                    className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex items-center gap-2">
              <input
                type="color"
                value={colourHex}
                onChange={(event) => setColourHex(event.target.value)}
                aria-label="Swatch for the new colour"
                className="size-10 shrink-0 cursor-pointer rounded-md border border-input bg-card p-1"
              />
              <Input
                value={colourName}
                onChange={(event) => setColourName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    addColour();
                  }
                }}
                placeholder="Colour name, e.g. Navy Blue"
                aria-label="New colour name"
                maxLength={60}
                className="h-10"
              />
              <Button type="button" variant="outline" size="sm" className="h-10" onClick={addColour}>
                <Plus aria-hidden="true" />
                Add
              </Button>
            </div>
          </div>

          <div>
            <p className="text-sm font-semibold">2. Sizes</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {sizes.map((size) => (
                <li
                  key={size}
                  className="flex items-center gap-1 rounded-full border border-border bg-card py-1 pl-3 pr-1 text-sm font-medium"
                >
                  {size}
                  <button
                    type="button"
                    onClick={() => setSizes(sizes.filter((s) => s !== size))}
                    aria-label={`Remove size ${size} from the generator`}
                    className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {SIZE_PRESETS.map((preset) => (
                <Button
                  key={preset.label}
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => addSizes(preset.sizes)}
                >
                  + {preset.label}
                </Button>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <Input
                value={customSize}
                onChange={(event) => setCustomSize(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    addCustomSize();
                  }
                }}
                placeholder="Other sizes, comma separated (4XL, Free)"
                aria-label="Custom sizes"
                className="h-10"
              />
              <Button type="button" variant="outline" size="sm" className="h-10" onClick={addCustomSize}>
                <Plus aria-hidden="true" />
                Add
              </Button>
            </div>
          </div>
        </div>

        <div className="mt-6 border-t border-border pt-4">
          <p className="text-sm font-semibold">3. Values for the new rows</p>
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-5">
            <label className="text-xs font-medium text-muted-foreground">
              SKU prefix
              <Input
                value={shownPrefix}
                onChange={(event) => setPrefix(event.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 12))}
                className="mt-1 h-10 font-mono uppercase"
              />
            </label>
            {(
              [
                ['retail_price', 'Price ₹ (incl. GST)', '0.01'],
                ['mrp', 'MRP ₹', '0.01'],
                ['stock_qty', 'Stock', '1'],
                ['weight_grams', 'Weight (g)', '1'],
              ] as const
            ).map(([field, label, step]) => (
              <label key={field} className="text-xs font-medium text-muted-foreground">
                {label}
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={step}
                  value={defaults[field]}
                  onChange={(event) => setDefaults({ ...defaults, [field]: event.target.value })}
                  className="mt-1 h-10"
                />
              </label>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button type="button" variant="default" size="sm" onClick={generate} disabled={missing === 0}>
              <WandSparkles aria-hidden="true" />
              {missing === 0
                ? 'All combinations exist'
                : `Generate ${missing} variant${missing === 1 ? '' : 's'}`}
            </Button>
            <p className="text-xs text-muted-foreground">
              SKU pattern:{' '}
              <code className="font-mono">
                {effectivePrefix}-
                {colours[0] ? (colourTokens(colours).get(colours[0].name.toLowerCase()) ?? 'COL') : 'COL'}-
                {sizes[0] ? sizeSkuToken(sizes[0]) : 'SIZE'}
              </code>{' '}
              · removing a colour or size here does not delete rows below.
            </p>
            {unsaved > 0 ? (
              <Button type="button" variant="ghost" size="sm" onClick={rebuildUnsavedSkus}>
                Rebuild SKUs of {unsaved} new row{unsaved === 1 ? '' : 's'}
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {madeToOrder ? (
        <Alert tone="info" title="Made to order is on">
          Stock numbers are ignored for this product: buyers see “ships in X days” instead of a stock count.
        </Alert>
      ) : null}

      {/* ---- rows ----------------------------------------------------------------------- */}
      {variants.length > 0 ? (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-medium text-muted-foreground">
              Set
              <NativeSelect
                value={bulk.field}
                onChange={(event) => setBulk({ ...bulk, field: event.target.value as BulkField })}
                className="mt-1 h-10 w-36"
              >
                {BULK_FIELDS.map((field) => (
                  <option key={field.value} value={field.value}>
                    {field.label}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="text-xs font-medium text-muted-foreground">
              to
              <Input
                type="number"
                inputMode="decimal"
                min={0}
                value={bulk.value}
                onChange={(event) => setBulk({ ...bulk, value: event.target.value })}
                className="mt-1 h-10 w-28"
              />
            </label>
            <label className="text-xs font-medium text-muted-foreground">
              for
              <NativeSelect
                value={bulk.scope}
                onChange={(event) => setBulk({ ...bulk, scope: event.target.value })}
                className="mt-1 h-10 w-40"
              >
                <option value="">All variants</option>
                {rowColours.map((colour) => (
                  <option key={colour} value={colour}>
                    {colour} only
                  </option>
                ))}
              </NativeSelect>
            </label>
            <Button type="button" variant="secondary" size="sm" className="h-10" onClick={applyBulk}>
              Apply
            </Button>
            <p className="ml-auto text-xs text-muted-foreground">
              {variants.length} variant{variants.length === 1 ? '' : 's'}
              {madeToOrder ? '' : ` · ${totalStock} in stock`}
            </p>
          </div>

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[60rem] text-sm">
              <thead className="bg-foreground/[0.03] text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Colour / size
                  </th>
                  <th scope="col" className="px-2 py-2">
                    SKU
                  </th>
                  <th scope="col" className="px-2 py-2">
                    Price ₹
                  </th>
                  <th scope="col" className="px-2 py-2">
                    MRP ₹
                  </th>
                  <th scope="col" className="px-2 py-2">
                    Stock
                  </th>
                  <th scope="col" className="px-2 py-2">
                    Weight g
                  </th>
                  <th scope="col" className="px-2 py-2">
                    Barcode
                  </th>
                  <th scope="col" className="px-2 py-2">
                    Active
                  </th>
                  <th scope="col" className="px-2 py-2">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {variants.map((variant) => (
                  <VariantRow
                    key={variant.key}
                    variant={variant}
                    onPatch={patchRow}
                    onRemove={removeRow}
                    madeToOrder={madeToOrder}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
          No variants yet. Add colours and sizes above, then press Generate.
        </p>
      )}
    </div>
  );
});

const cellInput = 'h-9 px-2 text-sm';

const VariantRow = memo(function VariantRow({
  variant,
  onPatch,
  onRemove,
  madeToOrder,
}: {
  variant: EditorVariant;
  onPatch: (key: string, patch: Partial<EditorVariant>) => void;
  onRemove: (key: string) => void;
  madeToOrder: boolean;
}) {
  const label = `${variant.color} ${variant.size}`;
  const mrpBelowPrice =
    variant.mrp !== '' && variant.retail_price !== '' && Number(variant.mrp) < Number(variant.retail_price);
  const number = (
    field: 'retail_price' | 'mrp' | 'stock_qty' | 'weight_grams',
    name: string,
    step: string,
    invalid = false,
  ) => (
    <Input
      type="number"
      inputMode={step === '1' ? 'numeric' : 'decimal'}
      min={0}
      step={step}
      value={variant[field]}
      onChange={(event) => onPatch(variant.key, { [field]: event.target.value })}
      aria-label={`${name} for ${label}`}
      aria-invalid={invalid || undefined}
      className={cn(cellInput, 'w-24', invalid && 'border-destructive')}
    />
  );
  return (
    <tr
      className={cn(
        'border-t border-border',
        !variant.is_active && 'bg-foreground/[0.03] text-muted-foreground',
      )}
    >
      <td className="whitespace-nowrap px-3 py-1.5">
        <span className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="size-4 shrink-0 rounded-full border border-foreground/20"
            style={{
              backgroundColor: HEX_PATTERN.test(variant.color_hex) ? variant.color_hex : 'transparent',
            }}
          />
          <span className="font-medium">{variant.color}</span>
          <span className="text-muted-foreground">/ {variant.size}</span>
          {!variant.id ? <Badge variant="info">New</Badge> : null}
        </span>
      </td>
      <td className="px-2 py-1.5">
        <Input
          value={variant.sku}
          onChange={(event) => onPatch(variant.key, { sku: event.target.value })}
          aria-label={`SKU for ${label}`}
          maxLength={60}
          className={cn(cellInput, 'w-44 font-mono')}
        />
      </td>
      <td className="px-2 py-1.5">{number('retail_price', 'Price', '0.01', variant.retail_price === '')}</td>
      <td className="px-2 py-1.5">{number('mrp', 'MRP', '0.01', mrpBelowPrice)}</td>
      <td className="px-2 py-1.5">
        {madeToOrder ? (
          <span className="text-xs text-muted-foreground">Made to order</span>
        ) : (
          number('stock_qty', 'Stock', '1')
        )}
      </td>
      <td className="px-2 py-1.5">
        {number('weight_grams', 'Weight in grams', '1', variant.weight_grams === '')}
      </td>
      <td className="px-2 py-1.5">
        <Input
          value={variant.barcode}
          onChange={(event) => onPatch(variant.key, { barcode: event.target.value })}
          aria-label={`Barcode for ${label}`}
          maxLength={64}
          className={cn(cellInput, 'w-36')}
        />
      </td>
      <td className="px-2 py-1.5">
        <Switch
          checked={variant.is_active}
          onCheckedChange={(checked) => onPatch(variant.key, { is_active: checked })}
          aria-label={`${label} is available for sale`}
        />
      </td>
      <td className="px-2 py-1.5 text-right">
        {variant.locked ? (
          <span
            className="inline-grid size-9 place-items-center text-muted-foreground"
            title="Used in past orders: switch it off instead of deleting"
          >
            <Lock className="size-4" aria-hidden="true" />
            <span className="sr-only">Used in past orders: switch it off instead of deleting</span>
          </span>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => onRemove(variant.key)}
            aria-label={`Remove ${label}`}
          >
            <Trash aria-hidden="true" />
          </Button>
        )}
      </td>
    </tr>
  );
});
