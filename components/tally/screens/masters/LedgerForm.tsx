'use client';

/**
 * Ledger Creation / Alteration / Display (SPEC §3.7).
 *
 *  ┌ Name / (alias) ──────────────────────────────────┬ Total Opening Balance ┐
 *  ├ Under + group specific fields ─┬ Mailing / Banking / Tax Registration ──┤
 *  └──────────────── Opening Balance ( on <books from> ) : … Dr/Cr ──────────┘
 *
 * Fields follow the group like TallyPrime: parties get bill-by-bill + GST
 * registration, banks get account details, Duties & Taxes get the tax head and
 * percentage, revenue ledgers get GST applicability and no opening balance.
 */
import { useMemo, useState } from 'react';
import { GST_STATE_CODES, INDIAN_STATES } from '@/lib/tally/defaults';
import { addDays, formatAmount, formatDate, formatDrCr, round2 } from '@/lib/tally/format';
import type {
  BankDetails,
  GstDutyHead,
  GstRegistrationType,
  ISODate,
  Ledger,
  Taxability,
  TaxType,
} from '@/lib/tally/types';
import { useBooks, useList, useTally, type TallyApp } from '../../core/app';
import { useKeys } from '../../core/keys';
import { validateGstinDialog } from '../tools/dialogs';
import { DialogFrame } from '../../ui/Dialog';
import {
  AmountInput,
  ChoiceInput,
  DateInput,
  FormSection,
  MultiLineInput,
  NumberInput,
  SelectInput,
  TextInput,
  TForm,
  useForm,
  withNone,
  YesNoInput,
} from '../../ui/Form';
import {
  MasterShell,
  NOT_APPLICABLE,
  PRIMARY_LABEL,
  parentHint,
  realId,
  useFieldKey,
  useGroupOptions,
  useMasterState,
  useQuickCreate,
  type MasterFormProps,
} from './common';
import {
  cleanLedger,
  defaultLedger,
  defaultSide,
  duplicateMessage,
  gstinError,
  ledgerProfile,
  openingTotals,
  panError,
} from './logic';
import { CurrencyOfLedgerField, useForexOpening } from '../forex/ledger';
import { LedgerStatFields } from '../tds/LedgerFields';

const STATE_OPTIONS = withNone(
  INDIAN_STATES.map((s) => ({ id: s, label: s })),
  '♦ Not Applicable',
);

const LEDGER_KINDS: { value: NonNullable<Ledger['ledgerKind']>; label: string }[] = [
  { value: 'normal', label: NOT_APPLICABLE },
  { value: 'discount', label: 'Discount' },
  { value: 'round-off', label: 'Invoice Rounding' },
];

const REG_TYPES: { value: GstRegistrationType; label: string }[] = [
  { value: 'regular', label: 'Regular' },
  { value: 'composition', label: 'Composition' },
  { value: 'consumer', label: 'Consumer' },
  { value: 'unregistered', label: 'Unregistered/Consumer' },
  { value: 'sez', label: 'Regular - SEZ' },
  { value: 'overseas', label: 'Overseas' },
];

const DUTY_HEADS: { value: GstDutyHead; label: string }[] = [
  { value: 'IGST', label: 'Integrated Tax' },
  { value: 'CGST', label: 'Central Tax' },
  { value: 'SGST', label: 'State Tax' },
  { value: 'Cess', label: 'Cess' },
];

const TAXABILITY: { value: Taxability; label: string }[] = [
  { value: 'taxable', label: 'Taxable' },
  { value: 'exempt', label: 'Exempt' },
  { value: 'nil-rated', label: 'Nil Rated' },
  { value: 'non-gst', label: 'Non-GST' },
];

const LW = '15em';

export function LedgerForm({ host, id, initialName, defaults }: MasterFormProps) {
  const app = useTally();
  const books = useBooks();
  const ledgers = useList('ledger');
  const features = books.data.features;
  const ro = host.mode === 'display';

  const { data, set, patch, dirty, save } = useMasterState('ledger', id, () => ({
    ...defaultLedger(books, (defaults?.groupId as string | null | undefined) ?? null),
    name: initialName ?? '',
    ...(defaults as Partial<Ledger> | undefined),
  }));
  const reserved = Boolean(data.reserved) || data.special === 'profit-loss';
  const isPL = data.special === 'profit-loss';

  const profile = useMemo(
    () => ledgerProfile(books, data.groupId, data.special),
    [books, data.groupId, data.special],
  );
  const side = defaultSide(isPL ? 'liabilities' : profile.nature);
  const groupOptions = useGroupOptions(books);
  const createGroup = useQuickCreate('group');

  const [showContact, setShowContact] = useState(() => Boolean(data.phone || data.email));
  const [showBank, setShowBank] = useState(() =>
    Boolean(data.bank && Object.values(data.bank).some(Boolean)),
  );

  const setBank = (field: keyof BankDetails, value: string) =>
    patch({ bank: { ...data.bank, [field]: value } });

  // Total Opening Balance box: every other ledger + this form's value.
  const base = useMemo(() => openingTotals(books, { ledgerId: id ?? null, amount: 0 }), [books, id]);
  const myOpening = profile.revenue ? 0 : round2(data.openingBalance || 0);
  const totalDr = round2(base.dr + Math.max(myOpening, 0));
  const totalCr = round2(base.cr + Math.max(-myOpening, 0));
  const diff = round2(totalDr - totalCr);

  const billWiseOn = profile.party && features.billWise && data.billWise;
  // Forex ledger: opening balance typed as "$1,000 @ 80" (forex area).
  const forexOpening = useForexOpening(books, data, patch);

  const accept = () => {
    if (ro) return false;
    const next = cleanLedger(data, profile, features);
    host.done(save(next));
  };

  const onGstin = (raw: string) => {
    const v = raw.toUpperCase().replace(/\s+/g, '');
    const p: Partial<Ledger> = { gstin: v };
    // The GSTIN's state code decides the party's state (intra/inter-state GST), even over the
    // company-state default the form starts with.
    const gstState = v.length >= 2 ? GST_STATE_CODES[v.slice(0, 2)] : undefined;
    if (gstState && data.state !== gstState) p.state = gstState;
    if (v.length >= 12 && !data.pan) p.pan = v.slice(2, 12);
    if (v && !data.gstRegistrationType) p.gstRegistrationType = 'regular';
    patch(p);
  };

  // Alt+L "Validate GSTIN" (tools): checked offline (state code, PAN, checksum); fills GSTIN, State and PAN.
  useKeys((k) => {
    if (k.combo !== 'Alt+L' || ro) return false;
    void validateGstinDialog(app, data.gstin ?? '').then((info) => {
      if (!info) return;
      patch({
        gstin: info.gstin,
        ...(info.state ? { state: info.state } : null),
        ...(info.pan ? { pan: info.pan } : null),
        gstRegistrationType:
          !data.gstRegistrationType || data.gstRegistrationType === 'unregistered'
            ? 'regular'
            : data.gstRegistrationType,
      });
      app.notify(
        `GSTIN ${info.gstin} is valid — ${info.state ?? ''}${info.pan ? `, PAN ${info.pan}` : ''}.`,
        'success',
      );
    });
    return true;
  });

  const closing = id && host.mode !== 'create' ? books.ledgerBalance(id, app.date) : null;

  return (
    <MasterShell kind="ledger" host={host} id={id} dirty={dirty} testId="t-ledger-form">
      <TForm onAccept={accept} dirty={dirty} onQuit={host.quit} testId="t-ledger-tform">
        {billWiseOn && !ro ? (
          <OpeningBillsKey
            app={app}
            ledgerName={data.name}
            amount={myOpening}
            booksFrom={books.booksFrom}
            creditDays={data.creditPeriodDays}
            side={side}
            bills={data.openingBills}
            onBills={(bills) => set('openingBills', bills)}
          />
        ) : null}
        <div className="t-mform-top">
          <div className="t-mform-names">
            <TextInput
              label="Name"
              value={data.name}
              onChange={(v) => set('name', v)}
              required="Name cannot be empty"
              validate={(v) => duplicateMessage('ledger', ledgers, v, id)}
              disabled={ro || reserved}
              testId="t-ledger-name"
            />
            <div className="t-mform-alias">
              <TextInput
                label="(alias)"
                value={data.alias ?? ''}
                onChange={(v) => set('alias', v)}
                validate={(v) => (v.trim() ? duplicateMessage('ledger', ledgers, v, id) : null)}
                disabled={ro}
                testId="t-ledger-alias"
              />
            </div>
          </div>
          <div className="t-mform-totalbox" data-testid="t-ledger-totals">
            <div className="t-mform-totalbox-title">Total Opening Balance</div>
            <div className="t-mform-totalbox-amt">{totalDr ? `${formatAmount(totalDr)} Dr` : ''}</div>
            <div className="t-mform-totalbox-amt">{totalCr ? `${formatAmount(totalCr)} Cr` : ''}</div>
            {diff ? (
              <>
                <div className="t-mform-totalbox-diff">Difference</div>
                <div className="t-mform-totalbox-diff">{formatDrCr(diff)}</div>
              </>
            ) : null}
          </div>
        </div>

        <div className={`t-mform-body ${profile.mailing || profile.bank ? 'is-split' : ''}`}>
          <div className="t-mform-col">
            {isPL ? (
              <SelectInput
                label="Under"
                title="List of Groups"
                options={[]}
                value={null}
                emptyLabel={PRIMARY_LABEL}
                onChange={() => undefined}
                disabled
                labelWidth={LW}
              />
            ) : (
              <SelectInput
                label="Under"
                title="List of Groups"
                options={groupOptions}
                value={data.groupId}
                onChange={(v) => {
                  const groupId = realId(v);
                  const p = groupId ? ledgerProfile(books, groupId) : null;
                  const creating = host.mode === 'create';
                  patch({
                    groupId,
                    billWise: creating ? Boolean(p?.party && features.billWise) : data.billWise,
                    inventoryAffected: creating
                      ? Boolean(p?.salesPurchase && features.inventory)
                      : data.inventoryAffected,
                    taxType: p?.duties ? (data.taxType ?? (features.gst ? 'gst' : 'others')) : data.taxType,
                  });
                }}
                onCreate={ro ? undefined : createGroup}
                required="Under cannot be empty"
                disabled={ro || reserved}
                labelWidth={LW}
                testId="t-ledger-under"
              />
            )}
            {data.groupId ? (
              <span className="t-mform-hint" style={{ paddingLeft: `calc(${LW} + 14px)` }}>
                {parentHint(books, data.groupId)}
              </span>
            ) : null}
            {isPL ? null : (
              <CurrencyOfLedgerField books={books} data={data} patch={patch} disabled={ro} labelWidth={LW} />
            )}
            <div className="t-mform-gap" />

            {profile.typeOfLedger ? (
              <ChoiceInput
                label="Type of Ledger"
                title="Type of Ledger"
                choices={LEDGER_KINDS}
                value={data.ledgerKind ?? 'normal'}
                onChange={(v) => set('ledgerKind', v)}
                disabled={ro}
                labelWidth={LW}
                testId="t-ledger-type"
              />
            ) : null}

            {profile.salesPurchase && features.inventory ? (
              <YesNoInput
                label="Inventory values are affected"
                value={data.inventoryAffected}
                onChange={(v) => set('inventoryAffected', v)}
                disabled={ro}
                labelWidth={LW}
                testId="t-ledger-inventory"
              />
            ) : null}

            {profile.party && features.billWise ? (
              <>
                <YesNoInput
                  label="Maintain balances bill-by-bill"
                  value={data.billWise}
                  onChange={(v) => set('billWise', v)}
                  disabled={ro}
                  labelWidth={LW}
                  testId="t-ledger-billwise"
                />
                {data.billWise ? (
                  <NumberInput
                    label="Default credit period"
                    value={data.creditPeriodDays ?? null}
                    onChange={(v) =>
                      set('creditPeriodDays', v === null ? undefined : Math.max(0, Math.round(v)))
                    }
                    decimals={0}
                    min={0}
                    suffix="Days"
                    disabled={ro}
                    labelWidth={LW}
                    indent={1}
                    testId="t-ledger-credit"
                  />
                ) : null}
              </>
            ) : null}

            {features.costCentres && !isPL ? (
              <YesNoInput
                label="Cost centres are applicable"
                value={data.costCentresApplicable}
                onChange={(v) => set('costCentresApplicable', v)}
                disabled={ro}
                labelWidth={LW}
                testId="t-ledger-costcentres"
              />
            ) : null}

            {features.interest && !isPL ? (
              <YesNoInput
                label="Activate interest calculation"
                value={Boolean(data.interestApplicable)}
                onChange={(v) => set('interestApplicable', v)}
                disabled={ro}
                labelWidth={LW}
                testId="t-ledger-interest"
              />
            ) : null}

            {profile.bank ? (
              <FormSection title="Bank Account Details">
                <BankFields bank={data.bank} setBank={setBank} ro={ro} />
              </FormSection>
            ) : null}

            {profile.duties ? (
              <FormSection title="Statutory Details">
                <ChoiceInput
                  label="Type of duty/tax"
                  title="Type of Duty/Tax"
                  choices={[
                    ...(features.gst ? [{ value: 'gst' as TaxType, label: 'GST' }] : []),
                    { value: 'tds' as TaxType, label: 'TDS' },
                    { value: 'tcs' as TaxType, label: 'TCS' },
                    { value: 'others' as TaxType, label: 'Others' },
                  ]}
                  value={data.taxType ?? (features.gst ? 'gst' : 'others')}
                  onChange={(v) => set('taxType', v)}
                  disabled={ro}
                  labelWidth={LW}
                  testId="t-ledger-taxtype"
                />
                {(data.taxType ?? (features.gst ? 'gst' : 'others')) === 'gst' ? (
                  <ChoiceInput
                    label="Tax type"
                    title="Tax Type"
                    choices={DUTY_HEADS}
                    value={data.gstDutyHead ?? 'IGST'}
                    onChange={(v) => set('gstDutyHead', v)}
                    disabled={ro}
                    labelWidth={LW}
                    testId="t-ledger-dutyhead"
                  />
                ) : null}
                <NumberInput
                  label="Percentage of calculation"
                  value={data.taxRate ?? 0}
                  onChange={(v) => set('taxRate', v ?? 0)}
                  decimals={4}
                  min={0}
                  max={100}
                  suffix="%"
                  disabled={ro}
                  labelWidth={LW}
                  testId="t-ledger-taxrate"
                />
              </FormSection>
            ) : null}

            {profile.revenue && features.gst ? (
              <FormSection title="Statutory Details">
                <ChoiceInput
                  label="GST applicability"
                  title="GST Applicability"
                  choices={[
                    { value: 'applicable', label: '♦ Applicable' },
                    { value: 'not-applicable', label: NOT_APPLICABLE },
                  ]}
                  value={data.gstApplicable ? 'applicable' : 'not-applicable'}
                  onChange={(v) =>
                    patch({
                      gstApplicable: v === 'applicable',
                      taxability: v === 'applicable' ? (data.taxability ?? 'taxable') : data.taxability,
                    })
                  }
                  disabled={ro}
                  labelWidth={LW}
                  testId="t-ledger-gstapp"
                />
                {data.gstApplicable ? (
                  <>
                    <TextInput
                      label="HSN/SAC"
                      value={data.hsn ?? ''}
                      onChange={(v) => set('hsn', v.trim())}
                      validate={(v) =>
                        v && !/^\d{4,8}$/.test(v.trim()) ? 'HSN/SAC must be 4 to 8 digits' : null
                      }
                      maxLength={8}
                      disabled={ro}
                      labelWidth={LW}
                      indent={1}
                      testId="t-ledger-hsn"
                    />
                    <ChoiceInput
                      label="Taxability"
                      title="Taxability Type"
                      choices={TAXABILITY}
                      value={data.taxability ?? 'taxable'}
                      onChange={(v) => set('taxability', v)}
                      disabled={ro}
                      labelWidth={LW}
                      indent={1}
                      testId="t-ledger-taxability"
                    />
                    {(data.taxability ?? 'taxable') === 'taxable' ? (
                      <NumberInput
                        label="GST rate"
                        value={data.gstRate ?? 0}
                        onChange={(v) => set('gstRate', v ?? 0)}
                        decimals={3}
                        min={0}
                        max={100}
                        suffix="%"
                        disabled={ro}
                        labelWidth={LW}
                        indent={1}
                        testId="t-ledger-gstrate"
                      />
                    ) : null}
                  </>
                ) : null}
              </FormSection>
            ) : null}

            {/* (tds-tcs) TDS / TCS details of parties, expense, sales and duty ledgers */}
            <LedgerStatFields data={data} patch={patch} ro={ro} profile={profile} labelWidth={LW} />
          </div>

          {profile.mailing || profile.bank ? (
            <div className="t-mform-col">
              <FormSection title="Mailing Details">
                <TextInput
                  label="Name"
                  value={data.mailingName ?? ''}
                  onChange={(v) => set('mailingName', v)}
                  placeholder={profile.party ? data.name : undefined}
                  disabled={ro}
                  testId="t-ledger-mailname"
                />
                <MultiLineInput
                  label="Address"
                  value={data.address ?? ''}
                  onChange={(v) => set('address', v)}
                  disabled={ro}
                  testId="t-ledger-address"
                />
                <SelectInput
                  label="State"
                  title="List of States"
                  options={STATE_OPTIONS}
                  value={data.state || null}
                  onChange={(v) => set('state', v ?? '')}
                  allowFreeText
                  emptyLabel={NOT_APPLICABLE}
                  disabled={ro}
                  testId="t-ledger-state"
                />
                <TextInput
                  label="Country"
                  value={data.country ?? ''}
                  onChange={(v) => set('country', v)}
                  disabled={ro}
                  testId="t-ledger-country"
                />
                <TextInput
                  label="Pincode"
                  value={data.pincode ?? ''}
                  onChange={(v) => set('pincode', v.trim())}
                  maxLength={10}
                  disabled={ro}
                  testId="t-ledger-pincode"
                />
              </FormSection>

              {profile.party ? (
                <FormSection title="Contact Details">
                  <YesNoInput
                    label="Provide contact details"
                    value={showContact}
                    onChange={setShowContact}
                    disabled={ro}
                    testId="t-ledger-contact"
                  />
                  {showContact ? (
                    <>
                      <TextInput
                        label="Phone / Mobile"
                        value={data.phone ?? ''}
                        onChange={(v) => set('phone', v)}
                        disabled={ro}
                        indent={1}
                        testId="t-ledger-phone"
                      />
                      <TextInput
                        label="E-mail"
                        value={data.email ?? ''}
                        onChange={(v) => set('email', v.trim())}
                        validate={(v) =>
                          v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? 'E-mail is not valid' : null
                        }
                        disabled={ro}
                        indent={1}
                        testId="t-ledger-email"
                      />
                    </>
                  ) : null}
                </FormSection>
              ) : null}

              {!profile.bank ? (
                <FormSection title="Banking Details">
                  <YesNoInput
                    label="Provide bank details"
                    value={showBank}
                    onChange={setShowBank}
                    disabled={ro}
                    testId="t-ledger-provide-bank"
                  />
                  {showBank ? <BankFields bank={data.bank} setBank={setBank} ro={ro} indent={1} /> : null}
                </FormSection>
              ) : null}

              <FormSection title="Tax Registration Details">
                <TextInput
                  label="PAN/IT No."
                  value={data.pan ?? ''}
                  onChange={(v) => set('pan', v.toUpperCase().trim())}
                  validate={(v) => panError(v)}
                  maxLength={10}
                  disabled={ro}
                  testId="t-ledger-pan"
                />
                {profile.party && features.gst ? (
                  <>
                    <ChoiceInput
                      label="Registration type"
                      title="Registration Types"
                      choices={REG_TYPES}
                      value={data.gstRegistrationType ?? 'unregistered'}
                      onChange={(v) => set('gstRegistrationType', v)}
                      disabled={ro}
                      testId="t-ledger-regtype"
                    />
                    {(data.gstRegistrationType ?? 'unregistered') !== 'unregistered' &&
                    data.gstRegistrationType !== 'consumer' &&
                    data.gstRegistrationType !== 'overseas' ? (
                      <TextInput
                        label="GSTIN/UIN"
                        value={data.gstin ?? ''}
                        onChange={onGstin}
                        validate={(v) => gstinError(v)}
                        maxLength={15}
                        disabled={ro}
                        testId="t-ledger-gstin"
                      />
                    ) : null}
                  </>
                ) : null}
              </FormSection>
            </div>
          ) : null}
        </div>

        <div className="t-mform-bottom">
          {!profile.revenue ? (
            <span className="t-mform-opening">
              <AmountInput
                label={
                  <>
                    Opening Balance<span className="t-mform-on">( on {formatDate(books.booksFrom)} )</span>
                  </>
                }
                value={data.openingBalance || null}
                onChange={forexOpening.onChange}
                {...forexOpening.props}
                drCr
                defaultSide={side}
                disabled={ro}
                testId="t-ledger-opening"
              />
            </span>
          ) : null}
          {!profile.revenue ? forexOpening.line : null}
          {closing !== null ? (
            <span className="t-mform-curbal" data-testid="t-ledger-closing">
              Closing balance (as on {formatDate(app.date)}) : <b>{formatDrCr(closing) || '0.00'}</b>
            </span>
          ) : null}
          {billWiseOn && data.openingBills?.length ? (
            <span className="t-mform-curbal">{data.openingBills.length} opening bill(s)</span>
          ) : null}
        </div>
      </TForm>
    </MasterShell>
  );
}

function BankFields({
  bank,
  setBank,
  ro,
  indent,
}: {
  bank: BankDetails | undefined;
  setBank: (field: keyof BankDetails, value: string) => void;
  ro: boolean;
  indent?: number;
}) {
  const b = bank ?? {};
  return (
    <>
      <TextInput
        label="A/c holder's name"
        value={b.accountHolder ?? ''}
        onChange={(v) => setBank('accountHolder', v)}
        disabled={ro}
        indent={indent}
        labelWidth={LW}
        testId="t-ledger-bank-holder"
      />
      <TextInput
        label="A/c no."
        value={b.accountNo ?? ''}
        onChange={(v) => setBank('accountNo', v.trim())}
        disabled={ro}
        indent={indent}
        labelWidth={LW}
        testId="t-ledger-bank-acno"
      />
      <TextInput
        label="IFS code"
        value={b.ifsc ?? ''}
        onChange={(v) => setBank('ifsc', v.toUpperCase().trim())}
        validate={(v) =>
          v && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(v) ? 'IFS code must be like SBIN0001234' : null
        }
        maxLength={11}
        disabled={ro}
        indent={indent}
        labelWidth={LW}
        testId="t-ledger-bank-ifsc"
      />
      <TextInput
        label="SWIFT code"
        value={b.swift ?? ''}
        onChange={(v) => setBank('swift', v.toUpperCase().trim())}
        maxLength={11}
        disabled={ro}
        indent={indent}
        labelWidth={LW}
        testId="t-ledger-bank-swift"
      />
      <TextInput
        label="Bank name"
        value={b.bankName ?? ''}
        onChange={(v) => setBank('bankName', v)}
        disabled={ro}
        indent={indent}
        labelWidth={LW}
        testId="t-ledger-bank-name"
      />
      <TextInput
        label="Branch"
        value={b.branch ?? ''}
        onChange={(v) => setBank('branch', v)}
        disabled={ro}
        indent={indent}
        labelWidth={LW}
        testId="t-ledger-bank-branch"
      />
    </>
  );
}

/* ------------------------------------------------ bill-wise opening bills */

type OpeningBill = NonNullable<Ledger['openingBills']>[number];

/** Enter on the Opening Balance of a bill-wise ledger opens "Bill-wise Details" (like TallyPrime). */
function OpeningBillsKey({
  app,
  ledgerName,
  amount,
  booksFrom,
  creditDays,
  side,
  bills,
  onBills,
}: {
  app: TallyApp;
  ledgerName: string;
  amount: number;
  booksFrom: ISODate;
  creditDays?: number;
  side: 'Dr' | 'Cr';
  bills?: OpeningBill[];
  onBills: (bills: OpeningBill[]) => void;
}) {
  const form = useForm();
  useFieldKey('t-ledger-opening', (combo) => {
    if (combo !== 'Enter' || !amount) return false;
    const el = document.activeElement as HTMLElement | null;
    void app
      .openDialog<OpeningBill[]>((close) => (
        <BillwiseOpening
          ledgerName={ledgerName}
          amount={amount}
          booksFrom={booksFrom}
          creditDays={creditDays}
          side={side}
          initial={bills ?? []}
          onDone={(b) => close(b)}
        />
      ))
      .then((result) => {
        if (result) onBills(result);
        // Let the new bills render before moving on (Enter on the last field asks "Accept?").
        setTimeout(() => form?.next(el), 0);
      });
    return true;
  });
  return null;
}

function BillwiseOpening({
  ledgerName,
  amount,
  booksFrom,
  creditDays,
  side,
  initial,
  onDone,
}: {
  ledgerName: string;
  amount: number;
  booksFrom: ISODate;
  creditDays?: number;
  side: 'Dr' | 'Cr';
  initial: OpeningBill[];
  onDone: (bills: OpeningBill[] | undefined) => void;
}) {
  const [lines, setLines] = useState<OpeningBill[]>(initial);
  const [dirty, setDirty] = useState(false);
  const allocated = round2(lines.reduce((s, l) => s + (l.amount || 0), 0));
  const remaining = round2(amount - allocated);
  const billDate = addDays(booksFrom, -1);

  const update = (i: number, p: Partial<OpeningBill>) => {
    setDirty(true);
    setLines((ls) => {
      const copy = [...ls];
      if (i >= copy.length) {
        const days = creditDays ?? 0;
        copy.push({
          name: '',
          date: billDate,
          amount: round2(amount - allocated),
          dueDate: days ? addDays(billDate, days) : undefined,
          ...p,
        });
      } else copy[i] = { ...copy[i]!, ...p };
      return copy;
    });
  };

  const rows = [...lines, null];
  const cols = 'minmax(0,1fr) 7em 7em 11em';
  return (
    <DialogFrame
      title={`Bill-wise Details for : ${ledgerName}`}
      width={720}
      onClose={() => onDone(undefined)}
      className="t-billwise-open"
    >
      <div className="t-mform-curbal" style={{ marginBottom: 4 }}>
        Upto : <b>{formatDrCr(amount)}</b>
      </div>
      <TForm
        onAccept={() =>
          onDone(lines.filter((l) => l.name.trim()).map((l) => ({ ...l, name: l.name.trim() })))
        }
        onQuit={() => onDone(undefined)}
        dirty={dirty}
        testId="t-billwise-open"
      >
        <div className="t-mgrid">
          <div className="t-mgrid-head" style={{ gridTemplateColumns: cols }}>
            <span>Name</span>
            <span>Date</span>
            <span>Due on</span>
            <span style={{ textAlign: 'right' }}>Amount</span>
          </div>
          {rows.map((l, i) => (
            <div key={i} className="t-mgrid-row" style={{ gridTemplateColumns: cols }}>
              <TextInput
                bare
                label="Name"
                value={l?.name ?? ''}
                onChange={(v) => update(i, { name: v })}
                testId={`t-bill-name-${i}`}
              />
              {l?.name.trim() ? (
                <>
                  <DateInput
                    bare
                    label="Date"
                    value={l.date}
                    onChange={(v) => update(i, { date: v })}
                    reference={billDate}
                  />
                  <DateInput
                    bare
                    label="Due on"
                    value={l.dueDate ?? null}
                    onChange={(v) => update(i, { dueDate: v })}
                    required={false}
                    reference={billDate}
                  />
                  <AmountInput
                    bare
                    label="Amount"
                    value={l.amount}
                    onChange={(v) => update(i, { amount: v ?? 0 })}
                    drCr
                    defaultSide={side}
                    testId={`t-bill-amount-${i}`}
                  />
                </>
              ) : (
                <>
                  <span />
                  <span />
                  <span />
                </>
              )}
            </div>
          ))}
          <div className="t-mgrid-row t-mgrid-total" style={{ gridTemplateColumns: cols }}>
            <span>{remaining ? `On Account : ${formatDrCr(remaining)}` : ''}</span>
            <span />
            <span />
            <span style={{ textAlign: 'right' }}>{formatDrCr(allocated)}</span>
          </div>
        </div>
      </TForm>
    </DialogFrame>
  );
}
