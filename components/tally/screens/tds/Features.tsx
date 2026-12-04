'use client';

/**
 * F11 Company Features → Taxation: "Set/alter TDS details" / "Set/alter TCS details" (shown
 * under Enable TDS / TCS). Yes opens the deductor (collector) details sub-screen: TAN, TAN
 * registration no., deductor type, branch, person responsible; Ctrl+A saves them on the company.
 */
import { useState } from 'react';
import { isValidPan, isValidTan, type StatTax } from '@/lib/tally/engine/tds';
import type { TdsDeductorDetails } from '@/lib/tally/types';
import { useTally, type TallyApp } from '../../core/app';
import { DialogFrame } from '../../ui/Dialog';
import { ChoiceInput, TextInput, TForm, YesNoInput } from '../../ui/Form';

const LW = '17em';

export function StatDetailsField({ tax, labelWidth }: { tax: StatTax; labelWidth?: number | string }) {
  const app = useTally();
  return (
    <div className="t-row-wrap is-sub">
      <YesNoInput
        label={`Set/alter ${tax} details`}
        value={false}
        onChange={(v) => {
          if (v) void openStatDetails(app, tax);
        }}
        labelWidth={labelWidth}
        testId={`t-feature-${tax.toLowerCase()}-details`}
      />
    </div>
  );
}

/** Open the TDS / TCS details sub-screen; resolves true when saved. */
export async function openStatDetails(app: TallyApp, tax: StatTax): Promise<boolean> {
  const company = app.company;
  if (!company) return false;
  const key = tax === 'TDS' ? 'tdsDetails' : 'tcsDetails';
  const saved = await app.openDialog<TdsDeductorDetails>((close) => (
    <StatDetailsDialog
      tax={tax}
      initial={company.data[key] ?? (tax === 'TCS' ? company.data.tdsDetails : undefined) ?? {}}
      onDone={(d) => close(d)}
    />
  ));
  if (!saved) return false;
  const latest = app.store.get<'company'>(company.id) ?? company;
  app.store.put({ ...latest, data: { ...latest.data, [key]: saved } });
  app.notify(`${tax} details saved.`, 'success');
  return true;
}

function StatDetailsDialog({
  tax,
  initial,
  onDone,
}: {
  tax: StatTax;
  initial: TdsDeductorDetails;
  onDone: (d: TdsDeductorDetails | undefined) => void;
}) {
  const [d, setD] = useState<TdsDeductorDetails>(initial);
  const [dirty, setDirty] = useState(false);
  const set = <K extends keyof TdsDeductorDetails>(k: K, v: TdsDeductorDetails[K]) => {
    setD((x) => ({ ...x, [k]: v }));
    setDirty(true);
  };
  const who = tax === 'TDS' ? 'Deductor' : 'Collector';
  return (
    <DialogFrame title={`${tax} ${who} Details`} width={560} onClose={() => onDone(undefined)}>
      <TForm
        onAccept={() => onDone(d)}
        onQuit={() => onDone(undefined)}
        dirty={dirty}
        testId={`t-${tax.toLowerCase()}-details`}
      >
        <TextInput
          label="TAN"
          value={d.tan ?? ''}
          onChange={(v) => set('tan', v.toUpperCase().trim() || undefined)}
          validate={(v) => (v && !isValidTan(v) ? 'TAN must be like MUMA12345B' : null)}
          maxLength={10}
          labelWidth={LW}
          testId={`t-${tax.toLowerCase()}-tan`}
        />
        <TextInput
          label="TAN registration number"
          value={d.tanRegNo ?? ''}
          onChange={(v) => set('tanRegNo', v.trim() || undefined)}
          labelWidth={LW}
          testId={`t-${tax.toLowerCase()}-tanreg`}
        />
        <ChoiceInput
          label={`${who} type`}
          title={`${who} Types`}
          choices={[
            { value: 'others', label: 'Others' },
            { value: 'government', label: 'Government' },
          ]}
          value={d.deductorType ?? 'others'}
          onChange={(v) => set('deductorType', v)}
          labelWidth={LW}
          testId={`t-${tax.toLowerCase()}-dtype`}
        />
        <TextInput
          label={`${who} branch/division`}
          value={d.branch ?? ''}
          onChange={(v) => set('branch', v.trim() || undefined)}
          labelWidth={LW}
          testId={`t-${tax.toLowerCase()}-branch`}
        />
        <div className="t-form-section">
          <div className="t-form-section-title">Person Responsible</div>
        </div>
        <TextInput
          label="Name"
          value={d.responsibleName ?? ''}
          onChange={(v) => set('responsibleName', v || undefined)}
          labelWidth={LW}
          testId={`t-${tax.toLowerCase()}-resp-name`}
        />
        <TextInput
          label="Son/Daughter of"
          value={d.responsibleSonOf ?? ''}
          onChange={(v) => set('responsibleSonOf', v || undefined)}
          labelWidth={LW}
        />
        <TextInput
          label="Designation"
          value={d.responsibleDesignation ?? ''}
          onChange={(v) => set('responsibleDesignation', v || undefined)}
          labelWidth={LW}
        />
        <TextInput
          label="PAN"
          value={d.responsiblePan ?? ''}
          onChange={(v) => set('responsiblePan', v.toUpperCase().trim() || undefined)}
          validate={(v) => (v && !isValidPan(v) ? 'PAN must be like ABCDE1234F' : null)}
          maxLength={10}
          labelWidth={LW}
        />
        <TextInput
          label="Mobile"
          value={d.responsibleMobile ?? ''}
          onChange={(v) => set('responsibleMobile', v.trim() || undefined)}
          labelWidth={LW}
        />
        <TextInput
          label="E-mail"
          value={d.responsibleEmail ?? ''}
          onChange={(v) => set('responsibleEmail', v.trim() || undefined)}
          labelWidth={LW}
        />
        {tax === 'TDS' ? (
          <YesNoInput
            label="Ignore IT exemption limit"
            value={Boolean(d.ignoreThreshold)}
            onChange={(v) => set('ignoreThreshold', v || undefined)}
            labelWidth={LW}
            testId="t-tds-ignore-limit"
          />
        ) : null}
      </TForm>
    </DialogFrame>
  );
}
