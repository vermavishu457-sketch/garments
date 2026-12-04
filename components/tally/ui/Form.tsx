'use client';

/**
 * Tally-style keyboard forms.
 *
 *   <TForm onAccept={save} dirty={changed}>
 *     <TextInput label="Name" value={name} onChange={setName} required />
 *     <SelectInput label="Under" title="List of Groups" options={groups} value={g} onChange={setG} />
 *     <YesNoInput label="Maintain balances bill-by-bill" value={b} onChange={setB} />
 *     <AmountInput label="Opening Balance" value={ob} onChange={setOb} drCr />
 *   </TForm>
 *
 * Keys: Enter / Tab / Down → next field (validating the current one); Shift+Tab / Up →
 * previous; Backspace in an empty field → previous; Enter on the last field →
 * "Accept? Yes/No"; Ctrl+A → accept now; Esc → quit (asks "Quit?" when dirty).
 * Fields are found in DOM order via [data-tfield], so conditional fields just work.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import { parseAmountExpression, parseQtyExpression } from '@/lib/tally/calc';
import { formatAmount, formatDate, parseDateInput, roundTo } from '@/lib/tally/format';
import type { ISODate } from '@/lib/tally/types';
import { useLeaveGuard, useNav, useTally } from '../core/app';
import { PRIORITY, useKeys } from '../core/keys';
import { filterOptions, ListPopup, type ListOption } from './ListPopup';

/* ------------------------------------------------------------------ form */

type Validator = () => string | null;

interface FormApi {
  next(from: HTMLElement | null): void;
  prev(from: HTMLElement | null): void;
  accept(ask?: boolean): void;
  registerValidator(id: string, fn: Validator): () => void;
  focusFirst(): void;
}

const FormContext = createContext<FormApi | null>(null);

export function useForm(): FormApi | null {
  return useContext(FormContext);
}

export function TForm({
  children,
  onAccept,
  dirty = false,
  confirmAccept = true,
  acceptQuestion = 'Accept?',
  onQuit,
  className = '',
  autoFocus = true,
  testId,
}: {
  children: ReactNode;
  /** Return false to stay on the form (e.g. validation failed); anything else is success. */
  onAccept: () => boolean | void | Promise<boolean | void>;
  dirty?: boolean;
  confirmAccept?: boolean;
  acceptQuestion?: string;
  /** Called after Esc (and "Quit? Yes"). Default: nav.pop(). */
  onQuit?: () => void;
  className?: string;
  autoFocus?: boolean;
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const validators = useRef(new Map<string, Validator>());
  const app = useTally();
  const nav = useNav();
  const busy = useRef(false);

  const fields = useCallback((): HTMLElement[] => {
    const root = ref.current;
    if (!root) return [];
    return Array.from(root.querySelectorAll<HTMLElement>('[data-tfield]')).filter(
      (el) => !el.hasAttribute('disabled') && el.dataset.skip !== 'true' && el.getClientRects().length > 0,
    );
  }, []);

  const focusEl = (el: HTMLElement | undefined) => {
    if (!el) return;
    el.focus();
    if (el instanceof HTMLInputElement) el.select();
  };

  const validateOne = useCallback(
    (el: HTMLElement | null): boolean => {
      const id = el?.dataset.tfield;
      if (!id) return true;
      const msg = validators.current.get(id)?.() ?? null;
      if (msg) {
        app.notify(msg, 'error');
        return false;
      }
      return true;
    },
    [app],
  );

  // Latest onAccept without making the form API change on every render.
  const onAcceptRef = useRef(onAccept);
  useLayoutEffect(() => {
    onAcceptRef.current = onAccept;
  });

  const accept = useCallback(
    async (ask = false) => {
      if (busy.current) return;
      for (const el of fields()) {
        if (!validateOne(el)) {
          focusEl(el);
          return;
        }
      }
      if (ask && confirmAccept) {
        busy.current = true;
        const yes = await app.confirm(acceptQuestion);
        busy.current = false;
        if (!yes) return;
      }
      busy.current = true;
      try {
        await onAcceptRef.current();
      } finally {
        busy.current = false;
      }
    },
    [fields, validateOne, confirmAccept, app, acceptQuestion],
  );

  const api = useMemo<FormApi>(
    () => ({
      next(from) {
        const list = fields();
        const i = from ? list.indexOf(from) : -1;
        if (from && !validateOne(from)) return;
        if (i >= list.length - 1) void accept(true);
        else focusEl(list[i + 1]);
      },
      prev(from) {
        const list = fields();
        const i = from ? list.indexOf(from) : list.length;
        if (i > 0) focusEl(list[i - 1]);
      },
      accept(ask) {
        void accept(ask);
      },
      registerValidator(id, fn) {
        validators.current.set(id, fn);
        return () => validators.current.delete(id);
      },
      focusFirst() {
        focusEl(fields()[0]);
      },
    }),
    [fields, validateOne, accept],
  );

  const quit = useCallback(async () => {
    if (dirty) {
      const yes = await app.confirm('Quit?', { defaultYes: true });
      if (!yes) return;
    }
    if (onQuit) onQuit();
    else nav.pop();
  }, [dirty, app, onQuit, nav]);

  // Unsaved input: Ctrl+G (Switch To) / Ctrl+F3 (Shut) ask "Quit?" before dropping this screen.
  useLeaveGuard(dirty);

  useKeys(
    (k) => {
      const active = document.activeElement as HTMLElement | null;
      const inForm = Boolean(active && ref.current?.contains(active) && active.dataset.tfield);
      switch (k.combo) {
        case 'Ctrl+A':
          void accept(false);
          return true;
        // Ctrl+Q quits the screen like Esc ("Quit?" when there is unsaved input).
        case 'Ctrl+Q':
        case 'Esc':
          void quit();
          return true;
        case 'Enter':
        case 'Tab':
        case 'Down':
          if (!inForm) {
            if (k.combo === 'Enter' || k.combo === 'Tab') {
              api.focusFirst();
              return true;
            }
            return false;
          }
          api.next(active);
          return true;
        case 'Shift+Tab':
        case 'Up':
          if (!inForm) return false;
          api.prev(active);
          return true;
        case 'Backspace':
          if (
            inForm &&
            active instanceof HTMLInputElement &&
            active.value === '' &&
            active.dataset.backnav !== 'false'
          ) {
            api.prev(active);
            return true;
          }
          return false;
      }
      return false;
    },
    { priority: PRIORITY.form },
  );

  // Focus the first field once, when the form opens (never again on re-render).
  const apiRef = useRef(api);
  useLayoutEffect(() => {
    apiRef.current = api;
  });
  useEffect(() => {
    if (!autoFocus) return;
    const t = setTimeout(() => apiRef.current.focusFirst(), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <FormContext.Provider value={api}>
      <div ref={ref} className={`t-form ${className}`} data-testid={testId}>
        {children}
      </div>
    </FormContext.Provider>
  );
}

/* ------------------------------------------------------------ field shell */

export function FieldRow({
  label,
  children,
  labelWidth,
  className = '',
  indent = 0,
}: {
  label: ReactNode;
  children: ReactNode;
  labelWidth?: number | string;
  className?: string;
  indent?: number;
}) {
  // The indent goes inside the label box, so indented rows keep the colon (and the
  // value) in the same column as the rest of the form, like TallyPrime.
  const labelStyle = {
    ...(labelWidth
      ? { width: labelWidth, flex: `0 0 ${typeof labelWidth === 'number' ? `${labelWidth}px` : labelWidth}` }
      : null),
    ...(indent ? { paddingLeft: indent * 16 } : null),
  };
  return (
    <div className={`t-row ${className}`}>
      <span className="t-label" style={labelWidth || indent ? labelStyle : undefined}>
        {label}
      </span>
      <span className="t-colon">:</span>
      <span className="t-value">{children}</span>
    </div>
  );
}

/** Section sub-heading inside a form (bold, underlined like Tally). */
export function FormSection({
  title,
  children,
  className = '',
}: {
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`t-form-section ${className}`}>
      {title ? <div className="t-form-section-title">{title}</div> : null}
      {children}
    </div>
  );
}

function useValidator(id: string, fn: Validator | undefined) {
  const form = useForm();
  const ref = useRef(fn);
  useLayoutEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    if (!form || !ref.current) return;
    return form.registerValidator(id, () => ref.current?.() ?? null);
  }, [form, id]);
}

interface BaseProps {
  label?: ReactNode;
  labelWidth?: number | string;
  disabled?: boolean;
  /** Field is shown but skipped by Enter navigation. */
  skip?: boolean;
  autoFocus?: boolean;
  width?: number | string;
  className?: string;
  testId?: string;
  /** Row indent level. */
  indent?: number;
  /** Render without the label row (for grids/tables). */
  bare?: boolean;
}

function wrap(props: BaseProps, input: ReactNode) {
  if (props.bare || props.label === undefined) return input;
  return (
    <FieldRow label={props.label} labelWidth={props.labelWidth} indent={props.indent}>
      {input}
    </FieldRow>
  );
}

/* --------------------------------------------------------------- text */

export function TextInput({
  inputRef,
  ...props
}: BaseProps & {
  value: string;
  onChange: (v: string) => void;
  required?: boolean | string;
  validate?: (v: string) => string | null;
  maxLength?: number;
  placeholder?: string;
  uppercase?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  /** 'password' masks the text (Security Control / TallyVault passwords). Default 'text'. */
  type?: 'text' | 'password';
}) {
  const id = useId();
  const { value, required, validate } = props;
  useValidator(id, () => {
    if (props.disabled || props.skip) return null;
    if (required && !value.trim())
      return typeof required === 'string' ? required : `${labelText(props.label)} cannot be empty`;
    return validate ? validate(value) : null;
  });
  // SPEC §6.3: Esc in a field with typed text removes that input (the field goes back to what it
  // held when the cursor arrived — empty in a creation); the next Esc goes on to "Quit ?".
  const [typedFrom, setTypedFrom] = useState<string | null>(null);
  useKeys(
    (k) => {
      if (k.combo !== 'Esc' || typedFrom === null || value === typedFrom) return false;
      props.onChange(typedFrom);
      setTypedFrom(null);
      return true;
    },
    { active: typedFrom !== null && !props.disabled, priority: PRIORITY.field },
  );
  return wrap(
    props,
    <input
      ref={inputRef}
      data-tfield={id}
      data-skip={props.skip ? 'true' : undefined}
      data-testid={props.testId}
      className={`t-input ${props.className ?? ''}`}
      style={props.width ? { width: props.width } : undefined}
      type={props.type === 'password' ? 'password' : undefined}
      value={value}
      disabled={props.disabled}
      maxLength={props.maxLength}
      placeholder={props.placeholder}
      autoComplete={props.type === 'password' ? 'new-password' : 'off'}
      spellCheck={false}
      aria-label={labelText(props.label)}
      onFocus={() => setTypedFrom(null)}
      onBlur={() => setTypedFrom(null)}
      onChange={(e) => {
        if (typedFrom === null) setTypedFrom(value);
        props.onChange(props.uppercase ? e.target.value.toUpperCase() : e.target.value);
      }}
    />,
  );
}

/** Multi-line text (Address): Enter on a non-empty last line adds a line; Enter on an empty line moves on. */
export function MultiLineInput(
  props: BaseProps & { value: string; onChange: (v: string) => void; maxLines?: number },
) {
  const stored = props.value ? props.value.split('\n') : [''];
  // The empty line Enter opens stays local until something is typed in it, so stepping through
  // an address with Enter is not an edit (no "Quit?" on an untouched alteration). It belongs to
  // the value it was opened on and disappears when the value changes.
  const [blankFor, setBlankFor] = useState<string | null>(null);
  const lines = blankFor !== null && blankFor === props.value ? [...stored, ''] : stored;
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const form = useForm();
  const id = useId();
  const setLine = (i: number, v: string) => {
    const copy = [...lines];
    copy[i] = v;
    props.onChange(copy.join('\n'));
  };

  // Enter goes through the key dispatcher (field priority beats the form's Enter).
  useKeys(
    (k) => {
      if (k.combo !== 'Enter' || props.disabled) return false;
      const i = refs.current.findIndex((el) => el && el === document.activeElement);
      if (i < 0) return false;
      const line = lines[i] ?? '';
      const isLast = i === lines.length - 1;
      if (!isLast) {
        refs.current[i + 1]?.focus();
        return true;
      }
      if (line.trim() && lines.length < (props.maxLines ?? 6)) {
        // Render synchronously so the very next keystroke already lands in the new line.
        flushSync(() => setBlankFor(props.value));
        refs.current[i + 1]?.focus();
        return true;
      }
      if (!line.trim() && lines.length > 1) {
        const prevEl = refs.current[i - 1] ?? null;
        if (lines.length > stored.length) flushSync(() => setBlankFor(null));
        else flushSync(() => props.onChange(lines.slice(0, -1).join('\n')));
        form?.next(prevEl);
        return true;
      }
      form?.next(refs.current[i] ?? null);
      return true;
    },
    { priority: PRIORITY.field },
  );

  const input = (
    <span className="t-multiline">
      {lines.map((line, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          data-tfield={`${id}-${i}`}
          data-skip={props.skip ? 'true' : undefined}
          data-testid={props.testId ? `${props.testId}-${i}` : undefined}
          className="t-input"
          value={line}
          disabled={props.disabled}
          autoComplete="off"
          spellCheck={false}
          aria-label={`${labelText(props.label)} line ${i + 1}`}
          onChange={(e) => setLine(i, e.target.value)}
        />
      ))}
    </span>
  );
  return wrap(props, input);
}

/* ------------------------------------------------------------- yes / no */

export function YesNoInput(props: BaseProps & { value: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return wrap(
    props,
    <input
      data-tfield={id}
      data-skip={props.skip ? 'true' : undefined}
      data-testid={props.testId}
      className={`t-input t-yesno ${props.className ?? ''}`}
      value={props.value ? 'Yes' : 'No'}
      readOnly
      disabled={props.disabled}
      aria-label={labelText(props.label)}
      onKeyDown={(e) => {
        const k = e.key.toLowerCase();
        if (k === 'y') props.onChange(true);
        else if (k === 'n') props.onChange(false);
        else if (k === ' ') props.onChange(!props.value);
        else return;
        e.preventDefault();
      }}
      onDoubleClick={() => props.onChange(!props.value)}
    />,
  );
}

/* -------------------------------------------------------------- numbers */

/** Amount with Indian formatting; accepts arithmetic ("1200*3") and an optional Dr/Cr suffix. */
export function AmountInput(
  props: BaseProps & {
    value: number | null;
    onChange: (v: number | null) => void;
    /** Show/accept Dr / Cr (value signed +Dr / −Cr). */
    drCr?: boolean;
    /** When drCr: side assumed when the user types a plain number. */
    defaultSide?: 'Dr' | 'Cr';
    required?: boolean;
    allowNegative?: boolean;
    validate?: (v: number | null) => string | null;
    decimals?: number;
    /** Parser tried first (e.g. forex "$1,000 @ 83.25" → rupees); null → the usual parsing. */
    parseText?: (raw: string) => number | null;
    /** Text shown while editing instead of the formatted value (e.g. "$ 1,000.00 @ 83.25"). */
    editText?: string;
    /** Called with the typed text each time the value is sent to onChange. */
    onText?: (raw: string) => void;
  },
) {
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const decimals = props.decimals ?? 2;
  const display = (value: number | null | undefined) =>
    value === null || value === undefined || (value === 0 && !props.required)
      ? ''
      : props.drCr
        ? `${formatAmount(Math.abs(value), { decimals })} ${value < 0 ? 'Cr' : 'Dr'}`
        : formatAmount(value, { decimals }).replace('(-)', '-');
  const shown = text ?? display(props.value);
  const parse = (raw: string): number | null => {
    if (!raw.trim()) return null;
    // In-field calculation: '1500*12', '1000+18%' (calculator percentages) — plain numbers as before.
    let v = props.parseText?.(raw) ?? parseAmountExpression(raw);
    if (v === null) return null;
    if (props.drCr && !/\b(dr|cr)\.?\s*$/i.test(raw.trim()) && props.defaultSide === 'Cr') v = -v;
    return roundTo(v, decimals);
  };
  useValidator(id, () => {
    if (props.disabled || props.skip) return null;
    if (text !== null && text.trim() && parse(text) === null) return 'Invalid amount';
    const v = text !== null ? parse(text) : props.value;
    if (props.required && (v === null || v === 0)) return `${labelText(props.label)} cannot be zero`;
    if (!props.allowNegative && !props.drCr && v !== null && v < 0) return 'Amount cannot be negative';
    return props.validate ? props.validate(v) : null;
  });
  const commit = () => {
    if (text === null) return;
    // Leaving the field unchanged is not an edit (no "Quit?" for an untouched form).
    if (text !== display(props.value) && text !== props.editText) {
      const v = parse(text);
      if (v !== props.value) {
        props.onText?.(text);
        props.onChange(v);
      }
    }
    setText(null);
  };
  return wrap(
    props,
    <input
      data-tfield={id}
      data-skip={props.skip ? 'true' : undefined}
      data-testid={props.testId}
      className={`t-input t-amount ${props.className ?? ''}`}
      style={props.width ? { width: props.width } : undefined}
      value={shown}
      disabled={props.disabled}
      inputMode="decimal"
      autoComplete="off"
      aria-label={labelText(props.label)}
      onFocus={(e) => {
        setText(text === null && props.editText ? props.editText : shown);
        selectSoon(e.target);
      }}
      onChange={(e) => {
        setText(e.target.value);
        // Live value so totals update while typing.
        const v = parse(e.target.value);
        if (v !== null || !e.target.value.trim()) {
          props.onText?.(e.target.value);
          props.onChange(v);
        }
      }}
      onBlur={commit}
    />,
  );
}

/** Quantity / plain number. */
export function NumberInput(
  props: BaseProps & {
    value: number | null;
    onChange: (v: number | null) => void;
    decimals?: number;
    suffix?: string;
    required?: boolean;
    min?: number;
    max?: number;
  },
) {
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const shown =
    text ??
    (props.value === null || props.value === undefined
      ? ''
      : String(roundTo(props.value, props.decimals ?? 4)));
  useValidator(id, () => {
    if (props.disabled || props.skip) return null;
    const v = text !== null ? (text.trim() ? parseQtyExpression(text) : null) : props.value;
    if (text !== null && text.trim() && v === null) return 'Invalid number';
    if (props.required && (v === null || v === undefined)) return `${labelText(props.label)} is required`;
    if (v !== null && props.min !== undefined && v < props.min) return `Must be at least ${props.min}`;
    if (v !== null && props.max !== undefined && v > props.max) return `Must be at most ${props.max}`;
    return null;
  });
  return wrap(
    props,
    <span className="t-number-wrap">
      <input
        data-tfield={id}
        data-skip={props.skip ? 'true' : undefined}
        data-testid={props.testId}
        className={`t-input t-number ${props.className ?? ''}`}
        style={props.width ? { width: props.width } : undefined}
        value={shown}
        disabled={props.disabled}
        inputMode="decimal"
        autoComplete="off"
        aria-label={labelText(props.label)}
        onFocus={(e) => {
          setText(shown);
          selectSoon(e.target);
        }}
        onChange={(e) => {
          setText(e.target.value);
          const v = e.target.value.trim() ? parseQtyExpression(e.target.value) : null;
          if (v !== null || !e.target.value.trim())
            props.onChange(v === null ? null : roundTo(v, props.decimals ?? 4));
        }}
        onBlur={() => setText(null)}
      />
      {props.suffix ? <span className="t-suffix">{props.suffix}</span> : null}
    </span>,
  );
}

/* ---------------------------------------------------------------- date */

export function DateInput(
  props: BaseProps & {
    value: ISODate | null;
    onChange: (v: ISODate) => void;
    /** Reference date for partial input like "5" or "5-6". */
    reference?: ISODate;
    required?: boolean;
    min?: ISODate;
    max?: ISODate;
  },
) {
  const id = useId();
  const app = useTally();
  const [text, setText] = useState<string | null>(null);
  const ref = props.reference ?? props.value ?? app.date;
  const shown = text ?? formatDate(props.value);
  useValidator(id, () => {
    if (props.disabled || props.skip) return null;
    const v = text !== null ? (text.trim() ? parseDateInput(text, ref) : null) : props.value;
    if (text !== null && text.trim() && !v) return 'Invalid date';
    if (props.required !== false && !v) return 'Date is required';
    if (v && props.min && v < props.min) return `Date cannot be before ${formatDate(props.min)}`;
    if (v && props.max && v > props.max) return `Date cannot be after ${formatDate(props.max)}`;
    return null;
  });
  return wrap(
    props,
    <input
      data-tfield={id}
      data-skip={props.skip ? 'true' : undefined}
      data-testid={props.testId}
      className={`t-input t-date ${props.className ?? ''}`}
      style={props.width ? { width: props.width } : undefined}
      value={shown}
      disabled={props.disabled}
      autoComplete="off"
      aria-label={labelText(props.label)}
      onFocus={(e) => {
        setText(shown);
        selectSoon(e.target);
      }}
      onChange={(e) => {
        setText(e.target.value);
        const v = parseDateInput(e.target.value, ref);
        if (v) props.onChange(v);
      }}
      onBlur={() => setText(null)}
    />,
  );
}

/* -------------------------------------------------------------- select */

export interface SelectProps extends BaseProps {
  value: string | null;
  onChange: (id: string | null) => void;
  options: ListOption[];
  /** List title, e.g. "List of Groups". */
  title: string;
  required?: boolean | string;
  /** Alt+C / "Create": open a creation screen or create inline; resolve with the new id. */
  onCreate?: (typed: string) => Promise<string | null | undefined> | string | null | undefined | void;
  createLabel?: string;
  /** Text shown when value is null (e.g. "Not Applicable", "Primary"). */
  emptyLabel?: string;
  /** Label to show for the current value when it isn't in `options`. */
  displayValue?: string;
  /** Called after a pick (before moving to the next field). Return false to stay. */
  afterPick?: (id: string | null) => void | boolean;
  /** Don't move to the next field after picking. */
  stayAfterPick?: boolean;
  footer?: string;
  /** Accept free text that is not in the list (e.g. state names). */
  allowFreeText?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  /**
   * Where the list opens: the side "List of …" panel (default), or 'beside' — TallyPrime's small
   * popup right next to the field for short fixed choices (Nature of Group, Type of Unit).
   */
  popup?: 'side' | 'beside';
}

export function SelectInput(props: SelectProps) {
  const id = useId();
  const form = useForm();
  const [focused, setFocused] = useState(false);
  const [query, setQuery] = useState('');
  const [typed, setTyped] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(null);
  const localRef = useRef<HTMLInputElement | null>(null);
  const inputRef = props.inputRef ?? localRef;

  const current = props.options.find((o) => o.id === props.value);
  const label =
    current?.label ??
    props.displayValue ??
    (props.value === null && props.emptyLabel ? props.emptyLabel : (props.value ?? ''));

  const filtered = useMemo(
    () => (typed ? filterOptions(props.options, query) : props.options),
    [props.options, query, typed],
  );
  const selectable = useMemo(() => filtered.filter((o) => !o.header), [filtered]);

  useValidator(id, () => {
    if (props.disabled || props.skip) return null;
    if (props.required && !props.value) {
      return typeof props.required === 'string'
        ? props.required
        : `${labelText(props.label)} cannot be empty`;
    }
    return null;
  });

  const pick = (optId: string | null) => {
    const opt = optId ? props.options.find((o) => o.id === optId) : null;
    const value = opt?.special && opt.id === '__none__' ? null : optId;
    let stay = false;
    flushSync(() => {
      // Re-picking the current value is not an edit (an untouched alteration must not ask "Quit?").
      if (value !== props.value) props.onChange(value);
      setTyped(false);
      setQuery('');
      setMoved(false);
      stay = props.afterPick?.(value) === false;
    });
    if (!stay && !props.stayAfterPick) form?.next(inputRef.current);
  };

  const create = async () => {
    if (!props.onCreate) return;
    const newId = await props.onCreate(typed ? query : '');
    if (newId) {
      props.onChange(newId);
      setTyped(false);
      setQuery('');
    }
    inputRef.current?.focus();
  };

  /** The bar was moved from the keyboard since the field got focus (Enter then picks it). */
  const [moved, setMoved] = useState(false);
  const move = (delta: number) => {
    if (selectable.length === 0) return;
    const i = selectable.findIndex((o) => o.id === highlight);
    const next = Math.max(0, Math.min(selectable.length - 1, (i < 0 ? 0 : i) + delta));
    setHighlight(selectable[next]!.id);
    setMoved(true);
  };

  useKeys(
    (k) => {
      switch (k.combo) {
        case 'Up':
          move(-1);
          return true;
        case 'Down':
          move(1);
          return true;
        case 'PageUp':
          move(-15);
          return true;
        case 'PageDown':
          move(15);
          return true;
        case 'Ctrl+Home':
          setHighlight(selectable[0]?.id ?? null);
          setMoved(true);
          return true;
        case 'Ctrl+End':
          setHighlight(selectable[selectable.length - 1]?.id ?? null);
          setMoved(true);
          return true;
        case 'Alt+C':
          if (props.onCreate) {
            void create();
            return true;
          }
          return false;
        case 'Esc':
          // SPEC §6.2/§6.3: Esc on typed list text clears it and keeps the field's value;
          // with nothing typed, Esc goes on to the form (Quit?).
          if (!typed || !query) return false;
          setTyped(false);
          setQuery('');
          setMoved(false);
          setHighlight(
            props.value ??
              (props.emptyLabel ? '__none__' : (props.options.find((o) => !o.header)?.id ?? null)),
          );
          return true;
        case 'Enter':
        case 'Tab': {
          if (props.allowFreeText && typed && query.trim() && selectable.length === 0) {
            flushSync(() => {
              props.onChange(query.trim());
              setTyped(false);
              setQuery('');
            });
            form?.next(inputRef.current);
            return true;
          }
          if (!typed && props.value && !moved) {
            // Unchanged selection: keep it.
            pick(props.value);
            return true;
          }
          // The bar moved with Up/Down (or onto the first match of the typed text) wins.
          if (highlight) {
            pick(highlight);
            return true;
          }
          if (!props.required && !query.trim()) {
            pick(null);
            return true;
          }
          return true; // nothing to pick: stay
        }
      }
      return false;
    },
    { active: focused, priority: PRIORITY.field },
  );

  const input = (
    <span className={`t-select-wrap ${props.popup === 'beside' ? 'is-beside' : ''}`}>
      <input
        ref={inputRef}
        data-tfield={id}
        data-skip={props.skip ? 'true' : undefined}
        data-testid={props.testId}
        data-backnav={typed && query ? 'false' : undefined}
        className={`t-input t-select ${props.className ?? ''}`}
        style={props.width ? { width: props.width } : undefined}
        value={focused && typed ? query : label}
        disabled={props.disabled}
        autoComplete="off"
        spellCheck={false}
        aria-haspopup="listbox"
        aria-label={labelText(props.label) || props.title}
        onFocus={(e) => {
          setFocused(true);
          setTyped(false);
          setQuery('');
          setMoved(false);
          setHighlight(
            props.value ??
              (props.emptyLabel ? '__none__' : (props.options.find((o) => !o.header)?.id ?? null)),
          );
          selectSoon(e.target);
        }}
        onBlur={() => {
          setFocused(false);
          setTyped(false);
          setQuery('');
        }}
        onChange={(e) => {
          setTyped(true);
          setQuery(e.target.value);
          setHighlight(filterOptions(props.options, e.target.value).find((o) => !o.header)?.id ?? null);
        }}
      />
      {focused && props.popup === 'beside' ? (
        <span className="t-choice-pop" data-testid="t-choice-pop">
          <ListPopup
            inline
            title={props.title}
            options={filtered}
            highlightId={highlight}
            onPick={(oid) => pick(oid)}
            onHover={setHighlight}
          />
        </span>
      ) : focused ? (
        <ListPopup
          title={props.title}
          options={filtered}
          highlightId={highlight}
          onPick={(oid) => pick(oid)}
          onHover={setHighlight}
          onCreate={props.onCreate ? () => void create() : undefined}
          createLabel={props.createLabel}
          footer={props.footer}
        />
      ) : null}
    </span>
  );
  return wrap(props, input);
}

/** Options helper: add a "Not Applicable"/"Primary"/"End of List" special entry at the top. */
export function withNone(options: ListOption[], label: string): ListOption[] {
  return [{ id: '__none__', label, special: true }, ...options];
}

/** Static choice list (e.g. "Type of Unit": Simple / Compound). */
export function ChoiceInput<T extends string>(
  props: BaseProps & {
    value: T;
    onChange: (v: T) => void;
    choices: readonly { value: T; label: string }[];
    title: string;
    /** 'beside': small popup next to the field (see SelectProps.popup). */
    popup?: 'side' | 'beside';
  },
) {
  return (
    <SelectInput
      {...props}
      value={props.value}
      options={props.choices.map((c) => ({ id: c.value, label: c.label }))}
      onChange={(v) => v && props.onChange(v as T)}
      required
    />
  );
}

/**
 * Select a field's text on the next frame (after React re-renders its value), unless focus
 * has moved on or the user already typed — select() also focuses in Chromium, so an
 * unguarded late frame would pull focus back and swallow the first keystrokes.
 */
function selectSoon(el: HTMLInputElement) {
  // Select now as well: a key typed before the next frame (fast typing, a busy machine)
  // must replace the value, as in Tally, not append to it ("5" + "3" → "53").
  el.select();
  const value = el.value;
  requestAnimationFrame(() => {
    if (document.activeElement === el && el.value === value) el.select();
  });
}

function labelText(label: ReactNode): string {
  return typeof label === 'string' ? label : '';
}
