/**
 * Edit Log (lib/tally/store/edit-log.ts): the audit trail kept by the store write hook.
 *
 * Rule under test: Companies (Accounts) Rules, 2014, Rule 3(1) (audit trail): every change of a
 * master or voucher is recorded with its edit, the date of the change and the data before it,
 * and the trail cannot be switched off for a company under the Companies Act.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  changedText,
  fieldText,
  masterLogSections,
  voucherLogRows,
} from '@/components/tally/screens/edit-log/logic';
import { getBooks } from '@/lib/tally/engine/books';
import { newId } from '@/lib/tally/ids';
import { createLargeDataset, createSampleCompany } from '@/lib/tally/sample';
import {
  changedFields,
  changedLines,
  editLogLocked,
  editLogHook,
  installEditLog,
  loggedRecords,
  logByRecord,
  sameContent,
  setEditLogUser,
  versionsOf,
  withEditLogImport,
} from '@/lib/tally/store/edit-log';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { EditLog, RemoteRow, TallyRecord, Voucher } from '@/lib/tally/types';

type V = TallyRecord<'voucher'>;

async function openStore(records: TallyRecord[] = createSampleCompany({ fyStart: '2026-04-01' })) {
  const store = new TallyStore();
  await store.open(`edit-log-${newId()}`, { db: memoryDb() });
  installEditLog(store);
  store.putMany(records);
  const companyId = records[0]!.id;
  return { store, companyId };
}

function enableLog(store: TallyStore, companyId: string, companiesAct = false) {
  const c = store.get<'company'>(companyId)!;
  store.put({ ...c, data: { ...c.data, features: { ...c.data.features, editLog: true, companiesAct } } });
}

const log = (store: TallyStore, companyId: string) =>
  store.list(companyId, 'editLog').map((e) => e.data as EditLog);
const logOf = (store: TallyStore, companyId: string, recordId: string) =>
  logByRecord(store, companyId).get(recordId) ?? [];

function firstVoucher(store: TallyStore, companyId: string): V {
  return store.list(companyId, 'voucher').find((v) => v.data.ledgerEntries.length >= 2) as V;
}

function newVoucher(store: TallyStore, companyId: string, narration = 'New'): V {
  const src = firstVoucher(store, companyId);
  return {
    id: newId(),
    companyId,
    kind: 'voucher',
    deleted: false,
    updatedAt: new Date().toISOString(),
    data: { ...src.data, number: '9001', narration },
  };
}

beforeEach(() => setEditLogUser(null));

describe('Edit Log off', () => {
  it('logs nothing while the company feature is off (default)', async () => {
    const { store, companyId } = await openStore();
    const v = firstVoucher(store, companyId);
    store.put({ ...v, data: { ...v.data, narration: 'changed' } });
    store.remove(v.id);
    expect(log(store, companyId)).toEqual([]);
  });
});

describe('Edit Log on — Rule 3(1) audit trail of every change', () => {
  it('create → version 1, before null; alter → v2 with v1 data; cancel → v3; delete → v4 (data before each change)', async () => {
    const { store, companyId } = await openStore();
    enableLog(store, companyId);
    const v = newVoucher(store, companyId, 'first');
    store.put(v);
    const v1 = store.get<'voucher'>(v.id)!.data;
    store.put({ ...v, data: { ...v1, narration: 'second' } });
    const v2 = store.get<'voucher'>(v.id)!.data;
    store.put({ ...v, data: { ...v2, isCancelled: true } });
    const v3 = store.get<'voucher'>(v.id)!.data;
    store.remove(v.id);

    const entries = logOf(store, companyId, v.id).map((e) => e.data);
    expect(entries.map((e) => [e.version, e.action])).toEqual([
      [1, 'create'],
      [2, 'alter'],
      [3, 'cancel'],
      [4, 'delete'],
    ]);
    expect(entries[0]!.before).toBeNull();
    expect((entries[1]!.before as Voucher).narration).toBe('first');
    expect(entries[2]!.before).toEqual(v2);
    expect((entries[2]!.before as Voucher).isCancelled).toBeFalsy();
    expect(entries[3]!.before).toEqual(v3);
    expect(entries.every((e) => e.recordKind === 'voucher' && e.user === 'Guest')).toBe(true);
    expect(entries.every((e) => !Number.isNaN(Date.parse(e.at)))).toBe(true);
    // v1 is what the voucher looked like when created
    expect((entries[1]!.before as Voucher).number).toBe(v1.number);
  });

  it('a voucher from before the log: first change is version 2, version 1 is its original data', async () => {
    const { store, companyId } = await openStore();
    enableLog(store, companyId);
    const v = firstVoucher(store, companyId);
    const original = v.data;
    store.put({ ...v, data: { ...v.data, narration: 'alter 1' } });
    store.put({ ...v, data: { ...store.get<'voucher'>(v.id)!.data, narration: 'alter 2' } });
    const entries = logOf(store, companyId, v.id);
    expect(entries.map((e) => e.data.version)).toEqual([2, 3]);
    const rows = versionsOf(entries, store.get(v.id)!.data);
    expect(rows.map((r) => [r.version, r.action])).toEqual([
      [1, 'original'],
      [2, 'alter'],
      [3, 'alter'],
    ]);
    expect(rows[0]!.data).toEqual(original);
    expect((rows[1]!.data as Voucher).narration).toBe('alter 1');
    expect((rows[2]!.data as Voucher).narration).toBe('alter 2');
    expect(rows[2]!.isCurrent).toBe(true);
    expect(rows[0]!.isCurrent).toBe(false);
  });

  it('accepting a record without a change logs nothing; masters are logged too', async () => {
    const { store, companyId } = await openStore();
    enableLog(store, companyId);
    const before = log(store, companyId).length;
    const v = firstVoucher(store, companyId);
    store.put({ ...v, data: { ...v.data } });
    // every Accept stamps alteredAt: that alone is not a change
    store.put({ ...v, data: { ...v.data, alteredAt: new Date().toISOString() } });
    expect(log(store, companyId).length).toBe(before);
    const ledger = store.list(companyId, 'ledger')[0]!;
    store.put({ ...ledger, data: { ...ledger.data, notes: 'audit' } });
    const e = logOf(store, companyId, ledger.id).map((x) => x.data);
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ recordKind: 'ledger', action: 'alter', version: 2 });
    expect(e[0]!.before).toEqual(ledger.data);
  });

  it('switching the log on is itself logged (company alteration, before = log off)', async () => {
    const { store, companyId } = await openStore();
    enableLog(store, companyId);
    const e = logOf(store, companyId, companyId).map((x) => x.data);
    expect(e).toHaveLength(1);
    expect(e[0]!.action).toBe('alter');
    expect((e[0]!.before as { features: { editLog?: boolean } }).features.editLog).toBeFalsy();
  });

  it('records the user set by setEditLogUser (cloud user / security login), else Guest', async () => {
    const { store, companyId } = await openStore();
    enableLog(store, companyId);
    setEditLogUser('Asha <asha@example.com>');
    const v = firstVoucher(store, companyId);
    store.put({ ...v, data: { ...v.data, narration: 'by asha' } });
    expect(logOf(store, companyId, v.id)[0]!.data.user).toBe('Asha <asha@example.com>');
    setEditLogUser('');
    store.put({ ...v, data: { ...v.data, narration: 'by guest' } });
    expect(logOf(store, companyId, v.id)[1]!.data.user).toBe('Guest');
  });

  it('never logs the editLog kind itself, and keeps one batch atomic', async () => {
    const { store, companyId } = await openStore();
    enableLog(store, companyId);
    const n = log(store, companyId).length;
    const extra = editLogHook(
      [
        {
          id: newId(),
          companyId,
          kind: 'editLog',
          deleted: false,
          updatedAt: '',
          data: {
            recordId: 'x',
            recordKind: 'voucher',
            action: 'alter',
            version: 9,
            at: '',
            user: '',
            before: null,
          },
        },
      ],
      store,
    );
    expect(extra).toBeUndefined();
    expect(log(store, companyId).length).toBe(n);
  });

  it('rows applied from a sync pull are not logged', async () => {
    const { store, companyId } = await openStore();
    enableLog(store, companyId);
    store.markAllClean();
    const v = firstVoucher(store, companyId);
    const n = log(store, companyId).length;
    const remote: RemoteRow = {
      id: v.id,
      company_id: companyId,
      kind: 'voucher',
      data: { ...v.data, narration: 'from another computer' } as unknown as Record<string, unknown>,
      deleted: false,
      seq: 99,
      updated_at: new Date().toISOString(),
    };
    expect(store.applyRemote([remote]).applied).toBe(1);
    expect(store.get<'voucher'>(v.id)!.data.narration).toBe('from another computer');
    expect(log(store, companyId).length).toBe(n);
  });

  it('deleting a company does not log every record of it', async () => {
    const { store, companyId } = await openStore();
    enableLog(store, companyId);
    expect(store.list(companyId, 'editLog').length).toBeGreaterThan(0);
    const rows = store.size();
    store.removeCompany(companyId);
    // the company and its log are gone together: tombstones only, no new entries were written
    expect(store.size()).toBe(rows);
    expect(store.list(companyId, 'editLog').length).toBe(0);
  });
});

describe('imports and restores', () => {
  it('a backup restore logs ONE import marker and no per-record entries', async () => {
    const { store, companyId } = await openStore();
    enableLog(store, companyId);
    const n = log(store, companyId).length;
    const all = KINDS_LIVE(store, companyId);
    withEditLogImport('restore', 'Restore from backup "books.json"', () => {
      store.putMany(all.map((r) => ({ ...r, data: { ...(r.data as object) } }) as TallyRecord));
    });
    const added = log(store, companyId).slice(n);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      recordId: companyId,
      recordKind: 'company',
      action: 'import',
      version: 0,
      note: 'Restore from backup "books.json"',
      count: all.length,
    });
  });

  it('a merge import logs the marker plus an import entry (with before-data) per existing record it changed', async () => {
    const { store, companyId } = await openStore();
    enableLog(store, companyId);
    const n = log(store, companyId).length;
    const ledger = store.list(companyId, 'ledger')[0]!;
    const fresh = newVoucher(store, companyId, 'imported');
    withEditLogImport('import', 'Tally XML import "day.xml"', () => {
      store.putMany([{ ...ledger, data: { ...ledger.data, notes: 'from Tally' } }, fresh]);
    });
    const added = log(store, companyId).slice(n);
    expect(added.map((e) => [e.action, e.version, e.recordId])).toEqual([
      ['import', 0, companyId],
      ['import', 2, ledger.id],
    ]);
    expect(added[1]!.before).toEqual(ledger.data);
    expect(added[0]!.count).toBe(2);
  });

  it('20,000 imported vouchers with the log on take at most ~2× as long as with it off', async () => {
    const make = (on: boolean) => {
      const records = createLargeDataset(20_000, { fyStart: '2026-04-01' });
      const company = records[0] as TallyRecord<'company'>;
      company.data = { ...company.data, features: { ...company.data.features, editLog: on } };
      return { records, companyId: company.id };
    };
    const fresh = async () => {
      const store = new TallyStore();
      await store.open(`imp-${newId()}`, { db: memoryDb() });
      installEditLog(store);
      return store;
    };
    // The plain write of the batch (log off) …
    const off = make(false);
    const s1 = await fresh();
    let t = performance.now();
    withEditLogImport('restore', 'Restore', () => s1.putMany(off.records));
    const plainMs = performance.now() - t;
    expect(s1.list(off.companyId, 'editLog')).toHaveLength(0);
    // … and the hook's extra work for the same batch with the log on (typically 3–9 ms vs ~300 ms).
    const on = make(true);
    const s2 = await fresh();
    t = performance.now();
    const marker = withEditLogImport('import', 'Import', () => editLogHook(on.records, s2));
    const hookMs = performance.now() - t;
    expect(marker).toHaveLength(1);
    expect(hookMs).toBeLessThan(plainMs);
    withEditLogImport('import', 'Import', () => s2.putMany(on.records));
    expect(s2.list(on.companyId, 'editLog')).toHaveLength(1);
  }, 60_000);

  it('saving one voucher with the log on adds < 50 ms on 20,000 vouchers', async () => {
    const records = createLargeDataset(20_000, { fyStart: '2026-04-01' });
    const { store, companyId } = await openStore(records);
    enableLog(store, companyId);
    const vs = store.list(companyId, 'voucher') as V[];
    // a few hundred entries already in the log
    for (let i = 0; i < 300; i++) {
      const v = vs[i]!;
      store.put({ ...v, data: { ...v.data, narration: `n${i}` } });
    }
    const v = vs[500]!;
    const t = performance.now();
    const extra = editLogHook([{ ...v, data: { ...v.data, narration: 'timed' } }], store);
    const ms = performance.now() - t;
    expect(extra).toHaveLength(1);
    expect(ms).toBeLessThan(50);
  }, 60_000);
});

describe('switch rules', () => {
  it('Companies Act company: the log is locked once on', () => {
    expect(editLogLocked({ features: { editLog: true, companiesAct: true } as never })).toBe(true);
    expect(editLogLocked({ features: { editLog: true, companiesAct: false } as never })).toBe(false);
    expect(editLogLocked({ features: { editLog: false, companiesAct: true } as never })).toBe(false);
  });
});

describe('compare', () => {
  it('changedFields ignores bookkeeping (alteredAt, tally) and undefined vs missing', () => {
    expect([...changedFields({ a: 1, b: 2, alteredAt: 'x' }, { a: 1, b: 3, alteredAt: 'y' })]).toEqual(['b']);
    expect(changedFields({ a: 1, c: undefined }, { a: 1 }).size).toBe(0);
    expect(sameContent({ x: [1, { y: 2 }] }, { x: [1, { y: 2, z: undefined }] })).toBe(true);
  });

  it('changedLines matches lines by id: changed, removed and added', () => {
    const a = [
      { id: '1', amount: 100 },
      { id: '2', amount: -100 },
      { id: '3', amount: 5 },
    ];
    const b = [
      { id: '1', amount: 100 },
      { id: '2', amount: -120 },
      { id: '4', amount: 20 },
    ];
    const d = changedLines(a, b);
    expect([...d.changed]).toEqual(['2']);
    expect([...d.removed]).toEqual(['3']);
    expect(d.added.map((l) => l.id)).toEqual(['4']);
  });

  it('loggedRecords lists deleted vouchers with the data they had when deleted', async () => {
    const { store, companyId } = await openStore();
    enableLog(store, companyId);
    const v = firstVoucher(store, companyId);
    store.remove(v.id);
    const rec = loggedRecords(store, companyId, new Set(['voucher'])).find((r) => r.recordId === v.id)!;
    expect(rec).toMatchObject({ deleted: true, lastAction: 'delete', versions: 2, changes: 1 });
    expect(rec.data).toEqual(v.data);
  });
});

describe('Edit Log screens (logic)', () => {
  it('Voucher Edit Log: vouchers of the period only, deleted ones included, by date', async () => {
    const { store, companyId } = await openStore();
    enableLog(store, companyId);
    const vs = (store.list(companyId, 'voucher') as V[])
      .filter((v) => v.data.ledgerEntries.length >= 2)
      .sort((a, b) => a.data.date.localeCompare(b.data.date));
    const april = vs.find((v) => v.data.date.startsWith('2026-04'))!;
    const later = [...vs].reverse().find((v) => v.data.date >= '2026-06-01')!;
    store.put({ ...later, data: { ...later.data, narration: 'x' } });
    store.put({ ...april, data: { ...april.data, narration: 'y' } });
    store.remove(april.id);
    const books = getBooks(store, companyId);
    const recs = loggedRecords(store, companyId);
    const all = voucherLogRows(books, recs, '2026-04-01', '2027-03-31');
    expect(all.map((r) => r.recordId)).toEqual([april.id, later.id]);
    expect(all[0]).toMatchObject({ deleted: true, versions: 3, changes: 2, lastAction: 'delete' });
    expect(all[0]!.info.date).toBe(april.data.date);
    const may = voucherLogRows(books, recs, '2026-05-01', '2027-03-31');
    expect(may.map((r) => r.recordId)).toEqual([later.id]);
  });

  it('Master Edit Log: grouped by type in List of Masters order (Company, Group, Ledger …)', async () => {
    const { store, companyId } = await openStore();
    enableLog(store, companyId);
    const ledger = store.list(companyId, 'ledger')[0]!;
    const group =
      store.list(companyId, 'group').find((g) => !g.data.reserved) ?? store.list(companyId, 'group')[0]!;
    store.put({ ...ledger, data: { ...ledger.data, notes: 'n' } });
    store.put({ ...group, data: { ...group.data, alias: 'g' } });
    const sections = masterLogSections(loggedRecords(store, companyId));
    expect(sections.map((s) => s.label)).toEqual(['Company', 'Group', 'Ledger']);
    expect(sections[2]!.items[0]!.name).toBe(ledger.data.name);
  });

  it('field text: Yes/No, Dr/Cr opening balance, ids as names, ISO dates; compare names only the changed options', () => {
    const nameOf = (id: string) => (id === 'g1' ? 'Sundry Debtors' : undefined);
    expect(fieldText('billWise', true, nameOf)).toBe('Yes');
    expect(fieldText('openingBalance', -1500, nameOf)).toBe('1,500.00 Cr');
    expect(fieldText('groupId', 'g1', nameOf)).toBe('Sundry Debtors');
    expect(fieldText('booksFrom', '2026-04-01', nameOf)).toBe('1-Apr-26');
    expect(
      changedText(
        'features',
        { gst: true, editLog: false },
        { gst: true, editLog: true, companiesAct: true },
        nameOf,
      ),
    ).toBe('Enable Edit Log: Yes; Company under the Companies Act: Yes');
  });
});

function KINDS_LIVE(store: TallyStore, companyId: string): TallyRecord[] {
  const out: TallyRecord[] = [store.get(companyId)!];
  for (const kind of ['group', 'ledger', 'voucherType', 'voucher'] as const)
    out.push(...store.list(companyId, kind));
  return out;
}
