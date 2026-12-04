'use client';

/**
 * Inventory master forms — Stock Group, Stock Category, Stock Item, Unit, Godown.
 *
 * One component per kind, used three ways:
 *   · screen  `<kind>.create` / `<kind>.alter {id}` / `<kind>.display {id}` (screens.tsx)
 *   · secondary box "<Master> Creation (Secondary)" opened with Alt+C from a list
 *     (openInventoryMasterCreateDialog — also used by the voucher screens)
 *
 * Keys (TForm): Enter/Tab next field, Up/Shift+Tab previous, Ctrl+A accept,
 * Esc quit ("Quit?" when changed). Alt+D deletes (alteration), PageUp/PageDown
 * step to the previous/next master, F12 configures the stock item form.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { UQC_CODES } from '@/lib/tally/defaults';
import { getBooks, type Books } from '@/lib/tally/engine/books';
import { keepOpeningSplit } from '@/lib/tally/engine/opening-stock';
import { roundTo } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type {
  Godown,
  KindData,
  StockCategory,
  StockGroup,
  StockItem,
  TallyRecord,
  Unit,
} from '@/lib/tally/types';
import { useBooks, useNav, useTally, type TallyApp } from '../../core/app';
import { keyDispatcher, useKeys } from '../../core/keys';
import { CloseButton } from '../../ui/Dialog';
import {
  AmountInput,
  ChoiceInput,
  FieldRow,
  MultiLineInput,
  NumberInput,
  SelectInput,
  TextInput,
  TForm,
  withNone,
  YesNoInput,
} from '../../ui/Form';
import type { ListOption } from '../../ui/ListPopup';
import { OpeningBatchDates } from '../adv-inventory/OpeningBatchDates';
import {
  cleanName,
  compoundSymbol,
  COSTING_METHODS,
  defaultGodown,
  defaultStockCategory,
  defaultStockGroup,
  defaultStockItem,
  defaultUnit,
  deleteBlocker,
  descendantIds,
  duplicateMessage,
  INV_KIND_INFO,
  invName,
  mainGodownId,
  MARKET_METHODS,
  openingValueOf,
  rateFromValue,
  recordsOf,
  sortedIds,
  SUPPLY_TYPES,
  TAXABILITY,
  type InvKind,
} from './logic';
import styles from './inventory-masters.module.css';
import { canRemove } from '../security/ui';

export type FormMode = 'create' | 'alter' | 'display';

export interface InventoryFormProps {
  /** Record being altered / displayed. */
  id?: string;
  mode: FormMode;
  /** Opened as "(Secondary)" over another screen (Alt+C). */
  secondary?: boolean;
  /** Name typed in the list before Alt+C. */
  initialName?: string;
  onSaved: (id: string) => void;
  onQuit: () => void;
}

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');

/* ------------------------------------------------------------------ helpers */

/**
 * Form state + "changed" flag. Writing an unchanged value (amount fields re-commit
 * on blur) does not count as a change, so tabbing through a form never asks "Quit?".
 */
const isBlank = (v: unknown) => v === undefined || v === null || v === '' || v === 0;
/** Equal, or both "empty" (null / undefined / '' / 0 are the same blank field). */
const sameValue = (a: unknown, b: unknown) => Object.is(a, b) || (isBlank(a) && isBlank(b));

function useDraft<T extends object>(initial: () => T) {
  const [draft, setDraft] = useState<T>(initial);
  const [dirty, setDirty] = useState(false);
  const patch = (p: Partial<T>) => {
    const changed = (Object.keys(p) as (keyof T)[]).some((k) => !sameValue(draft[k], p[k]));
    if (!changed) return;
    setDraft((prev) => ({ ...prev, ...p }));
    setDirty(true);
  };
  const set = <K extends keyof T>(key: K, value: T[K]) => patch({ [key]: value } as unknown as Partial<T>);
  return { draft, set, patch, dirty };
}

/** Create or update a record; returns its id. Unknown fields of the old record are kept. */
function saveRecord<K extends InvKind>(
  app: TallyApp,
  kind: K,
  id: string | undefined,
  data: KindData[K],
): string {
  const prev = id ? app.store.get<K>(id) : undefined;
  if (prev) {
    app.store.put<K>({ ...prev, data: { ...prev.data, ...data } });
    return prev.id;
  }
  const rec: TallyRecord<K> = {
    id: newId(),
    companyId: app.companyId!,
    kind,
    data,
    deleted: false,
    updatedAt: new Date().toISOString(),
  };
  app.store.put(rec);
  return rec.id;
}

/** Alt+D: delete a master after the in-use checks and a "Delete?" confirmation. */
export async function deleteInventoryMaster(app: TallyApp, kind: InvKind, id: string): Promise<boolean> {
  if (!app.companyId) return false;
  const books = getBooks(app.store, app.companyId);
  const rec = app.store.get<InvKind>(id);
  if (!rec) return false;
  const blocker = deleteBlocker(books, kind, id);
  if (blocker) {
    app.notify(blocker, 'error');
    return false;
  }
  const name = invName(kind, rec.data);
  if (!canRemove(app, rec)) return false; // security: Access Denied
  const yes = await app.confirm('Delete?', {
    title: `${INV_KIND_INFO[kind].label}: ${name}`,
    defaultYes: false,
  });
  if (!yes) return false;
  app.store.remove(id);
  app.notify(`${INV_KIND_INFO[kind].label} "${name}" deleted.`, 'success');
  return true;
}

function nameOptions<T extends { id: string; data: { name: string } }>(
  records: Iterable<T>,
  exclude?: Set<string>,
): ListOption[] {
  const out: ListOption[] = [];
  for (const r of records) if (!exclude?.has(r.id)) out.push({ id: r.id, label: r.data.name });
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

function unitOptions(
  books: Books,
  opts: { simpleOnly?: boolean; exclude?: string | null } = {},
): ListOption[] {
  const out: ListOption[] = [];
  for (const u of books.units.values()) {
    if (opts.simpleOnly && u.data.type !== 'simple') continue;
    if (opts.exclude && u.id === opts.exclude) continue;
    out.push({ id: u.id, label: u.data.symbol, sub: u.data.formalName || undefined });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

/* --------------------------------------------------------------- form shell */

/**
 * Common wrapper: TForm + master-level keys (Alt+D, PageUp/PageDown,
 * Ctrl+Enter in display). Display mode disables every field.
 */
function FormShell({
  kind,
  id,
  mode,
  secondary,
  dirty,
  onAccept,
  onQuit,
  children,
  extraKeys,
}: {
  kind: InvKind;
  id?: string;
  mode: FormMode;
  secondary?: boolean;
  dirty: boolean;
  onAccept: () => boolean | void;
  onQuit: () => void;
  children: ReactNode;
  extraKeys?: (combo: string) => boolean;
}) {
  const app = useTally();
  const nav = useNav();

  const step = async (delta: number) => {
    if (!app.companyId || !id) return;
    if (dirty && mode === 'alter') {
      const yes = await app.confirm('Quit?', { defaultYes: true });
      if (!yes) return;
    }
    const ids = sortedIds(getBooks(app.store, app.companyId), kind);
    const target = ids[ids.indexOf(id) + delta];
    if (!target) {
      app.notify(delta < 0 ? 'This is the first master.' : 'This is the last master.');
      return;
    }
    nav.replace(`${kind}.${mode}`, { id: target });
  };

  useKeys((k) => {
    if (extraKeys?.(k.combo)) return true;
    if (secondary) return false;
    switch (k.combo) {
      case 'Alt+D':
        if (mode !== 'alter' || !id) return false;
        void deleteInventoryMaster(app, kind, id).then((done) => done && nav.pop());
        return true;
      case 'PageUp':
      case 'PageDown':
        if (mode === 'create' || !id) return false;
        void step(k.combo === 'PageUp' ? -1 : 1);
        return true;
      case 'Ctrl+Enter':
        if (mode !== 'display' || !id) return false;
        nav.replace(`${kind}.alter`, { id });
        return true;
    }
    return false;
  });

  return (
    <TForm
      onAccept={mode === 'display' ? () => onQuit() : onAccept}
      onQuit={onQuit}
      dirty={mode !== 'display' && dirty}
      className={styles.form}
      testId={`t-inv-${kind}-form`}
    >
      {mode === 'display' ? (
        <fieldset disabled className={styles.readonly}>
          {children}
        </fieldset>
      ) : (
        children
      )}
    </TForm>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <div className={styles.sectionTitle}>{children}</div>;
}

/* -------------------------------------------------------------- stock group */

const GST_GROUP_CHOICES = [
  { value: 'undefined', label: '♦ Undefined' },
  { value: 'applicable', label: '♦ Applicable' },
  { value: 'not-applicable', label: '♦ Not Applicable' },
] as const;
type GstChoice = (typeof GST_GROUP_CHOICES)[number]['value'];

function gstChoiceOf(v: boolean | undefined): GstChoice {
  return v === undefined ? 'undefined' : v ? 'applicable' : 'not-applicable';
}
function gstFromChoice(c: GstChoice): boolean | undefined {
  return c === 'undefined' ? undefined : c === 'applicable';
}

export function StockGroupForm({ id, mode, secondary, initialName, onSaved, onQuit }: InventoryFormProps) {
  const app = useTally();
  const books = useBooks();
  const gst = Boolean(app.company?.data.features.gst);
  const {
    draft: d,
    set,
    dirty,
  } = useDraft<StockGroup>(() => {
    const rec = id ? app.store.get<'stockGroup'>(id) : undefined;
    return rec ? { ...rec.data } : { ...defaultStockGroup(), name: cleanName(initialName) };
  });
  const records = useMemo(() => recordsOf(books, 'stockGroup'), [books]);
  const underOptions = useMemo(() => {
    const exclude = id ? descendantIds([...books.stockGroups.values()], id) : new Set<string>();
    if (id) exclude.add(id);
    return withNone(nameOptions(books.stockGroups.values(), exclude), '♦ Primary');
  }, [books, id]);

  const accept = () => {
    const name = cleanName(d.name);
    const dup = duplicateMessage('stockGroup', records, name, id, d.alias);
    if (dup) {
      app.notify(dup, 'error');
      return false;
    }
    const applicable = gst ? d.gstApplicable : undefined;
    const data: StockGroup = {
      name,
      alias: cleanName(d.alias) || undefined,
      parentId: d.parentId,
      addQuantities: d.addQuantities,
      gstApplicable: applicable,
      hsn: applicable ? d.hsn?.trim() || undefined : undefined,
      gstRate: applicable ? (d.gstRate ?? undefined) : undefined,
    };
    onSaved(saveRecord(app, 'stockGroup', id, data));
  };

  return (
    <FormShell
      kind="stockGroup"
      id={id}
      mode={mode}
      secondary={secondary}
      dirty={dirty}
      onAccept={accept}
      onQuit={onQuit}
    >
      <div className={cx(styles.band, styles.bandName)}>
        <TextInput
          label="Name"
          value={d.name}
          onChange={(v) => set('name', v)}
          required="Name cannot be empty"
          validate={(v) => duplicateMessage('stockGroup', records, v, id)}
          testId="t-inv-name"
        />
        <TextInput
          label="(alias)"
          value={d.alias ?? ''}
          onChange={(v) => set('alias', v)}
          validate={(v) => (v.trim() ? duplicateMessage('stockGroup', records, d.name, id, v) : null)}
        />
      </div>
      <div className={styles.rest}>
        <SelectInput
          label="Under"
          title="List of Stock Groups"
          options={underOptions}
          value={d.parentId}
          emptyLabel="♦ Primary"
          onChange={(v) => set('parentId', v)}
          onCreate={(typed) => openInventoryMasterCreateDialog(app, 'stockGroup', typed)}
          testId="t-inv-under"
        />
        <YesNoInput
          label="Should quantities of items be added"
          value={d.addQuantities}
          onChange={(v) => set('addQuantities', v)}
          testId="t-inv-addqty"
        />
        {gst ? (
          <>
            <SectionTitle>Statutory Details</SectionTitle>
            <ChoiceInput
              label="GST applicability"
              title="GST Applicability"
              choices={GST_GROUP_CHOICES}
              value={gstChoiceOf(d.gstApplicable)}
              onChange={(v) => set('gstApplicable', gstFromChoice(v))}
            />
            {d.gstApplicable ? (
              <div className={styles.indent}>
                <TextInput
                  label="HSN/SAC"
                  value={d.hsn ?? ''}
                  onChange={(v) => set('hsn', v.toUpperCase())}
                  maxLength={10}
                />
                <NumberInput
                  label="GST rate (%)"
                  value={d.gstRate ?? null}
                  onChange={(v) => set('gstRate', v ?? undefined)}
                  decimals={2}
                  min={0}
                  max={100}
                />
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </FormShell>
  );
}

/* ----------------------------------------------------------- stock category */

export function StockCategoryForm({ id, mode, secondary, initialName, onSaved, onQuit }: InventoryFormProps) {
  const app = useTally();
  const books = useBooks();
  const {
    draft: d,
    set,
    dirty,
  } = useDraft<StockCategory>(() => {
    const rec = id ? app.store.get<'stockCategory'>(id) : undefined;
    return rec ? { ...rec.data } : { ...defaultStockCategory(), name: cleanName(initialName) };
  });
  const records = useMemo(() => recordsOf(books, 'stockCategory'), [books]);
  const underOptions = useMemo(() => {
    const exclude = id ? descendantIds([...books.stockCategories.values()], id) : new Set<string>();
    if (id) exclude.add(id);
    return withNone(nameOptions(books.stockCategories.values(), exclude), '♦ Primary');
  }, [books, id]);

  const accept = () => {
    const name = cleanName(d.name);
    const dup = duplicateMessage('stockCategory', records, name, id, d.alias);
    if (dup) {
      app.notify(dup, 'error');
      return false;
    }
    onSaved(
      saveRecord(app, 'stockCategory', id, {
        name,
        alias: cleanName(d.alias) || undefined,
        parentId: d.parentId,
      }),
    );
  };

  return (
    <FormShell
      kind="stockCategory"
      id={id}
      mode={mode}
      secondary={secondary}
      dirty={dirty}
      onAccept={accept}
      onQuit={onQuit}
    >
      <div className={cx(styles.band, styles.bandName)}>
        <TextInput
          label="Name"
          value={d.name}
          onChange={(v) => set('name', v)}
          required="Name cannot be empty"
          validate={(v) => duplicateMessage('stockCategory', records, v, id)}
          testId="t-inv-name"
        />
        <TextInput
          label="(alias)"
          value={d.alias ?? ''}
          onChange={(v) => set('alias', v)}
          validate={(v) => (v.trim() ? duplicateMessage('stockCategory', records, d.name, id, v) : null)}
        />
      </div>
      <div className={styles.rest}>
        <SelectInput
          label="Under"
          title="List of Stock Categories"
          options={underOptions}
          value={d.parentId}
          emptyLabel="♦ Primary"
          onChange={(v) => set('parentId', v)}
          onCreate={(typed) => openInventoryMasterCreateDialog(app, 'stockCategory', typed)}
          testId="t-inv-under"
        />
      </div>
    </FormShell>
  );
}

/* --------------------------------------------------------------------- unit */

const UNIT_TYPES = [
  { value: 'simple', label: 'Simple' },
  { value: 'compound', label: 'Compound' },
] as const;

const UQC_OPTIONS: ListOption[] = withNone(
  UQC_CODES.map((c) => ({ id: c, label: c })),
  '♦ Not Applicable',
);

export function UnitForm({ id, mode, secondary, initialName, onSaved, onQuit }: InventoryFormProps) {
  const app = useTally();
  const books = useBooks();
  const {
    draft: d,
    set,
    dirty,
  } = useDraft<Unit>(() => {
    const rec = id ? app.store.get<'unit'>(id) : undefined;
    return rec ? { ...rec.data } : { ...defaultUnit(), symbol: cleanName(initialName) };
  });
  const records = useMemo(() => recordsOf(books, 'unit'), [books]);
  const firstOptions = useMemo(() => unitOptions(books, { simpleOnly: true, exclude: id }), [books, id]);
  const secondOptions = useMemo(
    () => unitOptions(books, { simpleOnly: true, exclude: id }).filter((o) => o.id !== d.firstUnitId),
    [books, id, d.firstUnitId],
  );
  const compound = d.type === 'compound';
  const symbol = compound
    ? d.firstUnitId && d.secondUnitId && d.conversion
      ? compoundSymbol(books.unitSymbol(d.firstUnitId), d.conversion, books.unitSymbol(d.secondUnitId))
      : ''
    : cleanName(d.symbol);

  const accept = () => {
    if (compound) {
      if (!d.firstUnitId || !d.secondUnitId) {
        app.notify('Select the first and the second unit', 'error');
        return false;
      }
      if (d.firstUnitId === d.secondUnitId) {
        app.notify('First and second unit cannot be the same', 'error');
        return false;
      }
      if (!d.conversion || d.conversion <= 0) {
        app.notify('Conversion must be more than zero', 'error');
        return false;
      }
    }
    if (!symbol) {
      app.notify('Symbol cannot be empty', 'error');
      return false;
    }
    const dup = duplicateMessage('unit', records, symbol, id);
    if (dup) {
      app.notify(dup, 'error');
      return false;
    }
    const data: Unit = compound
      ? {
          type: 'compound',
          symbol,
          decimals: books.unitDecimals(d.firstUnitId),
          firstUnitId: d.firstUnitId,
          conversion: roundTo(d.conversion ?? 1, 4),
          secondUnitId: d.secondUnitId,
          formalName: undefined,
          uqc: undefined,
        }
      : {
          type: 'simple',
          symbol,
          formalName: cleanName(d.formalName) || undefined,
          uqc: d.uqc || undefined,
          decimals: Math.max(0, Math.min(4, Math.round(d.decimals ?? 0))),
          firstUnitId: undefined,
          conversion: undefined,
          secondUnitId: undefined,
        };
    onSaved(saveRecord(app, 'unit', id, data));
  };

  return (
    <FormShell
      kind="unit"
      id={id}
      mode={mode}
      secondary={secondary}
      dirty={dirty}
      onAccept={accept}
      onQuit={onQuit}
    >
      <div className={cx(styles.rest, styles.roomy)}>
        <ChoiceInput
          label="Type"
          title="Types of Units"
          popup="beside"
          choices={UNIT_TYPES}
          value={d.type}
          onChange={(v) => set('type', v)}
          testId="t-inv-unit-type"
        />
        {compound ? (
          <>
            <SelectInput
              label="First unit"
              title="List of Units"
              options={firstOptions}
              value={d.firstUnitId ?? null}
              onChange={(v) => set('firstUnitId', v ?? undefined)}
              onCreate={(typed) => openInventoryMasterCreateDialog(app, 'unit', typed)}
              required="Select the first unit"
              testId="t-inv-unit-first"
            />
            <NumberInput
              label="Conversion"
              value={d.conversion ?? null}
              onChange={(v) => set('conversion', v ?? undefined)}
              decimals={4}
              min={0}
              required
              testId="t-inv-unit-conv"
            />
            <SelectInput
              label="Second unit"
              title="List of Units"
              options={secondOptions}
              value={d.secondUnitId ?? null}
              onChange={(v) => set('secondUnitId', v ?? undefined)}
              onCreate={(typed) => openInventoryMasterCreateDialog(app, 'unit', typed)}
              required="Select the second unit"
              testId="t-inv-unit-second"
            />
            <FieldRow label="Symbol">
              <span className={styles.whereUnit} data-testid="t-inv-unit-compound-symbol">
                {symbol}
              </span>
            </FieldRow>
          </>
        ) : (
          <>
            <TextInput
              label="Symbol"
              value={d.symbol}
              onChange={(v) => set('symbol', v)}
              required="Symbol cannot be empty"
              validate={(v) => duplicateMessage('unit', records, v, id)}
              maxLength={30}
              testId="t-inv-name"
            />
            <TextInput
              label="Formal name"
              value={d.formalName ?? ''}
              onChange={(v) => set('formalName', v)}
              testId="t-inv-unit-formal"
            />
            <SelectInput
              label="Unit Quantity Code (UQC)"
              title="List of UQCs"
              options={UQC_OPTIONS}
              value={d.uqc ?? null}
              emptyLabel="♦ Not Applicable"
              onChange={(v) => set('uqc', v ?? undefined)}
              testId="t-inv-unit-uqc"
            />
            <NumberInput
              label="Number of decimal places"
              value={d.decimals}
              onChange={(v) => set('decimals', v ?? 0)}
              decimals={0}
              min={0}
              max={4}
              testId="t-inv-unit-decimals"
            />
          </>
        )}
      </div>
    </FormShell>
  );
}

/* ------------------------------------------------------------------- godown */

export function GodownForm({ id, mode, secondary, initialName, onSaved, onQuit }: InventoryFormProps) {
  const app = useTally();
  const books = useBooks();
  const {
    draft: d,
    set,
    dirty,
  } = useDraft<Godown>(() => {
    const rec = id ? app.store.get<'godown'>(id) : undefined;
    return rec ? { ...rec.data } : { ...defaultGodown(), name: cleanName(initialName) };
  });
  const records = useMemo(() => recordsOf(books, 'godown'), [books]);
  const underOptions = useMemo(() => {
    const exclude = id ? descendantIds([...books.godowns.values()], id) : new Set<string>();
    if (id) exclude.add(id);
    return withNone(nameOptions(books.godowns.values(), exclude), '♦ Primary');
  }, [books, id]);

  const accept = () => {
    const name = cleanName(d.name);
    const dup = duplicateMessage('godown', records, name, id, d.alias);
    if (dup) {
      app.notify(dup, 'error');
      return false;
    }
    const data: Godown = {
      name,
      alias: cleanName(d.alias) || undefined,
      parentId: d.parentId,
      address: (d.address ?? '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .join('\n'),
      thirdParty: Boolean(d.thirdParty),
      // Job work (job-work area): the principal's stock we hold — not ours.
      thirdPartyWithUs: (d.thirdPartyWithUs && !d.thirdParty) || undefined,
      reserved: d.reserved,
    };
    onSaved(saveRecord(app, 'godown', id, data));
  };

  return (
    <FormShell
      kind="godown"
      id={id}
      mode={mode}
      secondary={secondary}
      dirty={dirty}
      onAccept={accept}
      onQuit={onQuit}
    >
      <div className={cx(styles.band, styles.bandName)}>
        <TextInput
          label="Name"
          value={d.name}
          onChange={(v) => set('name', v)}
          required="Name cannot be empty"
          validate={(v) => duplicateMessage('godown', records, v, id)}
          disabled={Boolean(d.reserved)}
          testId="t-inv-name"
        />
        <TextInput
          label="(alias)"
          value={d.alias ?? ''}
          onChange={(v) => set('alias', v)}
          validate={(v) => (v.trim() ? duplicateMessage('godown', records, d.name, id, v) : null)}
        />
      </div>
      <div className={styles.rest}>
        <SelectInput
          label="Under"
          title="List of Godowns"
          options={underOptions}
          value={d.parentId}
          emptyLabel="♦ Primary"
          onChange={(v) => set('parentId', v)}
          onCreate={(typed) => openInventoryMasterCreateDialog(app, 'godown', typed)}
          testId="t-inv-under"
        />
        <MultiLineInput
          label="Address"
          value={d.address ?? ''}
          onChange={(v) => set('address', v)}
          maxLines={5}
          testId="t-inv-address"
        />
        <YesNoInput
          label="Our stock with third party"
          value={Boolean(d.thirdParty)}
          onChange={(v) => set('thirdParty', v)}
          testId="t-inv-thirdparty"
        />
        {books.data.features.jobWork || d.thirdPartyWithUs ? (
          <YesNoInput
            label="Third party stock with us"
            value={Boolean(d.thirdPartyWithUs) && !d.thirdParty}
            onChange={(v) => set('thirdPartyWithUs', v)}
            disabled={Boolean(d.thirdParty)}
            skip={Boolean(d.thirdParty)}
            testId="t-inv-thirdparty-with-us"
          />
        ) : null}
      </div>
    </FormShell>
  );
}

/* --------------------------------------------------------------- stock item */

/** F12 options of the stock item form (kept per browser). */
export interface StockItemConfig {
  aliases: boolean;
  partNo: boolean;
  description: boolean;
  category: boolean;
  altUnits: boolean;
  standardRates: boolean;
  costing: boolean;
  mrpReorder: boolean;
}

const ITEM_CONFIG_KEY = 'tally-inv-item-config';
const ITEM_CONFIG_DEFAULT: StockItemConfig = {
  aliases: true,
  partNo: true,
  description: true,
  category: true,
  altUnits: true,
  standardRates: true,
  costing: true,
  mrpReorder: true,
};

function readItemConfig(): StockItemConfig {
  try {
    const raw = localStorage.getItem(ITEM_CONFIG_KEY);
    return raw
      ? { ...ITEM_CONFIG_DEFAULT, ...(JSON.parse(raw) as Partial<StockItemConfig>) }
      : ITEM_CONFIG_DEFAULT;
  } catch {
    return ITEM_CONFIG_DEFAULT;
  }
}
function writeItemConfig(c: StockItemConfig) {
  try {
    localStorage.setItem(ITEM_CONFIG_KEY, JSON.stringify(c));
  } catch {
    // storage unavailable — the configuration just isn't remembered
  }
}

const ITEM_CONFIG_LABELS: { key: keyof StockItemConfig; label: string }[] = [
  { key: 'aliases', label: 'Provide aliases for Name' },
  { key: 'partNo', label: 'Provide Part No. for Stock Items' },
  { key: 'description', label: 'Provide Descriptions for Stock Items' },
  { key: 'category', label: 'Use Stock Category for Stock Items' },
  { key: 'altUnits', label: 'Use Alternate Units' },
  { key: 'standardRates', label: 'Provide Standard Buying and Selling Rates' },
  { key: 'costing', label: 'Use Costing and Market Valuation Methods' },
  { key: 'mrpReorder', label: 'Provide MRP and Reorder Level' },
];

function ItemConfigDialog({
  initial,
  onDone,
}: {
  initial: StockItemConfig;
  onDone: (c: StockItemConfig | undefined) => void;
}) {
  const [c, setC] = useState(initial);
  const [dirty, setDirty] = useState(false);
  return (
    <div className="t-dialog-backdrop">
      <div
        className={cx('t-dialog', styles.config)}
        role="dialog"
        aria-modal="true"
        aria-label="Configuration"
        style={{ width: 520 }}
      >
        <div className="t-dialog-title">
          <span>Configuration</span>
          <CloseButton onClick={() => keyDispatcher.press('Esc')} />
        </div>
        <div className="t-dialog-body">
          <TForm
            onAccept={() => onDone(c)}
            onQuit={() => onDone(undefined)}
            dirty={dirty}
            confirmAccept={false}
            testId="t-inv-item-config"
          >
            {ITEM_CONFIG_LABELS.map((x) => (
              <YesNoInput
                key={x.key}
                label={x.label}
                value={c[x.key]}
                onChange={(v) => {
                  setC((p) => ({ ...p, [x.key]: v }));
                  setDirty(true);
                }}
              />
            ))}
          </TForm>
        </div>
      </div>
    </div>
  );
}

const GST_ITEM_CHOICES = [
  { value: 'applicable', label: '♦ Applicable' },
  { value: 'not-applicable', label: '♦ Not Applicable' },
] as const;

export function StockItemForm({ id, mode, secondary, initialName, onSaved, onQuit }: InventoryFormProps) {
  const app = useTally();
  const books = useBooks();
  const features = app.company?.data.features;
  const gst = Boolean(features?.gst);
  const multiGodown = Boolean(features?.multipleGodowns);
  const batches = Boolean(features?.batches);
  const [config, setConfig] = useState<StockItemConfig>(readItemConfig);
  const {
    draft: d,
    set,
    patch,
    dirty,
  } = useDraft<StockItem>(() => {
    const rec = id ? app.store.get<'stockItem'>(id) : undefined;
    const b = getBooks(app.store, app.companyId!);
    if (rec) {
      // Normalise optional fields to what the inputs write back, so an untouched form stays unchanged.
      const x = rec.data;
      return {
        ...x,
        categoryId: x.categoryId ?? null,
        altUnitId: x.altUnitId ?? null,
        altConversion: x.altUnitId ? (x.altConversion ?? 1) : x.altConversion,
        taxability: x.taxability ?? (x.gstApplicable ? 'taxable' : undefined),
        typeOfSupply: x.typeOfSupply ?? 'goods',
        openingGodownId: x.openingGodownId ?? mainGodownId(b),
      };
    }
    return { ...defaultStockItem({ gst, mainGodownId: mainGodownId(b) }), name: cleanName(initialName) };
  });

  const records = useMemo(() => recordsOf(books, 'stockItem'), [books]);
  const groupOptions = useMemo(() => withNone(nameOptions(books.stockGroups.values()), '♦ Primary'), [books]);
  const categoryOptions = useMemo(
    () => withNone(nameOptions(books.stockCategories.values()), '♦ Not Applicable'),
    [books],
  );
  const unitOpts = useMemo(() => withNone(unitOptions(books), '♦ Not Applicable'), [books]);
  const altUnitOpts = useMemo(
    () => withNone(unitOptions(books, { exclude: d.unitId }), '♦ Not Applicable'),
    [books, d.unitId],
  );
  const godownOpts = useMemo(() => nameOptions(books.godowns.values()), [books]);

  const showCategory = config.category && (books.stockCategories.size > 0 || Boolean(d.categoryId));
  const mainUnit = books.unitSymbol(d.unitId);
  const altUnit = books.unitSymbol(d.altUnitId);
  const qtyDecimals = books.unitDecimals(d.unitId);
  const showGodown = multiGodown && godownOpts.length > 0;

  const openConfig = async () => {
    const prev = document.activeElement as HTMLElement | null;
    const next = await app.openDialog<StockItemConfig>((close) => (
      <ItemConfigDialog initial={config} onDone={(c) => close(c)} />
    ));
    if (next) {
      setConfig(next);
      writeItemConfig(next);
    }
    requestAnimationFrame(() => prev?.focus());
  };

  const accept = () => {
    const name = cleanName(d.name);
    const dup = duplicateMessage('stockItem', records, name, id, config.aliases ? d.alias : undefined);
    if (dup) {
      app.notify(dup, 'error');
      return false;
    }
    const alt = d.unitId && d.altUnitId && d.altUnitId !== d.unitId ? d.altUnitId : null;
    if (alt && (!d.conversion || d.conversion <= 0 || !d.altConversion || d.altConversion <= 0)) {
      app.notify('Enter the conversion between the alternate unit and the main unit', 'error');
      return false;
    }
    const qty = roundTo(d.openingQty || 0, Math.max(qtyDecimals, 0));
    const value = Math.round((d.openingValue || 0) * 100) / 100;
    const applicable = gst ? d.gstApplicable : false;
    const taxability = applicable ? (d.taxability ?? 'taxable') : undefined;
    const data: StockItem = {
      ...d,
      name,
      alias: config.aliases ? cleanName(d.alias) || undefined : d.alias,
      partNo: d.partNo?.trim() || undefined,
      description: d.description?.trim() || undefined,
      groupId: d.groupId,
      categoryId: d.categoryId ?? null,
      unitId: d.unitId,
      altUnitId: alt,
      conversion: alt ? roundTo(d.conversion ?? 1, 4) : undefined,
      altConversion: alt ? roundTo(d.altConversion ?? 1, 4) : undefined,
      gstApplicable: Boolean(applicable),
      hsn: applicable ? d.hsn?.trim().toUpperCase() || undefined : undefined,
      taxability,
      gstRate: applicable ? (taxability === 'taxable' ? (d.gstRate ?? undefined) : 0) : undefined,
      typeOfSupply: d.typeOfSupply ?? 'goods',
      openingQty: qty,
      openingRate: d.openingRate || 0,
      openingValue: value,
      openingGodownId: showGodown ? (d.openingGodownId ?? mainGodownId(books)) : (d.openingGodownId ?? null),
      openingBatch: batches ? d.openingBatch?.trim() || undefined : d.openingBatch,
      // Godown / batch split of a split company: kept while the opening totals are unchanged.
      ...(d.openingAllocations ? { openingAllocations: keepOpeningSplit(d, qty, value) } : null),
    };
    onSaved(saveRecord(app, 'stockItem', id, data));
  };

  // Value follows Quantity × Rate; an edited Value sets the Rate (Value ÷ Quantity).
  const setQty = (q: number | null) => {
    if ((q ?? 0) === (d.openingQty || 0)) return;
    patch({ openingQty: q ?? 0, openingValue: openingValueOf(q, d.openingRate) });
  };
  const setRate = (r: number | null) => {
    // The rate box shows 2 decimals and re-commits on blur: ignore that echo of a derived rate.
    if (roundTo(r ?? 0, 2) === roundTo(d.openingRate || 0, 2)) return;
    patch({ openingRate: r ?? 0, openingValue: openingValueOf(d.openingQty, r) });
  };
  const setValue = (v: number | null) => {
    if (roundTo(v ?? 0, 2) === roundTo(d.openingValue || 0, 2)) return;
    patch({
      openingValue: v ?? 0,
      openingRate: d.openingQty ? rateFromValue(d.openingQty, v, d.openingRate) : d.openingRate,
    });
  };

  return (
    <FormShell
      kind="stockItem"
      id={id}
      mode={mode}
      secondary={secondary}
      dirty={dirty}
      onAccept={accept}
      onQuit={onQuit}
      extraKeys={(combo) => {
        if (combo === 'F12' && mode !== 'display') {
          void openConfig();
          return true;
        }
        return false;
      }}
    >
      <div className={cx(styles.band, styles.bandName, styles.tall)}>
        <TextInput
          label="Name"
          value={d.name}
          onChange={(v) => set('name', v)}
          required="Name cannot be empty"
          validate={(v) => duplicateMessage('stockItem', records, v, id)}
          testId="t-inv-name"
        />
        {config.aliases ? (
          <TextInput
            label="(alias)"
            value={d.alias ?? ''}
            onChange={(v) => set('alias', v)}
            validate={(v) => (v.trim() ? duplicateMessage('stockItem', records, d.name, id, v) : null)}
            testId="t-inv-alias"
          />
        ) : null}
        {config.partNo ? (
          <TextInput
            label="Part no."
            value={d.partNo ?? ''}
            onChange={(v) => set('partNo', v)}
            testId="t-inv-partno"
          />
        ) : null}
        {config.description ? (
          <TextInput
            label="Description"
            value={d.description ?? ''}
            onChange={(v) => set('description', v)}
            testId="t-inv-description"
          />
        ) : null}
      </div>

      <div className={styles.cols}>
        <div className={styles.col}>
          <SelectInput
            label="Under"
            title="List of Stock Groups"
            options={groupOptions}
            value={d.groupId}
            emptyLabel="♦ Primary"
            onChange={(v) => set('groupId', v)}
            onCreate={(typed) => openInventoryMasterCreateDialog(app, 'stockGroup', typed)}
            testId="t-inv-under"
          />
          {showCategory ? (
            <SelectInput
              label="Category"
              title="List of Stock Categories"
              options={categoryOptions}
              value={d.categoryId}
              emptyLabel="♦ Not Applicable"
              onChange={(v) => set('categoryId', v)}
              onCreate={(typed) => openInventoryMasterCreateDialog(app, 'stockCategory', typed)}
              testId="t-inv-category"
            />
          ) : null}
          <SelectInput
            label="Units"
            title="List of Units"
            options={unitOpts}
            value={d.unitId}
            emptyLabel="♦ Not Applicable"
            onChange={(v) => patch({ unitId: v, altUnitId: v && d.altUnitId !== v ? d.altUnitId : null })}
            onCreate={(typed) => openInventoryMasterCreateDialog(app, 'unit', typed)}
            testId="t-inv-units"
          />
          {config.altUnits && d.unitId ? (
            <>
              <SelectInput
                label="Alternate units"
                title="List of Units"
                options={altUnitOpts}
                value={d.altUnitId ?? null}
                emptyLabel="♦ Not Applicable"
                onChange={(v) =>
                  patch({
                    altUnitId: v,
                    altConversion: v ? (d.altConversion ?? 1) : undefined,
                    conversion: v ? d.conversion : undefined,
                  })
                }
                onCreate={(typed) => openInventoryMasterCreateDialog(app, 'unit', typed)}
                testId="t-inv-altunits"
              />
              {d.altUnitId ? (
                <FieldRow label="Where">
                  <span className={styles.where}>
                    <NumberInput
                      bare
                      label="Alternate quantity"
                      value={d.altConversion ?? null}
                      onChange={(v) => set('altConversion', v ?? undefined)}
                      decimals={4}
                      min={0}
                      testId="t-inv-altconv"
                    />
                    <span className={styles.whereUnit}>{altUnit}</span>
                    <span>=</span>
                    <NumberInput
                      bare
                      label="Main quantity"
                      value={d.conversion ?? null}
                      onChange={(v) => set('conversion', v ?? undefined)}
                      decimals={4}
                      min={0}
                      testId="t-inv-conv"
                    />
                    <span className={styles.whereUnit}>{mainUnit}</span>
                  </span>
                </FieldRow>
              ) : null}
            </>
          ) : null}

          {config.costing || config.standardRates || config.mrpReorder ? (
            <SectionTitle>Additional Details</SectionTitle>
          ) : null}
          {config.costing ? (
            <>
              <ChoiceInput
                label="Costing method"
                title="Costing Methods"
                choices={COSTING_METHODS}
                value={d.costingMethod}
                onChange={(v) => set('costingMethod', v)}
                testId="t-inv-costing"
              />
              <ChoiceInput
                label="Market valuation method"
                title="Market Valuation Methods"
                choices={MARKET_METHODS}
                value={d.marketValuation}
                onChange={(v) => set('marketValuation', v)}
                testId="t-inv-market"
              />
            </>
          ) : null}
          {config.standardRates ? (
            <>
              <AmountInput
                label="Standard cost"
                value={d.standardCost ?? null}
                onChange={(v) => set('standardCost', v ?? undefined)}
                testId="t-inv-stdcost"
              />
              <AmountInput
                label="Standard selling price"
                value={d.standardPrice ?? null}
                onChange={(v) => set('standardPrice', v ?? undefined)}
                testId="t-inv-stdprice"
              />
            </>
          ) : null}
          {config.mrpReorder ? (
            <>
              <AmountInput
                label="MRP"
                value={d.mrp ?? null}
                onChange={(v) => set('mrp', v ?? undefined)}
                testId="t-inv-mrp"
              />
              <NumberInput
                label="Reorder level"
                value={d.reorderLevel ?? null}
                onChange={(v) => set('reorderLevel', v ?? undefined)}
                decimals={qtyDecimals}
                min={0}
                suffix={mainUnit}
                testId="t-inv-reorder"
              />
            </>
          ) : null}
          {batches ? (
            <>
              {/* Batches (adv-inventory): batch-wise items get a Batch line in vouchers. */}
              <YesNoInput
                label="Maintain in batches"
                value={Boolean(d.batchWise)}
                onChange={(v) => set('batchWise', v)}
                testId="t-inv-batchwise"
              />
              {d.batchWise ? (
                <div className={styles.indent}>
                  <YesNoInput
                    label="Track date of manufacture"
                    value={Boolean(d.trackMfgDate)}
                    onChange={(v) => set('trackMfgDate', v)}
                    testId="t-inv-track-mfg"
                  />
                  <YesNoInput
                    label="Use expiry dates"
                    value={Boolean(d.useExpiry)}
                    onChange={(v) => set('useExpiry', v)}
                    testId="t-inv-use-expiry"
                  />
                </div>
              ) : null}
            </>
          ) : null}
        </div>

        <div className={styles.col}>
          <SectionTitle>Statutory Details</SectionTitle>
          {gst ? (
            <>
              <ChoiceInput
                label="GST Applicable"
                title="GST Applicability"
                choices={GST_ITEM_CHOICES}
                value={d.gstApplicable ? 'applicable' : 'not-applicable'}
                onChange={(v) => set('gstApplicable', v === 'applicable')}
                testId="t-inv-gst"
              />
              {d.gstApplicable ? (
                <div className={styles.indent}>
                  <TextInput
                    label="HSN/SAC"
                    value={d.hsn ?? ''}
                    onChange={(v) => set('hsn', v.toUpperCase())}
                    maxLength={10}
                    testId="t-inv-hsn"
                  />
                  <ChoiceInput
                    label="Taxability"
                    title="Taxability Types"
                    choices={TAXABILITY}
                    value={d.taxability ?? 'taxable'}
                    onChange={(v) => set('taxability', v)}
                    testId="t-inv-taxability"
                  />
                  {(d.taxability ?? 'taxable') === 'taxable' ? (
                    <NumberInput
                      label="GST rate (%)"
                      value={d.gstRate ?? null}
                      onChange={(v) => set('gstRate', v ?? undefined)}
                      decimals={2}
                      min={0}
                      max={100}
                      testId="t-inv-gstrate"
                    />
                  ) : null}
                  <ChoiceInput
                    label="Type of Supply"
                    title="Types of Supply"
                    choices={SUPPLY_TYPES}
                    value={d.typeOfSupply ?? 'goods'}
                    onChange={(v) => set('typeOfSupply', v)}
                    testId="t-inv-supply"
                  />
                  {d.gstRate === undefined && (d.taxability ?? 'taxable') === 'taxable' ? (
                    <div className={styles.hint}>Blank rate: taken from the stock group.</div>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : (
            <div className={styles.hint} style={{ paddingLeft: 0 }}>
              GST is not enabled for this company (F11: Features).
            </div>
          )}
        </div>
      </div>

      <div className={styles.opening}>
        <div className={cx(styles.openingGrid, showGodown && styles.withGodown, batches && styles.withBatch)}>
          <span className={styles.capBlank} />
          <span className={styles.colon} />
          <span className={styles.openingCap}>Quantity</span>
          <span className={styles.openingCap}>Rate</span>
          <span className={cx(styles.openingCap, styles.left)}>per</span>
          <span className={styles.openingCap}>Value</span>
          {showGodown ? (
            <span className={cx(styles.openingCap, styles.left, styles.capExtra)}>Godown</span>
          ) : null}
          {batches ? (
            <span className={cx(styles.openingCap, styles.left, styles.capExtra)}>Batch</span>
          ) : null}

          <span className={styles.openingLabel}>Opening Balance</span>
          <span className={styles.colon}>:</span>
          <NumberInput
            bare
            label="Opening quantity"
            value={d.openingQty || null}
            onChange={setQty}
            decimals={qtyDecimals}
            min={0}
            suffix={mainUnit}
            testId="t-inv-open-qty"
          />
          <AmountInput
            bare
            label="Opening rate"
            value={d.openingRate || null}
            onChange={setRate}
            testId="t-inv-open-rate"
          />
          <span className={styles.openingPer}>{mainUnit}</span>
          <AmountInput
            bare
            label="Opening value"
            value={d.openingValue || null}
            onChange={setValue}
            testId="t-inv-open-value"
          />
          {showGodown ? (
            <span className={styles.openingExtra}>
              <SelectInput
                bare
                label="Godown"
                title="List of Godowns"
                options={godownOpts}
                value={d.openingGodownId ?? mainGodownId(books)}
                onChange={(v) => set('openingGodownId', v)}
                onCreate={(typed) => openInventoryMasterCreateDialog(app, 'godown', typed)}
                skip={!d.openingQty}
                testId="t-inv-open-godown"
              />
            </span>
          ) : null}
          {batches ? (
            <span className={styles.openingExtra}>
              <TextInput
                bare
                label="Batch"
                value={d.openingBatch ?? ''}
                onChange={(v) => set('openingBatch', v)}
                skip={!d.openingQty}
                testId="t-inv-open-batch"
              />
            </span>
          ) : null}
        </div>
        <OpeningBatchDates item={d} batches={batches} booksFrom={books.booksFrom} onChange={patch} />
      </div>
    </FormShell>
  );
}

/* ---------------------------------------------------------------- dispatch */

export const FORMS: Record<InvKind, (props: InventoryFormProps) => ReactNode> = {
  stockGroup: StockGroupForm,
  stockCategory: StockCategoryForm,
  stockItem: StockItemForm,
  unit: UnitForm,
  godown: GodownForm,
};

export function InventoryMasterForm({ kind, ...props }: InventoryFormProps & { kind: InvKind }) {
  const Form = FORMS[kind];
  return <Form {...props} />;
}

/* -------------------------------------------------------- secondary (Alt+C) */

export function SecondaryFrame({ kind, children }: { kind: InvKind; children: ReactNode }) {
  const app = useTally();
  const title = `${INV_KIND_INFO[kind].label} Creation (Secondary)`;
  return (
    <div className={cx('t-dialog-backdrop', styles.secBackdrop)}>
      <div
        className={cx(styles.secBox, kind !== 'stockItem' && styles.narrow)}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="t-inv-secondary"
      >
        <div className={cx('t-dialog-title', styles.secTitle)}>
          <span>{title}</span>
          <span className={styles.secCompany}>{app.company?.data.name ?? ''}</span>
          {/* ✕ = Esc, so a changed form still asks "Quit?". */}
          <CloseButton onClick={() => keyDispatcher.press('Esc')} />
        </div>
        <div className={styles.secBody}>{children}</div>
      </div>
    </div>
  );
}

/**
 * Alt+C from a list of stock items / units / godowns / stock groups / categories:
 * opens "<Master> Creation (Secondary)" over the current screen and resolves
 * with the new master's id (undefined when the user quits).
 */
export function openInventoryMasterCreateDialog(
  app: TallyApp,
  kind: 'stockItem' | 'unit' | 'godown' | 'stockGroup' | 'stockCategory',
  initialName?: string,
): Promise<string | undefined> {
  if (!app.companyId) {
    app.notify('Open a company first (F3).', 'error');
    return Promise.resolve(undefined);
  }
  return app.openDialog<string>((close) => (
    <SecondaryFrame kind={kind}>
      <InventoryMasterForm
        kind={kind}
        mode="create"
        secondary
        initialName={initialName}
        onSaved={(newRecordId) => {
          const rec = app.store.get<InvKind>(newRecordId);
          if (rec)
            app.notify(`${INV_KIND_INFO[kind].label} "${invName(kind, rec.data)}" created.`, 'success');
          close(newRecordId);
        }}
        onQuit={() => close(undefined)}
      />
    </SecondaryFrame>
  ));
}
