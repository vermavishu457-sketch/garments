'use client';

/**
 * Small report popups: F12 Configuration / Ctrl+B Basis of Values (Yes/No
 * options) and Ctrl+F Apply Filter (text + amount range).
 */
import { useState } from 'react';
import type { TallyApp } from '../../core/app';
import { DialogFrame } from '../../ui/Dialog';
import { AmountInput, TextInput, TForm, YesNoInput } from '../../ui/Form';

export interface YesNoField<T> {
  key: keyof T & string;
  label: string;
}

function YesNoDialog<T extends object>({
  title,
  fields,
  initial,
  onDone,
}: {
  title: string;
  fields: YesNoField<T>[];
  initial: T;
  onDone: (v: T | undefined) => void;
}) {
  const [value, setValue] = useState<T>(initial);
  return (
    <DialogFrame title={title} width={440} className="t-rb-config" onClose={() => onDone(undefined)}>
      <TForm
        onAccept={() => onDone(value)}
        onQuit={() => onDone(undefined)}
        confirmAccept={false}
        testId="t-rb-config"
      >
        {fields.map((f) => (
          <YesNoInput
            key={f.key}
            label={f.label}
            labelWidth={300}
            value={Boolean(value[f.key])}
            onChange={(v) => setValue((s) => ({ ...s, [f.key]: v }))}
          />
        ))}
      </TForm>
    </DialogFrame>
  );
}

/** Yes/No configuration popup (F12, Ctrl+B). Resolves with the new values, or undefined on Esc. */
export function openYesNo<T extends object>(
  app: TallyApp,
  title: string,
  fields: YesNoField<T>[],
  initial: T,
): Promise<T | undefined> {
  return app.openDialog<T>((close) => (
    <YesNoDialog title={title} fields={fields} initial={initial} onDone={(v) => close(v)} />
  ));
}

export interface TextFilter {
  text: string;
  min: number | null;
  max: number | null;
}

export function isFilterActive(f: TextFilter | null): f is TextFilter {
  return Boolean(f && (f.text.trim() || f.min !== null || f.max !== null));
}

export function describeFilter(f: TextFilter): string {
  const parts: string[] = [];
  if (f.text.trim()) parts.push(`contains "${f.text.trim()}"`);
  if (f.min !== null) parts.push(`amount ≥ ${f.min}`);
  if (f.max !== null) parts.push(`amount ≤ ${f.max}`);
  return parts.join(', ');
}

function FilterDialog({
  initial,
  onDone,
}: {
  initial: TextFilter;
  onDone: (v: TextFilter | undefined) => void;
}) {
  const [text, setText] = useState(initial.text);
  const [min, setMin] = useState<number | null>(initial.min);
  const [max, setMax] = useState<number | null>(initial.max);
  return (
    <DialogFrame title="Apply Filter" width={420} onClose={() => onDone(undefined)}>
      <TForm
        onAccept={() => onDone({ text, min, max })}
        onQuit={() => onDone(undefined)}
        confirmAccept={false}
        testId="t-rb-filter"
      >
        <TextInput
          label="Particulars / Vch No. / Narration contains"
          labelWidth={250}
          value={text}
          onChange={setText}
          testId="t-rb-filter-text"
        />
        <AmountInput label="Amount from" labelWidth={250} value={min} onChange={setMin} />
        <AmountInput label="Amount to" labelWidth={250} value={max} onChange={setMax} />
      </TForm>
    </DialogFrame>
  );
}

/** Ctrl+F: ask for a filter. Resolves with it (possibly empty = no filter), or undefined on Esc. */
export function openFilter(app: TallyApp, initial: TextFilter | null): Promise<TextFilter | undefined> {
  return app.openDialog<TextFilter>((close) => (
    <FilterDialog initial={initial ?? { text: '', min: null, max: null }} onDone={(v) => close(v)} />
  ));
}
