'use client';

/**
 * Voucher Type Creation / Alteration / Display.
 *
 *  Name / (alias)
 *  ┌ General ─────────────────────────────────┬ Printing ───────────────────┐
 *  │ Select type of voucher, Abbreviation,     │ Print voucher after saving  │
 *  │ Activate, Method of voucher numbering …   │                             │
 *  └───────────────────────────────────────────┴─────────────────────────────┘
 */
import { useMemo } from 'react';
import type { VoucherBase, VoucherType } from '@/lib/tally/types';
import { useBooks, useList } from '../../core/app';
import { ChoiceInput, NumberInput, SelectInput, TextInput, TForm, withNone, YesNoInput } from '../../ui/Form';
import {
  ledgerOptions,
  MasterShell,
  NOT_APPLICABLE,
  realId,
  useMasterState,
  useQuickCreate,
  type MasterFormProps,
} from './common';
import {
  abbreviate,
  defaultVoucherType,
  duplicateMessage,
  invoiceLedgerGroup,
  ledgerProfile,
  numberPreview,
  VOUCHER_BASES,
} from './logic';

const NUMBERING: { value: VoucherType['numbering']; label: string }[] = [
  { value: 'automatic', label: 'Automatic' },
  { value: 'manual', label: 'Manual' },
  { value: 'none', label: 'None' },
];

const BASE_OPTIONS = VOUCHER_BASES.map((b) => ({ id: b, label: b }));

const LW = '23em';

export function VoucherTypeForm({ host, id, initialName, defaults }: MasterFormProps) {
  const books = useBooks();
  const types = useList('voucherType');
  const ro = host.mode === 'display';
  const { data, set, patch, dirty, save } = useMasterState('voucherType', id, () => ({
    ...defaultVoucherType((defaults?.base as VoucherBase | undefined) ?? 'Journal'),
    name: initialName ?? '',
    ...(defaults as Partial<VoucherType> | undefined),
  }));
  const reserved = Boolean(data.reserved);

  const ledgerGroup = invoiceLedgerGroup(data.base);
  const ledgerList = useMemo(
    () => (ledgerGroup ? withNone(ledgerOptions(books, [ledgerGroup]), NOT_APPLICABLE) : []),
    [books, ledgerGroup],
  );
  const salesGroupId = ledgerGroup ? (books.groupByName(ledgerGroup)?.id ?? null) : null;
  const createLedger = useQuickCreate('ledger', () => (salesGroupId ? { groupId: salesGroupId } : undefined));

  const accept = () => {
    if (ro) return false;
    const name = data.name.trim();
    const next: VoucherType = {
      ...data,
      name,
      alias: data.alias?.trim() || undefined,
      abbreviation: data.abbreviation.trim() || abbreviate(name),
      prefix: data.numbering === 'automatic' ? data.prefix?.trim() || undefined : undefined,
      suffix: data.numbering === 'automatic' ? data.suffix?.trim() || undefined : undefined,
      startingNumber: Math.max(1, Math.trunc(data.startingNumber || 1)),
      numberWidth: data.numbering === 'automatic' ? Math.max(0, Math.trunc(data.numberWidth ?? 0)) : 0,
      preventDuplicates: data.numbering === 'manual' ? Boolean(data.preventDuplicates) : undefined,
      defaultLedgerId: ledgerGroup && data.defaultLedgerId ? data.defaultLedgerId : undefined,
      commonNarration: data.allowNarration === false ? true : data.commonNarration,
    };
    host.done(save(next));
  };

  // The default ledger must still be a sales / purchase ledger of the right kind.
  const defaultLedgerValid =
    !data.defaultLedgerId ||
    (ledgerGroup !== null &&
      ledgerProfile(books, books.ledgers.get(data.defaultLedgerId)?.data.groupId ?? null).salesPurchase);

  return (
    <MasterShell kind="voucherType" host={host} id={id} dirty={dirty} testId="t-vtype-form">
      <TForm onAccept={accept} dirty={dirty} onQuit={host.quit} testId="t-vtype-tform">
        <div className="t-mform-top">
          <div className="t-mform-names">
            <TextInput
              label="Name"
              value={data.name}
              onChange={(v) => set('name', v)}
              required="Name cannot be empty"
              validate={(v) => duplicateMessage('voucherType', types, v, id)}
              disabled={ro || reserved}
              testId="t-vtype-name"
            />
            <div className="t-mform-alias">
              <TextInput
                label="(alias)"
                value={data.alias ?? ''}
                onChange={(v) => set('alias', v)}
                validate={(v) => (v.trim() ? duplicateMessage('voucherType', types, v, id) : null)}
                disabled={ro}
                testId="t-vtype-alias"
              />
            </div>
          </div>
        </div>
        <div className="t-mform-body is-split">
          <div className="t-mform-col">
            <div className="t-mform-col-title">General</div>
            <SelectInput
              label="Select type of voucher"
              title="List of Voucher Types"
              options={BASE_OPTIONS}
              value={data.base}
              onChange={(v) => {
                if (!v) return;
                const base = v as VoucherBase;
                patch({
                  base,
                  isOptionalByDefault: base === 'Memorandum' ? true : data.isOptionalByDefault,
                  defaultLedgerId:
                    invoiceLedgerGroup(base) === ledgerGroup ? data.defaultLedgerId : undefined,
                });
              }}
              required
              disabled={ro || reserved}
              labelWidth={LW}
              testId="t-vtype-base"
            />
            <TextInput
              label="Abbreviation"
              value={data.abbreviation}
              onChange={(v) => set('abbreviation', v)}
              placeholder={abbreviate(data.name)}
              maxLength={12}
              disabled={ro}
              labelWidth={LW}
              testId="t-vtype-abbr"
            />
            <YesNoInput
              label="Activate this Voucher Type"
              value={data.isActive}
              onChange={(v) => set('isActive', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-vtype-active"
            />
            <ChoiceInput
              label="Method of voucher numbering"
              title="Methods of Numbering"
              choices={NUMBERING}
              value={data.numbering}
              onChange={(v) => set('numbering', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-vtype-numbering"
            />
            {data.numbering === 'automatic' ? (
              <>
                <NumberInput
                  label="Starting number"
                  value={data.startingNumber}
                  onChange={(v) => set('startingNumber', v ?? 1)}
                  decimals={0}
                  min={1}
                  disabled={ro}
                  labelWidth={LW}
                  indent={1}
                  testId="t-vtype-start"
                />
                <NumberInput
                  label="Width of numerical part"
                  value={data.numberWidth ?? 0}
                  onChange={(v) => set('numberWidth', v ?? 0)}
                  decimals={0}
                  min={0}
                  max={9}
                  disabled={ro}
                  labelWidth={LW}
                  indent={1}
                  testId="t-vtype-width"
                />
                <TextInput
                  label="Prefix"
                  value={data.prefix ?? ''}
                  onChange={(v) => set('prefix', v)}
                  maxLength={16}
                  disabled={ro}
                  labelWidth={LW}
                  indent={1}
                  testId="t-vtype-prefix"
                />
                <TextInput
                  label="Suffix"
                  value={data.suffix ?? ''}
                  onChange={(v) => set('suffix', v)}
                  maxLength={16}
                  disabled={ro}
                  labelWidth={LW}
                  indent={1}
                  testId="t-vtype-suffix"
                />
                <div className="t-row" style={{ paddingLeft: 16 }}>
                  <span
                    className="t-label t-mform-note"
                    style={{ width: `calc(${LW} - 16px)`, flexBasis: `calc(${LW} - 16px)`, paddingLeft: 0 }}
                  >
                    Next number will look like
                  </span>
                  <span className="t-colon">:</span>
                  <span className="t-mform-info" data-testid="t-vtype-preview">
                    {numberPreview(data)}
                  </span>
                </div>
              </>
            ) : null}
            {data.numbering === 'manual' ? (
              <YesNoInput
                label="Prevent duplicates"
                value={Boolean(data.preventDuplicates)}
                onChange={(v) => set('preventDuplicates', v)}
                disabled={ro}
                labelWidth={LW}
                indent={1}
                testId="t-vtype-nodup"
              />
            ) : null}
            <div className="t-mform-gap" />
            <YesNoInput
              label="Use effective dates for vouchers"
              value={data.useEffectiveDates}
              onChange={(v) => set('useEffectiveDates', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-vtype-effective"
            />
            <YesNoInput
              label="Allow zero-valued transactions"
              value={data.allowZeroValued}
              onChange={(v) => set('allowZeroValued', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-vtype-zero"
            />
            <YesNoInput
              label="Make this voucher type as 'Optional' by default"
              value={data.isOptionalByDefault}
              onChange={(v) => set('isOptionalByDefault', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-vtype-optional"
            />
            <YesNoInput
              label="Allow narration in voucher"
              value={data.allowNarration !== false}
              onChange={(v) => set('allowNarration', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-vtype-narration"
            />
            {data.allowNarration !== false ? (
              <YesNoInput
                label="Provide narrations for each ledger in voucher"
                value={!data.commonNarration}
                onChange={(v) => set('commonNarration', !v)}
                disabled={ro}
                labelWidth={LW}
                testId="t-vtype-linenarration"
              />
            ) : null}
            {ledgerGroup ? (
              <>
                <div className="t-mform-gap" />
                <SelectInput
                  label="Default accounting ledger"
                  title="List of Ledger Accounts"
                  options={ledgerList}
                  value={data.defaultLedgerId ?? null}
                  emptyLabel={NOT_APPLICABLE}
                  onChange={(v) => set('defaultLedgerId', realId(v) ?? undefined)}
                  onCreate={ro ? undefined : createLedger}
                  disabled={ro}
                  labelWidth={LW}
                  testId="t-vtype-ledger"
                />
                {!defaultLedgerValid ? (
                  <div className="t-mform-note">(the selected ledger is not under {ledgerGroup})</div>
                ) : null}
              </>
            ) : null}
          </div>
          <div className="t-mform-col">
            <div className="t-mform-col-title">Printing</div>
            <YesNoInput
              label="Print voucher after saving"
              value={data.printAfterSave}
              onChange={(v) => set('printAfterSave', v)}
              disabled={ro}
              labelWidth="16em"
              testId="t-vtype-print"
            />
            {/* company-tools: POS invoicing for Sales types (entry opens the POS invoice screen). */}
            {data.base === 'Sales' ? (
              <>
                <YesNoInput
                  label="Use for POS invoicing"
                  value={Boolean(data.usePos)}
                  onChange={(v) => set('usePos', v)}
                  disabled={ro}
                  labelWidth="16em"
                  testId="t-vtype-pos"
                />
                {data.usePos ? (
                  <>
                    <TextInput
                      label="Message to print 1"
                      value={data.posMessage1 ?? ''}
                      onChange={(v) => set('posMessage1', v || undefined)}
                      disabled={ro}
                      maxLength={60}
                      labelWidth="16em"
                      indent={1}
                      testId="t-vtype-pos-msg1"
                    />
                    <TextInput
                      label="Message to print 2"
                      value={data.posMessage2 ?? ''}
                      onChange={(v) => set('posMessage2', v || undefined)}
                      disabled={ro}
                      maxLength={60}
                      labelWidth="16em"
                      indent={1}
                      testId="t-vtype-pos-msg2"
                    />
                    <TextInput
                      label="Default title to print"
                      value={data.posTitle ?? ''}
                      onChange={(v) => set('posTitle', v || undefined)}
                      disabled={ro}
                      maxLength={40}
                      labelWidth="16em"
                      indent={1}
                      testId="t-vtype-pos-title"
                    />
                  </>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      </TForm>
    </MasterShell>
  );
}
