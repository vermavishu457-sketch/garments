'use client';

/**
 * The "Security" block of Company Creation / Alteration (SPEC §3.3, right column):
 *
 *   Security
 *   Set TallyVault Password to encrypt Company Data : Yes
 *      TallyVault Password / Confirm TallyVault Password
 *      (If you forget your TallyVault Password, you will permanently lose access to your Company Data.)
 *   Control User Access to Company Data            : Yes
 *      Username (Administrator) / Password / Confirm Password
 *
 * CompanyScreens keeps a SecurityDraft in its state, checks it with securityDraftError() on
 * Accept and calls applySecurityDraft() right after it has stored the company.
 */
import { isSecured } from '@/lib/tally/security/guard';
import type { TallyStore } from '@/lib/tally/store/store';
import { useTally, type TallyApp } from '../../core/app';
import { FormSection, TextInput, YesNoInput } from '../../ui/Form';
import { administratorOf, enableVault, passwordProblem, setAdministrator } from './ops';

export interface SecurityDraft {
  /** Set TallyVault Password to encrypt Company Data. */
  vault: boolean;
  vaultPassword: string;
  vaultRepeat: string;
  /** Control User Access to Company Data. */
  control: boolean;
  adminName: string;
  adminPassword: string;
  adminRepeat: string;
}

export function initialSecurityDraft(store: TallyStore, companyId?: string | null): SecurityDraft {
  const admin = companyId ? administratorOf(store, companyId) : undefined;
  return {
    vault: Boolean(companyId && store.vault.isVaulted(companyId)),
    vaultPassword: '',
    vaultRepeat: '',
    control: Boolean(companyId && isSecured(store, companyId)),
    adminName: admin?.data.name ?? '',
    adminPassword: '',
    adminRepeat: '',
  };
}

/** Problem with the security block, or null (checked on Accept). */
export function securityDraftError(
  store: TallyStore,
  draft: SecurityDraft,
  companyId?: string | null,
): string | null {
  const wasVaulted = Boolean(companyId && store.vault.isVaulted(companyId));
  if (draft.vault && !wasVaulted) {
    const p = passwordProblem(draft.vaultPassword, draft.vaultRepeat, 'TallyVault Password');
    if (p) return p;
  }
  if (draft.control) {
    if (!draft.adminName.trim()) return 'Username (Administrator) cannot be empty.';
    const hasAdmin = Boolean(companyId && administratorOf(store, companyId));
    if (!hasAdmin || draft.adminPassword || draft.adminRepeat) {
      const p = passwordProblem(draft.adminPassword, draft.adminRepeat);
      if (p) return p;
    }
  }
  return null;
}

/** Run after the company record is stored (both the creation and the alteration). */
export function applySecurityDraft(
  app: Pick<TallyApp, 'store' | 'sync' | 'notify'>,
  companyId: string,
  draft: SecurityDraft,
): void {
  const store = app.store;
  if (draft.control) {
    void setAdministrator(app, companyId, draft.adminName, draft.adminPassword || null);
  }
  if (draft.vault && !store.vault.isVaulted(companyId)) {
    void enableVault(app, companyId, draft.vaultPassword)
      .then((n) =>
        app.notify(
          `TallyVault is on: ${n.toLocaleString('en-IN')} record(s) of this company are encrypted${app.sync.enabled ? ' (press Save to send the encrypted copy to the cloud)' : ''}.`,
          'success',
        ),
      )
      .catch((error: unknown) =>
        app.notify(
          `TallyVault could not be set: ${error instanceof Error ? error.message : String(error)}`,
          'error',
        ),
      );
  }
}

export function CompanySecurityFields({
  draft,
  onChange,
  companyId,
}: {
  draft: SecurityDraft;
  onChange: (draft: SecurityDraft) => void;
  companyId?: string | null;
}) {
  const app = useTally();
  const wasVaulted = Boolean(companyId && app.store.vault.isVaulted(companyId));
  const hasAdmin = Boolean(companyId && administratorOf(app.store, companyId));
  const set = <K extends keyof SecurityDraft>(key: K, value: SecurityDraft[K]) =>
    onChange({ ...draft, [key]: value });
  return (
    <FormSection title="Security" className="t-sec-company-block">
      <YesNoInput
        label="Set TallyVault Password to encrypt Company Data"
        value={draft.vault}
        onChange={(v) => set('vault', v)}
        skip={wasVaulted}
        testId="t-company-vault"
      />
      {wasVaulted ? (
        <div className="t-sec-note">(TallyVault is on. Change or remove it with Alt+K → TallyVault.)</div>
      ) : draft.vault ? (
        <>
          <TextInput
            label="TallyVault Password"
            type="password"
            value={draft.vaultPassword}
            onChange={(v) => set('vaultPassword', v)}
            maxLength={128}
            indent={1}
            testId="t-company-vault-password"
          />
          <TextInput
            label="Confirm TallyVault Password"
            type="password"
            value={draft.vaultRepeat}
            onChange={(v) => set('vaultRepeat', v)}
            maxLength={128}
            indent={1}
            testId="t-company-vault-repeat"
          />
          <div className="t-sec-warn">
            (If you forget your TallyVault Password, you will permanently lose access to your Company Data.)
          </div>
        </>
      ) : null}
      <YesNoInput
        label="Control User Access to Company Data"
        value={draft.control}
        onChange={(v) => set('control', v)}
        testId="t-company-security"
      />
      {draft.control ? (
        <>
          <TextInput
            label="Username (Administrator)"
            value={draft.adminName}
            onChange={(v) => set('adminName', v)}
            maxLength={60}
            indent={1}
            testId="t-company-admin"
          />
          <TextInput
            label="Password"
            type="password"
            value={draft.adminPassword}
            onChange={(v) => set('adminPassword', v)}
            maxLength={128}
            indent={1}
            placeholder={hasAdmin ? '(unchanged)' : undefined}
            testId="t-company-admin-password"
          />
          <TextInput
            label="Confirm Password"
            type="password"
            value={draft.adminRepeat}
            onChange={(v) => set('adminRepeat', v)}
            maxLength={128}
            indent={1}
            testId="t-company-admin-repeat"
          />
        </>
      ) : null}
    </FormSection>
  );
}
