/**
 * Security Control (lib/tally/security/permissions.ts + guard.ts):
 *  · the permission matrix of the predefined Owner and Data Entry user roles (TallyPrime
 *    "Security Levels"), custom roles built from Allow / Disallow lists, specificity rules
 *  · which action a screen and a write need; days allowed for back-dated vouchers
 *  · login (PBKDF2), sessions, and the store's write guard refusing a Data Entry delete
 */
import { describe, expect, it } from 'vitest';
import { newId } from '@/lib/tally/ids';
import { createSampleCompany } from '@/lib/tally/sample';
import { hashPassword } from '@/lib/tally/security/crypto';
import {
  AccessDeniedError,
  deniedAction,
  deniedScreen,
  deniedWrite,
  installWriteGuard,
  login,
  restrictions,
  sessions,
  startSession,
} from '@/lib/tally/security/guard';
import {
  backDateProblem,
  DATA_ENTRY_DISALLOW,
  isAllowed,
  PRESET_ROLES,
  screenAction,
  writeAction,
  type Action,
} from '@/lib/tally/security/permissions';
import { editLogUser } from '@/lib/tally/store/edit-log';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { SecurityRole, TallyRecord, Voucher } from '@/lib/tally/types';

const OWNER = PRESET_ROLES[0]!.role;
const DATA_ENTRY = PRESET_ROLES[1]!.role;
const a = (access: Action['access'], facility: string): Action => ({ access, facility });

describe('user roles: predefined Owner and Data Entry', () => {
  it('Owner may do everything', () => {
    for (const act of [
      a('delete', 'vch:*'),
      a('alter', 'mst:accounting'),
      a('display', 'rpt:financial'),
      a('export', 'rpt:gst'),
      a('use', 'data:backup'),
      a('use', 'cfg:features'),
      a('use', 'sec:*'),
    ])
      expect(isAllowed(OWNER, act), JSON.stringify(act)).toBe(true);
  });

  it('Data Entry creates vouchers and masters but cannot alter, delete, cancel, see figures or set up', () => {
    expect(isAllowed(DATA_ENTRY, a('create', 'vch:payment-type'))).toBe(true);
    expect(isAllowed(DATA_ENTRY, a('create', 'mst:inventory'))).toBe(true);
    expect(isAllowed(DATA_ENTRY, a('alter', 'vch:payment-type'))).toBe(false);
    expect(isAllowed(DATA_ENTRY, a('delete', 'vch:payment-type'))).toBe(false);
    expect(isAllowed(DATA_ENTRY, a('alter', 'mst:accounting'))).toBe(false);
    expect(isAllowed(DATA_ENTRY, a('delete', 'mst:payroll'))).toBe(false);
    expect(isAllowed(DATA_ENTRY, a('display', 'rpt:financial'))).toBe(false);
    expect(isAllowed(DATA_ENTRY, a('display', 'rpt:books'))).toBe(true);
    expect(isAllowed(DATA_ENTRY, a('print', 'rpt:books'))).toBe(true);
    expect(isAllowed(DATA_ENTRY, a('export', 'rpt:books'))).toBe(false);
    // Print of a report needs Display of it.
    expect(isAllowed(DATA_ENTRY, a('print', 'rpt:financial'))).toBe(false);
    expect(isAllowed(DATA_ENTRY, a('use', 'data:backup'))).toBe(false);
    expect(isAllowed(DATA_ENTRY, a('use', 'cfg:features'))).toBe(false);
    expect(isAllowed(DATA_ENTRY, a('use', 'cfg:configure'))).toBe(false);
    expect(isAllowed(DATA_ENTRY, a('use', 'sec:*'))).toBe(false);
    // A user without a role is treated as Data Entry.
    expect(isAllowed(null, a('delete', 'vch:*'))).toBe(false);
  });

  it('a role based on Data Entry may be allowed one voucher type (exact facility beats "All Vouchers")', () => {
    const role: SecurityRole = {
      name: 'Journal Clerk',
      base: 'data-entry',
      allow: ['delete|vch:journal', 'alter|vch:journal'],
      disallow: [],
    };
    expect(isAllowed(role, a('delete', 'vch:journal'))).toBe(true);
    expect(isAllowed(role, a('alter', 'vch:journal'))).toBe(true);
    expect(isAllowed(role, a('delete', 'vch:payment'))).toBe(false); // inherited from Data Entry
    expect(isAllowed(role, a('use', 'cfg:features'))).toBe(false);
  });

  it('a role based on Owner minus a few facilities; at the same level Disallow wins', () => {
    const role: SecurityRole = {
      name: 'Accountant',
      base: 'owner',
      allow: ['create|vch:sales', 'display|rpt:*'],
      disallow: ['all|vch:*', 'display|rpt:financial', 'all|sec:*', 'display|rpt:*'],
    };
    expect(isAllowed(role, a('create', 'vch:sales'))).toBe(true);
    expect(isAllowed(role, a('create', 'vch:payment'))).toBe(false);
    expect(isAllowed(role, a('delete', 'vch:sales'))).toBe(false);
    expect(isAllowed(role, a('display', 'rpt:financial'))).toBe(false);
    // rpt:* is both allowed and disallowed at the same level → disallowed.
    expect(isAllowed(role, a('display', 'rpt:books'))).toBe(false);
    expect(isAllowed(role, a('use', 'sec:*'))).toBe(false);
    expect(isAllowed(role, a('use', 'data:backup'))).toBe(true); // Owner base, not disallowed
  });

  it('the preset Data Entry list is the documented one', () => {
    expect(DATA_ENTRY.disallow).toEqual(DATA_ENTRY_DISALLOW);
    expect(DATA_ENTRY_DISALLOW).toContain('delete|vch:*');
    expect(DATA_ENTRY_DISALLOW).toContain('all|cfg:*');
  });
});

describe('screens and writes → the action they need', () => {
  it('maps F11, F12, the Data menu, reports, masters and voucher creation', () => {
    expect(screenAction('features', {})).toEqual(a('use', 'cfg:features'));
    expect(screenAction('configure', {})).toEqual(a('use', 'cfg:configure'));
    expect(screenAction('company.alter', {})).toEqual(a('use', 'cfg:company'));
    expect(screenAction('data.backup', {})).toEqual(a('use', 'data:backup'));
    expect(screenAction('data.import', { type: 'tally' })).toEqual(a('use', 'data:import'));
    expect(screenAction('report.balance-sheet', {})).toEqual(a('display', 'rpt:financial'));
    expect(screenAction('report.trial-balance', {})).toEqual(a('display', 'rpt:financial'));
    expect(screenAction('report.daybook', {})).toEqual(a('display', 'rpt:books'));
    expect(screenAction('report.ledger-vouchers', { ledgerId: 'x' })).toEqual(a('display', 'rpt:books'));
    expect(screenAction('report.stock-summary', {})).toEqual(a('display', 'rpt:inventory'));
    expect(screenAction('report.gstr1', {})).toEqual(a('display', 'rpt:gst'));
    expect(screenAction('report.bills-pending', {})).toEqual(a('display', 'rpt:statements'));
    expect(screenAction('ledger.create', {})).toEqual(a('create', 'mst:accounting'));
    expect(screenAction('stockItem.alter', { id: 'x' })).toEqual(a('alter', 'mst:inventory'));
    expect(screenAction('employee.create', {})).toEqual(a('create', 'mst:payroll'));
    expect(screenAction('voucher.entry', { voucherTypeId: 'vt1' })).toEqual(a('create', 'vch:vt1'));
    // Opening an existing voucher is display; its alteration is checked when it is saved.
    expect(screenAction('voucher.entry', { voucherId: 'v1', voucherTypeId: 'vt1' })).toBeNull();
    expect(screenAction('security.users', {})).toEqual(a('use', 'sec:*'));
    // Menus and pickers lead to checked screens.
    for (const s of [
      'gateway',
      'masters.create',
      'report.more',
      'report.pick-ledger',
      'company.select',
      'help.shortcuts',
    ])
      expect(screenAction(s, {}), s).toBeNull();
  });

  it('a voucher write is a create, alter, delete or cancel (cancel needs Delete)', () => {
    const v = {
      id: 'v1',
      companyId: 'c',
      kind: 'voucher',
      data: { voucherTypeId: 'vt', date: '2026-12-01' } as Voucher,
      deleted: false,
      updatedAt: '',
    } as TallyRecord<'voucher'>;
    expect(writeAction(v, undefined)?.action).toEqual(a('create', 'vch:vt'));
    expect(writeAction(v, undefined)?.date).toBe('2026-12-01');
    expect(writeAction(v, v)?.action).toEqual(a('alter', 'vch:vt'));
    expect(writeAction({ ...v, deleted: true }, v)?.action).toEqual(a('delete', 'vch:vt'));
    const cancelled = { ...v, data: { ...v.data, isCancelled: true } };
    expect(writeAction(cancelled, v)).toMatchObject({ action: a('delete', 'vch:vt'), what: 'cancel' });
    const edit = {
      id: 'e',
      companyId: 'c',
      kind: 'editLog',
      data: {},
      deleted: false,
      updatedAt: '',
    } as unknown as TallyRecord;
    expect(writeAction(edit, undefined)).toBeNull();
  });

  it('days allowed for back-dated vouchers (today 4-Dec-2026, 3 days → from 1-Dec-2026)', () => {
    const role: SecurityRole = { name: 'Clerk', base: 'data-entry', allow: [], disallow: [], backDays: 3 };
    expect(backDateProblem(role, '2026-12-04', '2026-12-04')).toBeNull();
    expect(backDateProblem(role, '2026-12-01', '2026-12-04')).toBeNull();
    expect(backDateProblem(role, '2026-11-30', '2026-12-04')).toMatch(/up to 3 day\(s\).*1-Dec-26/);
    expect(backDateProblem({ ...role, backDays: 0 }, '2026-12-03', '2026-12-04')).toMatch(/not allowed/);
    expect(backDateProblem({ ...role, backDays: null }, '2020-01-01', '2026-12-04')).toBeNull();
    expect(backDateProblem(OWNER, '2020-01-01', '2026-12-04')).toBeNull();
  });
});

/* ------------------------------------------------------------ guard + login */

async function securedCompany() {
  const store = new TallyStore();
  await store.open(`sec-${newId()}`, { db: memoryDb() });
  const records = createSampleCompany({ fyStart: '2026-04-01', name: 'Secured Mills' });
  const company = records[0] as TallyRecord<'company'>;
  company.data = { ...company.data, securityControl: true };
  const ownerId = newId();
  const deId = newId();
  const role = (id: string, r: SecurityRole): TallyRecord =>
    ({
      id,
      companyId: company.id,
      kind: 'securityRole',
      data: r,
      deleted: false,
      updatedAt: '',
    }) as TallyRecord;
  const h = await hashPassword('clerk-pass', { iterations: 1000 });
  const clerk: TallyRecord<'securityUser'> = {
    id: newId(),
    companyId: company.id,
    kind: 'securityUser',
    data: { name: 'Clerk', roleId: deId, passwordHash: h.hash, salt: h.salt, iterations: h.iterations },
    deleted: false,
    updatedAt: '',
  };
  store.putMany([...records, role(ownerId, OWNER), role(deId, DATA_ENTRY), clerk]);
  installWriteGuard(store);
  return { store, companyId: company.id, clerk, ownerId };
}

describe('login and the write guard', () => {
  it('a wrong password does not log in; the right one starts the session and names the Edit Log user', async () => {
    const { store, companyId } = await securedCompany();
    expect(restrictions(store, companyId)?.session).toBeNull();
    expect(await login(store, companyId, 'clerk', 'wrong')).toBeNull();
    expect(await login(store, companyId, 'nobody', 'clerk-pass')).toBeNull();
    const s = await login(store, companyId, ' CLERK ', 'clerk-pass');
    expect(s?.userName).toBe('Clerk');
    expect(sessions.get(companyId)?.userName).toBe('Clerk');
    expect(editLogUser()).toBe('Clerk');
    sessions.end(companyId);
  });

  it('Data Entry cannot delete, alter or cancel a voucher, open F11 or the Balance Sheet; it can enter a voucher', async () => {
    const { store, companyId, clerk } = await securedCompany();
    startSession(companyId, clerk);
    const v = store.list(companyId, 'voucher')[0]!;
    expect(deniedWrite(store, [{ ...v, deleted: true }])).toMatch(
      /Clerk \(Data Entry\) is not allowed to delete/,
    );
    expect(deniedWrite(store, [{ ...v, data: { ...v.data, narration: 'changed' } }])).toMatch(
      /not allowed to alter/,
    );
    expect(deniedWrite(store, [{ ...v, data: { ...v.data, isCancelled: true } }])).toMatch(
      /not allowed to cancel/,
    );
    expect(deniedScreen(store, companyId, 'features', {})).toMatch(/Company Features \(F11\)/);
    expect(deniedScreen(store, companyId, 'report.balance-sheet', {})).toMatch(/Financial Statements/);
    expect(deniedScreen(store, companyId, 'report.daybook', {})).toBeNull();
    expect(deniedAction(store, companyId, a('use', 'data:backup'))).toMatch(/Backup/);
    const fresh = { ...v, id: newId(), data: { ...v.data, number: 'N-1' } };
    expect(deniedWrite(store, [fresh])).toBeNull();

    // The store refuses the delete outright (nothing changes), the creation goes through.
    const before = store.version;
    expect(() => store.remove(v.id)).toThrow(AccessDeniedError);
    expect(store.get(v.id)).toBeDefined();
    expect(store.version).toBe(before);
    store.put(fresh);
    expect(store.get(fresh.id)).toBeDefined();
    sessions.end(companyId);
  });

  it('companies without Security Control, and companies nobody is logged in to here, are not restricted', async () => {
    const { store, companyId } = await securedCompany();
    const v = store.list(companyId, 'voucher')[0]!;
    // Nobody logged in (whole-company operations such as Restore): not restricted by a role.
    expect(deniedWrite(store, [{ ...v, deleted: true }])).toBeNull();
    // …but every protected screen asks for a login first.
    expect(deniedScreen(store, companyId, 'report.daybook', {})).toMatch(/Log in/);
    const plain = createSampleCompany({ fyStart: '2026-04-01', name: 'Open Mills' });
    store.putMany(plain);
    expect(restrictions(store, plain[0]!.id)).toBeNull();
    expect(deniedScreen(store, plain[0]!.id, 'features', {})).toBeNull();
  });

  it('the Owner may change Security Control; Data Entry may not touch users or roles', async () => {
    const { store, companyId, clerk, ownerId } = await securedCompany();
    startSession(companyId, clerk);
    const u = store.get<'securityUser'>(clerk.id)!;
    expect(deniedWrite(store, [{ ...u, data: { ...u.data, roleId: ownerId } }])).toMatch(/Security Control/);
    const company = store.get<'company'>(companyId)!;
    expect(deniedWrite(store, [{ ...company, data: { ...company.data, securityControl: false } }])).toMatch(
      /Security Control/,
    );
    startSession(companyId, {
      id: 'admin',
      data: { name: 'admin', roleId: ownerId, passwordHash: '', salt: '' },
    });
    expect(deniedWrite(store, [{ ...u, data: { ...u.data, roleId: ownerId } }])).toBeNull();
    sessions.end(companyId);
  });
});
