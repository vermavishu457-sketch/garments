'use client';

/**
 * Group Creation / Alteration / Display (SPEC §3.6).
 *
 *  Name / (alias) / Under (List of Groups with "♦ Primary")
 *  ─────────────────────────────────────────
 *  [Under = Primary] Nature of Group, Does it affect gross profits (income/expenses)
 *  Group behaves like a sub-ledger · Nett Debit/Credit Balances for Reporting ·
 *  Used for calculation · Method to allocate when used in purchase invoice
 */
import { useMemo } from 'react';
import type { Group, GroupNature } from '@/lib/tally/types';
import { useBooks, useList } from '../../core/app';
import { ChoiceInput, SelectInput, TextInput, TForm, withNone, YesNoInput } from '../../ui/Form';
import {
  MasterShell,
  NOT_APPLICABLE,
  PRIMARY_LABEL,
  parentHint,
  realId,
  useGroupOptions,
  useMasterState,
  useQuickCreate,
  type MasterFormProps,
} from './common';
import { defaultGroup, duplicateMessage, groupDescendants } from './logic';

const NATURES: { value: GroupNature; label: string }[] = [
  { value: 'assets', label: 'Assets' },
  { value: 'expenses', label: 'Expenses' },
  { value: 'income', label: 'Income' },
  { value: 'liabilities', label: 'Liabilities' },
];

const ALLOCATION: { value: NonNullable<Group['purchaseAllocation']>; label: string }[] = [
  { value: 'not-applicable', label: NOT_APPLICABLE },
  { value: 'appropriate-by-qty', label: 'Appropriate by Qty' },
  { value: 'appropriate-by-value', label: 'Appropriate by Value' },
];

const LW = '27em';

export function GroupForm({ host, id, initialName, defaults }: MasterFormProps) {
  const books = useBooks();
  const groups = useList('group');
  const ro = host.mode === 'display';
  const { data, patch, set, dirty, save } = useMasterState('group', id, () => ({
    ...defaultGroup(books, (defaults?.parentId as string | null | undefined) ?? null),
    name: initialName ?? '',
    ...(defaults as Partial<Group> | undefined),
  }));
  const reserved = Boolean(data.reserved);

  const exclude = useMemo(() => (id ? groupDescendants(books, id) : undefined), [books, id]);
  const baseOptions = useGroupOptions(books, exclude);
  const options = useMemo(() => withNone(baseOptions, PRIMARY_LABEL), [baseOptions]);
  const createGroup = useQuickCreate('group');

  const isPrimary = data.parentId === null;
  const nature: GroupNature = isPrimary ? data.nature : (books.natureOf(data.parentId) ?? data.nature);
  const revenue = nature === 'income' || nature === 'expenses';

  const accept = () => {
    if (ro) return false;
    const name = data.name.trim();
    const next: Group = {
      ...data,
      name,
      alias: data.alias?.trim() || undefined,
      nature,
      affectsGrossProfit: isPrimary && revenue ? data.affectsGrossProfit : false,
    };
    host.done(save(next));
  };

  return (
    <MasterShell kind="group" host={host} id={id} dirty={dirty} testId="t-group-form">
      <TForm onAccept={accept} dirty={dirty} onQuit={host.quit} testId="t-group-tform">
        <div className="t-mform-top">
          <div className="t-mform-names">
            <TextInput
              label="Name"
              value={data.name}
              onChange={(v) => set('name', v)}
              required="Name cannot be empty"
              validate={(v) => duplicateMessage('group', groups, v, id)}
              disabled={ro || reserved}
              testId="t-group-name"
            />
            <div className="t-mform-alias">
              <TextInput
                label="(alias)"
                value={data.alias ?? ''}
                onChange={(v) => set('alias', v)}
                validate={(v) => (v.trim() ? duplicateMessage('group', groups, v, id) : null)}
                disabled={ro}
                testId="t-group-alias"
              />
            </div>
            <div className="t-mform-gap" />
            <SelectInput
              label="Under"
              title="List of Groups"
              options={options}
              value={data.parentId}
              emptyLabel={PRIMARY_LABEL}
              onChange={(v) => {
                const parentId = realId(v);
                patch({
                  parentId,
                  nature: parentId ? (books.natureOf(parentId) ?? data.nature) : data.nature,
                });
              }}
              onCreate={ro || reserved ? undefined : createGroup}
              disabled={ro || reserved}
              testId="t-group-under"
            />
            {!isPrimary ? (
              <span className="t-mform-hint" style={{ paddingLeft: 'calc(6em + 14px)' }}>
                {parentHint(books, data.parentId)}
              </span>
            ) : null}
          </div>
        </div>
        <div className="t-mform-body">
          <div className="t-mform-col">
            {isPrimary ? (
              <>
                <ChoiceInput
                  label="Nature of Group"
                  title="Nature of Group"
                  popup="beside"
                  choices={NATURES}
                  value={data.nature}
                  onChange={(v) =>
                    patch({
                      nature: v,
                      affectsGrossProfit:
                        v === 'income' || v === 'expenses' ? data.affectsGrossProfit : false,
                    })
                  }
                  disabled={ro || reserved}
                  labelWidth={LW}
                  testId="t-group-nature"
                />
                {revenue ? (
                  <YesNoInput
                    label="Does it affect gross profits"
                    value={data.affectsGrossProfit}
                    onChange={(v) => set('affectsGrossProfit', v)}
                    disabled={ro || reserved}
                    labelWidth={LW}
                    indent={1}
                    testId="t-group-gp"
                  />
                ) : null}
              </>
            ) : null}
            <YesNoInput
              label="Group behaves like a sub-ledger"
              value={data.isSubLedger}
              onChange={(v) => set('isSubLedger', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-group-subledger"
            />
            <YesNoInput
              label="Nett Debit/Credit Balances for Reporting"
              value={data.nettBalances}
              onChange={(v) => set('nettBalances', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-group-nett"
            />
            <YesNoInput
              label="Used for calculation (for example: taxes, discounts)"
              value={data.usedForCalculation}
              onChange={(v) => set('usedForCalculation', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-group-calc"
            />
            <div className="t-mform-note">(for sales invoice entries)</div>
            <ChoiceInput
              label="Method to allocate when used in purchase invoice"
              title="Method of Allocation"
              choices={ALLOCATION}
              value={data.purchaseAllocation ?? 'not-applicable'}
              onChange={(v) => set('purchaseAllocation', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-group-alloc"
            />
          </div>
        </div>
      </TForm>
    </MasterShell>
  );
}
