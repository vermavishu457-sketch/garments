'use client';

/**
 * F11 Company Features → "Edit Log" block (rendered by utilities/Settings.tsx):
 *
 *   Enable Edit Log                                   : Yes
 *     Company under the Companies Act, 2013           : Yes
 *
 * Like TallyPrime, a company under the Companies Act cannot switch its Edit Log off once it is
 * on (the audit trail of Rule 3(1), Companies (Accounts) Rules, 2014): trying to answer No
 * shows a warning and keeps Yes.
 */
import { editLogLocked } from '@/lib/tally/store/edit-log';
import type { CompanyFeatures } from '@/lib/tally/types';
import { useTally } from '../../core/app';
import { FormSection, YesNoInput } from '../../ui/Form';

export const EDIT_LOG_LOCKED_MESSAGE = 'Edit Log cannot be disabled for a company under the Companies Act.';

export function EditLogFeatures({
  features,
  saved,
  onChange,
  labelWidth,
}: {
  /** Features as edited on the screen. */
  features: Partial<CompanyFeatures>;
  /** Features as saved (the lock applies to what was accepted before). */
  saved: Partial<CompanyFeatures> | undefined;
  onChange: (key: 'editLog' | 'companiesAct', value: boolean) => void;
  labelWidth: number;
}) {
  const app = useTally();
  const locked = editLogLocked({ features: saved });
  const change = (key: 'editLog' | 'companiesAct') => (v: boolean) => {
    if (!v && locked) {
      app.notify(EDIT_LOG_LOCKED_MESSAGE, 'error');
      return;
    }
    if (v && (key === 'editLog' ? features.companiesAct : features.editLog) && !locked)
      app.notify('Once accepted, the Edit Log of this company cannot be switched off.', 'info');
    onChange(key, v);
  };
  const on = Boolean(features.editLog);
  return (
    <FormSection title="Edit Log">
      <div className="t-row-wrap">
        <YesNoInput
          label="Enable Edit Log"
          value={on}
          onChange={change('editLog')}
          labelWidth={labelWidth}
          testId="t-feature-editLog"
        />
      </div>
      <div className="t-row-wrap is-sub">
        <YesNoInput
          label="Under the Companies Act, 2013"
          value={Boolean(features.companiesAct)}
          onChange={change('companiesAct')}
          labelWidth={labelWidth}
          disabled={!on}
          skip={!on}
          testId="t-feature-companiesAct"
        />
      </div>
    </FormSection>
  );
}
