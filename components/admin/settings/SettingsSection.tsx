'use client';

import { useRouter } from 'next/navigation';
import { useId, useState, useTransition, type ReactNode } from 'react';
import { MediaUrlPicker } from '@/components/admin/media/MediaPicker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/controls';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { toast } from '@/components/ui/toaster';
import { saveSettingsAction } from '@/lib/admin/settings/actions';
import { INDIAN_STATES } from '@/lib/india/states';
import { cn, isRecord } from '@/lib/utils';

/** One input of a settings section. `name` may be a dotted path into the section's JSON ("logo_print.setup"). */
export type FieldSpec = {
  name: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'bool' | 'select' | 'state' | 'image';
  hint?: string;
  placeholder?: string;
  inputType?: 'email' | 'url' | 'tel';
  lang?: 'hi';
  mono?: boolean;
  /** span both columns */
  wide?: boolean;
  options?: Array<{ value: string; label: string }>;
  /** number: empty is allowed and saved as "not set" */
  nullable?: boolean;
  min?: number;
  max?: number;
  step?: number;
  /** number: unit shown inside the field ("₹", "%", "days") */
  prefix?: string;
  suffix?: string;
  /** image: logos are shown uncropped */
  contain?: boolean;
};

export type SectionValue = Record<string, unknown>;
export type SectionContext = {
  value: SectionValue;
  set: (path: string, next: unknown) => void;
  errors: Record<string, string[]>;
};

export function getPath(source: unknown, path: string): unknown {
  let node: unknown = source;
  for (const part of path.split('.')) node = isRecord(node) ? node[part] : undefined;
  return node;
}

export function setPath(source: SectionValue, path: string, next: unknown): SectionValue {
  const [head, ...rest] = path.split('.');
  if (!head) return source;
  if (rest.length === 0) return { ...source, [head]: next };
  const child = isRecord(source[head]) ? source[head] : {};
  return { ...source, [head]: setPath(child, rest.join('.'), next) };
}

/**
 * A settings section = one `site_settings` row. It keeps its own draft, validates on
 * the server with the section's schema and saves independently of the other sections.
 * `children` adds custom editors (lists, tables) that share the same draft.
 */
export function SettingsSection({
  id,
  title,
  description,
  saved,
  initial,
  fields = [],
  placeholderFields = [],
  notice,
  isPrivate = false,
  serialize,
  children,
  className,
}: {
  /** settings key: brand, contact, … */
  id: string;
  title: string;
  description?: ReactNode;
  /** false while this section has never been saved (built-in defaults are shown) */
  saved: boolean;
  initial: SectionValue;
  fields?: FieldSpec[];
  /** fields whose current value is still the built-in sample */
  placeholderFields?: string[];
  notice?: ReactNode;
  isPrivate?: boolean;
  /** turn the draft into the stored JSON when they differ (e.g. a section stored as an array) */
  serialize?: (value: SectionValue) => unknown;
  children?: (context: SectionContext) => ReactNode;
  className?: string;
}) {
  const uid = useId();
  const router = useRouter();
  const [value, setValue] = useState<SectionValue>(initial);
  const [snapshot, setSnapshot] = useState(() => JSON.stringify(initial));
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, startTransition] = useTransition();
  const dirty = JSON.stringify(value) !== snapshot;
  const samples = placeholderFields.filter((name) => getPath(value, name) === getPath(initial, name));

  const set = (path: string, next: unknown) => setValue((current) => setPath(current, path, next));
  // errors on the whole section or on a row of a list-shaped section ("0.label_en") have no input of their own
  const rowError = Object.entries(errors).find(([path]) => path === '_' || /^\d+(\.|$)/.test(path))?.[1]?.[0];

  function save() {
    // required numbers cannot be left empty (the server would silently fall back to a default)
    const missing: Record<string, string[]> = {};
    for (const field of fields) {
      const current = getPath(value, field.name);
      if (
        field.type === 'number' &&
        !field.nullable &&
        (current === null || current === undefined || current === '')
      ) {
        missing[field.name] = ['Enter a number'];
      }
    }
    if (Object.keys(missing).length > 0) {
      setErrors(missing);
      toast.error('Please check the highlighted fields.');
      return;
    }
    const draft = JSON.stringify(value);
    startTransition(async () => {
      let result;
      try {
        result = await saveSettingsAction(id, serialize ? serialize(value) : value);
      } catch {
        result = {
          ok: false as const,
          error: 'Something went wrong. Please try again.',
          fieldErrors: undefined,
        };
      }
      if (result.ok) {
        setErrors({});
        setSnapshot(draft);
        toast.success(result.message ?? 'Settings saved');
        router.refresh();
      } else {
        setErrors(result.fieldErrors ?? {});
        toast.error(result.error);
      }
    });
  }

  return (
    <section
      id={id}
      aria-labelledby={`${uid}-title`}
      className={cn('scroll-mt-20 rounded-xl border border-border bg-card shadow-soft', className)}
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <h2
            id={`${uid}-title`}
            className="flex flex-wrap items-center gap-2 font-sans text-base font-semibold"
          >
            {title}
            {isPrivate ? <Badge variant="neutral">Private: staff only</Badge> : null}
            {!saved ? <Badge variant="warning">Not saved yet: defaults shown</Badge> : null}
            {samples.length > 0 ? (
              <Badge variant="danger">
                {samples.length} placeholder value{samples.length === 1 ? '' : 's'}
              </Badge>
            ) : null}
          </h2>
          {description ? <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{description}</p> : null}
        </div>
      </header>

      <div className="space-y-5 p-5">
        {notice}
        {fields.length > 0 ? (
          <div className="grid gap-x-5 gap-y-4 md:grid-cols-2">
            {fields.map((field) => (
              <SettingsField
                key={field.name}
                id={`${uid}-${field.name}`}
                field={field}
                value={getPath(value, field.name)}
                onChange={(next) => set(field.name, next)}
                error={errors[field.name]?.[0]}
                isSample={samples.includes(field.name)}
              />
            ))}
          </div>
        ) : null}
        {children?.({ value, set, errors })}
        {rowError ? (
          <p role="alert" className="text-xs font-medium text-destructive">
            {rowError}
          </p>
        ) : null}
      </div>

      <footer className="flex items-center justify-end gap-3 border-t border-border px-5 py-3">
        <span className="text-xs text-muted-foreground" aria-live="polite">
          {dirty ? 'Unsaved changes' : saved ? 'Saved' : ''}
        </span>
        <Button
          type="button"
          size="sm"
          variant={dirty ? 'brand' : 'secondary'}
          loading={pending}
          onClick={save}
        >
          Save {title.toLowerCase()}
        </Button>
      </footer>
    </section>
  );
}

function SettingsField({
  id,
  field,
  value,
  onChange,
  error,
  isSample,
}: {
  id: string;
  field: FieldSpec;
  value: unknown;
  onChange: (next: unknown) => void;
  error?: string;
  isSample: boolean;
}) {
  const describedBy = error ? `${id}-error` : field.hint ? `${id}-hint` : undefined;
  const wide = field.wide || field.type === 'textarea';
  const text = typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value);

  if (field.type === 'bool') {
    return (
      <div
        className={cn(
          'flex items-start gap-3 rounded-lg border border-border px-3.5 py-3',
          wide && 'md:col-span-2',
        )}
      >
        <Switch
          id={id}
          checked={value === true}
          onCheckedChange={onChange}
          aria-describedby={field.hint ? `${id}-hint` : undefined}
          className="mt-0.5"
        />
        <div className="min-w-0">
          <label htmlFor={id} className="block text-sm font-medium">
            {field.label}
          </label>
          {field.hint ? (
            <p id={`${id}-hint`} className="mt-0.5 text-xs text-muted-foreground">
              {field.hint}
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  if (field.type === 'image') {
    return (
      <div className={cn(wide && 'md:col-span-2')}>
        <MediaUrlPicker
          label={field.label}
          hint={field.hint}
          value={text || null}
          onChange={onChange}
          contain={field.contain}
        />
        {error ? (
          <p role="alert" className="mt-1 text-xs font-medium text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  const common = {
    id,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
  } as const;

  let control: ReactNode;
  if (field.type === 'textarea') {
    control = (
      <Textarea
        {...common}
        value={text}
        onChange={(event) => onChange(event.target.value)}
        lang={field.lang}
        placeholder={field.placeholder}
        rows={3}
        className="min-h-[84px]"
      />
    );
  } else if (field.type === 'select' || field.type === 'state') {
    const options =
      field.type === 'state'
        ? [
            { value: '', label: 'Select a state…' },
            ...INDIAN_STATES.map((s) => ({ value: s.name, label: s.name })),
          ]
        : (field.options ?? []);
    control = (
      <NativeSelect {...common} value={text} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </NativeSelect>
    );
  } else if (field.type === 'number') {
    control = (
      <div className="relative">
        {field.prefix ? (
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
            {field.prefix}
          </span>
        ) : null}
        <Input
          {...common}
          type="number"
          inputMode="decimal"
          value={text}
          onChange={(event) => onChange(event.target.value === '' ? null : Number(event.target.value))}
          min={field.min ?? 0}
          max={field.max}
          step={field.step ?? 'any'}
          placeholder={field.placeholder ?? (field.nullable ? 'Not set' : undefined)}
          className={cn(field.prefix && 'pl-8', field.suffix && 'pr-14')}
        />
        {field.suffix ? (
          <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
            {field.suffix}
          </span>
        ) : null}
      </div>
    );
  } else {
    control = (
      <Input
        {...common}
        type={field.inputType ?? 'text'}
        value={text}
        onChange={(event) => onChange(event.target.value)}
        lang={field.lang}
        placeholder={field.placeholder}
        className={field.mono ? 'font-mono' : undefined}
        spellCheck={field.mono ? false : undefined}
      />
    );
  }

  return (
    <div className={cn('space-y-1.5', wide && 'md:col-span-2')}>
      <label htmlFor={id} className="flex flex-wrap items-center gap-2 text-sm font-medium">
        {field.label}
        {isSample ? <Badge variant="danger">Placeholder: replace</Badge> : null}
      </label>
      {control}
      {field.hint && !error ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {field.hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
