'use client';

/**
 * Security Control / TallyVault dialogs and the UI side of the ONE permission check:
 *   allowed(app, action)   true, or shows "Access Denied" and returns false
 *   canWrite(app, records) the same for a set of records about to be saved / deleted
 *   useAllowed(action)     for showing a button as off (no message)
 *   LoginDialog            Name of User + Password (opening a secured company, Change User)
 *   VaultDialog            TallyVault password of an encrypted company
 */
import './security.css';
import { useState, useSyncExternalStore } from 'react';
import { deniedAction, deniedWrite, sessions } from '@/lib/tally/security/guard';
import type { Action } from '@/lib/tally/security/permissions';
import type { TallyRecord } from '@/lib/tally/types';
import { useTally, type GateUi, type TallyApp } from '../../core/app';
import { AlertBox, DialogFrame } from '../../ui/Dialog';
import { TextInput, TForm } from '../../ui/Form';

/* ------------------------------------------------------------ access denied */

export function showAccessDenied(app: Pick<TallyApp, 'openDialog'>, message: string): Promise<unknown> {
  return app.openDialog((close) => (
    <AlertBox message={`Access Denied! ${message}`} onClose={() => close(undefined)} />
  ));
}

/** The one check for an action in the open company: true, or "Access Denied" and false. */
export function allowed(app: TallyApp, action: Action): boolean {
  const message = deniedAction(app.store, app.companyId, action);
  if (!message) return true;
  void showAccessDenied(app, message);
  return false;
}

/** Records about to be written (created, altered, deleted, cancelled): true, or "Access Denied". */
export function canWrite(app: TallyApp, records: readonly TallyRecord[]): boolean {
  const message = deniedWrite(app.store, records);
  if (!message) return true;
  void showAccessDenied(app, message);
  return false;
}

/** Deleting / cancelling an existing record (voucher, master): true, or "Access Denied". */
export function canRemove(app: TallyApp, record: TallyRecord | null | undefined, cancel = false): boolean {
  if (!record) return true;
  const next = cancel
    ? { ...record, data: { ...(record.data as object), isCancelled: true } as TallyRecord['data'] }
    : { ...record, deleted: true };
  return canWrite(app, [next]);
}

/** Re-renders when someone logs in or out. */
export function useSessionsVersion(): number {
  return useSyncExternalStore(sessions.subscribe, sessions.getVersion, sessions.getVersion);
}

/** Whether the logged-in user may do this (no message; for drawing a button as off). */
export function useAllowed(action: Action | null): boolean {
  const app = useTally();
  useSessionsVersion();
  return !action || deniedAction(app.store, app.companyId, action) === null;
}

/** Gateway line under the companies: who is logged in to the open (secured) company. */
export function CurrentUserLine() {
  const app = useTally();
  useSessionsVersion();
  const session = sessions.get(app.companyId);
  if (!session) return null;
  return (
    <div className="t-gw-company is-other" data-testid="t-current-user">
      <span>
        Current User : <b>{session.userName}</b>
      </span>
      <span />
      <span />
    </div>
  );
}

/* ------------------------------------------------------------------ login */

export function LoginDialog({
  title = 'Login',
  companyName,
  note,
  verify,
  onDone,
}: {
  title?: string;
  companyName: string;
  note?: string;
  /** Resolves true when the name and password are right (it starts the session). */
  verify: (name: string, password: string) => Promise<boolean>;
  onDone: (ok: boolean) => void;
}) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <DialogFrame title={title} width={420} className="t-sec-login" onClose={() => onDone(false)}>
      <div className="t-sec-company" data-testid="t-login-company">
        {companyName}
      </div>
      <TForm
        confirmAccept={false}
        onQuit={() => onDone(false)}
        onAccept={async () => {
          if (busy) return false;
          setBusy(true);
          setError(null);
          const ok = await verify(name, password);
          setBusy(false);
          if (!ok) {
            setError('Invalid user name or password.');
            setPassword('');
            return false;
          }
          onDone(true);
        }}
      >
        <TextInput
          label="Name of User"
          value={name}
          onChange={setName}
          required="Enter the name of the user"
          maxLength={60}
          labelWidth={130}
          testId="t-login-user"
        />
        <TextInput
          label="Password"
          type="password"
          value={password}
          onChange={setPassword}
          maxLength={128}
          labelWidth={130}
          testId="t-login-password"
        />
      </TForm>
      {busy ? <div className="t-sec-note">Checking…</div> : null}
      {error ? (
        <div className="t-sec-error" role="alert" data-testid="t-login-error">
          {error}
        </div>
      ) : null}
      {note ? <div className="t-sec-note">{note}</div> : null}
    </DialogFrame>
  );
}

/* ------------------------------------------------------------- TallyVault */

export function VaultDialog({
  label,
  unlock,
  onDone,
}: {
  label: string;
  /** Resolves true when the password opened the company. */
  unlock: (password: string) => Promise<boolean>;
  onDone: (ok: boolean) => void;
}) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <DialogFrame title="TallyVault" width={440} className="t-sec-vault-dlg" onClose={() => onDone(false)}>
      <div className="t-sec-company" data-testid="t-vault-company">
        {label}
      </div>
      <TForm
        confirmAccept={false}
        onQuit={() => onDone(false)}
        onAccept={async () => {
          if (busy) return false;
          if (!password) {
            setError('Enter the TallyVault password.');
            return false;
          }
          setBusy(true);
          setError(null);
          const ok = await unlock(password);
          setBusy(false);
          if (!ok) {
            setError('Invalid TallyVault password.');
            setPassword('');
            return false;
          }
          onDone(true);
        }}
      >
        <TextInput
          label="TallyVault Password"
          type="password"
          value={password}
          onChange={setPassword}
          maxLength={128}
          labelWidth={170}
          testId="t-vault-password"
        />
      </TForm>
      {busy ? <div className="t-sec-note">Opening the encrypted books…</div> : null}
      {error ? (
        <div className="t-sec-error" role="alert" data-testid="t-vault-error">
          {error}
        </div>
      ) : null}
      <div className="t-sec-note">
        The data of this company is encrypted. If the TallyVault password is forgotten, the data cannot be
        recovered by anyone.
      </div>
    </DialogFrame>
  );
}

/** Ask for a password in a dialog (used by the company gate, which has no TallyApp of its own). */
export function askLogin(
  ui: Pick<GateUi, 'openDialog'>,
  companyName: string,
  verify: (name: string, password: string) => Promise<boolean>,
  opts: { title?: string; note?: string } = {},
): Promise<boolean> {
  return ui
    .openDialog<boolean>((close) => (
      <LoginDialog
        title={opts.title}
        note={opts.note}
        companyName={companyName}
        verify={verify}
        onDone={(ok) => close(ok)}
      />
    ))
    .then((r) => r === true);
}

export function askVault(
  ui: Pick<GateUi, 'openDialog'>,
  label: string,
  unlock: (password: string) => Promise<boolean>,
): Promise<boolean> {
  return ui
    .openDialog<boolean>((close) => <VaultDialog label={label} unlock={unlock} onDone={(ok) => close(ok)} />)
    .then((r) => r === true);
}
