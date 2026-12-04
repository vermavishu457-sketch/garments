/**
 * Edit Log — the audit trail of a company's books (TallyPrime "Enable Edit Log"; for companies
 * under the Companies Act, 2013 it is the audit trail required by Rule 3(1) of the Companies
 * (Accounts) Rules, 2014, and cannot be switched off once on).
 *
 * With the company feature on, EVERY local change of a master or voucher (create, alter,
 * cancel, delete, import) writes one `editLog` record in the same store batch:
 *
 *   { recordId, recordKind, action, version, at, user, before }   before = the data BEFORE the change
 *
 * It hooks the store in ONE place (TallyStore.setWriteHook → installEditLog), so every screen,
 * import and utility is covered without knowing about it. Never logged:
 *   · the editLog kind itself (entries are ordinary records: saved by Save, synced, backed up,
 *     but no screen alters or deletes them);
 *   · rows applied from a sync pull or another tab (they do not go through putMany);
 *   · the records of a company being deleted with it;
 *   · records replaced by a backup restore / bulk import: those batches run inside
 *     `withEditLogImport()` and log ONE 'import' marker per company (version 0, `note`,
 *     `count`), plus — for imports that merge into existing books — one 'import' entry for
 *     each EXISTING record the import changed (its before-data). New records of an import are
 *     covered by the marker, so 20k imported vouchers cost no more than a lookup each.
 *
 * Versions: a record created with the log on starts at version 1 ('create', before null);
 * every later change is the previous version + 1. A record that existed before the log was
 * switched on gets version 2 for its first logged change — version 1 is then its original
 * data, the `before` of that entry. Version n's data is the `before` of version n + 1, or
 * the current record for the latest version.
 *
 * User: cloud mode → the signed-in user's name/e-mail; local mode → 'Guest'. TallyApp sets it
 * on start; Security Control's login calls `setEditLogUser(name)`.
 */
import { newId } from '../ids';
import type { CompanyFeatures, EditLog, Kind, TallyRecord, Voucher } from '../types';
import type { TallyStore } from './store';

/** Kinds that are never logged (the log itself, portal data, password hashes). */
export const EDIT_LOG_SKIP: ReadonlySet<Kind> = new Set<Kind>(['editLog', 'gstPortal', 'securityUser']);

/** Top-level fields that are bookkeeping, not content: ignored when comparing versions. */
export const EDIT_LOG_IGNORED_FIELDS: ReadonlySet<string> = new Set([
  'alteredAt',
  'createdAt',
  'createdBy',
  'tally',
  'tallySource',
]);

/* ------------------------------------------------------------------ user */

let currentUser = 'Guest';

/** Who the next changes are made by (cloud user name / e-mail, Security Control user); empty → 'Guest'. */
export function setEditLogUser(name: string | null | undefined): void {
  currentUser = name?.trim() || 'Guest';
}

export function editLogUser(): string {
  return currentUser;
}

/* ---------------------------------------------------------------- switch */

/** Is the Edit Log on for this company's data? */
export function editLogEnabled(company: { features?: Partial<CompanyFeatures> } | null | undefined): boolean {
  return Boolean(company?.features?.editLog);
}

/**
 * The Edit Log of this (saved) company can no longer be switched off: it is on and the company
 * is under the Companies Act (audit trail, Rule 3(1) Companies (Accounts) Rules, 2014).
 */
export function editLogLocked(company: { features?: Partial<CompanyFeatures> } | null | undefined): boolean {
  return Boolean(company?.features?.editLog && company.features.companiesAct);
}

/* --------------------------------------------------------- import scope */

export type EditLogBatchKind = 'import' | 'restore';

interface Scope {
  kind: EditLogBatchKind;
  note: string;
  /** Companies that already got their marker in this scope. */
  marked: Set<string>;
}

let scope: Scope | null = null;

/**
 * Run `fn` (which writes synchronously) as ONE import or restore batch: a single 'import' marker
 * is logged per company with the log on, instead of one entry per record.
 *   'restore' — a backup replaces / recreates the company: nothing else is logged.
 *   'import'  — data merged into the books (Tally XML, JSON, CSV): existing records the import
 *               changed also get an 'import' entry holding their before-data.
 */
export function withEditLogImport<T>(kind: EditLogBatchKind, note: string, fn: () => T): T {
  const outer = scope;
  scope = { kind, note, marked: new Set() };
  try {
    return fn();
  } finally {
    scope = outer;
  }
}

/** Marker text: `Tally XML import "day.xml"`. */
export function importNote(what: string, fileName?: string | null): string {
  return fileName ? `${what} "${fileName}"` : what;
}

/* -------------------------------------------------------- version index */

interface VersionIndex {
  /** store.kindVersion(companyId, 'editLog') the index was built for. */
  kv: number;
  /** recordId → highest version logged. */
  max: Map<string, number>;
}

const versionCache = new WeakMap<TallyStore, Map<string, VersionIndex>>();

function versionIndex(store: TallyStore, companyId: string): VersionIndex {
  let perStore = versionCache.get(store);
  if (!perStore) {
    perStore = new Map();
    versionCache.set(store, perStore);
  }
  const kv = store.kindVersion(companyId, 'editLog');
  let hit = perStore.get(companyId);
  if (!hit || hit.kv !== kv) {
    const max = new Map<string, number>();
    for (const e of store.list(companyId, 'editLog')) {
      const v = e.data.version;
      if (v > (max.get(e.data.recordId) ?? 0)) max.set(e.data.recordId, v);
    }
    hit = { kv, max };
    perStore.set(companyId, hit);
  }
  return hit;
}

/* ------------------------------------------------------------------ hook */

/** Equal JSON content, treating `undefined` like a missing key (the store drops undefined on write). */
export function sameContent(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameContent(a[i], b[i])) return false;
    return true;
  }
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  for (const k in ra) if (ra[k] !== undefined && !sameContent(ra[k], rb[k])) return false;
  for (const k in rb) if (rb[k] !== undefined && ra[k] === undefined) return false;
  return true;
}

/** The before-data kept for a record (a company's Tally XML envelope is bookkeeping, and can be large). */
function beforeOf(kind: Kind, data: unknown): unknown {
  if (kind === 'company' && data && typeof data === 'object' && 'tallySource' in data) {
    const copy = { ...(data as Record<string, unknown>) };
    delete copy.tallySource;
    return copy;
  }
  return data;
}

/** Same content apart from the "altered at" stamp every Accept sets. */
function unchanged(before: unknown, after: unknown): boolean {
  if (sameContent(before, after)) return true;
  const plain = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v) && 'alteredAt' in v;
  if (!plain(before) && !plain(after)) return false;
  const strip = (v: unknown) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return v;
    const copy = { ...(v as Record<string, unknown>) };
    delete copy.alteredAt;
    return copy;
  };
  return sameContent(strip(before), strip(after));
}

function isCancelling(kind: Kind, before: unknown, after: unknown): boolean {
  return (
    kind === 'voucher' &&
    !(before as Partial<Voucher> | null)?.isCancelled &&
    Boolean((after as Partial<Voucher> | null)?.isCancelled)
  );
}

function logRecord(companyId: string, data: EditLog): TallyRecord<'editLog'> {
  return { id: newId(), companyId, kind: 'editLog', data, deleted: false, updatedAt: data.at };
}

/**
 * The store write hook: returns the editLog records for one batch (see the file comment).
 * Cheap when the log is off (one company lookup per company in the batch).
 */
export function editLogHook(records: readonly TallyRecord[], store: TallyStore): TallyRecord[] | void {
  if (!records.length) return;
  // Company state for this batch: on (before OR after the batch — switching it off is logged too)
  // and whether the company itself is being deleted (its records go with it, unlogged).
  const state = new Map<string, { on: boolean; dropping: boolean }>();
  for (const r of records) {
    if (r.kind !== 'company') continue;
    const prev = store.getRow(r.id);
    const was = Boolean(prev && !prev.deleted && editLogEnabled(prev.data as never));
    const now = !r.deleted && editLogEnabled(r.data as never);
    state.set(r.id, { on: was || now, dropping: Boolean(r.deleted) });
  }
  const stateOf = (companyId: string) => {
    let s = state.get(companyId);
    if (!s) {
      s = { on: editLogEnabled(store.get<'company'>(companyId)?.data), dropping: false };
      state.set(companyId, s);
    }
    return s;
  };

  let out: TallyRecord<'editLog'>[] | null = null;
  const added = new Map<string, number>();
  /** Records already seen in this batch (a record written twice compares with its first write). */
  const seen = new Map<string, TallyRecord>();
  const at = new Date().toISOString();
  const user = currentUser;
  const batchCount = scope ? new Map<string, number>() : null;
  if (batchCount) {
    for (const r of records) {
      const c = r.kind === 'company' ? r.id : r.companyId;
      batchCount.set(c, (batchCount.get(c) ?? 0) + 1);
    }
  }
  const dirtyIndex = new Set<string>();

  for (const r of records) {
    const companyId = r.kind === 'company' ? r.id : r.companyId;
    if (r.kind === 'editLog') {
      // Log rows written by the caller (a restore brings its own): rebuild the index next time.
      dirtyIndex.add(companyId);
      continue;
    }
    if (EDIT_LOG_SKIP.has(r.kind)) continue;
    const st = stateOf(companyId);
    if (!st.on || st.dropping) continue;

    if (scope) {
      if (!scope.marked.has(companyId)) {
        scope.marked.add(companyId);
        (out ??= []).push(
          logRecord(companyId, {
            recordId: companyId,
            recordKind: 'company',
            action: 'import',
            version: 0,
            at,
            user,
            before: null,
            note: scope.note,
            count: batchCount?.get(companyId) ?? 0,
          }),
        );
        added.set(companyId, (added.get(companyId) ?? 0) + 1);
      }
      if (scope.kind === 'restore') continue;
    }

    const earlier = seen.get(r.id);
    seen.set(r.id, r);
    const prevRow = earlier ?? store.getRow(r.id);
    const live = prevRow && !prevRow.deleted ? prevRow : undefined;
    if (!live && r.deleted) continue;

    let action: EditLog['action'];
    if (!live) {
      if (scope) continue; // new records of an import: covered by the marker
      action = 'create';
    } else if (r.deleted) {
      action = scope ? 'import' : 'delete';
    } else {
      if (unchanged(live.data, r.data)) continue; // accepted without a change
      action = scope ? 'import' : isCancelling(r.kind, live.data, r.data) ? 'cancel' : 'alter';
    }

    const index = versionIndex(store, companyId);
    const last = index.max.get(r.id) ?? 0;
    const version = live && last === 0 ? 2 : last + 1;
    index.max.set(r.id, version);
    (out ??= []).push(
      logRecord(companyId, {
        recordId: r.id,
        recordKind: r.kind,
        action,
        version,
        at,
        user,
        before: live ? beforeOf(r.kind, live.data) : null,
      }),
    );
    added.set(companyId, (added.get(companyId) ?? 0) + 1);
  }

  // The store bumps the editLog slice version once per new row: keep the patched index valid.
  const perStore = versionCache.get(store);
  if (perStore) {
    for (const [companyId, n] of added) {
      const hit = perStore.get(companyId);
      if (hit && !dirtyIndex.has(companyId)) hit.kv += n;
    }
    for (const companyId of dirtyIndex) perStore.delete(companyId);
  }
  return out ?? undefined;
}

/** Hook the Edit Log into a store's write path (idempotent). */
export function installEditLog(store: TallyStore): void {
  store.setWriteHook(editLogHook);
}

/* ================================================================ queries */

export type LogEntry = TallyRecord<'editLog'>;

const groupCache = new WeakMap<readonly LogEntry[], Map<string, LogEntry[]>>();

/**
 * The company's log grouped by record id (markers — version 0 — under the company id),
 * each list sorted by version then time. Memoised per editLog slice.
 */
export function logByRecord(store: TallyStore, companyId: string): Map<string, LogEntry[]> {
  const list = store.list(companyId, 'editLog');
  let hit = groupCache.get(list);
  if (!hit) {
    hit = new Map();
    for (const e of list) {
      const arr = hit.get(e.data.recordId);
      if (arr) arr.push(e);
      else hit.set(e.data.recordId, [e]);
    }
    for (const arr of hit.values()) {
      if (arr.length > 1)
        arr.sort((a, b) => a.data.version - b.data.version || a.data.at.localeCompare(b.data.at));
    }
    groupCache.set(list, hit);
  }
  return hit;
}

export type VersionAction = EditLog['action'] | 'original';

/** One row of a record's Edit Log (one version). */
export interface VersionRow {
  /** Version number (0 for an import marker). */
  version: number;
  action: VersionAction;
  user: string;
  /** ISO timestamp of the change (null for the original data from before the log). */
  at: string | null;
  /** The record's data in this version (for 'delete': the data that was deleted; null for a marker). */
  data: unknown | null;
  /** This version is the record as it is now. */
  isCurrent: boolean;
  /** Import marker text. */
  note?: string;
  count?: number;
  /** The editLog record behind the row (absent for the synthetic original). */
  entryId?: string;
}

/**
 * The versions of a record, oldest first. `current` is the live record's data (undefined when the
 * record is deleted or unknown). Markers (version 0) are listed where they happened in time.
 */
export function versionsOf(entries: readonly LogEntry[], current: unknown | undefined): VersionRow[] {
  const chain = entries.filter((e) => e.data.version > 0);
  const rows: VersionRow[] = [];
  const first = chain[0];
  if (first && first.data.version > 1 && first.data.before != null) {
    rows.push({
      version: first.data.version - 1,
      action: 'original',
      user: '',
      at: null,
      data: first.data.before,
      isCurrent: false,
    });
  }
  chain.forEach((e, i) => {
    const next = chain[i + 1];
    const isLast = !next;
    const data =
      e.data.action === 'delete'
        ? e.data.before
        : next
          ? next.data.before
          : current !== undefined
            ? current
            : null;
    rows.push({
      version: e.data.version,
      action: e.data.action,
      user: e.data.user,
      at: e.data.at,
      data,
      isCurrent: isLast && current !== undefined && e.data.action !== 'delete',
      entryId: e.id,
    });
  });
  const markers = entries.filter((e) => e.data.version === 0);
  if (markers.length) {
    for (const m of markers) {
      const row: VersionRow = {
        version: 0,
        action: 'import',
        user: m.data.user,
        at: m.data.at,
        data: null,
        isCurrent: false,
        note: m.data.note,
        count: m.data.count,
        entryId: m.id,
      };
      const at = rows.findIndex((r) => r.at !== null && r.at > m.data.at);
      if (at < 0) rows.push(row);
      else rows.splice(at, 0, row);
    }
  }
  return rows;
}

/** Summary of one logged record (Voucher / Master Edit Log lists). */
export interface LoggedRecord {
  recordId: string;
  kind: Kind;
  /** Logged changes (entries, markers excluded). */
  changes: number;
  /** Highest version. */
  versions: number;
  lastAction: EditLog['action'];
  lastUser: string;
  lastAt: string;
  deleted: boolean;
  /** The record's latest data: current, or as it was when deleted. */
  data: unknown;
}

/** Every record with at least one logged change (markers excluded), in the log of one company. */
export function loggedRecords(
  store: TallyStore,
  companyId: string,
  kinds?: ReadonlySet<Kind>,
): LoggedRecord[] {
  const out: LoggedRecord[] = [];
  for (const [recordId, entries] of logByRecord(store, companyId)) {
    const chain = entries.filter((e) => e.data.version > 0);
    const last = chain[chain.length - 1];
    if (!last) continue;
    if (kinds && !kinds.has(last.data.recordKind)) continue;
    const live = store.get(recordId);
    const deleted = !live;
    const data = live ? live.data : last.data.before;
    if (data == null) continue;
    out.push({
      recordId,
      kind: last.data.recordKind,
      changes: chain.length,
      versions: last.data.version,
      lastAction: last.data.action,
      lastUser: last.data.user,
      lastAt: last.data.at,
      deleted,
      data,
    });
  }
  return out;
}

/* ------------------------------------------------------------- compare */

/** Top-level fields whose values differ between two versions (bookkeeping fields ignored). */
export function changedFields(a: unknown, b: unknown): Set<string> {
  const out = new Set<string>();
  const ra = (a ?? {}) as Record<string, unknown>;
  const rb = (b ?? {}) as Record<string, unknown>;
  for (const k of new Set([...Object.keys(ra), ...Object.keys(rb)])) {
    if (EDIT_LOG_IGNORED_FIELDS.has(k)) continue;
    if (!sameContent(ra[k], rb[k])) out.add(k);
  }
  return out;
}

/** Lines (ledger / inventory entries, matched by id) that changed, were removed or were added. */
export function changedLines<T extends { id: string }>(
  version: readonly T[] | undefined,
  current: readonly T[] | undefined,
): { changed: Set<string>; removed: Set<string>; added: T[] } {
  const now = new Map((current ?? []).map((l) => [l.id, l]));
  const changed = new Set<string>();
  const removed = new Set<string>();
  const seen = new Set<string>();
  for (const l of version ?? []) {
    seen.add(l.id);
    const c = now.get(l.id);
    if (!c) removed.add(l.id);
    else if (!sameContent(l, c)) changed.add(l.id);
  }
  const added = (current ?? []).filter((l) => !seen.has(l.id));
  return { changed, removed, added };
}

/** Text for an action, as TallyPrime's Edit Log shows it. */
export const ACTION_LABEL: Record<VersionAction, string> = {
  original: 'Original',
  create: 'Created',
  alter: 'Altered',
  cancel: 'Cancelled',
  delete: 'Deleted',
  import: 'Imported',
};
