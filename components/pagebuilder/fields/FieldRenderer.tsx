'use client';

import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Search, Trash2, X } from 'lucide-react';
import { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import { RichTextEditor } from '@/components/admin/RichTextEditor';
import { MediaPicker, MediaUrlPicker } from '@/components/admin/media/MediaPicker';
import { BlockIcon } from '@/components/blocks/shared/icons';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger, Switch } from '@/components/ui/controls';
import { Field, fieldAria } from '@/components/ui/field';
import { Input, NativeSelect, Textarea, fieldClasses } from '@/components/ui/input';
import { listCategoryOptions, listSavedSections, searchProductOptions } from '@/lib/pagebuilder/actions';
import type { FieldDef } from '@/lib/pagebuilder/define';
import { ICON_NAMES, type IconName } from '@/lib/pagebuilder/types';
import type { ProductOption, SelectOption } from '@/lib/pagebuilder/validation';
import { cn, isRecord, stripHtml, truncate } from '@/lib/utils';

/**
 * Editor form generated from a block definition's `fields`.
 * Every control is controlled by the document in the editor's history reducer:
 * `onChange(value, coalesce?)` – text-like controls pass a coalesce key so a
 * burst of typing becomes ONE undo step; structural changes (add / remove /
 * reorder / pick) do not.
 */
export type FieldChange = (value: unknown, coalesce?: string) => void;

type FieldEnv = {
  isAdmin: boolean;
  /** bumps on undo / redo / restore so uncontrolled widgets (rich text) remount with the new value */
  externalRev: number;
};
const FieldEnvContext = createContext<FieldEnv>({ isAdmin: false, externalRev: 0 });
export const FieldEnvProvider = FieldEnvContext.Provider;

const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const INPUT = 'h-9';

function shown(field: FieldDef, values: Record<string, unknown>): boolean {
  if (!field.showIf) return true;
  return field.showIf.in.includes(String(values[field.showIf.field] ?? ''));
}

/** A group of fields editing one object (the block's props, or one list item). */
export function FieldList({
  fields,
  values,
  onChange,
  path,
  issues,
}: {
  fields: FieldDef[];
  values: Record<string, unknown>;
  onChange: (name: string, value: unknown, coalesce?: string) => void;
  /** dotted path of this object inside the block's props ('' for the top level) */
  path: string;
  /** first validation message per dotted path */
  issues: Record<string, string>;
}) {
  return (
    <div className="space-y-4">
      {fields
        .filter((field) => shown(field, values))
        .map((field) => {
          const fieldPath = path ? `${path}.${field.name}` : field.name;
          return (
            <FieldControl
              key={field.name}
              field={field}
              value={values[field.name]}
              path={fieldPath}
              issues={issues}
              onChange={(value, coalesce) => onChange(field.name, value, coalesce)}
            />
          );
        })}
    </div>
  );
}

function FieldControl({
  field,
  value,
  path,
  issues,
  onChange,
}: {
  field: FieldDef;
  value: unknown;
  path: string;
  issues: Record<string, string>;
  onChange: FieldChange;
}) {
  const id = useId();
  const env = useContext(FieldEnvContext);
  const error = issues[path] ?? null;
  const aria = fieldAria(id, error, field.help);

  switch (field.type) {
    case 'text':
    case 'url':
      return (
        <Field id={id} label={field.label} hint={field.help} error={error}>
          <Input
            {...aria}
            className={INPUT}
            inputMode={field.type === 'url' ? 'url' : undefined}
            value={str(value)}
            placeholder={field.placeholder ?? (field.type === 'url' ? '/page or https://…' : undefined)}
            onChange={(e) => onChange(e.target.value, path)}
          />
        </Field>
      );
    case 'textarea':
      return (
        <Field id={id} label={field.label} hint={field.help} error={error}>
          <Textarea
            {...aria}
            rows={3}
            className="min-h-[76px]"
            value={str(value)}
            placeholder={field.placeholder}
            onChange={(e) => onChange(e.target.value, path)}
          />
        </Field>
      );
    case 'html':
      return (
        <Field
          id={id}
          label={field.label}
          hint={
            env.isAdmin
              ? (field.help ?? 'Sanitised on the live site: scripts and event handlers are removed.')
              : 'Only admins can edit custom HTML.'
          }
          error={error}
        >
          <Textarea
            {...aria}
            rows={10}
            spellCheck={false}
            disabled={!env.isAdmin}
            className="min-h-[180px] font-mono text-xs"
            value={str(value)}
            placeholder={field.placeholder}
            onChange={(e) => onChange(e.target.value, path)}
          />
        </Field>
      );
    case 'richtext':
      return (
        <Field id={id} label={field.label} hint={field.help} error={error}>
          <RichTextField
            key={env.externalRev}
            value={str(value)}
            placeholder={field.placeholder}
            onChange={(html) => onChange(html, path)}
          />
        </Field>
      );
    case 'video':
      return (
        <Field id={id} label={field.label} hint={field.help} error={error}>
          <Input
            {...aria}
            className={INPUT}
            inputMode="url"
            value={str(value)}
            placeholder={field.placeholder ?? 'https://… .mp4'}
            onChange={(e) => onChange(e.target.value, path)}
          />
          <MediaUrlPicker kind="video" value={str(value) || null} onChange={(url) => onChange(url ?? '')} />
        </Field>
      );
    case 'number':
      return (
        <Field id={id} label={field.label} hint={field.help} error={error}>
          <Input
            {...aria}
            type="number"
            className={cn(INPUT, 'max-w-[9rem]')}
            min={field.min}
            max={field.max}
            step={field.step}
            value={typeof value === 'number' || typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value), path)}
          />
        </Field>
      );
    case 'boolean':
      return (
        <div>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor={id} className="text-sm font-medium">
              {field.label}
            </label>
            <Switch id={id} checked={value === true} onCheckedChange={(checked) => onChange(checked)} />
          </div>
          {field.help ? <p className="mt-1 text-xs text-muted-foreground">{field.help}</p> : null}
          {error ? <p className="mt-1 text-xs font-medium text-destructive">{error}</p> : null}
        </div>
      );
    case 'select': {
      const current = String(value ?? '');
      return (
        <Field id={id} label={field.label} hint={field.help} error={error}>
          <NativeSelect
            {...aria}
            className={INPUT}
            value={current}
            onChange={(e) => onChange(e.target.value)}
          >
            {field.options.some((option) => option.value === current) ? null : (
              <option value={current}>{current === '' ? '— Select —' : current}</option>
            )}
            {field.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      );
    }
    case 'link': {
      const link = isRecord(value) ? value : {};
      return (
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">{field.label}</legend>
          <div className="grid grid-cols-2 gap-2">
            <Input
              className={INPUT}
              aria-label={`${field.label}: text`}
              placeholder="Button text"
              value={str(link.label)}
              onChange={(e) => onChange({ ...link, label: e.target.value }, `${path}.label`)}
            />
            <Input
              className={INPUT}
              aria-label={`${field.label}: link`}
              placeholder="/page or https://…"
              inputMode="url"
              value={str(link.href)}
              onChange={(e) => onChange({ ...link, href: e.target.value }, `${path}.href`)}
            />
          </div>
          {field.help ? <p className="mt-1 text-xs text-muted-foreground">{field.help}</p> : null}
          {error ? <p className="mt-1 text-xs font-medium text-destructive">{error}</p> : null}
        </fieldset>
      );
    }
    case 'image':
      return <ImageField id={id} field={field} value={value} path={path} error={error} onChange={onChange} />;
    case 'icon':
      return (
        <Field id={id} label={field.label} hint={field.help} error={error}>
          <IconField id={id} value={value} onChange={onChange} />
        </Field>
      );
    case 'category':
      return (
        <Field id={id} label={field.label} hint={field.help} error={error}>
          <RemoteSelect {...aria} value={str(value)} onChange={onChange} source="categories" />
        </Field>
      );
    case 'saved-block':
      return (
        <Field
          id={id}
          label={field.label}
          hint={field.help ?? 'Save any section as reusable from its ⋯ menu in the section list.'}
          error={error}
        >
          <RemoteSelect {...aria} value={str(value)} onChange={onChange} source="sections" />
        </Field>
      );
    case 'products':
      return <ProductsField field={field} value={value} error={error} onChange={onChange} />;
    case 'list':
      return <ListField field={field} value={value} path={path} issues={issues} onChange={onChange} />;
  }
}

/* ---- image -------------------------------------------------------------------- */

function ImageField({
  id,
  field,
  value,
  path,
  error,
  onChange,
}: {
  id: string;
  field: FieldDef;
  value: unknown;
  path: string;
  error: string | null;
  onChange: FieldChange;
}) {
  const image = isRecord(value) ? value : {};
  const url = str(image.url);
  const alt = str(image.alt);
  const num = (v: unknown) => (typeof v === 'number' ? v : undefined);
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-sm font-medium">{field.label}</legend>
      {/* The picker shows the thumbnail, Replace / Remove and the alt-text box. */}
      <MediaPicker
        kind="image"
        value={
          url
            ? {
                url,
                alt,
                width: num(image.width),
                height: num(image.height),
                blurhash: str(image.blurhash) || null,
              }
            : null
        }
        onChange={(media) => {
          if (!media) return onChange({ url: '', alt: '' });
          // Same file → the alt text is being typed: keep the focal point, make it one undo step.
          if (media.url === url) return onChange({ ...image, alt: media.alt }, `${path}.alt`);
          onChange({
            url: media.url,
            alt: media.alt,
            ...(media.width ? { width: media.width } : {}),
            ...(media.height ? { height: media.height } : {}),
            blurhash: media.blurhash ?? null,
          });
        }}
      />
      {url !== '' && alt.trim() === '' ? (
        <p className="text-xs font-medium text-amber-700">Alt text is required for accessibility and SEO.</p>
      ) : null}
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
          Image address
        </summary>
        <Input
          id={id}
          className={cn(INPUT, 'mt-1.5')}
          aria-label={`${field.label}: image address`}
          inputMode="url"
          placeholder="/placeholders/… or https://…"
          value={url}
          onChange={(e) => onChange({ ...image, url: e.target.value }, `${path}.url`)}
        />
      </details>
      {field.help ? <p className="text-xs text-muted-foreground">{field.help}</p> : null}
      {error ? <p className="text-xs font-medium text-destructive">{error}</p> : null}
    </fieldset>
  );
}

/* ---- rich text ---------------------------------------------------------------- */

/**
 * The rich-text editor re-emits its content in normalised form when it mounts
 * (e.g. `<li>x</li>` → `<li><p>x</p></li>`). That is not an edit: without this
 * guard, merely selecting a block would create an undo step and an unsaved draft.
 * Changes count only after the person has actually touched the editor.
 */
function RichTextField({
  value,
  placeholder,
  onChange,
}: {
  value: string;
  placeholder?: string;
  onChange: (html: string) => void;
}) {
  const touched = useRef(false);
  const touch = () => {
    touched.current = true;
  };
  return (
    <div onFocusCapture={touch} onPointerDownCapture={touch} onKeyDownCapture={touch}>
      <RichTextEditor
        value={value}
        placeholder={placeholder}
        minHeight={140}
        onChange={(html) => (touched.current && html !== value ? onChange(html) : undefined)}
      />
    </div>
  );
}

/* ---- icon --------------------------------------------------------------------- */

function IconField({ id, value, onChange }: { id: string; value: unknown; onChange: FieldChange }) {
  const [open, setOpen] = useState(false);
  const current: IconName = (ICON_NAMES as readonly string[]).includes(str(value))
    ? (value as IconName)
    : 'sparkles';
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button id={id} type="button" className={cn(fieldClasses, INPUT, 'items-center gap-2 text-left')}>
          <BlockIcon name={current} className="size-4 shrink-0" />
          <span className="flex-1 truncate">{current}</span>
          <ChevronDown className="size-4 opacity-60" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[19rem] p-2">
        <div role="listbox" aria-label="Icons" className="grid max-h-64 grid-cols-7 gap-1 overflow-y-auto">
          {ICON_NAMES.map((name) => (
            <button
              key={name}
              type="button"
              role="option"
              aria-selected={name === current}
              aria-label={name}
              title={name}
              className={cn(
                'grid size-9 place-items-center rounded-md hover:bg-foreground/10',
                name === current && 'bg-ink text-paper hover:bg-ink',
              )}
              onClick={() => {
                onChange(name);
                setOpen(false);
              }}
            >
              <BlockIcon name={name} className="size-4" />
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/* ---- category / saved section selects ------------------------------------------- */

// Categories rarely change during an editing session: load once and share.
let categoryCache: Promise<SelectOption[]> | null = null;
function loadCategories(): Promise<SelectOption[]> {
  categoryCache ??= listCategoryOptions().then((result) => {
    if (result.ok) return result.data;
    categoryCache = null;
    return [];
  });
  return categoryCache;
}
async function loadSections(): Promise<SelectOption[]> {
  const result = await listSavedSections();
  return result.ok ? result.data.map((section) => ({ value: section.id, label: section.name })) : [];
}

function RemoteSelect({
  value,
  onChange,
  source,
  ...aria
}: {
  value: string;
  onChange: FieldChange;
  source: 'categories' | 'sections';
} & ReturnType<typeof fieldAria>) {
  const [options, setOptions] = useState<SelectOption[] | null>(null);
  useEffect(() => {
    let alive = true;
    void (source === 'categories' ? loadCategories() : loadSections()).then((loaded) => {
      if (alive) setOptions(loaded);
    });
    return () => {
      alive = false;
    };
  }, [source]);
  const known = options?.some((option) => option.value === value) ?? false;
  return (
    <NativeSelect {...aria} className={INPUT} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">
        {options === null ? 'Loading…' : options.length ? '— Select —' : 'Nothing to choose yet'}
      </option>
      {value !== '' && !known ? (
        <option value={value}>{options === null ? value : `${value} (not found)`}</option>
      ) : null}
      {(options ?? []).map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </NativeSelect>
  );
}

/* ---- products multi-picker -------------------------------------------------------- */

function ProductsField({
  field,
  value,
  error,
  onChange,
}: {
  field: Extract<FieldDef, { type: 'products' }>;
  value: unknown;
  error: string | null;
  onChange: FieldChange;
}) {
  const searchId = useId();
  const ids = Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
  const max = field.max ?? 24;
  const [known, setKnown] = useState<Record<string, ProductOption>>({});
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ProductOption[] | null>(null);
  const [searching, setSearching] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const request = useRef(0);

  // Names for products that were picked earlier (only their ids are stored in the block).
  const unknown = ids.filter((id) => !known[id]).join(',');
  useEffect(() => {
    if (!unknown) return;
    let alive = true;
    void searchProductOptions({ ids: unknown.split(',') }).then((result) => {
      if (alive && result.ok) {
        setKnown((prev) => ({ ...prev, ...Object.fromEntries(result.data.map((p) => [p.id, p])) }));
      }
    });
    return () => {
      alive = false;
    };
  }, [unknown]);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const search = (q: string, delay: number) => {
    if (timer.current) clearTimeout(timer.current);
    setSearching(true);
    const current = ++request.current;
    timer.current = setTimeout(async () => {
      const result = await searchProductOptions({ q });
      if (current !== request.current) return;
      setResults(result.ok ? result.data : []);
      setSearching(false);
    }, delay);
  };
  const move = (index: number, delta: number) => {
    const next = [...ids];
    const [item] = next.splice(index, 1);
    if (item === undefined) return;
    next.splice(index + delta, 0, item);
    onChange(next);
  };

  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-sm font-medium">
        {field.label}{' '}
        <span className="font-normal text-muted-foreground">
          ({ids.length}/{max})
        </span>
      </legend>
      {ids.length ? (
        <ol className="divide-y divide-border rounded-md border border-border">
          {ids.map((id, index) => (
            <li key={id} className="flex items-center gap-1 py-1 pl-3 pr-1 text-sm">
              <span className="min-w-0 flex-1 truncate">{known[id]?.name ?? 'Product…'}</span>
              <IconButton label="Move up" disabled={index === 0} onClick={() => move(index, -1)}>
                <ArrowUp />
              </IconButton>
              <IconButton
                label="Move down"
                disabled={index === ids.length - 1}
                onClick={() => move(index, 1)}
              >
                <ArrowDown />
              </IconButton>
              <IconButton
                label={`Remove ${known[id]?.name ?? 'product'}`}
                onClick={() => onChange(ids.filter((x) => x !== id))}
              >
                <X />
              </IconButton>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-xs text-muted-foreground">No products picked yet.</p>
      )}
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          id={searchId}
          type="search"
          className={cn(INPUT, 'pl-8')}
          aria-label={`Search products to add to ${field.label}`}
          placeholder="Search products…"
          value={query}
          onFocus={() => (results === null ? search(query, 0) : undefined)}
          onChange={(e) => {
            setQuery(e.target.value);
            search(e.target.value, 250);
          }}
        />
      </div>
      {results !== null ? (
        <ul
          className="max-h-52 divide-y divide-border overflow-y-auto rounded-md border border-border"
          aria-busy={searching}
        >
          {results.length === 0 ? (
            <li className="px-3 py-2 text-xs text-muted-foreground">
              {searching ? 'Searching…' : 'No products found.'}
            </li>
          ) : (
            results.map((product) => {
              const picked = ids.includes(product.id);
              return (
                <li key={product.id} className="flex items-center gap-2 py-1 pl-3 pr-1 text-sm">
                  <span className="min-w-0 flex-1 truncate">
                    {product.name}
                    {product.status !== 'published' ? (
                      <span className="ml-1 text-xs text-muted-foreground">({product.status})</span>
                    ) : null}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8"
                    disabled={picked || ids.length >= max}
                    onClick={() => {
                      setKnown((prev) => ({ ...prev, [product.id]: product }));
                      onChange([...ids, product.id]);
                    }}
                  >
                    {picked ? 'Added' : 'Add'}
                  </Button>
                </li>
              );
            })
          )}
        </ul>
      ) : null}
      {field.help ? <p className="text-xs text-muted-foreground">{field.help}</p> : null}
      {error ? <p className="text-xs font-medium text-destructive">{error}</p> : null}
    </fieldset>
  );
}

/* ---- list ---------------------------------------------------------------------- */

function emptyItem(fields: FieldDef[]): Record<string, unknown> {
  const item: Record<string, unknown> = {};
  for (const field of fields) {
    if (['text', 'textarea', 'richtext', 'url', 'video', 'html'].includes(field.type)) item[field.name] = '';
    else if (field.type === 'link') item[field.name] = { label: '', href: '' };
    else if (field.type === 'image') item[field.name] = { url: '', alt: '' };
    else if (field.type === 'list') item[field.name] = [];
    // numbers, selects, booleans and icons take the schema's own default
  }
  return item;
}

function ListField({
  field,
  value,
  path,
  issues,
  onChange,
}: {
  field: Extract<FieldDef, { type: 'list' }>;
  value: unknown;
  path: string;
  issues: Record<string, string>;
  onChange: FieldChange;
}) {
  const items: unknown[] = Array.isArray(value) ? value : [];
  const [open, setOpen] = useState<number | null>(null);
  const full = field.max !== undefined && items.length >= field.max;
  const error = issues[path];

  const move = (index: number, delta: number) => {
    const next = [...items];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    onChange(next);
    setOpen(open === index ? index + delta : null);
  };

  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">
        {field.label}{' '}
        <span className="font-normal text-muted-foreground">
          ({items.length}
          {field.max ? `/${field.max}` : ''})
        </span>
      </legend>
      <ul className="space-y-1.5">
        {items.map((item, index) => {
          const record = isRecord(item) ? item : {};
          const title =
            truncate(stripHtml(str(field.titleField ? record[field.titleField] : '')), 46) ||
            `${field.itemLabel} ${index + 1}`;
          const expanded = open === index;
          const invalid = Object.keys(issues).some((key) => key.startsWith(`${path}.${index}.`));
          return (
            <li
              key={index}
              className={cn('rounded-md border bg-card', invalid ? 'border-destructive' : 'border-border')}
            >
              <div className="flex items-center gap-0.5 pr-1">
                <button
                  type="button"
                  aria-expanded={expanded}
                  className="flex min-h-9 min-w-0 flex-1 items-center gap-1.5 px-2 text-left text-sm"
                  onClick={() => setOpen(expanded ? null : index)}
                >
                  {expanded ? (
                    <ChevronDown className="size-4 shrink-0 opacity-60" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="size-4 shrink-0 opacity-60" aria-hidden="true" />
                  )}
                  <span className="truncate">{title}</span>
                </button>
                <IconButton label={`Move ${title} up`} disabled={index === 0} onClick={() => move(index, -1)}>
                  <ArrowUp />
                </IconButton>
                <IconButton
                  label={`Move ${title} down`}
                  disabled={index === items.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown />
                </IconButton>
                <IconButton
                  label={`Remove ${title}`}
                  onClick={() => {
                    onChange(items.filter((_, i) => i !== index));
                    setOpen(null);
                  }}
                >
                  <Trash2 />
                </IconButton>
              </div>
              {expanded ? (
                <div className="border-t border-border p-3">
                  <FieldList
                    fields={field.fields}
                    values={record}
                    path={`${path}.${index}`}
                    issues={issues}
                    onChange={(name, next, coalesce) =>
                      onChange(
                        items.map((it, i) => (i === index ? { ...record, [name]: next } : it)),
                        coalesce,
                      )
                    }
                  />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mt-2"
        disabled={full}
        onClick={() => {
          onChange([...items, emptyItem(field.fields)]);
          setOpen(items.length);
        }}
      >
        <Plus aria-hidden="true" />
        Add {field.itemLabel.toLowerCase()}
      </Button>
      {field.help ? <p className="mt-1 text-xs text-muted-foreground">{field.help}</p> : null}
      {error ? <p className="mt-1 text-xs font-medium text-destructive">{error}</p> : null}
    </fieldset>
  );
}

export function IconButton({
  label,
  children,
  className,
  ...props
}: { label: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground disabled:pointer-events-none disabled:opacity-30 max-lg:size-11 [&_svg]:size-4',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
