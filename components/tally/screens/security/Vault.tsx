'use client';

/**
 * Alt+K → TallyVault (security.vault): turn on, change or remove the TallyVault password of the
 * open company.
 *
 *   not encrypted   New TallyVault Password / Repeat → every record of the company is encrypted
 *                   (AES-256-GCM) in this browser's storage and, after Save, in the cloud copy
 *   encrypted       Existing TallyVault Password, New Password (blank = remove TallyVault) / Repeat
 *                   Alt+B: a backup with the books decrypted (needs the existing password)
 *
 * The password is never stored; a forgotten password means the data cannot be recovered.
 */
import { useState } from 'react';
import { buildBackup, serializeBackup } from '../utilities/io';
import { downloadFile } from '../utilities/files';
import { useButtons, useNav, useStoreVersion, useTally } from '../../core/app';
import { useKeys } from '../../core/keys';
import { FormSection, TextInput, TForm } from '../../ui/Form';
import { changeVault, enableVault, passwordProblem, removeVault } from './ops';

const HONEST =
  'TallyVault is real encryption: with it on, this company’s masters and vouchers are stored only as ' +
  'AES-256-GCM ciphertext in this browser and in the cloud copy (each record’s id, kind and company stay ' +
  'readable so that sync works). The key is made from your password on this computer; neither the browser ' +
  'storage nor the server can read the books without it.';

export function TallyVaultScreen() {
  const app = useTally();
  useStoreVersion();
  const companyId = app.companyId!;
  const vaulted = app.store.vault.isVaulted(companyId);
  return <VaultForm key={`${companyId}:${vaulted ? 1 : 0}`} companyId={companyId} vaulted={vaulted} />;
}

function VaultForm({ companyId, vaulted }: { companyId: string; vaulted: boolean }) {
  const app = useTally();
  const nav = useNav();
  const [existing, setExisting] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const name = app.company?.data.name ?? '';

  const checkExisting = async (): Promise<boolean> => {
    if (!existing) {
      setError('Enter the existing TallyVault password.');
      return false;
    }
    setBusy('Checking the password…');
    const ok = await app.store.vault.checkPassword(companyId, existing);
    setBusy(null);
    if (!ok) {
      setError('Invalid TallyVault password.');
      setExisting('');
      return false;
    }
    return true;
  };

  const backupDecrypted = async () => {
    if (!vaulted) {
      app.notify('This company is not encrypted; use Alt+Y → Backup.', 'error');
      return;
    }
    setError(null);
    if (!(await checkExisting())) return;
    const file = buildBackup(app.store, [companyId], { source: app.brand });
    const safe = name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'company';
    downloadFile(serializeBackup(file), `${safe} - decrypted backup.json`, 'application/json');
    app.notify('A decrypted backup was saved. Keep it safe: it is not encrypted.', 'success');
  };

  useKeys((k) => {
    if (k.combo === 'Alt+B') {
      void backupDecrypted();
      return true;
    }
    return false;
  });

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Accept' },
    { key: 'Alt+B', label: 'Decrypted Backup', disabled: !vaulted },
  ]);

  const accept = async () => {
    if (busy) return false;
    setError(null);
    if (vaulted) {
      if (!(await checkExisting())) return false;
      if (!password && !repeat) {
        const yes = await app.confirm(
          'Remove TallyVault? The books of this company will be stored without encryption.',
          { defaultYes: false },
        );
        if (!yes) return false;
        setBusy('Decrypting the books…');
        const n = await removeVault(app, companyId);
        setBusy(null);
        app.notify(
          `TallyVault removed: ${n.toLocaleString('en-IN')} record(s) are stored without encryption.`,
          'success',
        );
        nav.pop();
        return;
      }
      const problem = passwordProblem(password, repeat, 'New TallyVault Password');
      if (problem) {
        setError(problem);
        return false;
      }
      setBusy('Encrypting the books with the new password…');
      const n = await changeVault(app, companyId, password);
      setBusy(null);
      app.notify(
        `TallyVault password changed (${n.toLocaleString('en-IN')} record(s) encrypted again).`,
        'success',
      );
      nav.pop();
      return;
    }
    const problem = passwordProblem(password, repeat, 'TallyVault Password');
    if (problem) {
      setError(problem);
      return false;
    }
    setBusy('Encrypting the books…');
    const n = await enableVault(app, companyId, password);
    setBusy(null);
    app.notify(
      `TallyVault is on: ${n.toLocaleString('en-IN')} record(s) encrypted${app.sync.enabled ? '. Press Save to send the encrypted copy to the cloud' : ''}.`,
      'success',
    );
    nav.pop();
  };

  return (
    <div className="t-sec-page" data-testid="t-vault">
      <TForm onAccept={accept} dirty={Boolean(existing || password || repeat)}>
        <div className="t-sec-heading">{vaulted ? 'Change TallyVault Password' : 'TallyVault'}</div>
        <FormSection
          title={
            vaulted ? 'TallyVault is on for this company' : 'Set TallyVault Password to encrypt Company Data'
          }
        >
          {vaulted ? (
            <TextInput
              label="Existing TallyVault Password"
              type="password"
              value={existing}
              onChange={setExisting}
              maxLength={128}

              testId="t-vault-existing"
            />
          ) : null}
          <TextInput
            label={vaulted ? 'New TallyVault Password' : 'TallyVault Password'}
            type="password"
            value={password}
            onChange={setPassword}
            maxLength={128}

            placeholder={vaulted ? '(blank = remove TallyVault)' : undefined}
            testId="t-vault-new"
          />
          <TextInput
            label={vaulted ? 'Repeat New Password' : 'Confirm TallyVault Password'}
            type="password"
            value={repeat}
            onChange={setRepeat}
            maxLength={128}

            testId="t-vault-repeat"
          />
        </FormSection>
        {busy ? (
          <div className="t-sec-note" data-testid="t-vault-busy">
            {busy}
          </div>
        ) : null}
        {error ? (
          <div className="t-sec-error" role="alert" data-testid="t-vault-form-error">
            {error}
          </div>
        ) : null}
        <div className="t-sec-warn">
          (If you forget your TallyVault Password, you will permanently lose access to your Company Data.
          Nobody can recover it — not this site, not its administrators.)
        </div>
        <div className="t-sec-rule" />
        <div className="t-sec-note">{HONEST}</div>
        <div className="t-sec-note">
          {vaulted
            ? 'Backups of this company (Alt+Y → Backup) stay encrypted. Alt+B saves a decrypted backup after checking the existing password.'
            : 'After a reload, Select Company shows the company as encrypted until its TallyVault password is entered.'}
        </div>
      </TForm>
    </div>
  );
}
