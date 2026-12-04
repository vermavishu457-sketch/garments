'use client';

/**
 * Payroll statutory details of the company ('payroll.statutory-details', from F11
 * "Enable Payroll Statutory" → "Set/alter payroll statutory details", or Go To):
 * Provident Fund, Employee State Insurance, Professional Tax (state + editable slabs)
 * and Income Tax (TAN, default regime). The rules live in
 * lib/tally/engine/payroll-statutory.ts; blank values take the statutory defaults.
 *
 * Keys: Enter moves on, Enter on the last field → Accept ?, Ctrl+A accepts, Esc asks
 * Quit ? when changed.
 */
import { useMemo, useState } from 'react';
import { INDIAN_STATES } from '@/lib/tally/defaults';
import { ESI_DEFAULTS, PF_DEFAULTS, ptRule, statutoryConfig } from '@/lib/tally/engine/payroll-statutory';
import { formatAmount } from '@/lib/tally/format';
import type { PayrollStatutoryDetails, PtSlabDef } from '@/lib/tally/types';
import { useButtons, useNav, useTally } from '../../core/app';
import type { ScreenProps } from '../../core/screens';
import {
  AmountInput,
  ChoiceInput,
  FormSection,
  NumberInput,
  SelectInput,
  TextInput,
  TForm,
  YesNoInput,
} from '../../ui/Form';
import type { ListOption } from '../../ui/ListPopup';
import './common';

const LW = '15em';

const REGIMES = [
  { value: 'new', label: 'New Regime (Section 115BAC)' },
  { value: 'old', label: 'Old Regime' },
] as const;

const STATE_OPTIONS: ListOption[] = INDIAN_STATES.map((s) => ({ id: s, label: s }));

export function PayrollStatutoryDetailsScreen({ params }: ScreenProps<{ home?: boolean }>) {
  const app = useTally();
  if (!app.company) return null;
  return <DetailsForm key={app.company.id} home={Boolean(params?.home)} />;
}

function DetailsForm({ home }: { home: boolean }) {
  const app = useTally();
  const nav = useNav();
  const company = app.company!;
  const [d, setD] = useState<PayrollStatutoryDetails>(() => {
    const cur = company.data.payrollStatutory ?? {};
    return { ...cur, pt: { state: company.data.state, ...cur.pt } };
  });
  const [dirty, setDirty] = useState(false);
  const cfg = useMemo(
    () => statutoryConfig({ state: company.data.state, payrollStatutory: d }),
    [company, d],
  );
  const rule = ptRule(cfg.pt.state);

  const patch = <S extends keyof PayrollStatutoryDetails>(
    section: S,
    p: Partial<NonNullable<PayrollStatutoryDetails[S]>>,
  ) => {
    setD((x) => ({ ...x, [section]: { ...(x[section] ?? {}), ...p } }));
    setDirty(true);
  };

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Accept' },
  ]);

  const leave = () => (home ? nav.home() : nav.pop());

  const accept = () => {
    const tan = d.incomeTax?.tan?.trim().toUpperCase() ?? '';
    if (tan && !/^[A-Z]{4}\d{5}[A-Z]$/.test(tan)) {
      app.notify('TAN must be 10 characters like MUMA12345B.', 'error');
      return false;
    }
    const latest = app.store.get<'company'>(company.id) ?? company;
    const clean: PayrollStatutoryDetails = {
      ...d,
      incomeTax: { ...d.incomeTax, tan: tan || undefined },
    };
    app.store.put({
      ...latest,
      data: {
        ...latest.data,
        features: { ...latest.data.features, payroll: true, payrollStatutory: true },
        payrollStatutory: clean,
      },
    });
    app.notify('Payroll statutory details saved.', 'success');
    leave();
  };

  const num = (
    label: string,
    value: number,
    onChange: (v: number) => void,
    testId: string,
    opts: { decimals?: number; suffix?: string } = {},
  ) => (
    <NumberInput
      label={label}
      value={value}
      onChange={(v) => onChange(v ?? 0)}
      decimals={opts.decimals ?? 2}
      suffix={opts.suffix ?? '%'}
      min={0}
      labelWidth={LW}
      testId={testId}
    />
  );

  return (
    <div className="t-ut-page t-pr-statdetails" data-testid="t-pr-statdetails">
      <TForm onAccept={accept} dirty={dirty} onQuit={leave} testId="t-pr-statdetails-form">
        <div className="t-form-title">Payroll Statutory Details</div>
        <div className="t-features-company">Company: {company.data.name}</div>
        <div className="t-form-cols">
          <div className="t-form-col">
            <FormSection title="Provident Fund">
              <TextInput
                label="PF establishment code"
                value={d.pf?.establishmentCode ?? ''}
                onChange={(v) => patch('pf', { establishmentCode: v })}
                uppercase
                maxLength={22}
                labelWidth={LW}
                testId="t-prs-pf-code"
              />
              <TextInput
                label="Establishment name"
                value={d.pf?.establishmentName ?? ''}
                onChange={(v) => patch('pf', { establishmentName: v })}
                labelWidth={LW}
                testId="t-prs-pf-name"
              />
              <AmountInput
                label="PF wage ceiling"
                value={cfg.pf.wageCeiling}
                onChange={(v) => patch('pf', { wageCeiling: v ?? PF_DEFAULTS.wageCeiling })}
                labelWidth={LW}
                testId="t-prs-pf-ceiling"
              />
              <YesNoInput
                label="Restrict contribution to ceiling"
                value={cfg.pf.restrictToCeiling}
                onChange={(v) => patch('pf', { restrictToCeiling: v })}
                labelWidth={LW}
                testId="t-prs-pf-restrict"
              />
              {num(
                "Employee's contribution",
                cfg.pf.eeRate,
                (v) => patch('pf', { eeRate: v }),
                't-prs-pf-ee',
              )}
              {num(
                "Employer's contribution",
                cfg.pf.erRate,
                (v) => patch('pf', { erRate: v }),
                't-prs-pf-er',
              )}
              {num('EPS (A/c No. 10)', cfg.pf.epsRate, (v) => patch('pf', { epsRate: v }), 't-prs-pf-eps')}
              {num(
                'Admin charges (A/c No. 2)',
                cfg.pf.adminRate,
                (v) => patch('pf', { adminRate: v }),
                't-prs-pf-admin',
              )}
              <AmountInput
                label="Admin charges minimum"
                value={cfg.pf.adminMin}
                onChange={(v) => patch('pf', { adminMin: v ?? PF_DEFAULTS.adminMin })}
                labelWidth={LW}
                indent={1}
                testId="t-prs-pf-admin-min"
              />
              {num(
                'EDLI (A/c No. 21)',
                cfg.pf.edliRate,
                (v) => patch('pf', { edliRate: v }),
                't-prs-pf-edli',
              )}
              {num(
                'EDLI admin (A/c No. 22)',
                cfg.pf.edliAdminRate,
                (v) => patch('pf', { edliAdminRate: v }),
                't-prs-pf-edli-admin',
              )}
            </FormSection>
            <FormSection title="Employee State Insurance">
              <TextInput
                label="ESI employer code"
                value={d.esi?.employerCode ?? ''}
                onChange={(v) => patch('esi', { employerCode: v })}
                maxLength={17}
                labelWidth={LW}
                testId="t-prs-esi-code"
              />
              <TextInput
                label="ESI branch office"
                value={d.esi?.branchOffice ?? ''}
                onChange={(v) => patch('esi', { branchOffice: v })}
                labelWidth={LW}
                testId="t-prs-esi-branch"
              />
              <AmountInput
                label="ESI eligibility (gross up to)"
                value={cfg.esi.eligibility}
                onChange={(v) => patch('esi', { eligibility: v ?? ESI_DEFAULTS.eligibility })}
                labelWidth={LW}
                testId="t-prs-esi-limit"
              />
              {num(
                "Employee's contribution",
                cfg.esi.eeRate,
                (v) => patch('esi', { eeRate: v }),
                't-prs-esi-ee',
              )}
              {num(
                "Employer's contribution",
                cfg.esi.erRate,
                (v) => patch('esi', { erRate: v }),
                't-prs-esi-er',
              )}
              <AmountInput
                label="No employee share up to (daily)"
                value={cfg.esi.eeExemptDailyWage}
                onChange={(v) => patch('esi', { eeExemptDailyWage: v ?? ESI_DEFAULTS.eeExemptDailyWage })}
                labelWidth={LW}
                testId="t-prs-esi-daily"
              />
            </FormSection>
          </div>
          <div className="t-form-col">
            <FormSection title="Professional Tax">
              <SelectInput
                label="State"
                title="List of States"
                options={STATE_OPTIONS}
                value={cfg.pt.state || null}
                onChange={(v) => {
                  // A new state starts from its own slabs.
                  setD((x) => ({
                    ...x,
                    pt: { ...x.pt, state: v ?? '', slabs: undefined, femaleSlabs: undefined },
                  }));
                  setDirty(true);
                }}
                labelWidth={LW}
                testId="t-prs-pt-state"
              />
              <TextInput
                label="Registration number"
                value={d.pt?.registrationNo ?? ''}
                onChange={(v) => patch('pt', { registrationNo: v })}
                labelWidth={LW}
                testId="t-prs-pt-reg"
              />
              <SlabGrid
                title={rule?.femaleSlabs ? 'Slabs (men)' : 'Slabs'}
                slabs={cfg.pt.slabs}
                onChange={(slabs) => patch('pt', { slabs })}
                prefix="t-prs-pt-slab"
              />
              {cfg.pt.femaleSlabs ? (
                <SlabGrid
                  title="Slabs (women)"
                  slabs={cfg.pt.femaleSlabs}
                  onChange={(femaleSlabs) => patch('pt', { femaleSlabs })}
                  prefix="t-prs-pt-fslab"
                />
              ) : null}
              <div className="t-pr-note" data-testid="t-prs-pt-source">
                {rule
                  ? `${rule.source}${cfg.pt.halfYearly ? ' (deducted in September and March).' : '.'}`
                  : 'No built-in slabs for this state: enter its slabs above.'}
              </div>
            </FormSection>
            <FormSection title="Income Tax">
              <TextInput
                label="Tax deduction account no. (TAN)"
                value={d.incomeTax?.tan ?? ''}
                onChange={(v) => patch('incomeTax', { tan: v })}
                uppercase
                maxLength={10}
                labelWidth={LW}
                testId="t-prs-it-tan"
              />
              <TextInput
                label="Income tax circle/ward"
                value={d.incomeTax?.circle ?? ''}
                onChange={(v) => patch('incomeTax', { circle: v })}
                labelWidth={LW}
                testId="t-prs-it-circle"
              />
              <TextInput
                label="Person responsible"
                value={d.incomeTax?.responsiblePerson ?? ''}
                onChange={(v) => patch('incomeTax', { responsiblePerson: v })}
                labelWidth={LW}
                testId="t-prs-it-person"
              />
              <TextInput
                label="Designation"
                value={d.incomeTax?.designation ?? ''}
                onChange={(v) => patch('incomeTax', { designation: v })}
                labelWidth={LW}
                testId="t-prs-it-designation"
              />
              <ChoiceInput
                label="Default tax regime"
                title="Tax Regimes"
                value={cfg.incomeTax.defaultRegime}
                choices={REGIMES}
                onChange={(v) => patch('incomeTax', { defaultRegime: v })}
                labelWidth={LW}
                testId="t-prs-it-regime"
              />
            </FormSection>
          </div>
        </div>
      </TForm>
    </div>
  );
}

/** Editable PT slabs: "Amount greater than" (from the row above), "Amount up to", "Tax", "February". */
function SlabGrid({
  title,
  slabs,
  onChange,
  prefix,
}: {
  title: string;
  slabs: readonly PtSlabDef[];
  onChange: (slabs: PtSlabDef[]) => void;
  prefix: string;
}) {
  const trailing = slabs.length === 0 || slabs[slabs.length - 1]!.upTo !== null;
  const rows: (PtSlabDef | null)[] = [...slabs, ...(trailing ? [null] : [])];
  const setRow = (i: number, p: Partial<PtSlabDef>) => {
    const next = slabs.map((s) => ({ ...s }));
    if (i >= next.length) {
      if ((p.upTo === null || p.upTo === undefined) && !p.amount && !p.febAmount) return;
      next.push({ upTo: null, amount: 0, ...p });
    } else next[i] = { ...next[i]!, ...p };
    // A slab without an upper limit is the last one.
    const cut = next.findIndex((s) => s.upTo === null);
    onChange(cut >= 0 ? next.slice(0, cut + 1) : next);
  };
  return (
    <div className="t-mgrid t-pr-ptslabs" data-testid={prefix}>
      <div className="t-pr-ptslab-title">{title}</div>
      <div className="t-mgrid-head t-pr-ptslab-row">
        <span className="is-num">Gross above</span>
        <span className="is-num">Up to</span>
        <span className="is-num">Tax</span>
        <span className="is-num">February</span>
      </div>
      {rows.map((s, i) => (
        <div className="t-mgrid-row t-pr-ptslab-row" key={`s${i}`}>
          <span className="is-num t-pr-muted">{i === 0 ? '' : formatAmount(slabs[i - 1]?.upTo ?? 0)}</span>
          <AmountInput
            bare
            label="Up to"
            value={s?.upTo ?? null}
            onChange={(v) => setRow(i, { upTo: v })}
            testId={`${prefix}-upto-${i}`}
          />
          <AmountInput
            bare
            label="Tax"
            value={s ? s.amount : null}
            onChange={(v) => setRow(i, { amount: v ?? 0 })}
            skip={!s}
            testId={`${prefix}-amt-${i}`}
          />
          <AmountInput
            bare
            label="February"
            value={s?.febAmount ?? null}
            onChange={(v) => setRow(i, { febAmount: v ?? undefined })}
            skip={!s}
            testId={`${prefix}-feb-${i}`}
          />
        </div>
      ))}
    </div>
  );
}
