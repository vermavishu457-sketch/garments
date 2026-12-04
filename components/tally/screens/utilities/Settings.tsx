'use client';

/**
 * F11 Company Features and F12 Configuration (company-wide options).
 */
import './utilities.css';
import { useState } from 'react';
import { DEFAULT_CONFIG, DEFAULT_FEATURES } from '@/lib/tally/defaults';
import { payrollVoucherTypesToActivate } from '@/lib/tally/engine/payroll';
import { jobWorkVoucherTypesToActivate } from '@/lib/tally/engine/job-work';
import type { CompanyConfig, CompanyFeatures } from '@/lib/tally/types';
import { useButtons, useNav, useTally } from '../../core/app';
import { FieldRow, FormSection, TForm, YesNoInput } from '../../ui/Form';
import { EditLogFeatures } from '../edit-log/EditLogFeature';
import { seedStatRecords } from '../tds/common';
import { StatDetailsField } from '../tds/Features';

const LW = 330;

/* ============================================================== features */

export function CompanyFeaturesScreen({ params }: { params: { created?: boolean } }) {
  const app = useTally();
  if (!app.company) return null;
  return <FeaturesForm key={app.company.id} created={Boolean(params.created)} />;
}

function FeaturesForm({ created }: { created: boolean }) {
  const app = useTally();
  const nav = useNav();
  const company = app.company!;
  const [f, setF] = useState<CompanyFeatures>(() => ({ ...DEFAULT_FEATURES, ...company.data.features }));
  const [dirty, setDirty] = useState(false);
  // "Set/alter payroll statutory details" (payroll-statutory): Yes until the details were set once.
  const [statDetails, setStatDetails] = useState(() => !company.data.payrollStatutory);
  const set =
    <K extends keyof CompanyFeatures>(key: K) =>
    (v: CompanyFeatures[K]) => {
      setF((prev) => {
        const next = { ...prev, [key]: v };
        // Dependent features switch off with their parent (like Tally).
        if (key === 'inventory' && !v) {
          next.integrateInventory = false;
          next.batches = false;
          next.priceLevels = false;
          next.orders = false;
          next.multipleGodowns = false;
          next.discountColumn = false;
          next.jobWork = false;
        }
        if (key === 'payroll' && !v) next.payrollStatutory = false;
        return next;
      });
      setDirty(true);
    };

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Accept' },
  ]);

  const accept = () => {
    const latest = app.store.get<'company'>(company.id) ?? company;
    // Maintain Payroll on: activate the predefined Attendance and Payroll voucher types (payroll area).
    const activate = f.payroll ? payrollVoucherTypesToActivate(app.store, company.id) : [];
    // Enable Job Order Processing: activate Job Work Out/In Order and Material Out/In (job-work area).
    if (f.jobWork) activate.push(...jobWorkVoucherTypesToActivate(app.store, company.id));
    // (tds-tcs) TDS / TCS on: the predefined Nature of Payment / Nature of Goods masters.
    const statSeeds = seedStatRecords(app.store, company.id, f);
    app.store.putMany([...activate, ...statSeeds, { ...latest, data: { ...latest.data, features: f } }]);
    app.notify('Company features saved.', 'success');
    if (f.payroll && f.payrollStatutory && statDetails) {
      // Payroll statutory details (payroll-statutory): PF, ESI, PT, income tax.
      nav.replace('payroll.statutory-details', { home: created });
      return;
    }
    if (created) nav.home();
    else nav.pop();
  };

  const yn = (
    label: string,
    key: keyof CompanyFeatures,
    opts: { sub?: boolean; disabled?: boolean } = {},
  ) => (
    <div className={opts.sub ? 't-row-wrap is-sub' : 't-row-wrap'}>
      <YesNoInput
        label={label}
        value={Boolean(f[key])}
        onChange={set(key)}
        labelWidth={LW}
        disabled={opts.disabled}
        skip={opts.disabled}
        testId={`t-feature-${key}`}
      />
    </div>
  );

  return (
    <div className="t-ut-page t-features" data-testid="t-features">
      <TForm onAccept={accept} dirty={dirty} onQuit={() => (created ? nav.home() : nav.pop())}>
        {created ? (
          <>
            <div className="t-ut-heading">Company created successfully.</div>
            <div className="t-ut-subheading">(Enable the features as per your business needs.)</div>
          </>
        ) : null}
        <div className="t-features-company">Company: {company.data.name}</div>
        <div className="t-form-cols">
          <div className="t-form-col">
            <FormSection title="Accounting">
              <FieldRow label="Maintain Accounts" labelWidth={LW}>
                <span className="t-ut-v" style={{ fontWeight: 700, paddingLeft: 3 }}>
                  Yes
                </span>
              </FieldRow>
              {yn('Enable Bill-wise entry', 'billWise', { sub: true })}
              {yn('Enable Cost Centres', 'costCentres', { sub: true })}
              {yn('Enable Interest Calculation', 'interest', { sub: true })}
              {yn('Enable Budgets and Scenarios', 'budgets', { sub: true })}
              {yn('Enable multiple Currencies', 'multiCurrency', { sub: true })}
            </FormSection>
            <FormSection title="Inventory">
              {yn('Maintain Inventory', 'inventory')}
              {yn('Integrate Accounts with Inventory', 'integrateInventory', {
                sub: true,
                disabled: !f.inventory,
              })}
              {yn('Enable multiple Godowns', 'multipleGodowns', { sub: true, disabled: !f.inventory })}
              {yn('Enable multiple Price Levels', 'priceLevels', { sub: true, disabled: !f.inventory })}
              {yn('Enable Batches', 'batches', { sub: true, disabled: !f.inventory })}
              {yn('Enable Order Processing', 'orders', { sub: true, disabled: !f.inventory })}
              {yn('Enable Job Order Processing', 'jobWork', { sub: true, disabled: !f.inventory })}
              {yn('Use Discount column in invoices', 'discountColumn', { sub: true, disabled: !f.inventory })}
            </FormSection>
          </div>
          <div className="t-form-col">
            <FormSection title="Taxation">
              {yn('Enable Goods and Services Tax (GST)', 'gst')}
              {yn('Enable Tax Deducted at Source (TDS)', 'tds')}
              {f.tds ? <StatDetailsField tax="TDS" labelWidth={LW} /> : null}
              {yn('Enable Tax Collected at Source (TCS)', 'tcs')}
              {f.tcs ? <StatDetailsField tax="TCS" labelWidth={LW} /> : null}
            </FormSection>
            <FormSection title="Payroll">
              {yn('Maintain Payroll', 'payroll')}
              {yn('Enable Payroll Statutory', 'payrollStatutory', { sub: true, disabled: !f.payroll })}
              {f.payroll && f.payrollStatutory ? (
                <div className="t-row-wrap is-sub">
                  <YesNoInput
                    label="Set/alter payroll statutory details"
                    value={statDetails}
                    onChange={setStatDetails}
                    labelWidth={LW}
                    testId="t-feature-payrollStatutoryDetails"
                  />
                </div>
              ) : null}
            </FormSection>
            <EditLogFeatures
              features={f}
              saved={company.data.features}
              onChange={(key, v) => set(key)(v)}
              labelWidth={LW}
            />
            <p className="t-ut-note">
              Switching a feature off only hides its fields and reports; data already entered is kept.
            </p>
          </div>
        </div>
      </TForm>
    </div>
  );
}

/* ========================================================= configuration */

export function ConfigureScreen() {
  const app = useTally();
  if (!app.company) return null;
  return <ConfigureForm key={app.company.id} />;
}

function ConfigureForm() {
  const app = useTally();
  const nav = useNav();
  const company = app.company!;
  const [c, setC] = useState<CompanyConfig>(() => ({ ...DEFAULT_CONFIG, ...company.data.config }));
  const [dirty, setDirty] = useState(false);
  const set =
    <K extends keyof CompanyConfig>(key: K) =>
    (v: CompanyConfig[K]) => {
      setC((prev) => ({ ...prev, [key]: v }));
      setDirty(true);
    };

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: 'F11', label: 'Features' },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Accept' },
  ]);

  const accept = () => {
    const latest = app.store.get<'company'>(company.id) ?? company;
    app.store.put({ ...latest, data: { ...latest.data, config: c } });
    app.notify('Configuration saved.', 'success');
    nav.pop();
  };

  const yn = (label: string, key: keyof CompanyConfig) => (
    <YesNoInput
      label={label}
      value={Boolean(c[key])}
      onChange={set(key)}
      labelWidth={480}
      testId={`t-config-${key}`}
    />
  );

  return (
    <div className="t-ut-page t-features" data-testid="t-configure">
      <TForm onAccept={accept} dirty={dirty}>
        <div className="t-form-title">Configuration</div>
        <div className="t-features-company">Company: {company.data.name}</div>
        <FormSection title="Voucher Entry">
          {yn('Use Single Entry mode for Payment, Receipt and Contra', 'singleEntryMode')}
          {yn('Use Cr/Dr instead of To/By during voucher entry', 'useDrCr')}
          {yn('Provide narrations for each ledger in voucher', 'narrationPerLine')}
          {yn('Warn on negative Cash balance', 'warnNegativeCash')}
        </FormSection>
        <FormSection title="Reports">
          {yn('Show inventory details in reports', 'showInventoryDetails')}
          {yn('Show Balance Sheet and Profit & Loss in vertical form', 'verticalStatements')}
        </FormSection>
        <p className="t-ut-note">
          These options apply to the whole company. Reports have their own F12 options too.
        </p>
      </TForm>
    </div>
  );
}
