'use client';

/**
 * Payroll masters: Employee Group, Employee, Pay Head and Attendance/Production
 * Type creation / alteration / display (same keyboard as the other master forms:
 * Enter moves on, Enter on the last field asks "Accept ?", Ctrl+A accepts, Esc
 * asks "Quit ?" when changed, Alt+C creates a master from a list, Alt+D deletes).
 *
 * A pay head posts through a LEDGER under its "Under" group: saving the pay head
 * creates that ledger (or links an existing one of the same name) and keeps it in
 * step, so the accounting engine needs nothing special.
 */
import { useMemo } from 'react';
import {
  ATTENDANCE_TYPE_LABEL,
  CALCULATION_LABEL,
  defaultAffectNet,
  PAY_HEAD_TYPES,
  payHeadTypeInfo,
} from '@/lib/tally/engine/payroll';
import {
  statutoryConfig,
  statutoryTypeInfo,
  statutoryTypesFor,
  type StatutoryConfig,
} from '@/lib/tally/engine/payroll-statutory';
import { formatAmount } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type {
  AttendanceType,
  Employee,
  EmployeeGroup,
  Ledger,
  PayHead,
  PayHeadCalculation,
  PayHeadSlab,
  StatutoryPayType,
  TallyRecord,
  TaxDeclarations,
} from '@/lib/tally/types';
import { useBooks, useList, useNav, useTally } from '../../core/app';
import {
  AmountInput,
  ChoiceInput,
  DateInput,
  FieldRow,
  FormSection,
  MultiLineInput,
  NumberInput,
  SelectInput,
  TextInput,
  TForm,
  withNone,
  YesNoInput,
} from '../../ui/Form';
import type { ListOption } from '../../ui/ListPopup';
import { groupOptions, ledgerOptions, parentHint, type MasterFormProps } from '../masters/common';
import { openMasterCreateDialog } from '../masters/quick-create';
import {
  duplicateName,
  END_OF_LIST,
  nameOptions,
  NOT_APPLICABLE,
  PayrollShell,
  usePayrollMaster,
  PRIMARY_LABEL,
  subtreeIds,
} from './common';

const LW = '16em';

/* -------------------------------------------------------------- name band */

function NameBand({
  name,
  alias,
  onName,
  onAlias,
  dup,
  ro,
  prefix,
  children,
}: {
  name: string;
  alias?: string;
  onName: (v: string) => void;
  onAlias: (v: string) => void;
  dup: (v: string) => string | null;
  ro: boolean;
  prefix: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="t-mform-top">
      <div className="t-mform-names t-pr-names">
        <TextInput
          label="Name"
          value={name}
          onChange={onName}
          required="Name cannot be empty"
          validate={dup}
          disabled={ro}
          testId={`${prefix}-name`}
        />
        <div className="t-mform-alias">
          <TextInput
            label="(alias)"
            value={alias ?? ''}
            onChange={onAlias}
            validate={(v) => (v.trim() ? dup(v) : null)}
            disabled={ro}
            testId={`${prefix}-alias`}
          />
        </div>
        {children}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ employee group */

export function EmployeeGroupForm({ host, id, initialName, defaults }: MasterFormProps) {
  const app = useTally();
  const nav = useNav();
  const groups = useList('employeeGroup');
  const ro = host.mode === 'display';
  const { data, set, dirty, save } = usePayrollMaster('employeeGroup', id, () => ({
    name: initialName ?? '',
    parentId: null,
    defineSalary: false,
    ...(defaults as Partial<EmployeeGroup> | undefined),
  }));
  const exclude = useMemo(
    () => subtreeIds(groups, id, (r) => (r.data as EmployeeGroup).parentId),
    [groups, id],
  );
  const options = useMemo(() => withNone(nameOptions(groups, exclude), PRIMARY_LABEL), [groups, exclude]);

  const accept = () => {
    if (ro) return false;
    const savedId = save({ ...data, name: data.name.trim(), alias: data.alias?.trim() || undefined });
    host.done(savedId);
    if (data.defineSalary && !host.dialog) nav.push('payroll.salary', { groupId: savedId });
  };

  return (
    <PayrollShell
      kind="employeeGroup"
      host={host}
      id={id}
      dirty={dirty}
      testId="t-pr-group-form"
      extraButtons={
        id
          ? [
              {
                key: 'Alt+S',
                label: 'Salary Details',
                action: () => nav.push('payroll.salary', { groupId: id }),
              },
            ]
          : undefined
      }
    >
      <TForm onAccept={accept} dirty={dirty} onQuit={host.quit} testId="t-pr-group-tform">
        <NameBand
          name={data.name}
          alias={data.alias}
          onName={(v) => set('name', v)}
          onAlias={(v) => set('alias', v)}
          dup={(v) => duplicateName(groups, v, id)}
          ro={ro}
          prefix="t-pr-group"
        >
          <div className="t-mform-gap" />
          <SelectInput
            label="Under"
            title="List of Employee Groups"
            options={options}
            value={data.parentId}
            emptyLabel={PRIMARY_LABEL}
            onChange={(v) => set('parentId', v)}
            onCreate={(typed) => openMasterCreateDialog(app, 'employeeGroup', typed)}
            disabled={ro}
            testId="t-pr-group-under"
          />
        </NameBand>
        <div className="t-mform-body">
          <div className="t-mform-col">
            <YesNoInput
              label="Define salary details"
              value={Boolean(data.defineSalary)}
              onChange={(v) => set('defineSalary', v)}
              disabled={ro || host.dialog}
              labelWidth={LW}
              testId="t-pr-group-salary"
            />
            {data.salary?.length ? (
              <div className="t-mform-note t-pr-note">
                Salary Details defined ({data.salary.length} effective date{data.salary.length > 1 ? 's' : ''}
                ). Alt+S: Salary Details.
              </div>
            ) : null}
          </div>
        </div>
      </TForm>
    </PayrollShell>
  );
}

/* ------------------------------------------------------------------- employee */

const GENDER_OPTIONS: ListOption[] = withNone(
  [
    { id: 'male', label: 'Male' },
    { id: 'female', label: 'Female' },
    { id: 'other', label: 'Other' },
  ],
  NOT_APPLICABLE,
);

const TAX_REGIMES = [
  { value: 'new', label: 'New Regime' },
  { value: 'old', label: 'Old Regime' },
] as const;

export function EmployeeForm({ host, id, initialName, defaults }: MasterFormProps) {
  const app = useTally();
  const nav = useNav();
  const employees = useList('employee');
  const groups = useList('employeeGroup');
  const ro = host.mode === 'display';
  const { data, set, patch, dirty, save } = usePayrollMaster('employee', id, () => ({
    name: initialName ?? '',
    groupId: null,
    joinedOn: app.date,
    defineSalary: false,
    ...(defaults as Partial<Employee> | undefined),
  }));
  const groupOpts = useMemo(() => withNone(nameOptions(groups), PRIMARY_LABEL), [groups]);
  const text = (
    label: string,
    field: keyof Employee,
    testId: string,
    opts: { upper?: boolean; max?: number } = {},
  ) => (
    <TextInput
      label={label}
      value={String(data[field] ?? '')}
      onChange={(v) => set(field, v as never)}
      uppercase={opts.upper}
      maxLength={opts.max}
      disabled={ro}
      labelWidth={LW}
      testId={testId}
    />
  );
  const bank = data.bank ?? {};
  const setBank = (field: keyof NonNullable<Employee['bank']>, v: string) =>
    patch({ bank: { ...bank, [field]: v } });
  /* payroll statutory (F11 "Enable Payroll Statutory") */
  const statutory = Boolean(app.company?.data.features.payrollStatutory);
  const regime = data.taxRegime ?? app.company?.data.payrollStatutory?.incomeTax?.defaultRegime ?? 'new';
  const declarations = data.taxDeclarations ?? {};
  const decl = (label: string, field: keyof TaxDeclarations, testId: string) => (
    <AmountInput
      label={label}
      value={declarations[field] ?? null}
      onChange={(v) => patch({ taxDeclarations: { ...declarations, [field]: v ?? undefined } })}
      disabled={ro}
      labelWidth={LW}
      testId={testId}
    />
  );

  const accept = () => {
    if (ro) return false;
    if (data.pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(data.pan.trim())) {
      app.notify('PAN must be 10 characters like ABCDE1234F.', 'error');
      return false;
    }
    const trimmed: Employee = { ...data, name: data.name.trim(), alias: data.alias?.trim() || undefined };
    const savedId = save(trimmed);
    host.done(savedId);
    if (data.defineSalary && !host.dialog) nav.push('payroll.salary', { employeeId: savedId });
  };

  return (
    <PayrollShell
      kind="employee"
      host={host}
      id={id}
      dirty={dirty}
      testId="t-pr-employee-form"
      extraButtons={
        id
          ? [
              {
                key: 'Alt+S',
                label: 'Salary Details',
                action: () => nav.push('payroll.salary', { employeeId: id }),
              },
            ]
          : undefined
      }
    >
      <TForm onAccept={accept} dirty={dirty} onQuit={host.quit} testId="t-pr-employee-tform">
        <NameBand
          name={data.name}
          alias={data.alias}
          onName={(v) => set('name', v)}
          onAlias={(v) => set('alias', v)}
          dup={(v) => duplicateName(employees, v, id)}
          ro={ro}
          prefix="t-pr-employee"
        >
          <div className="t-mform-gap" />
          <SelectInput
            label="Under"
            title="List of Employee Groups"
            options={groupOpts}
            value={data.groupId}
            emptyLabel={PRIMARY_LABEL}
            onChange={(v) => set('groupId', v)}
            onCreate={(typed) => openMasterCreateDialog(app, 'employeeGroup', typed)}
            disabled={ro}
            testId="t-pr-employee-under"
          />
          <DateInput
            label="Date of joining"
            value={data.joinedOn ?? null}
            onChange={(v) => set('joinedOn', v)}
            required={false}
            disabled={ro}
            testId="t-pr-employee-doj"
          />
          <YesNoInput
            label="Define salary details"
            value={Boolean(data.defineSalary)}
            onChange={(v) => set('defineSalary', v)}
            disabled={ro || host.dialog}
            testId="t-pr-employee-salary"
          />
        </NameBand>
        <div className="t-mform-body is-split">
          <div className="t-mform-col">
            <div className="t-mform-col-title">General Information</div>
            {text('Employee number', 'employeeNo', 't-pr-employee-no')}
            {text('Designation', 'designation', 't-pr-employee-designation')}
            {text('Function', 'function', 't-pr-employee-function')}
            {text('Location', 'location', 't-pr-employee-location')}
            <SelectInput
              label="Gender"
              title="Gender"
              options={GENDER_OPTIONS}
              value={data.gender ?? null}
              emptyLabel={NOT_APPLICABLE}
              onChange={(v) => set('gender', (v || undefined) as Employee['gender'])}
              disabled={ro}
              labelWidth={LW}
              testId="t-pr-employee-gender"
            />
            <DateInput
              label="Date of birth"
              value={data.dateOfBirth ?? null}
              onChange={(v) => set('dateOfBirth', v)}
              required={false}
              disabled={ro}
              labelWidth={LW}
              testId="t-pr-employee-dob"
            />
            {text('Blood group', 'bloodGroup', 't-pr-employee-blood')}
            {text("Father's/Mother's name", 'fatherName', 't-pr-employee-father')}
            {text('Spouse name', 'spouseName', 't-pr-employee-spouse')}
            <MultiLineInput
              label="Address"
              value={data.address ?? ''}
              onChange={(v) => set('address', v)}
              labelWidth={LW}
              testId="t-pr-employee-address"
            />
            {text('Phone number', 'phone', 't-pr-employee-phone')}
            {text('E-mail', 'email', 't-pr-employee-email')}
            <DateInput
              label="Date of resignation"
              value={data.resignedOn ?? null}
              onChange={(v) => set('resignedOn', v)}
              required={false}
              disabled={ro}
              labelWidth={LW}
              testId="t-pr-employee-dor"
            />
            {statutory ? (
              <>
                <div className="t-mform-gap" />
                <div className="t-mform-col-title">Income Tax Details</div>
                <ChoiceInput
                  label="Tax regime"
                  title="Tax Regimes"
                  value={regime}
                  choices={TAX_REGIMES}
                  onChange={(v) => set('taxRegime', v)}
                  disabled={ro}
                  labelWidth={LW}
                  testId="t-pr-employee-regime"
                />
                {regime === 'old' ? (
                  <>
                    {decl('Section 80C (PF, LIC, ELSS …)', 'sec80C', 't-pr-employee-80c')}
                    {decl('Section 80CCD(1B) (NPS)', 'sec80CCD1B', 't-pr-employee-80ccd')}
                    {decl('Section 80D (medical insurance)', 'sec80D', 't-pr-employee-80d')}
                    {decl('HRA exemption', 'hraExemption', 't-pr-employee-hra')}
                    {decl('Interest on housing loan', 'homeLoanInterest', 't-pr-employee-homeloan')}
                    {decl('Other deductions', 'otherDeductions', 't-pr-employee-otherded')}
                  </>
                ) : null}
                {decl('Previous employer salary', 'previousSalary', 't-pr-employee-prevsal')}
                {decl('Previous employer TDS', 'previousTds', 't-pr-employee-prevtds')}
              </>
            ) : null}
          </div>
          <div className="t-mform-col">
            <div className="t-mform-col-title">Payment Details</div>
            <TextInput
              label="Bank account number"
              value={bank.accountNo ?? ''}
              onChange={(v) => setBank('accountNo', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-pr-employee-bank-ac"
            />
            <TextInput
              label="IFS code"
              value={bank.ifsc ?? ''}
              onChange={(v) => setBank('ifsc', v)}
              uppercase
              maxLength={11}
              disabled={ro}
              labelWidth={LW}
              testId="t-pr-employee-ifsc"
            />
            <TextInput
              label="Bank name"
              value={bank.bankName ?? ''}
              onChange={(v) => setBank('bankName', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-pr-employee-bank-name"
            />
            <TextInput
              label="Branch"
              value={bank.branch ?? ''}
              onChange={(v) => setBank('branch', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-pr-employee-branch"
            />
            <div className="t-mform-gap" />
            <div className="t-mform-col-title">Statutory Details</div>
            {text('PAN', 'pan', 't-pr-employee-pan', { upper: true, max: 10 })}
            {text('Aadhaar number', 'aadhaar', 't-pr-employee-aadhaar', { max: 14 })}
            {text('UAN', 'uan', 't-pr-employee-uan', { max: 12 })}
            {text('PF account number', 'pfAccountNo', 't-pr-employee-pf')}
            {statutory ? (
              <>
                <DateInput
                  label="PF joining date"
                  value={data.pfJoinedOn ?? null}
                  onChange={(v) => set('pfJoinedOn', v)}
                  required={false}
                  disabled={ro}
                  labelWidth={LW}
                  testId="t-pr-employee-pfdoj"
                />
                <YesNoInput
                  label="EPS applicable"
                  value={data.epsApplicable ?? true}
                  onChange={(v) => set('epsApplicable', v)}
                  disabled={ro}
                  labelWidth={LW}
                  testId="t-pr-employee-eps"
                />
              </>
            ) : null}
            {text('ESI number', 'esiNo', 't-pr-employee-esi')}
            {statutory ? (
              <>
                {text('ESI dispensary', 'esiDispensary', 't-pr-employee-dispensary')}
                <YesNoInput
                  label="Professional Tax applicable"
                  value={data.ptApplicable ?? true}
                  onChange={(v) => set('ptApplicable', v)}
                  disabled={ro}
                  labelWidth={LW}
                  testId="t-pr-employee-pt"
                />
              </>
            ) : null}
          </div>
        </div>
      </TForm>
    </PayrollShell>
  );
}

/* ------------------------------------------------------- attendance type */

const ATT_TYPES = (['attendance', 'leave-without-pay', 'production'] as const).map((value) => ({
  value,
  label: ATTENDANCE_TYPE_LABEL[value],
}));
const PAYROLL_UNITS = ['Days', 'Hrs', 'Nos', 'Pcs', 'Kgs', 'Mtrs'];

export function AttendanceTypeForm({ host, id, initialName, defaults }: MasterFormProps) {
  const app = useTally();
  const books = useBooks();
  const types = useList('attendanceType');
  const ro = host.mode === 'display';
  const { data, set, patch, dirty, save } = usePayrollMaster('attendanceType', id, () => ({
    name: initialName ?? '',
    type: 'attendance',
    parentId: null,
    unitName: 'Days',
    ...(defaults as Partial<AttendanceType> | undefined),
  }));
  const exclude = useMemo(
    () => subtreeIds(types, id, (r) => (r.data as AttendanceType).parentId),
    [types, id],
  );
  const options = useMemo(() => withNone(nameOptions(types, exclude), PRIMARY_LABEL), [types, exclude]);
  const unitOpts = useMemo<ListOption[]>(() => {
    const set = new Set(PAYROLL_UNITS);
    for (const u of books.units.values()) if (u.data.type === 'simple') set.add(u.data.symbol);
    return [...set].map((u) => ({ id: u, label: u }));
  }, [books]);

  const accept = () => {
    if (ro) return false;
    const unitName = data.type === 'production' ? data.unitName?.trim() || 'Nos' : 'Days';
    host.done(save({ ...data, name: data.name.trim(), alias: data.alias?.trim() || undefined, unitName }));
  };

  return (
    <PayrollShell kind="attendanceType" host={host} id={id} dirty={dirty} testId="t-pr-att-form">
      <TForm onAccept={accept} dirty={dirty} onQuit={host.quit} testId="t-pr-att-tform">
        <NameBand
          name={data.name}
          alias={data.alias}
          onName={(v) => set('name', v)}
          onAlias={(v) => set('alias', v)}
          dup={(v) => duplicateName(types, v, id)}
          ro={ro}
          prefix="t-pr-att"
        />
        <div className="t-mform-body">
          <div className="t-mform-col">
            <SelectInput
              label="Under"
              title="List of Attendance/Production Types"
              options={options}
              value={data.parentId ?? null}
              emptyLabel={PRIMARY_LABEL}
              onChange={(v) => set('parentId', v)}
              onCreate={(typed) => openMasterCreateDialog(app, 'attendanceType', typed)}
              disabled={ro}
              labelWidth={LW}
              testId="t-pr-att-under"
            />
            <ChoiceInput
              label="Attendance type"
              title="Attendance Types"
              value={data.type}
              choices={ATT_TYPES}
              onChange={(v) =>
                patch({
                  type: v,
                  unitName:
                    v === 'production'
                      ? data.unitName && data.unitName !== 'Days'
                        ? data.unitName
                        : 'Nos'
                      : 'Days',
                })
              }
              disabled={ro}
              labelWidth={LW}
              testId="t-pr-att-type"
            />
            {data.type === 'production' ? (
              <SelectInput
                label="Unit"
                title="List of Units"
                options={unitOpts}
                value={data.unitName ?? 'Nos'}
                displayValue={data.unitName}
                allowFreeText
                onChange={(v) => set('unitName', v ?? 'Nos')}
                required
                disabled={ro}
                labelWidth={LW}
                testId="t-pr-att-unit"
              />
            ) : (
              <FieldRow label="Period type" labelWidth={LW}>
                <b className="t-pr-static" data-testid="t-pr-att-period">
                  Days
                </b>
              </FieldRow>
            )}
          </div>
        </div>
      </TForm>
    </PayrollShell>
  );
}

/* ------------------------------------------------------------------ pay head */

const PAY_TYPES = PAY_HEAD_TYPES.map((t) => ({ value: t.type, label: t.type }));
const CALCS = (['computed', 'user-defined', 'flat-rate', 'on-attendance', 'on-production'] as const).map(
  (value) => ({ value, label: CALCULATION_LABEL[value] }),
);
const PERIODS = [
  { value: 'months', label: 'Months' },
  { value: 'days', label: 'Days' },
] as const;
const PER_DAY = [
  { value: 'calendar', label: 'As per Calendar Period' },
  { value: 'user-defined', label: 'User Defined' },
] as const;
const COMPUTE_ON = [
  { value: 'specified', label: 'On Specified Formula' },
  { value: 'earnings', label: 'On Current Earnings Total' },
  { value: 'deductions', label: 'On Current Deductions Total' },
  { value: 'subtotal', label: 'On Current Sub Total' },
] as const;
const ROUNDING = [
  { value: 'none', label: NOT_APPLICABLE },
  { value: 'downward', label: 'Downward' },
  { value: 'normal', label: 'Normal' },
  { value: 'upward', label: 'Upward' },
] as const;
const SLAB_TYPE_OPTIONS: ListOption[] = [
  { id: 'percentage', label: 'Percentage' },
  { id: 'value', label: 'Value' },
];

/** Ledger record for a pay head (create, link one of the same name, or keep the linked one in step). */
export function payHeadLedger(
  books: ReturnType<typeof useBooks>,
  payHeads: readonly TallyRecord<'payHead'>[],
  data: PayHead,
  selfId: string | undefined,
): { ledgerId: string; record: TallyRecord<'ledger'> | null; error: string | null } {
  const groupId = data.groupId ?? books.groupByName(payHeadTypeInfo(data.payHeadType).group)?.id ?? null;
  const linked = data.ledgerId ? books.ledgers.get(data.ledgerId) : undefined;
  const byName = books.ledgerByName(data.name.trim());
  const target = linked ?? byName;
  if (target) {
    const other = payHeads.find((p) => p.id !== selfId && p.data.ledgerId === target.id);
    if (other)
      return {
        ledgerId: '',
        record: null,
        error: `Ledger "${target.data.name}" already belongs to pay head "${other.data.name}".`,
      };
    if (linked && byName && byName.id !== linked.id) {
      return { ledgerId: '', record: null, error: `A ledger named "${data.name.trim()}" already exists.` };
    }
    const next: Ledger = { ...target.data, name: data.name.trim(), groupId };
    const changed = next.name !== target.data.name || next.groupId !== target.data.groupId;
    return { ledgerId: target.id, record: changed ? { ...target, data: next } : null, error: null };
  }
  const id = newId();
  return {
    ledgerId: id,
    record: {
      id,
      companyId: books.companyId,
      kind: 'ledger',
      deleted: false,
      updatedAt: new Date().toISOString(),
      data: {
        name: data.name.trim(),
        groupId,
        openingBalance: 0,
        billWise: false,
        inventoryAffected: false,
        costCentresApplicable: false,
      },
    },
    error: null,
  };
}

/** How a statutory pay head is worked out (from the company's Payroll Statutory Details). */
function statutoryNote(type: StatutoryPayType, cfg: StatutoryConfig): string {
  const pf = cfg.pf;
  const ceiling = formatAmount(pf.wageCeiling);
  switch (type) {
    case 'pf-ee':
      return `${pf.eeRate}% of PF wages${pf.restrictToCeiling ? ` (up to ₹${ceiling})` : ''}, rounded to the rupee.`;
    case 'pf-er':
      return `Employer's ${pf.erRate}% of PF wages less the EPS share (A/c No. 1).`;
    case 'eps':
      return `${pf.epsRate}% of PF wages up to ₹${ceiling} (A/c No. 10); nil when EPS is not applicable or after 58 years.`;
    case 'edli':
      return `${pf.edliRate}% of PF wages up to ₹${ceiling} (A/c No. 21).`;
    case 'pf-admin':
      return `${pf.adminRate}% of PF wages (A/c No. 2); the ₹${formatAmount(pf.adminMin)} monthly minimum is paid with the PF challan.`;
    case 'edli-admin':
      return `${pf.edliAdminRate}% of PF wages up to ₹${ceiling} (A/c No. 22).`;
    case 'esi-ee':
    case 'esi-er':
      return `${type === 'esi-ee' ? cfg.esi.eeRate : cfg.esi.erRate}% of gross wages when the gross is up to ₹${formatAmount(cfg.esi.eligibility)} (contribution-period rule), rounded up to the rupee.`;
    case 'pt':
      return `Slabs of ${cfg.pt.state || 'the state'} on the gross salary (Payroll Statutory Details).`;
    case 'income-tax':
      return "TDS on salary (section 192): projected annual tax under the employee's regime, less TDS so far, divided by the months left.";
  }
}

export function PayHeadForm({ host, id, initialName, defaults }: MasterFormProps) {
  const app = useTally();
  const books = useBooks();
  const payHeads = useList('payHead');
  const attTypes = useList('attendanceType');
  const ro = host.mode === 'display';
  const { data, set, patch, dirty, save } = usePayrollMaster('payHead', id, () => {
    const type = 'Earnings for Employees';
    return {
      name: initialName ?? '',
      payHeadType: type,
      ledgerId: null,
      groupId: books.groupByName(payHeadTypeInfo(type).group)?.id ?? null,
      affectNetSalary: defaultAffectNet(type),
      calculation: 'on-attendance' as PayHeadCalculation,
      calculationPeriod: 'months' as const,
      perDayBasis: 'calendar' as const,
      rounding: 'none' as const,
      roundingLimit: 1,
      ...(defaults as Partial<PayHead> | undefined),
    };
  });
  const calc: PayHeadCalculation = data.calculation ?? 'user-defined';
  const side = payHeadTypeInfo(data.payHeadType).side;
  /* payroll statutory: "Statutory pay type" of statutory deductions / contributions / other charges */
  const company = app.company?.data;
  const statOn = Boolean(company?.features.payrollStatutory);
  const statTypes = useMemo(() => statutoryTypesFor(data.payHeadType), [data.payHeadType]);
  const stat =
    statOn && data.statutoryType && statTypes.some((t) => t.type === data.statutoryType)
      ? data.statutoryType
      : undefined;
  const statOpts = useMemo(
    () =>
      withNone(
        statTypes.map((t) => ({ id: t.type, label: t.label })),
        NOT_APPLICABLE,
      ),
    [statTypes],
  );
  const statCfg = useMemo(() => (company ? statutoryConfig(company) : null), [company]);
  const setStatType = (v: StatutoryPayType | null) => {
    const info = statutoryTypeInfo(v ?? undefined);
    patch(
      v
        ? {
            statutoryType: v,
            calculation: 'computed',
            computeOn: info?.tax === 'PF' ? 'specified' : 'earnings',
          }
        : { statutoryType: undefined },
    );
  };

  const groupOpts = useMemo(() => groupOptions(books), [books]);
  const attOpts = useMemo(
    () => withNone(nameOptions(attTypes.filter((t) => t.data.type === 'attendance')), NOT_APPLICABLE),
    [attTypes],
  );
  const lopOpts = useMemo(
    () => withNone(nameOptions(attTypes.filter((t) => t.data.type === 'leave-without-pay')), NOT_APPLICABLE),
    [attTypes],
  );
  const prodOpts = useMemo(
    () => nameOptions(attTypes.filter((t) => t.data.type === 'production')),
    [attTypes],
  );
  const headOpts = useMemo(() => nameOptions(payHeads.filter((p) => p.id !== id)), [payHeads, id]);
  const headOptsEnd = useMemo(() => withNone(headOpts, END_OF_LIST), [headOpts]);
  const payableOpts = useMemo(() => ledgerOptions(books), [books]);

  const createAtt = (type: AttendanceType['type']) => (typed: string) =>
    openMasterCreateDialog(app, 'attendanceType', typed, {
      type,
      unitName: type === 'production' ? 'Nos' : 'Days',
    });

  /* formula rows: added heads, then subtracted heads, then a trailing empty row */
  const formula = [
    ...(data.computeAdd ?? []).map((pid) => ({ op: 'add' as const, payHeadId: pid })),
    ...(data.computeSubtract ?? []).map((pid) => ({ op: 'subtract' as const, payHeadId: pid })),
  ];
  const setFormula = (rows: { op: 'add' | 'subtract'; payHeadId: string }[]) =>
    patch({
      computeAdd: rows.filter((r) => r.op === 'add').map((r) => r.payHeadId),
      computeSubtract: rows.filter((r) => r.op === 'subtract').map((r) => r.payHeadId),
    });

  /* slabs: a trailing empty row while the last slab has an upper limit */
  const slabs = data.slabs ?? [];
  const showTrailingSlab = slabs.length === 0 || slabs[slabs.length - 1]!.upTo !== null;
  const setSlab = (i: number, p: Partial<PayHeadSlab>) => {
    const next = [...slabs];
    if (i >= next.length) {
      // The trailing (empty) row becomes a slab only once something is entered in it
      // (leaving its blank "Amount up to" field must not add an empty slab).
      if (p.type === undefined && (p.upTo === null || p.upTo === undefined) && !p.value) return;
      next.push({ from: slabs[slabs.length - 1]?.upTo ?? 0, upTo: null, type: 'percentage', value: 0, ...p });
    } else next[i] = { ...next[i]!, ...p };
    // A slab with no upper limit is the last one.
    const cut = next.findIndex((s) => s.upTo === null);
    const kept = cut >= 0 ? next.slice(0, cut + 1) : next;
    patch({ slabs: kept.map((s, k) => ({ ...s, from: k === 0 ? 0 : (kept[k - 1]!.upTo ?? 0) })) });
  };

  const accept = () => {
    if (ro) return false;
    if (calc === 'on-production' && !data.productionTypeId) {
      app.notify('Select the production type.', 'error');
      return false;
    }
    if (calc === 'computed' && !stat && !(data.slabs ?? []).length) {
      app.notify('Enter at least one slab (e.g. Percentage 12).', 'error');
      return false;
    }
    if (
      calc === 'computed' &&
      (data.computeOn ?? 'specified') === 'specified' &&
      !(data.computeAdd ?? []).length
    ) {
      app.notify('Specify the pay heads this pay head is computed on.', 'error');
      return false;
    }
    const clean: PayHead = {
      ...data,
      name: data.name.trim(),
      alias: data.alias?.trim() || undefined,
      payslipName: data.payslipName?.trim() || undefined,
      computeOn: calc === 'computed' ? (data.computeOn ?? 'specified') : undefined,
      slabs: calc === 'computed' ? data.slabs : undefined,
      computeAdd: calc === 'computed' ? data.computeAdd : undefined,
      computeSubtract: calc === 'computed' ? data.computeSubtract : undefined,
      attendanceTypeId: calc === 'on-attendance' ? (data.attendanceTypeId ?? null) : undefined,
      lopTypeId: calc === 'on-attendance' && !data.attendanceTypeId ? (data.lopTypeId ?? null) : undefined,
      productionTypeId: calc === 'on-production' ? data.productionTypeId : undefined,
      statutoryType: statOn ? stat : data.statutoryType,
      payableLedgerId:
        side === 'employer' || data.affectNetSalary === false ? (data.payableLedgerId ?? null) : undefined,
    };
    const ledger = payHeadLedger(books, payHeads, clean, id);
    if (ledger.error) {
      app.notify(ledger.error, 'error');
      return false;
    }
    host.done(save({ ...clean, ledgerId: ledger.ledgerId }, ledger.record ? [ledger.record] : []));
  };

  return (
    <PayrollShell kind="payHead" host={host} id={id} dirty={dirty} testId="t-pr-payhead-form">
      <TForm onAccept={accept} dirty={dirty} onQuit={host.quit} testId="t-pr-payhead-tform">
        <NameBand
          name={data.name}
          alias={data.alias}
          onName={(v) => set('name', v)}
          onAlias={(v) => set('alias', v)}
          dup={(v) => duplicateName(payHeads, v, id)}
          ro={ro}
          prefix="t-pr-payhead"
        />
        <div className="t-mform-body is-split">
          <div className="t-mform-col">
            <ChoiceInput
              label="Pay head type"
              title="Pay Head Types"
              value={data.payHeadType}
              choices={PAY_TYPES}
              onChange={(v) => {
                const info = payHeadTypeInfo(v);
                patch({
                  payHeadType: v,
                  affectNetSalary: defaultAffectNet(v),
                  // A new pay head follows its type's usual group until the user picks one.
                  groupId: id ? data.groupId : (books.groupByName(info.group)?.id ?? data.groupId),
                  // A statutory pay type belongs to one pay head type.
                  statutoryType: statutoryTypesFor(v).some((t) => t.type === data.statutoryType)
                    ? data.statutoryType
                    : undefined,
                });
              }}
              disabled={ro}
              labelWidth={LW}
              testId="t-pr-payhead-type"
            />
            {statOn && statTypes.length ? (
              <SelectInput
                label="Statutory pay type"
                title="Statutory Pay Types"
                options={statOpts}
                value={stat ?? null}
                emptyLabel={NOT_APPLICABLE}
                onChange={(v) => setStatType(v as StatutoryPayType | null)}
                disabled={ro}
                labelWidth={LW}
                testId="t-pr-payhead-stattype"
              />
            ) : null}
            <SelectInput
              label="Under"
              title="List of Groups"
              options={groupOpts}
              value={data.groupId ?? null}
              required="Select the group"
              onChange={(v) => set('groupId', v)}
              onCreate={(typed) => openMasterCreateDialog(app, 'group', typed)}
              disabled={ro}
              labelWidth={LW}
              testId="t-pr-payhead-under"
            />
            {data.groupId ? (
              <div className="t-mform-hint t-pr-hint">{parentHint(books, data.groupId)}</div>
            ) : null}
            <YesNoInput
              label="Affect net salary"
              value={data.affectNetSalary ?? defaultAffectNet(data.payHeadType)}
              onChange={(v) => set('affectNetSalary', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-pr-payhead-affect"
            />
            <TextInput
              label="Name to be displayed in payslip"
              value={data.payslipName ?? ''}
              onChange={(v) => set('payslipName', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-pr-payhead-payslip"
            />
            {side === 'employer' || data.affectNetSalary === false ? (
              <SelectInput
                label="Payable ledger"
                title="List of Ledger Accounts"
                options={withNone(payableOpts, NOT_APPLICABLE)}
                value={data.payableLedgerId ?? null}
                emptyLabel={NOT_APPLICABLE}
                onChange={(v) => set('payableLedgerId', v)}
                onCreate={async (typed) =>
                  openMasterCreateDialog(app, 'ledger', typed, {
                    groupId: books.groupByName('Current Liabilities')?.id,
                  })
                }
                disabled={ro}
                labelWidth={LW}
                testId="t-pr-payhead-payable"
              />
            ) : null}
            <div className="t-mform-gap" />
            {stat ? (
              <FieldRow label="Calculation type" labelWidth={LW}>
                <b className="t-pr-static" data-testid="t-pr-payhead-calc-static">
                  {CALCULATION_LABEL.computed}
                </b>
              </FieldRow>
            ) : (
              <ChoiceInput
                label="Calculation type"
                title="Calculation Types"
                value={calc}
                choices={CALCS}
                onChange={(v) => set('calculation', v)}
                disabled={ro}
                labelWidth={LW}
                testId="t-pr-payhead-calc"
              />
            )}
            {calc === 'on-attendance' ? (
              <>
                <SelectInput
                  label="Attendance/leave with pay"
                  title="List of Attendance Types"
                  options={attOpts}
                  value={data.attendanceTypeId ?? null}
                  emptyLabel={NOT_APPLICABLE}
                  onChange={(v) => set('attendanceTypeId', v)}
                  onCreate={createAtt('attendance')}
                  disabled={ro}
                  labelWidth={LW}
                  testId="t-pr-payhead-att"
                />
                {!data.attendanceTypeId ? (
                  <SelectInput
                    label="Attendance/leave without pay"
                    title="List of Attendance Types"
                    options={lopOpts}
                    value={data.lopTypeId ?? null}
                    emptyLabel={NOT_APPLICABLE}
                    onChange={(v) => set('lopTypeId', v)}
                    onCreate={createAtt('leave-without-pay')}
                    disabled={ro}
                    labelWidth={LW}
                    testId="t-pr-payhead-lop"
                  />
                ) : null}
              </>
            ) : null}
            {calc === 'on-production' ? (
              <SelectInput
                label="Production type"
                title="List of Production Types"
                options={prodOpts}
                value={data.productionTypeId ?? null}
                onChange={(v) => set('productionTypeId', v)}
                onCreate={createAtt('production')}
                required="Select the production type"
                disabled={ro}
                labelWidth={LW}
                testId="t-pr-payhead-prod"
              />
            ) : null}
            {calc !== 'user-defined' && calc !== 'on-production' && !stat ? (
              <ChoiceInput
                label="Calculation period"
                title="Calculation Periods"
                value={data.calculationPeriod ?? 'months'}
                choices={PERIODS}
                onChange={(v) => set('calculationPeriod', v)}
                disabled={ro}
                labelWidth={LW}
                testId="t-pr-payhead-period"
              />
            ) : null}
            {calc === 'on-attendance' && (data.calculationPeriod ?? 'months') === 'months' ? (
              <>
                <ChoiceInput
                  label="Per day calculation basis"
                  title="Per Day Calculation Basis"
                  value={data.perDayBasis ?? 'calendar'}
                  choices={PER_DAY}
                  onChange={(v) => set('perDayBasis', v)}
                  disabled={ro}
                  labelWidth={LW}
                  testId="t-pr-payhead-perday"
                />
                {data.perDayBasis === 'user-defined' ? (
                  <NumberInput
                    label="Days in a month"
                    value={data.perDayDays ?? 30}
                    onChange={(v) => set('perDayDays', v ?? 30)}
                    decimals={0}
                    min={1}
                    max={31}
                    disabled={ro}
                    labelWidth={LW}
                    indent={1}
                    testId="t-pr-payhead-days"
                  />
                ) : null}
              </>
            ) : null}
            <ChoiceInput
              label="Rounding method"
              title="Rounding Methods"
              value={data.rounding ?? 'none'}
              choices={ROUNDING}
              onChange={(v) => set('rounding', v)}
              disabled={ro}
              labelWidth={LW}
              testId="t-pr-payhead-rounding"
            />
            {data.rounding && data.rounding !== 'none' ? (
              <AmountInput
                label="Limit"
                value={data.roundingLimit ?? 1}
                onChange={(v) => set('roundingLimit', v ?? 1)}
                disabled={ro}
                labelWidth={LW}
                indent={1}
                testId="t-pr-payhead-limit"
              />
            ) : null}
          </div>
          <div className="t-mform-col">
            {calc === 'computed' ? (
              <FormSection title="Computation Information" className="t-pr-compute">
                <ChoiceInput
                  label="Compute"
                  title="Compute"
                  value={data.computeOn ?? 'specified'}
                  choices={COMPUTE_ON}
                  onChange={(v) => set('computeOn', v)}
                  disabled={ro}
                  labelWidth="9em"
                  testId="t-pr-payhead-computeon"
                />
                {(data.computeOn ?? 'specified') === 'specified' ? (
                  <div className="t-mgrid t-pr-formula" data-testid="t-pr-formula">
                    <div className="t-mgrid-head t-pr-formula-row">
                      <span>Function</span>
                      <span>Pay Head</span>
                    </div>
                    {formula.map((r, i) => (
                      <div className="t-mgrid-row t-pr-formula-row" key={`f-${r.payHeadId}`}>
                        <ChoiceInput
                          bare
                          label="Function"
                          title="Functions"
                          value={r.op}
                          choices={[
                            { value: 'add', label: 'Add Pay Head' },
                            { value: 'subtract', label: 'Subtract Pay Head' },
                          ]}
                          onChange={(v) => setFormula(formula.map((x, k) => (k === i ? { ...x, op: v } : x)))}
                          disabled={ro}
                          testId={`t-pr-formula-op-${i}`}
                        />
                        <SelectInput
                          bare
                          label="Pay Head"
                          title="List of Pay Heads"
                          options={headOpts}
                          value={r.payHeadId}
                          onChange={(v) =>
                            setFormula(
                              v
                                ? formula.map((x, k) => (k === i ? { ...x, payHeadId: v } : x))
                                : formula.filter((_, k) => k !== i),
                            )
                          }
                          disabled={ro}
                          testId={`t-pr-formula-head-${i}`}
                        />
                      </div>
                    ))}
                    {!ro ? (
                      <div className="t-mgrid-row t-pr-formula-row" key={`new${formula.length}`}>
                        <span className="t-pr-muted">Add Pay Head</span>
                        <SelectInput
                          bare
                          label="Pay Head"
                          title="List of Pay Heads"
                          options={headOptsEnd}
                          value={null}
                          emptyLabel={END_OF_LIST}
                          onChange={(v) =>
                            v &&
                            !formula.some((x) => x.payHeadId === v) &&
                            setFormula([...formula, { op: 'add', payHeadId: v }])
                          }
                          afterPick={(v) => {
                            if (!v) return;
                            // Stay in the formula: the cursor goes to the next (new) empty row.
                            queueMicrotask(() =>
                              document
                                .querySelector<HTMLInputElement>('[data-testid="t-pr-formula-new"]')
                                ?.focus(),
                            );
                            return false;
                          }}
                          onCreate={(typed) => openMasterCreateDialog(app, 'payHead', typed)}
                          testId="t-pr-formula-new"
                        />
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {stat && statCfg ? (
                  <div className="t-mform-note t-pr-note" data-testid="t-pr-payhead-statnote">
                    {statutoryNote(stat, statCfg)}
                  </div>
                ) : null}
                {stat ? null : (
                  <div className="t-mgrid t-pr-slabs" data-testid="t-pr-slabs">
                    <div className="t-mgrid-head t-pr-slab-row">
                      <span className="is-num">Amount greater than</span>
                      <span className="is-num">Amount up to</span>
                      <span>Slab type</span>
                      <span className="is-num">Value</span>
                    </div>
                    {[...slabs, ...(showTrailingSlab && !ro ? [null] : [])].map((s, i) => (
                      <div className="t-mgrid-row t-pr-slab-row" key={`slab${i}`}>
                        <span className="is-num t-pr-muted">
                          {i === 0 || slabs[i - 1]?.upTo == null ? '' : formatAmount(slabs[i - 1]!.upTo!)}
                        </span>
                        <AmountInput
                          bare
                          label="Amount up to"
                          value={s?.upTo ?? null}
                          onChange={(v) => setSlab(i, { upTo: v })}
                          disabled={ro}
                          testId={`t-pr-slab-upto-${i}`}
                        />
                        <SelectInput
                          bare
                          label="Slab type"
                          title="Slab Types"
                          options={s ? SLAB_TYPE_OPTIONS : withNone(SLAB_TYPE_OPTIONS, END_OF_LIST)}
                          value={s?.type ?? null}
                          emptyLabel={s ? undefined : END_OF_LIST}
                          required={Boolean(s)}
                          onChange={(v) => v && setSlab(i, { type: v as PayHeadSlab['type'] })}
                          disabled={ro}
                          testId={`t-pr-slab-type-${i}`}
                        />
                        <NumberInput
                          bare
                          label="Value"
                          value={s?.value ?? null}
                          onChange={(v) => setSlab(i, { value: v ?? 0 })}
                          decimals={2}
                          skip={!s}
                          disabled={ro}
                          testId={`t-pr-slab-value-${i}`}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </FormSection>
            ) : (
              <div className="t-mform-note t-pr-note">
                {calc === 'on-attendance'
                  ? 'Amount = rate × payable days ÷ days in the period (from attendance vouchers).'
                  : calc === 'flat-rate'
                    ? 'Amount = rate for every month (or day) of the period.'
                    : calc === 'on-production'
                      ? 'Amount = rate × quantity produced (from attendance vouchers).'
                      : 'The amount is entered in the payroll voucher (the Salary Details rate is the default).'}
              </div>
            )}
          </div>
        </div>
      </TForm>
    </PayrollShell>
  );
}
