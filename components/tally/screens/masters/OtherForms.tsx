'use client';

/**
 * Currency, Cost Category, Cost Centre, Budget and Scenario creation /
 * alteration / display.
 */
import { useMemo } from 'react';
import { formatAmount, formatDrCr, round2 } from '@/lib/tally/format';
import type { Budget, CostCategory, CostCentre, Currency, Scenario } from '@/lib/tally/types';
import { useBooks, useList, useTally } from '../../core/app';
import {
  AmountInput,
  ChoiceInput,
  DateInput,
  NumberInput,
  SelectInput,
  TextInput,
  TForm,
  withNone,
  YesNoInput,
} from '../../ui/Form';
import type { ListOption } from '../../ui/ListPopup';
import {
  END_OF_LIST,
  ledgerOptions,
  MasterShell,
  PRIMARY_LABEL,
  realId,
  useGroupOptions,
  useMasterState,
  useQuickCreate,
  type MasterFormProps,
} from './common';
import {
  defaultBudget,
  defaultCostCategory,
  defaultCostCentre,
  defaultCurrency,
  defaultScenario,
  duplicateMessage,
} from './logic';

const LW = '17em';

/* ---------------------------------------------------------------- names */

function NameAlias({
  kind,
  name,
  alias,
  onName,
  onAlias,
  records,
  id,
  ro,
  locked,
  prefix,
}: {
  kind: 'costCategory' | 'costCentre' | 'budget' | 'scenario';
  name: string;
  alias?: string | null;
  onName: (v: string) => void;
  onAlias?: (v: string) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  records: readonly any[];
  id?: string;
  ro: boolean;
  locked?: boolean;
  prefix: string;
}) {
  return (
    <div className="t-mform-top">
      <div className="t-mform-names">
        <TextInput
          label="Name"
          value={name}
          onChange={onName}
          required="Name cannot be empty"
          validate={(v) => duplicateMessage(kind, records, v, id)}
          disabled={ro || locked}
          testId={`${prefix}-name`}
        />
        {onAlias ? (
          <div className="t-mform-alias">
            <TextInput
              label="(alias)"
              value={alias ?? ''}
              onChange={onAlias}
              validate={(v) => (v.trim() ? duplicateMessage(kind, records, v, id) : null)}
              disabled={ro}
              testId={`${prefix}-alias`}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- currency */

export function CurrencyForm({ host, id, initialName, defaults }: MasterFormProps) {
  const books = useBooks();
  const currencies = useList('currency');
  const ro = host.mode === 'display';
  const { data, set, dirty, save } = useMasterState('currency', id, () => ({
    ...defaultCurrency(),
    symbol: initialName ?? '',
    ...(defaults as Partial<Currency> | undefined),
  }));
  const base = books.data;
  const clashBase = (v: string) => {
    const t = v.trim().toLowerCase();
    if (!t) return null;
    return t === base.currencySymbol.toLowerCase() ||
      t === (base.currencyFormal || base.currencyName).toLowerCase()
      ? `"${v.trim()}" is the base currency of this company`
      : null;
  };

  const accept = () => {
    if (ro) return false;
    const next: Currency = {
      ...data,
      symbol: data.symbol.trim(),
      formalName: data.formalName.trim(),
      decimals: Math.max(0, Math.min(4, Math.trunc(data.decimals ?? 2))),
      rate: data.rate ? data.rate : undefined,
    };
    host.done(save(next));
  };

  return (
    <MasterShell kind="currency" host={host} id={id} dirty={dirty} testId="t-currency-form">
      <TForm onAccept={accept} dirty={dirty} onQuit={host.quit} testId="t-currency-tform">
        <div className="t-mform-body">
          <div className="t-mform-col">
            <TextInput
              label="Symbol"
              value={data.symbol}
              onChange={(v) => set('symbol', v)}
              required="Symbol cannot be empty"
              validate={(v) => clashBase(v) ?? duplicateMessage('currency', currencies, v, id)}
              maxLength={8}
              disabled={ro || Boolean(data.reserved)}
              labelWidth={LW}
              testId="t-currency-symbol"
            />
            <TextInput
              label="Formal name"
              value={data.formalName}
              onChange={(v) => set('formalName', v)}
              required="Formal name cannot be empty"
              validate={(v) => clashBase(v) ?? duplicateMessage('currency', currencies, v, id)}
              disabled={ro}
              labelWidth={LW}
              testId="t-currency-formal"
            />
            <NumberInput
              label="Number of decimal places"
              value={data.decimals}
              onChange={(v) => set('decimals', v ?? 0)}
              decimals={0}
              min={0}
              max={4}
              disabled={ro}
              labelWidth={LW}
              testId="t-currency-decimals"
            />
            <NumberInput
              label={`Standard rate (${base.currencySymbol} per unit)`}
              value={data.rate ?? null}
              onChange={(v) => set('rate', v ?? undefined)}
              decimals={4}
              min={0}
              disabled={ro}
              labelWidth={LW}
              testId="t-currency-rate"
            />
            {/* forex area: ISO code and display options (TallyPrime Currency Creation). */}
            <TextInput
              label="ISO Currency Code"
              value={data.isoCode ?? ''}
              onChange={(v) => set('isoCode', v.toUpperCase().trim() || undefined)}
              validate={(v) => (v && !/^[A-Z]{3}$/.test(v) ? 'ISO code has 3 letters, e.g. USD' : null)}
              maxLength={3}
              disabled={ro}
              labelWidth={LW}
              testId="t-currency-iso"
            />
            <YesNoInput
              label="Suffix symbol to amount"
              value={Boolean(data.suffixSymbol)}
              onChange={(v) => set('suffixSymbol', v || undefined)}
              disabled={ro}
              labelWidth={LW}
              testId="t-currency-suffix"
            />
            <TextInput
              label="Word after decimal"
              value={data.decimalWord ?? ''}
              onChange={(v) => set('decimalWord', v || undefined)}
              disabled={ro}
              labelWidth={LW}
              testId="t-currency-decimal-word"
            />
            <div className="t-mform-gap" />
            <div className="t-mform-note">
              Base currency : {base.currencySymbol} ({base.currencyFormal || base.currencyName})
            </div>
          </div>
        </div>
      </TForm>
    </MasterShell>
  );
}

/* --------------------------------------------------------- cost category */

export function CostCategoryForm({ host, id, initialName, defaults }: MasterFormProps) {
  const records = useList('costCategory');
  const ro = host.mode === 'display';
  const { data, set, dirty, save } = useMasterState('costCategory', id, () => ({
    ...defaultCostCategory(),
    name: initialName ?? '',
    ...(defaults as Partial<CostCategory> | undefined),
  }));

  const accept = () => {
    if (ro) return false;
    host.done(save({ ...data, name: data.name.trim(), alias: data.alias?.trim() || undefined }));
  };

  return (
    <MasterShell kind="costCategory" host={host} id={id} dirty={dirty} testId="t-costcat-form">
      <TForm onAccept={accept} dirty={dirty} onQuit={host.quit} testId="t-costcat-tform">
        <NameAlias
          kind="costCategory"
          name={data.name}
          alias={data.alias}
          onName={(v) => set('name', v)}
          onAlias={(v) => set('alias', v)}
          records={records}
          id={id}
          ro={ro}
          locked={Boolean(data.reserved)}
          prefix="t-costcat"
        />
        <div className="t-mform-body">
          <div className="t-mform-col">
            <YesNoInput
              label="Allocate revenue items"
              value={data.allocateRevenue}
              onChange={(v) => set('allocateRevenue', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-costcat-revenue"
            />
            <YesNoInput
              label="Allocate non-revenue items"
              value={data.allocateNonRevenue}
              onChange={(v) => set('allocateNonRevenue', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-costcat-nonrevenue"
            />
          </div>
        </div>
      </TForm>
    </MasterShell>
  );
}

/* ----------------------------------------------------------- cost centre */

export function CostCentreForm({ host, id, initialName, defaults }: MasterFormProps) {
  const app = useTally();
  const centres = useList('costCentre');
  const categories = useList('costCategory');
  const ro = host.mode === 'display';
  const primaryCategory = categories.find((c) => c.data.reserved) ?? categories[0];
  const { data, set, patch, dirty, save } = useMasterState('costCentre', id, () => ({
    ...defaultCostCentre(primaryCategory?.id ?? ''),
    name: initialName ?? '',
    ...(defaults as Partial<CostCentre> | undefined),
  }));

  const categoryOptions = useMemo<ListOption[]>(
    () =>
      categories
        .map((c) => ({ id: c.id, label: c.data.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [categories],
  );

  // "Under": Primary or another cost centre of the same category (never itself / below itself).
  const parentOptions = useMemo<ListOption[]>(() => {
    const below = new Set<string>();
    if (id) {
      const walk = (pid: string) => {
        below.add(pid);
        for (const c of centres) if (c.data.parentId === pid && !below.has(c.id)) walk(c.id);
      };
      walk(id);
    }
    const opts = centres
      .filter((c) => c.data.categoryId === data.categoryId && !below.has(c.id))
      .map((c) => ({ id: c.id, label: c.data.name }))
      .sort((a, b) => a.label.localeCompare(b.label));
    return withNone(opts, PRIMARY_LABEL);
  }, [centres, data.categoryId, id]);

  const createCentre = useQuickCreate('costCentre', () => ({ categoryId: data.categoryId }));
  const createCategory = useQuickCreate('costCategory');

  const accept = () => {
    if (ro) return false;
    if (!data.categoryId) {
      app.notify('Select a cost category', 'error');
      return false;
    }
    host.done(save({ ...data, name: data.name.trim(), alias: data.alias?.trim() || undefined }));
  };

  return (
    <MasterShell kind="costCentre" host={host} id={id} dirty={dirty} testId="t-costcentre-form">
      <TForm onAccept={accept} dirty={dirty} onQuit={host.quit} testId="t-costcentre-tform">
        <NameAlias
          kind="costCentre"
          name={data.name}
          alias={data.alias}
          onName={(v) => set('name', v)}
          onAlias={(v) => set('alias', v)}
          records={centres}
          id={id}
          ro={ro}
          prefix="t-costcentre"
        />
        <div className="t-mform-body">
          <div className="t-mform-col">
            {categories.length > 1 || !data.categoryId ? (
              <SelectInput
                label="Category"
                title="List of Cost Categories"
                options={categoryOptions}
                value={data.categoryId || null}
                onChange={(v) => {
                  const categoryId = realId(v) ?? '';
                  patch({ categoryId, parentId: categoryId === data.categoryId ? data.parentId : null });
                }}
                onCreate={ro ? undefined : createCategory}
                required="Category cannot be empty"
                disabled={ro}
                labelWidth={LW}
                testId="t-costcentre-category"
              />
            ) : null}
            <SelectInput
              label="Under"
              title="List of Cost Centres"
              options={parentOptions}
              value={data.parentId}
              emptyLabel={PRIMARY_LABEL}
              onChange={(v) => set('parentId', realId(v))}
              onCreate={ro ? undefined : createCentre}
              disabled={ro}
              labelWidth={LW}
              testId="t-costcentre-under"
            />
          </div>
        </div>
      </TForm>
    </MasterShell>
  );
}

/* ---------------------------------------------------------------- budget */

type BudgetLine = Budget['lines'][number];

const BUDGET_TYPES: { value: BudgetLine['type']; label: string }[] = [
  { value: 'on-closing', label: 'On Closing Balance' },
  { value: 'on-nett', label: 'On Nett Transactions' },
];

export function BudgetForm({ host, id, initialName, defaults }: MasterFormProps) {
  const app = useTally();
  const books = useBooks();
  const budgets = useList('budget');
  const ro = host.mode === 'display';
  const { data, set, patch, dirty, save } = useMasterState('budget', id, () => ({
    ...defaultBudget(app.period.from, app.period.to),
    name: initialName ?? '',
    ...(defaults as Partial<Budget> | undefined),
  }));

  const parentOptions = useMemo<ListOption[]>(() => {
    const below = new Set<string>();
    if (id) {
      const walk = (pid: string) => {
        below.add(pid);
        for (const b of budgets) if (b.data.parentId === pid && !below.has(b.id)) walk(b.id);
      };
      walk(id);
    }
    return withNone(
      budgets
        .filter((b) => !below.has(b.id))
        .map((b) => ({ id: b.id, label: b.data.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      PRIMARY_LABEL,
    );
  }, [budgets, id]);
  const createBudget = useQuickCreate('budget');

  const accept = () => {
    if (ro) return false;
    if (data.to < data.from) {
      app.notify('Budget period: "To" date is before "From" date', 'error');
      return false;
    }
    const lines = data.lines.filter((l) => l.refId).map((l) => ({ ...l, amount: round2(l.amount || 0) }));
    host.done(save({ ...data, name: data.name.trim(), lines }));
  };

  const setLines = (kind: BudgetLine['kind'], lines: BudgetLine[]) =>
    patch({ lines: [...data.lines.filter((l) => l.kind !== kind), ...lines] });

  return (
    <MasterShell kind="budget" host={host} id={id} dirty={dirty} testId="t-budget-form">
      <TForm onAccept={accept} dirty={dirty} onQuit={host.quit} testId="t-budget-tform">
        <NameAlias
          kind="budget"
          name={data.name}
          onName={(v) => set('name', v)}
          records={budgets}
          id={id}
          ro={ro}
          prefix="t-budget"
        />
        <div className="t-mform-body">
          <div className="t-mform-col">
            <SelectInput
              label="Under"
              title="List of Budgets"
              options={parentOptions}
              value={data.parentId}
              emptyLabel={PRIMARY_LABEL}
              onChange={(v) => set('parentId', realId(v))}
              onCreate={ro ? undefined : createBudget}
              disabled={ro}
              labelWidth={LW}
              testId="t-budget-under"
            />
            <div className="t-mform-gap" />
            <div className="t-form-section-title">Period of Budget</div>
            <DateInput
              label="From"
              value={data.from}
              onChange={(v) => set('from', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-budget-from"
            />
            <DateInput
              label="To"
              value={data.to}
              onChange={(v) => set('to', v)}
              min={data.from}
              disabled={ro}
              labelWidth={LW}
              testId="t-budget-to"
            />
            <BudgetGrid
              title="Budgets of Groups"
              kind="group"
              lines={data.lines.filter((l) => l.kind === 'group')}
              onChange={(ls) => setLines('group', ls)}
              ro={ro}
              books={books}
            />
            <BudgetGrid
              title="Budgets of Ledgers"
              kind="ledger"
              lines={data.lines.filter((l) => l.kind === 'ledger')}
              onChange={(ls) => setLines('ledger', ls)}
              ro={ro}
              books={books}
            />
          </div>
        </div>
      </TForm>
    </MasterShell>
  );
}

function BudgetGrid({
  title,
  kind,
  lines,
  onChange,
  ro,
  books,
}: {
  title: string;
  kind: BudgetLine['kind'];
  lines: BudgetLine[];
  onChange: (lines: BudgetLine[]) => void;
  ro: boolean;
  books: ReturnType<typeof useBooks>;
}) {
  const groupOpts = useGroupOptions(books);
  const options = useMemo(
    () => withNone(kind === 'group' ? groupOpts : ledgerOptions(books), END_OF_LIST),
    [kind, groupOpts, books],
  );
  const createMaster = useQuickCreate(kind);
  const rows: (BudgetLine | null)[] = ro ? lines : [...lines, null];
  const cols = 'minmax(0,1fr) 12em 12em';
  const total = round2(lines.reduce((s, l) => s + (l.amount || 0), 0));

  const setRow = (i: number, p: Partial<BudgetLine> | null) => {
    const copy = [...lines];
    if (p === null) copy.splice(i, 1);
    else if (i >= copy.length) copy.push({ kind, refId: '', type: 'on-closing', amount: 0, ...p });
    else copy[i] = { ...copy[i]!, ...p };
    onChange(copy);
  };
  const side = (refId: string): 'Dr' | 'Cr' => {
    const groupId = kind === 'group' ? refId : (books.ledgers.get(refId)?.data.groupId ?? null);
    const n = books.natureOf(groupId);
    return n === 'assets' || n === 'expenses' ? 'Dr' : 'Cr';
  };

  return (
    <div className="t-mgrid" data-testid={`t-budget-${kind}s`}>
      <div className="t-mgrid-head" style={{ gridTemplateColumns: cols }}>
        <span>{title}</span>
        <span>Type of Budget</span>
        <span style={{ textAlign: 'right' }}>Amount</span>
      </div>
      {rows.map((l, i) => (
        <div key={i} className="t-mgrid-row" style={{ gridTemplateColumns: cols }}>
          <SelectInput
            bare
            label={kind === 'group' ? 'Group' : 'Ledger'}
            title={kind === 'group' ? 'List of Groups' : 'List of Ledger Accounts'}
            options={options}
            value={l?.refId || null}
            emptyLabel={l ? undefined : END_OF_LIST}
            onChange={(v) => {
              const refId = realId(v);
              if (!refId) {
                if (l) setRow(i, null);
                return;
              }
              setRow(i, { refId });
            }}
            onCreate={ro ? undefined : createMaster}
            disabled={ro}
            testId={`t-budget-${kind}-${i}`}
          />
          {l?.refId ? (
            <>
              <ChoiceInput
                bare
                label="Type of Budget"
                title="Type of Budget"
                choices={BUDGET_TYPES}
                value={l.type}
                onChange={(v) => setRow(i, { type: v })}
                disabled={ro}
              />
              <AmountInput
                bare
                label="Amount"
                value={l.amount || null}
                onChange={(v) => setRow(i, { amount: v ?? 0 })}
                drCr
                defaultSide={side(l.refId)}
                disabled={ro}
                testId={`t-budget-${kind}-amt-${i}`}
              />
            </>
          ) : (
            <>
              <span />
              <span />
            </>
          )}
        </div>
      ))}
      {lines.length ? (
        <div className="t-mgrid-row t-mgrid-total" style={{ gridTemplateColumns: cols }}>
          <span />
          <span />
          <span style={{ textAlign: 'right' }}>{total ? formatDrCr(total) : formatAmount(0)}</span>
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------- scenario */

export function ScenarioForm({ host, id, initialName, defaults }: MasterFormProps) {
  const scenarios = useList('scenario');
  const ro = host.mode === 'display';
  const { data, set, dirty, save } = useMasterState('scenario', id, () => ({
    ...defaultScenario(),
    name: initialName ?? '',
    ...(defaults as Partial<Scenario> | undefined),
  }));

  const accept = () => {
    if (ro) return false;
    const include = [...new Set(data.include.filter(Boolean))];
    const exclude = [...new Set(data.exclude.filter((x) => x && !include.includes(x)))];
    host.done(save({ ...data, name: data.name.trim(), include, exclude }));
  };

  return (
    <MasterShell kind="scenario" host={host} id={id} dirty={dirty} testId="t-scenario-form">
      <TForm onAccept={accept} dirty={dirty} onQuit={host.quit} testId="t-scenario-tform">
        <NameAlias
          kind="scenario"
          name={data.name}
          onName={(v) => set('name', v)}
          records={scenarios}
          id={id}
          ro={ro}
          prefix="t-scenario"
        />
        <div className="t-mform-body is-split">
          <div className="t-mform-col">
            <YesNoInput
              label="Include Actuals"
              value={data.includeActuals}
              onChange={(v) => set('includeActuals', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-scenario-actuals"
            />
            <VoucherTypeList
              title="Include"
              ids={data.include}
              onChange={(v) => set('include', v)}
              ro={ro}
              testId="t-scenario-include"
            />
          </div>
          <div className="t-mform-col">
            <VoucherTypeList
              title="Exclude"
              ids={data.exclude}
              onChange={(v) => set('exclude', v)}
              ro={ro}
              testId="t-scenario-exclude"
            />
          </div>
        </div>
      </TForm>
    </MasterShell>
  );
}

function VoucherTypeList({
  title,
  ids,
  onChange,
  ro,
  testId,
}: {
  title: string;
  ids: string[];
  onChange: (ids: string[]) => void;
  ro: boolean;
  testId: string;
}) {
  const types = useList('voucherType');
  const options = useMemo(
    () =>
      withNone(
        types
          .map((t) => ({
            id: t.id,
            label: t.data.name,
            sub: t.data.base !== t.data.name ? t.data.base : undefined,
          }))
          .sort((a, b) => a.label.localeCompare(b.label)),
        END_OF_LIST,
      ),
    [types],
  );
  const list: (string | null)[] = ro ? ids : [...ids, null];
  return (
    <div className="t-mgrid" data-testid={testId}>
      <div className="t-mgrid-head" style={{ gridTemplateColumns: 'minmax(0,1fr)' }}>
        <span>{title} (Voucher Types)</span>
      </div>
      {list.map((vid, i) => (
        <div key={i} className="t-mgrid-row" style={{ gridTemplateColumns: 'minmax(0,1fr)' }}>
          <SelectInput
            bare
            label={title}
            title="List of Voucher Types"
            options={options}
            value={vid}
            emptyLabel={vid ? undefined : END_OF_LIST}
            onChange={(v) => {
              const copy = [...ids];
              if (!v) {
                if (vid) copy.splice(i, 1);
              } else if (i >= copy.length) copy.push(v);
              else copy[i] = v;
              onChange(copy);
            }}
            disabled={ro}
            testId={`${testId}-${i}`}
          />
        </div>
      ))}
    </div>
  );
}
