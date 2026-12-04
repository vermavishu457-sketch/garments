/**
 * Security Control — who is logged in to which company, and the ONE check every protected action
 * goes through (`deniedAction`, used by screens, the voucher / master forms, report print and
 * export, the Data menu, F11 / F12, and by the store's write guard for every local write).
 *
 * Honest scope: this is enforced by this app. Who may read or write the cloud copy at all is
 * decided by Supabase row-level security for the signed-in site user, not by these passwords.
 */
import { setEditLogUser } from '../store/edit-log';
import type { TallyStore } from '../store/store';
import type { SecurityRole, SecurityUser, TallyRecord } from '../types';
import { verifyPassword } from './crypto';
import {
  backDateProblem,
  describeAction,
  isAllowed,
  screenAction,
  writeAction,
  type Action,
} from './permissions';

export interface Session {
  companyId: string;
  userId: string;
  userName: string;
  roleId: string | null;
  /** When the user logged in (ms). */
  at: number;
}

class Sessions {
  private map = new Map<string, Session>();
  private listeners = new Set<() => void>();
  version = 0;
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getVersion = (): number => this.version;
  get(companyId: string | null | undefined): Session | undefined {
    return companyId ? this.map.get(companyId) : undefined;
  }
  start(session: Session): void {
    this.map.set(session.companyId, session);
    this.emit();
  }
  end(companyId: string): void {
    if (this.map.delete(companyId)) this.emit();
  }
  clear(): void {
    this.map.clear();
    this.emit();
  }
  private emit(): void {
    this.version++;
    for (const l of this.listeners) l();
  }
}

/** Logged-in users, per company, for this page (a reload asks again). */
export const sessions = new Sessions();

export class AccessDeniedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccessDeniedError';
  }
}

/* --------------------------------------------------------------- lookups */

export function isSecured(store: TallyStore, companyId: string | null | undefined): boolean {
  return Boolean(companyId && store.get<'company'>(companyId)?.data.securityControl);
}

export function usersOf(store: TallyStore, companyId: string): TallyRecord<'securityUser'>[] {
  return store.list(companyId, 'securityUser');
}

export function rolesOf(store: TallyStore, companyId: string): TallyRecord<'securityRole'>[] {
  return store.list(companyId, 'securityRole');
}

export function findUser(
  store: TallyStore,
  companyId: string,
  name: string,
): TallyRecord<'securityUser'> | undefined {
  const n = name.trim().toLowerCase();
  return usersOf(store, companyId).find((u) => u.data.name.trim().toLowerCase() === n);
}

/** The user role of whoever is logged in, and the session (null when the company has no Security Control). */
export function restrictions(
  store: TallyStore,
  companyId: string,
): { session: Session | null; role: SecurityRole | null } | null {
  if (!isSecured(store, companyId)) return null;
  const session = sessions.get(companyId) ?? null;
  const role = session?.roleId ? (store.get<'securityRole'>(session.roleId)?.data ?? null) : null;
  return { session, role };
}

/* ----------------------------------------------------------------- login */

/** Check a user name + password; starts the session when right. */
export async function login(
  store: TallyStore,
  companyId: string,
  name: string,
  password: string,
): Promise<Session | null> {
  const user = findUser(store, companyId, name);
  // A wrong name costs the same time as a wrong password (no hint which one was wrong).
  const ok = await verifyPassword(
    password,
    user?.data ?? { passwordHash: 'x', salt: 'AAAAAAAAAAAAAAAAAAAAAA==' },
  );
  if (!user || !ok) return null;
  return startSession(companyId, user);
}

export function startSession(
  companyId: string,
  user: TallyRecord<'securityUser'> | { id: string; data: SecurityUser },
): Session {
  const session: Session = {
    companyId,
    userId: user.id,
    userName: user.data.name,
    roleId: user.data.roleId,
    at: Date.now(),
  };
  sessions.start(session);
  setEditLogUser(session.userName);
  return session;
}

/* ---------------------------------------------------------------- checks */

function who(r: { session: Session | null; role: SecurityRole | null }): string {
  return `${r.session?.userName ?? 'This user'} (${r.role?.name ?? 'no user role'})`;
}

/** null when allowed, else the "Access Denied" text. Companies without Security Control allow everything. */
export function deniedAction(
  store: TallyStore,
  companyId: string | null | undefined,
  action: Action,
): string | null {
  if (!companyId) return null;
  const r = restrictions(store, companyId);
  if (!r) return null;
  if (!r.session) return 'Log in to this company first (user name and password).';
  if (isAllowed(r.role, action)) return null;
  const text = describeAction(action, { voucherType: (id) => store.get<'voucherType'>(id)?.data.name });
  return `${who(r)} is not allowed to ${text}.`;
}

/** The check for opening a screen (null = may open). */
export function deniedScreen(
  store: TallyStore,
  companyId: string | null | undefined,
  screen: string,
  params?: Record<string, unknown>,
): string | null {
  const action = screenAction(screen, params);
  return action ? deniedAction(store, companyId, action) : null;
}

/**
 * The store's write guard: refuses a batch with any record the logged-in user may not write.
 * Companies without Security Control, and companies nobody is logged in to here (whole-company
 * operations such as Restore), are not restricted.
 */
export function deniedWrite(store: TallyStore, records: readonly TallyRecord[]): string | null {
  const cache = new Map<string, ReturnType<typeof restrictions>>();
  for (const record of records) {
    const companyId = record.kind === 'company' ? record.id : record.companyId;
    let r = cache.get(companyId);
    if (r === undefined) {
      r = restrictions(store, companyId);
      cache.set(companyId, r);
    }
    if (!r || !r.session) continue;
    const check = writeAction(record, store.get(record.id));
    if (!check) continue;
    if (!isAllowed(r.role, check.action)) {
      const typeName = (id: string) => store.get<'voucherType'>(id)?.data.name;
      const text =
        check.what === 'cancel'
          ? `cancel ${typeName(check.action.facility.slice(4)) ?? ''} vouchers`.replace('  ', ' ')
          : describeAction(check.action, { voucherType: typeName });
      return `${who(r)} is not allowed to ${text}.`;
    }
    const late = backDateProblem(r.role, check.date);
    if (late) return late;
  }
  return null;
}

/** Called with the text of every refused write (the UI shows "Access Denied"). */
let onDenied: ((message: string) => void) | null = null;

export function setAccessDeniedHandler(handler: ((message: string) => void) | null): void {
  onDenied = handler;
}

export function reportDenied(message: string): void {
  onDenied?.(message);
}

/** Install the write guard on a store (the page's store, or a test store). */
export function installWriteGuard(store: TallyStore): void {
  store.writeGuard = (records, s) => {
    const message = deniedWrite(s, records);
    if (!message) return;
    reportDenied(message);
    throw new AccessDeniedError(message);
  };
}
