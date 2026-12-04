/**
 * Data utilities (pure — no React, no DOM): backup files, JSON / CSV import and
 * export of masters and transactions, id remapping, bank reconciliation helpers
 * and the table serialisers behind Ctrl+E (CSV / Excel / JSON / print).
 *
 * Everything here works on plain records so it can be unit-tested with a
 * memory store (tests/unit/tally-import-export.test.ts).
 */
import type { Books } from '@/lib/tally/engine/books';
import {
  formatAmount,
  formatDate,
  parseAmount,
  parseDateInput,
  round2,
  roundTo,
  todayISO,
} from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { TallyStore } from '@/lib/tally/store/store';
import {
  KINDS,
  type GroupNature,
  type ISODate,
  type Kind,
  type Ledger,
  type StockItem,
  type TallyRecord,
} from '@/lib/tally/types';
import type { ExportTable } from '../../core/export';

/* =========================================================== backup format */

export const BACKUP_FORMAT = 'tally-books-backup';
export const BACKUP_VERSION = 1;

export type BackupScope = 'all' | 'masters' | 'transactions';

export interface BackupCompany {
  id: string;
  name: string;
  /** The company record first, then masters, then vouchers. */
  records: TallyRecord[];
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  scope: BackupScope;
  createdAt: string;
  /** Application / brand that wrote the file. */
  source?: string;
  /** Transactions exports: the voucher period included. */
  period?: { from: ISODate; to: ISODate };
  companies: BackupCompany[];
}

/** Masters in dependency order (parents before children where it matters). */
export const MASTER_ORDER: Kind[] = [
  'group',
  'currency',
  'voucherType',
  'costCategory',
  'costCentre',
  'ledger',
  'unit',
  'stockGroup',
  'stockCategory',
  'godown',
  'stockItem',
  'budget',
  'scenario',
  'employeeGroup',
  'attendanceType',
  'payHead',
  'employee',
  'gstPortal',
  'tdsNature',
  'tcsNature',
  'securityRole',
  'securityUser',
  'editLog',
];

/** Only the portable part of a record (no sync bookkeeping). */
export function cleanRecord<K extends Kind>(r: TallyRecord<K>): TallyRecord<K> {
  return {
    id: r.id,
    companyId: r.kind === 'company' ? r.id : r.companyId,
    kind: r.kind,
    data: r.data,
    deleted: false,
    updatedAt: r.updatedAt,
  };
}

/** Live records of a company for a backup / export (company record first). */
export function companyRecords(
  store: TallyStore,
  companyId: string,
  scope: BackupScope = 'all',
  period?: { from: ISODate; to: ISODate },
): TallyRecord[] {
  const company = store.get<'company'>(companyId);
  if (!company) return [];
  const out: TallyRecord[] = [cleanRecord(company)];
  for (const kind of MASTER_ORDER) for (const r of store.list(companyId, kind)) out.push(cleanRecord(r));
  if (scope !== 'masters') {
    const vouchers = [...store.list(companyId, 'voucher')]
      .filter((v) => !period || (v.data.date >= period.from && v.data.date <= period.to))
      .sort((a, b) => (a.data.date < b.data.date ? -1 : a.data.date > b.data.date ? 1 : 0));
    for (const v of vouchers) out.push(cleanRecord(v));
  }
  return out;
}

export function buildBackup(
  store: TallyStore,
  companyIds: string[],
  opts: { scope?: BackupScope; source?: string; period?: { from: ISODate; to: ISODate }; now?: string } = {},
): BackupFile {
  const scope = opts.scope ?? 'all';
  const companies: BackupCompany[] = [];
  for (const id of companyIds) {
    const company = store.get<'company'>(id);
    if (!company) continue;
    companies.push({
      id,
      name: company.data.name,
      records: companyRecords(store, id, scope, scope === 'transactions' ? opts.period : undefined),
    });
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    scope,
    createdAt: opts.now ?? new Date().toISOString(),
    source: opts.source,
    period: scope === 'transactions' ? opts.period : undefined,
    companies,
  };
}

export function serializeBackup(file: BackupFile): string {
  return JSON.stringify(file);
}

/** Characters Windows / macOS refuse in file names → '-'. */
export function safeFileName(s: string): string {
  return (
    s
      .replace(/\.+(?=[\s-]|$)/g, '') // "Pvt. Ltd." → "Pvt Ltd"
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '')
      .slice(0, 80) || 'books'
  );
}

/** "Sharma-Garments-Backup-2026-12-04.json" / "All-Companies-Backup-…". */
export function backupFileName(file: BackupFile, date = todayISO()): string {
  const who = file.companies.length === 1 ? file.companies[0]!.name : 'All Companies';
  const what = file.scope === 'all' ? 'Backup' : file.scope === 'masters' ? 'Masters' : 'Transactions';
  return `${safeFileName(who)}-${what}-${date}.json`;
}

export type Parsed<T> = { ok: true; value: T; warnings: string[] } | { ok: false; error: string };

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const KIND_SET = new Set<string>(KINDS);

/**
 * Read a backup / JSON export. Accepts our backup format and, leniently, a bare
 * array of records. Validates ids, kinds, company membership and the minimum
 * shape of companies, masters and vouchers.
 */
export function parseBackup(text: string): Parsed<BackupFile> {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return { ok: false, error: 'This is not a valid backup file (it is not JSON).' };
  }
  const warnings: string[] = [];
  let file: BackupFile;
  if (Array.isArray(raw)) {
    const byCompany = new Map<string, TallyRecord[]>();
    for (const r of raw as TallyRecord[]) {
      if (!r || typeof r !== 'object') continue;
      const cid = r.kind === 'company' ? r.id : r.companyId;
      if (typeof cid !== 'string') continue;
      const list = byCompany.get(cid) ?? [];
      list.push(r);
      byCompany.set(cid, list);
    }
    file = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      scope: 'all',
      createdAt: '',
      companies: [...byCompany].map(([id, records]) => ({
        id,
        name: String(
          (records.find((r) => r.kind === 'company')?.data as { name?: string } | undefined)?.name ?? '',
        ),
        records,
      })),
    };
  } else if (raw && typeof raw === 'object' && (raw as { format?: unknown }).format === BACKUP_FORMAT) {
    file = raw as BackupFile;
    if (typeof file.version !== 'number' || file.version > BACKUP_VERSION) {
      return {
        ok: false,
        error: 'This backup was made by a newer version of the software and cannot be read here.',
      };
    }
    if (!Array.isArray(file.companies))
      return { ok: false, error: 'The backup file is damaged (no companies).' };
    if (file.scope !== 'masters' && file.scope !== 'transactions') file.scope = 'all';
  } else {
    return { ok: false, error: 'This file is not a backup made by this software.' };
  }

  const seen = new Set<string>();
  const companies: BackupCompany[] = [];
  for (const [ci, c] of file.companies.entries()) {
    if (!c || typeof c !== 'object' || !Array.isArray(c.records)) {
      return { ok: false, error: `Company #${ci + 1} in the file is damaged.` };
    }
    const companyRecord = c.records.find((r) => r && r.kind === 'company');
    if (!companyRecord || typeof companyRecord.id !== 'string') {
      return { ok: false, error: `Company #${ci + 1} in the file has no company details.` };
    }
    const cid = companyRecord.id;
    const cdata = companyRecord.data as unknown as Record<string, unknown> | undefined;
    if (!cdata || typeof cdata.name !== 'string' || !cdata.name.trim()) {
      return { ok: false, error: `Company #${ci + 1} in the file has no name.` };
    }
    if (typeof cdata.fyStart !== 'string' || !ISO_RE.test(cdata.fyStart)) {
      return { ok: false, error: `Company "${cdata.name}" has an invalid financial year.` };
    }
    const records: TallyRecord[] = [];
    let dropped = 0;
    for (const r of c.records) {
      if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id || !KIND_SET.has(r.kind)) {
        dropped++;
        continue;
      }
      if (r.deleted) continue;
      if (!r.data || typeof r.data !== 'object') {
        dropped++;
        continue;
      }
      if (r.kind === 'company' && r.id !== cid) {
        return { ok: false, error: `Company "${cdata.name}" appears twice in the file.` };
      }
      if (r.kind !== 'company' && r.companyId !== cid) {
        return {
          ok: false,
          error: `The file is damaged: a ${r.kind} record does not belong to "${cdata.name}".`,
        };
      }
      if (seen.has(r.id)) return { ok: false, error: 'The file is damaged: the same record appears twice.' };
      seen.add(r.id);
      if (r.kind === 'voucher') {
        const v = r.data as unknown as Record<string, unknown>;
        if (typeof v.date !== 'string' || !ISO_RE.test(v.date)) {
          dropped++;
          continue;
        }
        if (!Array.isArray(v.ledgerEntries)) v.ledgerEntries = [];
        if (!Array.isArray(v.inventoryEntries)) v.inventoryEntries = [];
      } else if (r.kind !== 'company' && r.kind !== 'unit' && r.kind !== 'currency') {
        if (typeof (r.data as { name?: unknown }).name !== 'string') {
          dropped++;
          continue;
        }
      }
      records.push({
        id: r.id,
        companyId: cid,
        kind: r.kind,
        data: r.data,
        deleted: false,
        updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : '',
      });
    }
    if (dropped) warnings.push(`${dropped} damaged record(s) in "${cdata.name}" were skipped.`);
    // Company record first.
    records.sort((a, b) => (a.kind === 'company' ? -1 : b.kind === 'company' ? 1 : 0));
    companies.push({ id: cid, name: cdata.name, records });
  }
  if (companies.length === 0) return { ok: false, error: 'The file contains no company.' };
  return { ok: true, value: { ...file, companies }, warnings };
}

/** Count of records per kind. */
export function countKinds(records: TallyRecord[]): Partial<Record<Kind, number>> {
  const out: Partial<Record<Kind, number>> = {};
  for (const r of records) out[r.kind] = (out[r.kind] ?? 0) + 1;
  return out;
}

export const KIND_LABELS: Record<Kind, string> = {
  company: 'Company',
  group: 'Groups',
  ledger: 'Ledgers',
  voucherType: 'Voucher Types',
  currency: 'Currencies',
  costCategory: 'Cost Categories',
  costCentre: 'Cost Centres',
  stockGroup: 'Stock Groups',
  stockCategory: 'Stock Categories',
  unit: 'Units',
  godown: 'Godowns',
  stockItem: 'Stock Items',
  voucher: 'Vouchers',
  budget: 'Budgets',
  scenario: 'Scenarios',
  employeeGroup: 'Employee Groups',
  employee: 'Employees',
  payHead: 'Pay Heads',
  attendanceType: 'Attendance Types',
  gstPortal: 'GST Portal Returns',
  editLog: 'Edit Log Entries',
  tdsNature: 'TDS Natures of Payment',
  tcsNature: 'TCS Natures of Goods',
  securityRole: 'Security Levels',
  securityUser: 'Users',
};

/* ============================================================ id remapping */

/** Replace every string equal to a mapped id anywhere inside `value`. */
export function deepReplaceIds<T>(value: T, map: ReadonlyMap<string, string>): T {
  if (typeof value === 'string') return (map.get(value) ?? value) as T;
  if (Array.isArray(value)) return value.map((v) => deepReplaceIds(v, map)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = deepReplaceIds(v, map);
    return out as T;
  }
  return value;
}

/**
 * Give every record a fresh id and rewrite all references inside the data
 * (group parents, ledger ids in vouchers, unit ids …). `preset` maps ids that
 * should point at existing records instead.
 */
export function remapIds(
  records: TallyRecord[],
  opts: { companyId?: string; preset?: ReadonlyMap<string, string> } = {},
): { records: TallyRecord[]; idMap: Map<string, string> } {
  const idMap = new Map<string, string>(opts.preset ?? []);
  const company = records.find((r) => r.kind === 'company');
  const newCompanyId = opts.companyId ?? newId();
  if (company) idMap.set(company.id, newCompanyId);
  for (const r of records) if (!idMap.has(r.id)) idMap.set(r.id, newId());
  const out = records.map((r) => {
    const id = idMap.get(r.id)!;
    return {
      id,
      companyId: r.kind === 'company' ? id : newCompanyId,
      kind: r.kind,
      data: deepReplaceIds(r.data, idMap),
      deleted: false,
      updatedAt: r.updatedAt,
    } as TallyRecord;
  });
  return { records: out, idMap };
}

/** A company name not used by `existing` ("X", "X (Restored)", "X (Restored 2)" …). */
export function uniqueCompanyName(name: string, existing: string[], suffix = 'Restored'): string {
  const taken = new Set(existing.map((n) => n.trim().toLowerCase()));
  if (!taken.has(name.trim().toLowerCase())) return name;
  for (let i = 1; ; i++) {
    const candidate = i === 1 ? `${name} (${suffix})` : `${name} (${suffix} ${i})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/** Restore one company from a backup as a NEW company (fresh ids everywhere). */
export function restoreAsNew(
  company: BackupCompany,
  existingNames: string[],
  newName?: string,
): TallyRecord[] {
  const { records } = remapIds(company.records);
  const c = records.find((r) => r.kind === 'company') as TallyRecord<'company'> | undefined;
  if (c) c.data = { ...c.data, name: newName?.trim() || uniqueCompanyName(c.data.name, existingNames) };
  return records;
}

/**
 * True when the books already hold a record with this id under another company or kind.
 * Writing it would move / re-type that record (and, after Save, its cloud copy), so
 * restores and imports that keep ids from a file leave such records out.
 */
export function clashesWithStore(
  store: Pick<TallyStore, 'getRow'>,
  r: Pick<TallyRecord, 'id' | 'kind' | 'companyId'>,
): boolean {
  const prev = store.getRow(r.id);
  if (!prev) return false;
  return prev.kind !== r.kind || prev.companyId !== (r.kind === 'company' ? r.id : r.companyId);
}

/**
 * Restore over an existing company with the same id: every record of the backup
 * (same ids) plus tombstones for records that exist now but not in the backup.
 * Records whose id is used by another company's / kind's record here are skipped.
 */
export function restoreReplace(store: TallyStore, company: BackupCompany): TallyRecord[] {
  const keep = new Set(company.records.map((r) => r.id));
  const own = company.records.filter((r) => !clashesWithStore(store, r));
  if (own.length < company.records.length) {
    console.warn(
      `[tally] restore: ${company.records.length - own.length} record(s) skipped (their ids belong to other records in these books)`,
    );
  }
  const out: TallyRecord[] = own.map((r) => ({ ...r, deleted: false }));
  for (const kind of KINDS) {
    if (kind === 'company') continue;
    for (const r of store.list(company.id, kind)) {
      if (!keep.has(r.id)) out.push({ ...cleanRecord(r), deleted: true });
    }
  }
  return out;
}

/* ================================================================== merge */

export interface MergeResult {
  records: TallyRecord[];
  /** New records per kind. */
  created: Partial<Record<Kind, number>>;
  /** Masters that already existed (matched by name) and vouchers already present. */
  matched: number;
  warnings: string[];
}

function masterKey(kind: Kind, data: unknown): string {
  const d = data as { name?: string; symbol?: string; formalName?: string };
  return String(d.name ?? d.symbol ?? d.formalName ?? '')
    .trim()
    .toLowerCase();
}

/**
 * Merge records from another company (a JSON export / backup) into `companyId`:
 * masters are matched by name (existing ones are reused, not changed), new
 * masters and vouchers get fresh ids, and every reference is rewritten.
 * Vouchers with the same type, number and date as an existing one are skipped.
 */
export function mergeIntoCompany(store: TallyStore, companyId: string, incoming: TallyRecord[]): MergeResult {
  const preset = new Map<string, string>();
  const incomingCompany = incoming.find((r) => r.kind === 'company');
  if (incomingCompany) preset.set(incomingCompany.id, companyId);
  const take: TallyRecord[] = [];
  let matched = 0;
  const warnings: string[] = [];

  for (const kind of MASTER_ORDER) {
    const existing = new Map<string, string>();
    for (const r of store.list(companyId, kind)) existing.set(masterKey(kind, r.data), r.id);
    for (const r of incoming) {
      if (r.kind !== kind) continue;
      const key = masterKey(kind, r.data);
      const hit = key ? existing.get(key) : undefined;
      if (hit) {
        preset.set(r.id, hit);
        matched++;
      } else {
        take.push(r);
        if (key) existing.set(key, r.id);
      }
    }
  }

  // Vouchers: skip ones already in the books (same type name + number + date).
  const vtName = new Map<string, string>();
  for (const vt of store.list(companyId, 'voucherType')) vtName.set(vt.id, vt.data.name.toLowerCase());
  for (const r of incoming)
    if (r.kind === 'voucherType')
      vtName.set(r.id, String((r.data as { name?: string }).name ?? '').toLowerCase());
  const vkey = (d: { voucherTypeId: string; number: string; date: string }) =>
    `${vtName.get(d.voucherTypeId) ?? d.voucherTypeId}|${d.number}|${d.date}`;
  const existingVouchers = new Set(store.list(companyId, 'voucher').map((v) => vkey(v.data)));
  // Vouchers before the books beginning date would post only their balance-sheet side.
  const booksFrom = store.get<'company'>(companyId)?.data.booksFrom ?? '';
  let early = 0;
  for (const r of incoming) {
    if (r.kind !== 'voucher') continue;
    const d = r.data as { voucherTypeId: string; number: string; date: string };
    if (d.number && existingVouchers.has(vkey(d))) {
      matched++;
      continue;
    }
    if (booksFrom && d.date < booksFrom) {
      early++;
      continue;
    }
    take.push(r);
  }
  if (early)
    warnings.push(
      `${early} voucher(s) dated before the books beginning date (${formatDate(booksFrom)}) were skipped.`,
    );

  const { records } = remapIds(take, { companyId, preset });
  // remapIds would add a company record only if one was passed; we never pass it.
  const created = countKinds(records);
  const known = new Set<string>([...records.map((r) => r.id), ...preset.values()]);
  for (const kind of KINDS)
    if (kind !== 'company') for (const r of store.list(companyId, kind)) known.add(r.id);
  let dangling = 0;
  for (const r of records) {
    if (r.kind !== 'voucher') continue;
    const v = r.data as { ledgerEntries: { ledgerId: string }[]; voucherTypeId: string };
    if (!known.has(v.voucherTypeId) || v.ledgerEntries.some((e) => !known.has(e.ledgerId))) dangling++;
  }
  if (dangling)
    warnings.push(`${dangling} voucher(s) refer to ledgers or voucher types that are not in the file.`);
  return { records, created, matched, warnings };
}

/* ==================================================================== CSV */

type Cell = string | number | null | undefined;

/**
 * Spreadsheet formula injection: a TEXT cell starting with = + - @ tab or CR (a name or
 * narration from an imported file, say `=HYPERLINK(…)`) would run as a formula when the
 * export is opened in Excel. Such cells get a leading apostrophe, so they stay text. Real
 * numbers, and strings that are only a number ("-1,234.50"), are left alone.
 */
const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^[+-]?(\d[\d,]*)?(\.\d+)?$/;
export function neutraliseFormula(s: string): string {
  return FORMULA_START.test(s) && !PLAIN_NUMBER.test(s) ? `'${s}` : s;
}
/** A cell neutralised by neutraliseFormula (parseCsv restores it, so our own files round-trip). */
const NEUTRALISED = /^'[=+\-@\t\r]/;

function csvCell(v: Cell): string {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'number' ? String(v) : neutraliseFormula(v);
  return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** RFC 4180 CSV (CRLF line ends). */
export function toCsv(rows: Cell[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/**
 * Parse CSV (quoted fields, doubled quotes, CRLF / LF / CR, BOM). The delimiter
 * is detected from the first line (comma, semicolon or tab). Blank lines are dropped.
 */
export function parseCsv(text: string): string[][] {
  const s = text.replace(/^﻿/, '');
  const firstLine = s.slice(0, Math.max(0, s.search(/\r|\n/)) || s.length);
  const count = (ch: string) => firstLine.split(ch).length - 1;
  const delim = [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0]!;
  const d = count(delim) > 0 ? delim : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let i = 0;
  while (i < s.length) {
    const ch = s[i]!;
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      cell += ch;
      i++;
      continue;
    }
    if (ch === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
      i++;
      continue;
    }
    if (ch === d) {
      row.push(cell);
      cell = '';
      i++;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += ch === '\r' && s[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    cell += ch;
    i++;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows
    .filter((r) => r.some((c) => c.trim() !== ''))
    .map((r) =>
      r.some((c) => NEUTRALISED.test(c)) ? r.map((c) => (NEUTRALISED.test(c) ? c.slice(1) : c)) : r,
    );
}

/** Map header names (case/space-insensitive, with synonyms) to column indexes. */
function headerIndex(header: string[], spec: Record<string, string[]>): Record<string, number> {
  const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9%]+/g, '');
  const cols = header.map(norm);
  const out: Record<string, number> = {};
  for (const [field, names] of Object.entries(spec)) {
    const idx = cols.findIndex((c) => names.some((n) => norm(n) === c));
    if (idx >= 0) out[field] = idx;
  }
  return out;
}

const yes = (s: string) => /^(y|yes|true|1)$/i.test(s.trim());

export interface CsvImportResult {
  records: TallyRecord[];
  created: number;
  updated: number;
  skipped: number;
  /** Extra masters created on the way (groups, units, categories). */
  extra: number;
  warnings: string[];
}

/* ------------------------------------------------------------- ledgers CSV */

export const LEDGER_CSV_COLUMNS = [
  'Name',
  'Under',
  'Opening Balance',
  'Dr/Cr',
  'Alias',
  'Mailing Name',
  'Address',
  'State',
  'Country',
  'Pincode',
  'Phone',
  'E-mail',
  'PAN',
  'GSTIN',
  'GST Registration Type',
  'Maintain Bill-wise',
  'Credit Period (Days)',
  'Bank Account No.',
  'IFSC Code',
  'Bank Name',
] as const;

const LEDGER_SPEC: Record<string, string[]> = {
  name: ['Name', 'Ledger Name', 'Ledger', 'Account Name', 'Party Name'],
  under: ['Under', 'Group', 'Parent', 'Group Name', 'Under Group'],
  opening: ['Opening Balance', 'Opening', 'Opening Bal', 'Balance'],
  drcr: ['Dr/Cr', 'DrCr', 'Type', 'Side', 'Dr Cr'],
  alias: ['Alias'],
  mailingName: ['Mailing Name'],
  address: ['Address', 'Address 1'],
  state: ['State'],
  country: ['Country'],
  pincode: ['Pincode', 'PIN', 'Pin Code', 'Postal Code'],
  phone: ['Phone', 'Mobile', 'Telephone', 'Contact Number'],
  email: ['E-mail', 'Email'],
  pan: ['PAN', 'PAN/IT No', 'PAN No'],
  gstin: ['GSTIN', 'GSTIN/UIN', 'GST No', 'GST Number'],
  gstType: ['GST Registration Type', 'Registration Type'],
  billWise: ['Maintain Bill-wise', 'Bill-wise', 'Billwise', 'Maintain balances bill-by-bill'],
  creditDays: ['Credit Period (Days)', 'Credit Period', 'Credit Days'],
  accountNo: ['Bank Account No.', 'Account No', 'A/c No', 'Account Number'],
  ifsc: ['IFSC Code', 'IFSC'],
  bankName: ['Bank Name'],
};

const GST_TYPES: Record<string, Ledger['gstRegistrationType']> = {
  regular: 'regular',
  composition: 'composition',
  unregistered: 'unregistered',
  consumer: 'consumer',
  sez: 'sez',
  overseas: 'overseas',
};

/** Ledgers of a company as CSV rows in the template layout (header first). */
export function ledgersToCsvRows(store: TallyStore, companyId: string): Cell[][] {
  const groups = new Map(store.list(companyId, 'group').map((g) => [g.id, g.data.name]));
  const rows: Cell[][] = [[...LEDGER_CSV_COLUMNS]];
  const ledgers = [...store.list(companyId, 'ledger')].sort((a, b) => a.data.name.localeCompare(b.data.name));
  for (const { data: l } of ledgers) {
    if (l.special === 'profit-loss') continue;
    rows.push([
      l.name,
      l.groupId ? (groups.get(l.groupId) ?? '') : 'Primary',
      l.openingBalance ? Math.abs(round2(l.openingBalance)) : '',
      l.openingBalance ? (l.openingBalance < 0 ? 'Cr' : 'Dr') : '',
      l.alias ?? '',
      l.mailingName ?? '',
      l.address ?? '',
      l.state ?? '',
      l.country ?? '',
      l.pincode ?? '',
      l.phone ?? '',
      l.email ?? '',
      l.pan ?? '',
      l.gstin ?? '',
      l.gstRegistrationType ?? '',
      l.billWise ? 'Yes' : 'No',
      l.creditPeriodDays ?? '',
      l.bank?.accountNo ?? '',
      l.bank?.ifsc ?? '',
      l.bank?.bankName ?? '',
    ]);
  }
  return rows;
}

/** Template with one example row. */
export function ledgerCsvTemplate(): string {
  return toCsv([
    [...LEDGER_CSV_COLUMNS],
    [
      'Sharma Textiles',
      'Sundry Debtors',
      25000,
      'Dr',
      '',
      'Sharma Textiles',
      '12 MG Road, Surat',
      'Gujarat',
      'India',
      '395003',
      '9800000000',
      'accounts@example.com',
      'ABCDE1234F',
      '24ABCDE1234F1Z5',
      'Regular',
      'Yes',
      30,
      '',
      '',
      '',
    ],
    [
      'HDFC Bank Current A/c',
      'Bank Accounts',
      150000,
      'Dr',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      'No',
      '',
      '50100012345678',
      'HDFC0001234',
      'HDFC Bank',
    ],
  ]);
}

function natureFinder(store: TallyStore, companyId: string) {
  const groups = new Map(store.list(companyId, 'group').map((g) => [g.id, g]));
  return (groupId: string | null): GroupNature | undefined => {
    let g = groupId ? groups.get(groupId) : undefined;
    const seen = new Set<string>();
    while (g && g.data.parentId && !seen.has(g.id)) {
      seen.add(g.id);
      g = groups.get(g.data.parentId);
    }
    return g?.data.nature;
  };
}

/** Create / update ledgers from CSV rows (first row = header). */
export function importLedgerRows(store: TallyStore, companyId: string, rows: string[][]): CsvImportResult {
  const result: CsvImportResult = { records: [], created: 0, updated: 0, skipped: 0, extra: 0, warnings: [] };
  if (rows.length < 2) {
    result.warnings.push('The file has no ledger rows.');
    return result;
  }
  const h = headerIndex(rows[0]!, LEDGER_SPEC);
  if (h.name === undefined || h.under === undefined) {
    result.warnings.push('The first row must be the header with at least "Name" and "Under" columns.');
    return result;
  }
  const groupByName = new Map<string, string>();
  for (const g of store.list(companyId, 'group')) {
    groupByName.set(g.data.name.toLowerCase(), g.id);
    if (g.data.alias) groupByName.set(g.data.alias.toLowerCase(), g.id);
  }
  const ledgerByName = new Map(store.list(companyId, 'ledger').map((l) => [l.data.name.toLowerCase(), l]));
  const nature = natureFinder(store, companyId);
  const company = store.get<'company'>(companyId);
  const partyGroups = groupsUnder(store, companyId, /^sundry (debtors|creditors)$/i);
  const seen = new Set<string>();
  const get = (row: string[], f: string) => (h[f] !== undefined ? (row[h[f]!] ?? '').trim() : '');

  rows.slice(1).forEach((row, i) => {
    const line = i + 2;
    const name = get(row, 'name');
    if (!name) {
      result.skipped++;
      result.warnings.push(`Row ${line}: no ledger name — skipped.`);
      return;
    }
    const key = name.toLowerCase();
    if (seen.has(key)) {
      result.skipped++;
      result.warnings.push(`Row ${line}: "${name}" appears twice in the file — skipped.`);
      return;
    }
    seen.add(key);
    const underName = get(row, 'under');
    const groupId = /^primary$/i.test(underName)
      ? null
      : (groupByName.get(underName.toLowerCase()) ?? undefined);
    const existing = ledgerByName.get(key);
    if (groupId === undefined && !existing) {
      result.skipped++;
      result.warnings.push(`Row ${line}: group "${underName || '(blank)'}" not found — "${name}" skipped.`);
      return;
    }
    const effectiveGroup = groupId === undefined ? (existing?.data.groupId ?? null) : groupId;
    const nat = nature(effectiveGroup);
    const openingText = get(row, 'opening');
    let opening: number | undefined;
    if (openingText) {
      const v = parseAmount(openingText);
      if (v === null) {
        result.warnings.push(`Row ${line}: opening balance "${openingText}" is not a number — ignored.`);
      } else {
        const side = get(row, 'drcr').toLowerCase();
        const explicit = /\b(dr|cr)\.?$/i.test(openingText);
        let signed = v;
        if (!explicit) {
          const cr = side ? side.startsWith('c') : nat === 'liabilities' || nat === 'income';
          signed = cr ? -Math.abs(v) : Math.abs(v);
        }
        opening = round2(signed);
      }
    }
    const isParty = effectiveGroup ? partyGroups.has(effectiveGroup) : false;
    const text = (f: string) => get(row, f) || undefined;
    const gstType = GST_TYPES[get(row, 'gstType').toLowerCase().split(/[\s/]/)[0] ?? ''];
    const bankAcc = text('accountNo');
    const patch: Partial<Ledger> = {
      ...(groupId !== undefined ? { groupId } : {}),
      ...(opening !== undefined ? { openingBalance: opening } : {}),
      ...(text('alias') ? { alias: text('alias') } : {}),
      ...(text('mailingName') ? { mailingName: text('mailingName') } : {}),
      ...(text('address') ? { address: get(row, 'address').replace(/\s*\|\s*/g, '\n') } : {}),
      ...(text('state') ? { state: text('state') } : {}),
      ...(text('country') ? { country: text('country') } : {}),
      ...(text('pincode') ? { pincode: text('pincode') } : {}),
      ...(text('phone') ? { phone: text('phone') } : {}),
      ...(text('email') ? { email: text('email') } : {}),
      ...(text('pan') ? { pan: get(row, 'pan').toUpperCase() } : {}),
      ...(text('gstin') ? { gstin: get(row, 'gstin').toUpperCase() } : {}),
      ...(gstType ? { gstRegistrationType: gstType } : {}),
      ...(text('billWise') ? { billWise: yes(get(row, 'billWise')) } : {}),
      ...(text('creditDays') && Number.isFinite(Number(get(row, 'creditDays')))
        ? { creditPeriodDays: Number(get(row, 'creditDays')) }
        : {}),
    };
    if (bankAcc || text('ifsc') || text('bankName')) {
      patch.bank = {
        ...(existing?.data.bank ?? {}),
        ...(bankAcc ? { accountNo: bankAcc } : {}),
        ...(text('ifsc') ? { ifsc: get(row, 'ifsc').toUpperCase() } : {}),
        ...(text('bankName') ? { bankName: text('bankName') } : {}),
      };
    }
    if (existing) {
      result.records.push({ ...cleanRecord(existing), data: { ...existing.data, ...patch } });
      result.updated++;
    } else {
      const data: Ledger = {
        name,
        groupId: groupId ?? null,
        openingBalance: 0,
        billWise: isParty && Boolean(company?.data.features.billWise),
        inventoryAffected: false,
        costCentresApplicable: false,
        ...patch,
      };
      result.records.push({ id: newId(), companyId, kind: 'ledger', data, deleted: false, updatedAt: '' });
      result.created++;
    }
  });
  return result;
}

/** Ids of groups whose name matches `re`, plus all their sub-groups. */
function groupsUnder(store: TallyStore, companyId: string, re: RegExp): Set<string> {
  const groups = store.list(companyId, 'group');
  const out = new Set(groups.filter((g) => re.test(g.data.name)).map((g) => g.id));
  for (let grew = true; grew;) {
    grew = false;
    for (const g of groups) {
      if (!out.has(g.id) && g.data.parentId && out.has(g.data.parentId)) {
        out.add(g.id);
        grew = true;
      }
    }
  }
  return out;
}

/* --------------------------------------------------------- stock items CSV */

export const STOCK_ITEM_CSV_COLUMNS = [
  'Name',
  'Under',
  'Category',
  'Units',
  'Alias',
  'Part No.',
  'Description',
  'HSN/SAC',
  'GST Rate (%)',
  'Taxability',
  'Opening Quantity',
  'Opening Rate',
  'Opening Value',
  'Reorder Level',
  'MRP',
] as const;

const ITEM_SPEC: Record<string, string[]> = {
  name: ['Name', 'Item Name', 'Stock Item', 'Item', 'Product'],
  under: ['Under', 'Stock Group', 'Group'],
  category: ['Category', 'Stock Category'],
  unit: ['Units', 'Unit', 'UOM', 'Base Unit'],
  alias: ['Alias'],
  partNo: ['Part No.', 'Part No', 'Part Number', 'SKU'],
  description: ['Description'],
  hsn: ['HSN/SAC', 'HSN', 'HSN Code', 'SAC'],
  gstRate: ['GST Rate (%)', 'GST Rate', 'GST %', 'Tax Rate', 'Rate of Tax'],
  taxability: ['Taxability', 'Taxability Type'],
  qty: ['Opening Quantity', 'Opening Qty', 'Qty', 'Quantity'],
  rate: ['Opening Rate', 'Rate'],
  value: ['Opening Value', 'Value', 'Amount'],
  reorder: ['Reorder Level'],
  mrp: ['MRP'],
};

export function stockItemsToCsvRows(store: TallyStore, companyId: string): Cell[][] {
  const groups = new Map(store.list(companyId, 'stockGroup').map((g) => [g.id, g.data.name]));
  const cats = new Map(store.list(companyId, 'stockCategory').map((g) => [g.id, g.data.name]));
  const units = new Map(store.list(companyId, 'unit').map((u) => [u.id, u.data.symbol]));
  const rows: Cell[][] = [[...STOCK_ITEM_CSV_COLUMNS]];
  const items = [...store.list(companyId, 'stockItem')].sort((a, b) =>
    a.data.name.localeCompare(b.data.name),
  );
  for (const { data: s } of items) {
    rows.push([
      s.name,
      s.groupId ? (groups.get(s.groupId) ?? '') : 'Primary',
      s.categoryId ? (cats.get(s.categoryId) ?? '') : '',
      s.unitId ? (units.get(s.unitId) ?? '') : '',
      s.alias ?? '',
      s.partNo ?? '',
      s.description ?? '',
      s.hsn ?? '',
      s.gstRate ?? '',
      s.taxability ?? '',
      s.openingQty || '',
      s.openingRate || '',
      s.openingValue || '',
      s.reorderLevel ?? '',
      s.mrp ?? '',
    ]);
  }
  return rows;
}

export function stockItemCsvTemplate(): string {
  return toCsv([
    [...STOCK_ITEM_CSV_COLUMNS],
    [
      'Cotton Shirt - Blue M',
      'Shirts',
      'Men',
      'Pcs',
      '',
      'SH-BL-M',
      'Blue cotton shirt, size M',
      '6205',
      5,
      'Taxable',
      120,
      350,
      42000,
      20,
      999,
    ],
    ['Denim Fabric', 'Fabric', '', 'Mtr', '', '', '', '5209', 5, 'Taxable', 500, 180, '', '', ''],
  ]);
}

const TAXABILITY: Record<string, StockItem['taxability']> = {
  taxable: 'taxable',
  exempt: 'exempt',
  nilrated: 'nil-rated',
  'nil-rated': 'nil-rated',
  nongst: 'non-gst',
  'non-gst': 'non-gst',
};

/** Create / update stock items from CSV rows; missing stock groups, categories and units are created. */
export function importStockItemRows(store: TallyStore, companyId: string, rows: string[][]): CsvImportResult {
  const result: CsvImportResult = { records: [], created: 0, updated: 0, skipped: 0, extra: 0, warnings: [] };
  if (rows.length < 2) {
    result.warnings.push('The file has no stock item rows.');
    return result;
  }
  const h = headerIndex(rows[0]!, ITEM_SPEC);
  if (h.name === undefined) {
    result.warnings.push('The first row must be the header with at least a "Name" column.');
    return result;
  }
  const byName = <K extends 'stockGroup' | 'stockCategory'>(kind: K) =>
    new Map(store.list(companyId, kind).map((r) => [r.data.name.toLowerCase(), r.id]));
  const groups = byName('stockGroup');
  const cats = byName('stockCategory');
  const units = new Map(store.list(companyId, 'unit').map((u) => [u.data.symbol.toLowerCase(), u.id]));
  const items = new Map(store.list(companyId, 'stockItem').map((s) => [s.data.name.toLowerCase(), s]));
  const seen = new Set<string>();
  const get = (row: string[], f: string) => (h[f] !== undefined ? (row[h[f]!] ?? '').trim() : '');
  const num = (s: string) => {
    if (!s) return undefined;
    const v = parseAmount(s.replace(/%$/, ''));
    return v === null ? undefined : v;
  };

  const ensure = (
    map: Map<string, string>,
    name: string,
    make: (id: string) => TallyRecord,
  ): string | null => {
    if (!name || /^primary$/i.test(name)) return null;
    const hit = map.get(name.toLowerCase());
    if (hit) return hit;
    const id = newId();
    map.set(name.toLowerCase(), id);
    result.records.push(make(id));
    result.extra++;
    return id;
  };

  rows.slice(1).forEach((row, i) => {
    const line = i + 2;
    const name = get(row, 'name');
    if (!name) {
      result.skipped++;
      result.warnings.push(`Row ${line}: no item name — skipped.`);
      return;
    }
    const key = name.toLowerCase();
    if (seen.has(key)) {
      result.skipped++;
      result.warnings.push(`Row ${line}: "${name}" appears twice in the file — skipped.`);
      return;
    }
    seen.add(key);
    const groupName = get(row, 'under');
    const groupId = ensure(groups, groupName, (id) => ({
      id,
      companyId,
      kind: 'stockGroup',
      data: { name: groupName, parentId: null, addQuantities: true },
      deleted: false,
      updatedAt: '',
    }));
    const catName = get(row, 'category');
    const categoryId = ensure(cats, catName, (id) => ({
      id,
      companyId,
      kind: 'stockCategory',
      data: { name: catName, parentId: null },
      deleted: false,
      updatedAt: '',
    }));
    const unitName = get(row, 'unit');
    const unitId = ensure(units, unitName, (id) => ({
      id,
      companyId,
      kind: 'unit',
      data: { type: 'simple', symbol: unitName, formalName: unitName, decimals: 0 },
      deleted: false,
      updatedAt: '',
    }));
    const qty = num(get(row, 'qty'));
    let rate = num(get(row, 'rate'));
    let value = num(get(row, 'value'));
    if (qty && rate !== undefined && value === undefined) value = round2(qty * rate);
    if (qty && value !== undefined && rate === undefined) rate = roundTo(value / qty, 4);
    const gstRate = num(get(row, 'gstRate'));
    const tax = TAXABILITY[get(row, 'taxability').toLowerCase().replace(/\s+/g, '')];
    const text = (f: string) => get(row, f) || undefined;
    const patch: Partial<StockItem> = {
      ...(groupName ? { groupId } : {}),
      ...(catName ? { categoryId } : {}),
      ...(unitName ? { unitId } : {}),
      ...(text('alias') ? { alias: text('alias') } : {}),
      ...(text('partNo') ? { partNo: text('partNo') } : {}),
      ...(text('description') ? { description: text('description') } : {}),
      ...(text('hsn') ? { hsn: text('hsn') } : {}),
      ...(gstRate !== undefined ? { gstRate, gstApplicable: true } : {}),
      ...(tax ? { taxability: tax } : {}),
      ...(qty !== undefined ? { openingQty: qty } : {}),
      ...(rate !== undefined ? { openingRate: rate } : {}),
      ...(value !== undefined ? { openingValue: value } : {}),
      ...(num(get(row, 'reorder')) !== undefined ? { reorderLevel: num(get(row, 'reorder')) } : {}),
      ...(num(get(row, 'mrp')) !== undefined ? { mrp: num(get(row, 'mrp')) } : {}),
    };
    const existing = items.get(key);
    if (existing) {
      result.records.push({ ...cleanRecord(existing), data: { ...existing.data, ...patch } });
      result.updated++;
    } else {
      const data: StockItem = {
        name,
        groupId: groupId ?? null,
        categoryId: categoryId ?? null,
        unitId: unitId ?? null,
        gstApplicable: gstRate !== undefined,
        costingMethod: 'avg',
        marketValuation: 'avg-price',
        openingQty: 0,
        openingRate: 0,
        openingValue: 0,
        ...patch,
      };
      result.records.push({ id: newId(), companyId, kind: 'stockItem', data, deleted: false, updatedAt: '' });
      result.created++;
    }
  });
  return result;
}

/* -------------------------------------------------------- transactions CSV */

export const VOUCHER_CSV_COLUMNS = [
  'Date',
  'Voucher Type',
  'Voucher No.',
  'Reference',
  'Party',
  'Ledger',
  'Debit',
  'Credit',
  'Stock Item',
  'Quantity',
  'Rate',
  'Value',
  'Narration',
] as const;

/** One row per ledger line (and per item line) of every voucher in the period. */
export function vouchersToCsvRows(books: Books, from: ISODate, to: ISODate): Cell[][] {
  const rows: Cell[][] = [[...VOUCHER_CSV_COLUMNS]];
  for (const v of books.vouchersIn(from, to)) {
    const d = v.data;
    const head = [d.date, books.voucherTypeName(v), d.number, d.reference ?? '', books.particularsOf(v)];
    for (const e of d.ledgerEntries) {
      rows.push([
        ...head,
        books.ledgers.get(e.ledgerId)?.data.name ?? '',
        e.amount > 0 ? round2(e.amount) : '',
        e.amount < 0 ? round2(-e.amount) : '',
        '',
        '',
        '',
        '',
        e.narration || d.narration || '',
      ]);
    }
    for (const e of d.inventoryEntries) {
      rows.push([
        ...head,
        '',
        '',
        '',
        books.stockItems.get(e.stockItemId)?.data.name ?? '',
        e.inward ? e.qty : -e.qty,
        e.rate,
        round2(e.amount),
        d.narration ?? '',
      ]);
    }
  }
  return rows;
}

/* ===================================================== bank reconciliation */

export interface BankLine {
  /** `${voucherId}:${entryId}` */
  key: string;
  voucherId: string;
  entryId: string;
  date: ISODate;
  /** +Dr (deposit) / −Cr (withdrawal) in the company's books. */
  amount: number;
  particulars: string;
  vchType: string;
  vchNo: string;
  transactionType: string;
  instrumentNo: string;
  instrumentDate: ISODate | null;
  bankDate: ISODate | null;
}

/** Ledgers that can be reconciled: under Bank Accounts or Bank OD A/c. */
export function bankLedgers(books: Books) {
  return [...books.ledgers.values()]
    .filter((l) => books.ledgerUnder(l.id, 'Bank Accounts') || books.ledgerUnder(l.id, 'Bank OD A/c'))
    .sort((a, b) => a.data.name.localeCompare(b.data.name));
}

const TT_LABEL: Record<string, string> = {
  cheque: 'Cheque',
  'e-fund-transfer': 'e-Fund Transfer',
  cash: 'Cash',
  others: 'Others',
};

/** Every line posted to a bank ledger (date order). */
export function bankLines(books: Books, ledgerId: string): BankLine[] {
  const out: BankLine[] = [];
  const done = new Set<string>();
  for (const p of books.ledgerPostings(ledgerId)) {
    if (done.has(p.voucherId)) continue;
    done.add(p.voucherId);
    const v = books.voucherById.get(p.voucherId);
    if (!v) continue;
    // Particulars: the other side of the entry (first opposite ledger), like Tally.
    const opposite = v.data.ledgerEntries.find((x) => x.ledgerId !== ledgerId);
    const particulars =
      (opposite ? books.ledgers.get(opposite.ledgerId)?.data.name : undefined) ?? books.particularsOf(v);
    for (const e of v.data.ledgerEntries) {
      if (e.ledgerId !== ledgerId || !e.amount) continue;
      out.push({
        key: `${v.id}:${e.id}`,
        voucherId: v.id,
        entryId: e.id,
        date: v.data.date,
        amount: e.amount,
        particulars,
        vchType: books.voucherTypeName(v),
        vchNo: v.data.number,
        transactionType: e.transactionType ? (TT_LABEL[e.transactionType] ?? e.transactionType) : '',
        instrumentNo: e.instrumentNo ?? '',
        instrumentDate: e.instrumentDate ?? null,
        bankDate: e.bankDate ?? null,
      });
    }
  }
  return out;
}

export interface BrsSummary {
  /** Balance as per company books on `asOn` (+Dr / −Cr). */
  books: number;
  /** Deposits (debits) not yet in the bank. */
  notInBankDebit: number;
  /** Payments (credits) not yet cleared by the bank. */
  notInBankCredit: number;
  /** Balance as per bank (+Dr = money in the bank). */
  bank: number;
}

/** Is a line still unreconciled on `asOn`? */
export function isUnreconciled(
  line: Pick<BankLine, 'date' | 'bankDate'>,
  asOn: ISODate,
  bankDate = line.bankDate,
): boolean {
  return line.date <= asOn && (!bankDate || bankDate > asOn);
}

export function brsSummary(
  lines: BankLine[],
  bookBalance: number,
  asOn: ISODate,
  overrides?: ReadonlyMap<string, ISODate | null>,
): BrsSummary {
  let dr = 0;
  let cr = 0;
  for (const l of lines) {
    const bd = overrides?.has(l.key) ? overrides.get(l.key)! : l.bankDate;
    if (!isUnreconciled(l, asOn, bd)) continue;
    if (l.amount > 0) dr += l.amount;
    else cr -= l.amount;
  }
  dr = round2(dr);
  cr = round2(cr);
  return {
    books: round2(bookBalance),
    notInBankDebit: dr,
    notInBankCredit: cr,
    bank: round2(bookBalance - dr + cr),
  };
}

/** Vouchers with the new bank dates written into their ledger entries. */
export function applyBankDates(
  books: Books,
  changes: ReadonlyMap<string, ISODate | null>,
): TallyRecord<'voucher'>[] {
  const byVoucher = new Map<string, Map<string, ISODate | null>>();
  for (const [key, date] of changes) {
    const [vid, eid] = key.split(':') as [string, string];
    const m = byVoucher.get(vid) ?? new Map<string, ISODate | null>();
    m.set(eid, date);
    byVoucher.set(vid, m);
  }
  const out: TallyRecord<'voucher'>[] = [];
  for (const [vid, entries] of byVoucher) {
    const v = books.voucherById.get(vid);
    if (!v) continue;
    out.push({
      ...v,
      data: {
        ...v.data,
        ledgerEntries: v.data.ledgerEntries.map((e) =>
          entries.has(e.id) ? { ...e, bankDate: entries.get(e.id) ?? null } : e,
        ),
      },
    });
  }
  return out;
}

/* ------------------------------------------------------ bank statement CSV */

export interface StatementLine {
  row: number;
  date: ISODate;
  description: string;
  ref: string;
  /** +deposit (credit in the bank's statement) / −withdrawal. */
  amount: number;
}

const STATEMENT_SPEC: Record<string, string[]> = {
  date: ['Value Date', 'Value Dt', 'Txn Date', 'Transaction Date', 'Tran Date', 'Date', 'Posting Date'],
  description: ['Narration', 'Description', 'Particulars', 'Remarks', 'Transaction Remarks', 'Details'],
  ref: [
    'Chq./Ref.No.',
    'Chq/Ref No',
    'Cheque No',
    'Cheque Number',
    'Chq No',
    'Ref No',
    'Reference',
    'Ref No./Cheque No.',
    'Instrument No',
  ],
  withdrawal: [
    'Withdrawal Amt.',
    'Withdrawal Amount',
    'Withdrawal',
    'Withdrawals',
    'Debit',
    'Debit Amount',
    'Dr',
  ],
  deposit: ['Deposit Amt.', 'Deposit Amount', 'Deposit', 'Deposits', 'Credit', 'Credit Amount', 'Cr'],
  amount: ['Amount', 'Transaction Amount'],
  drcr: ['Dr/Cr', 'Cr/Dr', 'Type', 'Debit/Credit'],
};

/** Read a bank statement exported as CSV (finds the header row by its column names). */
export function parseBankStatement(
  rows: string[][],
  reference: ISODate,
): { lines: StatementLine[]; warnings: string[] } {
  const warnings: string[] = [];
  let headerRow = -1;
  let h: Record<string, number> = {};
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const idx = headerIndex(rows[i]!, STATEMENT_SPEC);
    if (
      idx.date !== undefined &&
      (idx.amount !== undefined || idx.withdrawal !== undefined || idx.deposit !== undefined)
    ) {
      headerRow = i;
      h = idx;
      break;
    }
  }
  if (headerRow < 0)
    return {
      lines: [],
      warnings: ['Could not find the header row (Date, Narration, Withdrawal, Deposit …) in the statement.'],
    };
  const lines: StatementLine[] = [];
  const amt = (s: string | undefined) => {
    const t = (s ?? '').replace(/[₹\s]/g, '');
    if (!t) return 0;
    return parseAmount(t) ?? NaN;
  };
  for (let i = headerRow + 1; i < rows.length; i++) {
    const row = rows[i]!;
    const dateText = (row[h.date!] ?? '').trim();
    if (!dateText) continue;
    const date = parseStatementDate(dateText, reference);
    if (!date) continue; // totals / footer rows
    let amount = 0;
    if (h.withdrawal !== undefined || h.deposit !== undefined) {
      const w = h.withdrawal !== undefined ? amt(row[h.withdrawal]) : 0;
      const dpt = h.deposit !== undefined ? amt(row[h.deposit]) : 0;
      if (Number.isNaN(w) || Number.isNaN(dpt)) {
        warnings.push(`Row ${i + 1}: amount is not a number — skipped.`);
        continue;
      }
      amount = round2(Math.abs(dpt) - Math.abs(w));
    } else {
      const a = amt(row[h.amount!]);
      if (Number.isNaN(a)) {
        warnings.push(`Row ${i + 1}: amount is not a number — skipped.`);
        continue;
      }
      const side = h.drcr !== undefined ? (row[h.drcr] ?? '').trim().toLowerCase() : '';
      amount = side.startsWith('d') ? -Math.abs(a) : side.startsWith('c') ? Math.abs(a) : a;
    }
    if (!amount) continue;
    lines.push({
      row: i + 1,
      date,
      description: h.description !== undefined ? (row[h.description] ?? '').trim() : '',
      ref: h.ref !== undefined ? (row[h.ref] ?? '').trim().replace(/^0+(?=\d)/, '') : '',
      amount,
    });
  }
  return { lines, warnings };
}

/** dd/mm/yyyy, dd-mm-yy, dd-Mon-yyyy, yyyy-mm-dd, "01 Apr 2026". */
export function parseStatementDate(text: string, reference: ISODate): ISODate | null {
  const s = text.trim().split(/[ T](?=\d{1,2}:\d{2})/)[0]!;
  const ymd = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (ymd) return parseDateInput(`${ymd[3]}-${ymd[2]}-${ymd[1]}`, reference);
  if (!/^\d{1,2}[\s\-./]+(\d{1,2}|[A-Za-z]{3,})[\s\-./]+\d{2,4}$/.test(s)) return null;
  return parseDateInput(s, reference);
}

export interface StatementMatch {
  line: StatementLine;
  key: string;
}

/**
 * Match statement lines with unreconciled book lines: same amount and direction,
 * statement date not before the voucher date (within 90 days), cheque/ref number
 * preferred, then the nearest date. Each book line is used once.
 */
export function matchStatement(
  lines: StatementLine[],
  book: BankLine[],
): { matches: StatementMatch[]; unmatched: StatementLine[] } {
  const open = book.filter((b) => !b.bankDate);
  const used = new Set<string>();
  const matches: StatementMatch[] = [];
  const unmatched: StatementLine[] = [];
  const dayMs = 86_400_000;
  const days = (a: ISODate, b: ISODate) => (Date.parse(b) - Date.parse(a)) / dayMs;
  for (const line of lines) {
    let best: BankLine | null = null;
    let bestScore = Infinity;
    for (const b of open) {
      if (used.has(b.key) || round2(b.amount) !== round2(line.amount)) continue;
      const gap = days(b.date, line.date);
      if (gap < -3 || gap > 90) continue;
      const refHit = line.ref && b.instrumentNo && b.instrumentNo.replace(/^0+/, '') === line.ref ? 0 : 1000;
      const score = refHit + Math.abs(gap);
      if (score < bestScore) {
        best = b;
        bestScore = score;
      }
    }
    if (best) {
      used.add(best.key);
      matches.push({ line, key: best.key });
    } else unmatched.push(line);
  }
  return { matches, unmatched };
}

/* ============================================ Ctrl+E table serialisers */

/** CSV of a report: title / subtitle lines, a blank line, then the table. */
export function tableToCsv(t: ExportTable): string {
  const rows: Cell[][] = [[t.title]];
  if (t.subtitle) rows.push([t.subtitle]);
  rows.push([]);
  rows.push(t.columns);
  for (const r of t.rows) rows.push(r);
  return toCsv(rows);
}

/** Plain table rows only (header + data) — for sharing / spreadsheets that want a clean grid. */
export function tableToGridCsv(t: ExportTable): string {
  return toCsv([t.columns, ...t.rows]);
}

/** Report as JSON: `{ title, subtitle, columns, rows: [{ <column>: value }] }`. */
export function tableToJson(t: ExportTable): string {
  const keys = t.columns.map((c, i) => c || `Column ${i + 1}`);
  return JSON.stringify(
    {
      title: t.title,
      subtitle: t.subtitle ?? '',
      columns: keys,
      rows: t.rows.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? null]))),
    },
    null,
    2,
  );
}

export function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

/** Excel opens an HTML table saved as .xls (numbers stay numbers). */
export function tableToExcelHtml(t: ExportTable, company?: string): string {
  const cell = (v: string | number | null, tag: 'td' | 'th') => {
    if (typeof v === 'number')
      return `<${tag} style="mso-number-format:'\\#\\,\\#\\#0\\.00';text-align:right">${v}</${tag}>`;
    const text = neutraliseFormula(v ?? '');
    // A formula-looking cell is also formatted as Text, so Excel never evaluates it.
    return text === (v ?? '')
      ? `<${tag}>${escapeHtml(text)}</${tag}>`
      : `<${tag} style="mso-number-format:'\\@'">${escapeHtml(text)}</${tag}>`;
  };
  return [
    '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">',
    '<head><meta charset="utf-8"><!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet>',
    `<x:Name>${escapeHtml(t.title.slice(0, 31))}</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>`,
    '</x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]--></head><body><table border="1">',
    company ? `<tr><th colspan="${t.columns.length}">${escapeHtml(company)}</th></tr>` : '',
    `<tr><th colspan="${t.columns.length}">${escapeHtml(t.title)}</th></tr>`,
    t.subtitle ? `<tr><td colspan="${t.columns.length}">${escapeHtml(t.subtitle)}</td></tr>` : '',
    `<tr>${t.columns.map((c) => cell(c, 'th')).join('')}</tr>`,
    ...t.rows.map((r) => `<tr>${t.columns.map((_, i) => cell(r[i] ?? null, 'td')).join('')}</tr>`),
    '</table></body></html>',
  ].join('\n');
}

/** Stand-alone printable page (Print / Save as PDF). Numbers are printed in Indian format. */
export function tableToPrintHtml(t: ExportTable, company?: string): string {
  const numeric = t.columns.map((_, i) => t.rows.some((r) => typeof r[i] === 'number'));
  const fmt = (v: string | number | null | undefined) =>
    typeof v === 'number' ? formatAmount(v) : escapeHtml(v ?? '');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(t.title)}</title><style>
body{font:12px Arial,Helvetica,sans-serif;color:#000;margin:18px}
h1{font-size:15px;text-align:center;margin:0}h2{font-size:13px;text-align:center;margin:2px 0}
p{text-align:center;margin:0 0 10px}table{width:100%;border-collapse:collapse}
th{border-top:1px solid #000;border-bottom:1px solid #000;text-align:left;padding:3px 4px}
td{padding:2px 4px;vertical-align:top}.r{text-align:right;white-space:nowrap}
@page{margin:12mm}
</style></head><body>
${company ? `<h1>${escapeHtml(company)}</h1>` : ''}<h2>${escapeHtml(t.title)}</h2>${t.subtitle ? `<p>${escapeHtml(t.subtitle)}</p>` : '<p></p>'}
<table><thead><tr>${t.columns.map((c, i) => `<th class="${numeric[i] ? 'r' : ''}">${escapeHtml(c)}</th>`).join('')}</tr></thead><tbody>
${t.rows.map((r) => `<tr>${t.columns.map((_, i) => `<td class="${numeric[i] ? 'r' : ''}">${fmt(r[i])}</td>`).join('')}</tr>`).join('\n')}
</tbody></table></body></html>`;
}

/** "Trial-Balance-2026-12-04.csv". */
export function exportFileName(title: string, ext: string, date = todayISO()): string {
  return `${safeFileName(title)}-${date}.${ext}`;
}

/** Short text summary of a report for chat / e-mail bodies. */
export function tableToText(t: ExportTable, maxRows = 25): string {
  const lines = [t.title, t.subtitle ?? ''].filter(Boolean);
  lines.push('');
  lines.push(t.columns.join(' | '));
  for (const r of t.rows.slice(0, maxRows)) {
    lines.push(r.map((v) => (typeof v === 'number' ? formatAmount(v) : (v ?? ''))).join(' | '));
  }
  if (t.rows.length > maxRows)
    lines.push(`… and ${t.rows.length - maxRows} more line(s) (see the attached file)`);
  return lines.join('\n');
}
