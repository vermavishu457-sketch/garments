/**
 * Backups of TallyVault companies stay encrypted (no React here: Data → Backup and the automatic
 * daily snapshots of export-tools both use it).
 */
import type { TallyStore } from '@/lib/tally/store/store';
import type { LocalRow, TallyRecord } from '@/lib/tally/types';
import type { BackupCompany, BackupFile } from '../utilities/io';

/** Stable 5-digit company number (same rule as Select Company). */
function companyNo(id: string): string {
  return String((parseInt(id.replace(/-/g, '').slice(0, 8), 16) % 90000) + 10000);
}

/** What a backup (or a snapshot list) calls a vault company: its real name is encrypted. */
export const encryptedName = (id: string) => `Encrypted Company ${companyNo(id)} (TallyVault)`;

/** The name to show for a company in a backup list: its own, or the encrypted label for a vault company. */
export function backupCompanyName(store: Pick<TallyStore, 'vault'>, id: string, name: string): string {
  return store.vault.isVaulted(id) || store.vault.isLocked(id) ? encryptedName(id) : name;
}

function asRow(r: TallyRecord): LocalRow {
  return { ...r, companyId: r.kind === 'company' ? r.id : r.companyId, seq: 0, dirty: 0, rev: 0 } as LocalRow;
}

function asRecord(r: LocalRow): TallyRecord {
  return {
    id: r.id,
    companyId: r.companyId,
    kind: r.kind,
    data: r.data,
    deleted: false,
    updatedAt: r.updatedAt,
  };
}

export async function sealBackup(
  store: Pick<TallyStore, 'vault'>,
  file: BackupFile,
  opts: { includeLocked?: boolean } = {},
): Promise<BackupFile> {
  const companies: BackupCompany[] = [];
  for (const c of file.companies) {
    if (!store.vault.isVaulted(c.id)) {
      companies.push(c);
      continue;
    }
    const sealed = await store.vault.sealRows(c.records.map(asRow));
    companies.push({ id: c.id, name: encryptedName(c.id), records: sealed.map(asRecord) });
  }
  if (opts.includeLocked) {
    for (const id of store.vault.lockedCompanies()) {
      if (companies.some((c) => c.id === id)) continue;
      const rows = store.vault.parkedRows(id).filter((r) => !r.deleted);
      rows.sort((a, b) => (a.kind === 'company' ? -1 : b.kind === 'company' ? 1 : 0));
      companies.push({ id, name: encryptedName(id), records: rows.map(asRecord) });
    }
  }
  return { ...file, companies };
}
