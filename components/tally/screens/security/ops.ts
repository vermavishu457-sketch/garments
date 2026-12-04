/**
 * Security Control / TallyVault operations on the open books (no React).
 */
import { newId } from '@/lib/tally/ids';
import { hashPassword } from '@/lib/tally/security/crypto';
import { findUser, rolesOf, sessions, startSession, usersOf } from '@/lib/tally/security/guard';
import { PRESET_ROLES } from '@/lib/tally/security/permissions';
import type { TallyStore } from '@/lib/tally/store/store';
import type { SecurityRole, SecurityUser, TallyRecord } from '@/lib/tally/types';
import type { TallyApp } from '../../core/app';

/** Minimum length of a user password / TallyVault password. */
export const MIN_PASSWORD = 4;

/** Stable 5-digit company number (same rule as Select Company). */
export function companyNo(id: string): string {
  return String((parseInt(id.replace(/-/g, '').slice(0, 8), 16) % 90000) + 10000);
}

/** Select Company rows of companies still locked by TallyVault (their name is encrypted too). */
export function lockedCompanyRows(
  store: TallyStore,
): { id: string; label: string; number: string; period: string }[] {
  return store.vault
    .lockedCompanies()
    .map((id) => ({ id, label: 'Encrypted Company', number: companyNo(id), period: 'TallyVault' }));
}

/** What Select Company / dialogs call a company (an encrypted one has no readable name yet). */
export function companyLabel(store: TallyStore, id: string): string {
  return store.get<'company'>(id)?.data.name ?? `Encrypted Company ${companyNo(id)} (TallyVault)`;
}

export function passwordProblem(password: string, repeat: string, what = 'Password'): string | null {
  if (password.length < MIN_PASSWORD) return `${what} must have at least ${MIN_PASSWORD} characters.`;
  if (password !== repeat) return `${what} and its confirmation do not match.`;
  return null;
}

/** The predefined Owner and Data Entry user roles of a company (created when missing). */
export function ensureRoles(store: TallyStore, companyId: string): { owner: string; dataEntry: string } {
  const roles = rolesOf(store, companyId);
  const find = (base: string) => roles.find((r) => r.data.predefined && r.data.base === base);
  const created: TallyRecord<'securityRole'>[] = [];
  const ids: Record<string, string> = {};
  for (const preset of PRESET_ROLES) {
    const existing = find(preset.role.base);
    if (existing) {
      ids[preset.key] = existing.id;
      continue;
    }
    const rec: TallyRecord<'securityRole'> = {
      id: newId(),
      companyId,
      kind: 'securityRole',
      data: { ...preset.role, allow: [...preset.role.allow], disallow: [...preset.role.disallow] },
      deleted: false,
      updatedAt: new Date().toISOString(),
    };
    created.push(rec);
    ids[preset.key] = rec.id;
  }
  if (created.length) store.putMany(created);
  return { owner: ids.owner!, dataEntry: ids['data-entry']! };
}

export function administratorOf(
  store: TallyStore,
  companyId: string,
): TallyRecord<'securityUser'> | undefined {
  return usersOf(store, companyId).find((u) => u.data.administrator);
}

export function roleOf(store: TallyStore, roleId: string | null | undefined): SecurityRole | null {
  return roleId ? (store.get<'securityRole'>(roleId)?.data ?? null) : null;
}

/** A user record with a freshly hashed password (the password itself is not kept). */
export async function userRecord(
  companyId: string,
  id: string,
  data: Omit<SecurityUser, 'passwordHash' | 'salt' | 'iterations'>,
  password: string,
): Promise<TallyRecord<'securityUser'>> {
  const h = await hashPassword(password);
  return {
    id,
    companyId,
    kind: 'securityUser',
    data: { ...data, passwordHash: h.hash, salt: h.salt, iterations: h.iterations },
    deleted: false,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Turn on "Control User Access to Company Data" (or change the administrator): the predefined
 * roles exist, the administrator is logged in at once (synchronously, so the company opens
 * without a login), and the hashed password is stored a moment later.
 */
export function setAdministrator(
  app: Pick<TallyApp, 'store' | 'notify'>,
  companyId: string,
  name: string,
  password: string | null,
): Promise<void> {
  const store = app.store;
  const roles = ensureRoles(store, companyId);
  const existing = administratorOf(store, companyId) ?? findUser(store, companyId, name);
  const id = existing?.id ?? newId();
  const data = { name: name.trim(), roleId: roles.owner, administrator: true };
  if (!sessions.get(companyId) || sessions.get(companyId)?.userId === id)
    startSession(companyId, { id, data: { ...data, passwordHash: '', salt: '' } });
  if (!password) {
    if (existing && (existing.data.name !== data.name || !existing.data.administrator)) {
      store.put({ ...existing, data: { ...existing.data, ...data } });
    }
    return Promise.resolve();
  }
  return userRecord(companyId, id, data, password)
    .then((rec) => {
      store.put(rec);
    })
    .catch((error: unknown) => {
      app.notify(
        `Could not set the administrator's password: ${error instanceof Error ? error.message : String(error)}`,
        'error',
      );
    });
}

/* ------------------------------------------------------------- TallyVault */

/** Store a company's rows again after a vault change, then rewrite the blocks (no stale copies). */
async function reseal(app: Pick<TallyApp, 'store' | 'sync'>, companyId: string): Promise<number> {
  const n = app.store.resealCompany(companyId, app.sync.enabled);
  await app.store.flushed();
  await app.store.vault.compactStorage();
  return n;
}

export async function enableVault(
  app: Pick<TallyApp, 'store' | 'sync'>,
  companyId: string,
  password: string,
): Promise<number> {
  await app.store.flushed();
  await app.store.vault.setPassword(companyId, password);
  return reseal(app, companyId);
}

export async function changeVault(
  app: Pick<TallyApp, 'store' | 'sync'>,
  companyId: string,
  password: string,
): Promise<number> {
  return enableVault(app, companyId, password);
}

export async function removeVault(app: Pick<TallyApp, 'store' | 'sync'>, companyId: string): Promise<number> {
  await app.store.flushed();
  app.store.vault.remove(companyId);
  return reseal(app, companyId);
}

/** Unlock an encrypted company with its TallyVault password (rows come into memory). */
export async function unlockCompany(
  store: TallyStore,
  companyId: string,
  password: string,
): Promise<boolean> {
  const rows = await store.vault.unlock(companyId, password);
  if (!rows) return false;
  store.adoptRows(rows);
  return true;
}
