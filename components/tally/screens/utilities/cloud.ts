/**
 * Cloud-mode data utilities (no React, no DOM), used by DataScreens.tsx:
 *   · the Data Synchronisation list (conflicts + unsaved changes)
 *   · "Import books kept in this browser" (local mode → the signed-in account)
 *   · Repair (save, forget this computer's copy, download it again)
 *
 * Kept free of UI so they run against PGlite in tests/unit/tally-utilities-cloud.test.ts.
 */
import { formatDate } from '@/lib/tally/format';
import type { LocalDb } from '@/lib/tally/store/idb';
import type { TallyStore } from '@/lib/tally/store/store';
import type { SyncEngine } from '@/lib/tally/store/sync';
import type { Kind, LocalRow, RemoteRow, TallyRecord } from '@/lib/tally/types';
import { clashesWithStore } from './io';

/* ============================================================ sync list */

export interface SyncRow {
  key: string;
  type: 'conflict' | 'pending';
  company: string;
  kind: Kind;
  name: string;
  when: string;
  deleted: boolean;
  conflict?: RemoteRow;
}

export function recordName(kind: Kind, data: unknown, company?: string): string {
  if (kind === 'voucher') {
    const v = data as { number?: string; date?: string };
    return `No. ${v.number || '—'} dated ${formatDate(v.date)}`;
  }
  if (kind === 'company') return company ?? String((data as { name?: string }).name ?? '');
  const d = data as { name?: string; symbol?: string };
  return d.name ?? d.symbol ?? '';
}

export function timeText(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${formatDate(iso.slice(0, 10))} ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`;
}

/** Conflicts first (with the cloud version), then every change not saved yet. */
export function syncRows(store: TallyStore, conflicts: readonly RemoteRow[]): SyncRow[] {
  const companyName = (id: string) => store.get<'company'>(id)?.data.name ?? '';
  const out: SyncRow[] = [];
  const conflictIds = new Set(conflicts.map((c) => c.id));
  for (const c of conflicts) {
    out.push({
      key: `c:${c.id}`,
      type: 'conflict',
      company: companyName(c.kind === 'company' ? c.id : c.company_id),
      kind: c.kind,
      name: recordName(c.kind, c.data),
      when: timeText(c.updated_at),
      deleted: c.deleted,
      conflict: c,
    });
  }
  for (const r of store.dirtyRows()) {
    if (conflictIds.has(r.id)) continue;
    out.push({
      key: `p:${r.id}`,
      type: 'pending',
      company: companyName(r.companyId),
      kind: r.kind,
      name: recordName(r.kind, r.data),
      when: timeText(r.updatedAt),
      deleted: r.deleted,
    });
  }
  return out;
}

/* ================================================ local books → account */

export interface LocalBooksCompany {
  id: string;
  name: string;
  /** Live records of the company (deleted ones are not copied). */
  count: number;
}

/** What this browser's local-mode database holds (deleted rows left out). */
export function localBooksSummary(rows: readonly LocalRow[]): {
  live: LocalRow[];
  companies: LocalBooksCompany[];
} {
  const live = rows.filter((r) => !r.deleted);
  const counts = new Map<string, number>();
  for (const r of live) counts.set(r.companyId, (counts.get(r.companyId) ?? 0) + 1);
  const companies = live
    .filter((r) => r.kind === 'company')
    .map((c) => ({ id: c.id, name: (c.data as { name?: string }).name ?? '', count: counts.get(c.id) ?? 0 }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { live, companies };
}

export async function readLocalBooks(
  db: LocalDb,
): Promise<{ live: LocalRow[]; companies: LocalBooksCompany[] }> {
  return localBooksSummary(await db.getAll());
}

/**
 * Records of the chosen companies, ready for store.putMany (they become unsaved changes;
 * Save uploads them). Ids are kept, so importing the same books twice updates them
 * instead of creating a second copy. With `into` (the account's store), a record whose id
 * is already used there by another company's or kind's record is left out: copying it
 * would move / re-type that record, in the cloud too after Save.
 */
export function localBooksRecords(
  rows: readonly LocalRow[],
  companyIds: readonly string[],
  into?: Pick<TallyStore, 'getRow'>,
): TallyRecord[] {
  const wanted = new Set(companyIds);
  return rows
    .filter(
      (r) =>
        !r.deleted && (wanted.has(r.companyId) || wanted.has(r.id)) && !(into && clashesWithStore(into, r)),
    )
    .map(
      (r) =>
        ({
          id: r.id,
          companyId: r.companyId,
          kind: r.kind,
          data: r.data,
          deleted: false,
          updatedAt: r.updatedAt,
        }) as TallyRecord,
    );
}

/** After an import: remove the companies (every row, deleted ones too) from a local-mode database. */
export async function forgetLocalCompanies(db: LocalDb, companyIds: readonly string[]): Promise<number> {
  const wanted = new Set(companyIds);
  const ids = (await db.getAll()).filter((r) => wanted.has(r.companyId) || wanted.has(r.id)).map((r) => r.id);
  await db.deleteMany(ids);
  return ids.length;
}

/* ================================================================ repair */

export type RepairPhase = 'saving' | 'clearing' | 'downloading';

export class RepairBlockedError extends Error {}

/**
 * Repair: save every unsaved change, forget this computer's copy and download the
 * books again. Never throws away work: when a change cannot be saved (it was also
 * changed on another computer, or it changed during the save) nothing is removed and
 * a RepairBlockedError explains what to do. Returns the number of rows downloaded.
 */
export async function repairLocalCopy(
  store: TallyStore,
  sync: SyncEngine,
  onProgress: (phase: RepairPhase, downloaded: number) => void = () => {},
): Promise<number> {
  if (!sync.enabled)
    throw new RepairBlockedError('Repair needs cloud synchronisation; the books exist only in this browser.');
  if (store.dirtyCount() > 0 || sync.status.conflicts.length > 0) {
    onProgress('saving', 0);
    const result = await sync.save();
    const left = store.dirtyCount();
    if (result.conflicts.length || sync.status.conflicts.length || left > 0) {
      const n = Math.max(left, result.conflicts.length, sync.status.conflicts.length);
      throw new RepairBlockedError(
        `${n} change(s) could not be saved because they were also changed on another computer. ` +
          'Resolve them in Data Synchronisation (Keep Mine / Keep Theirs), then run Repair again. Nothing was removed.',
      );
    }
  }
  onProgress('clearing', 0);
  await store.clearLocal();
  onProgress('downloading', 0);
  const unsubscribe = sync.subscribe(() => onProgress('downloading', sync.getStatus().downloaded));
  try {
    return await sync.pull();
  } finally {
    unsubscribe();
  }
}
