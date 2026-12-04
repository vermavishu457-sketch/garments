/**
 * TallyVault and Data → Backup / Restore (utilities/DataScreens calls these):
 *   sealBackup        a vault company's records go into the backup encrypted ({v, iv, ct}), and so
 *                     do companies still locked here (their stored ciphertext as it is); the company
 *                     name in the file is replaced by "Encrypted Company <no.>"
 *   openVaultBackup   before a backup is read: asks the TallyVault password of each encrypted
 *                     company in it and decrypts it in memory (a wrong password stops the restore)
 *   vaultRestored     right before the restored records are written: the restored company gets its
 *                     TallyVault again (same password), so it is never stored decrypted
 * A decrypted backup is made only on purpose: Alt+K → TallyVault → Alt+B (asks the password).
 */
import { decryptJson, deriveVaultKey, isEnvelope, recordAad } from '@/lib/tally/security/crypto';
import type { TallyRecord } from '@/lib/tally/types';
import type { TallyApp } from '../../core/app';
import { isZip, unzip } from '@/lib/tally/export/zip';
import { decodeText } from '../utilities/files';
import { askVault } from './ui';
import { encryptedName } from './vault-backup';

export { sealBackup } from './vault-backup';

/** TallyVault passwords given while reading a backup: company id in the file → password (cleared after use). */
const pending = new Map<string, string>();

/**
 * Decrypt the encrypted companies of a backup file's text (asks each password). Returns the text
 * to read on, or an error. Files without encrypted companies come back unchanged.
 */
export async function openVaultBackup(
  app: Pick<TallyApp, 'openDialog'>,
  text: string,
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return { ok: true, text };
  }
  const file = raw as { companies?: { id?: unknown; name?: unknown; records?: unknown }[] };
  if (!file || typeof file !== 'object' || !Array.isArray(file.companies)) return { ok: true, text };
  let changed = false;
  for (const c of file.companies) {
    const records = Array.isArray(c?.records) ? (c.records as TallyRecord[]) : [];
    const head = records.find((r) => r && r.kind === 'company');
    if (!head || !isEnvelope(head.data)) continue;
    const id = head.id;
    let opened: TallyRecord[] | null = null;
    let password = '';
    const ok = await askVault(app, encryptedName(id), async (pw) => {
      const key = await deriveVaultKey(pw, id);
      try {
        const out: TallyRecord[] = [];
        for (const r of records) {
          if (!isEnvelope(r.data)) {
            out.push(r);
            continue;
          }
          const cid = r.kind === 'company' ? r.id : r.companyId;
          out.push({
            ...r,
            data: await decryptJson(key, r.data, recordAad(cid, r.kind, r.id)),
          } as TallyRecord);
        }
        opened = out;
        password = pw;
        return true;
      } catch {
        return false;
      }
    });
    if (!ok || !opened) {
      return {
        ok: false,
        error: 'This backup holds a company encrypted with TallyVault; its password is needed to restore it.',
      };
    }
    const company = (opened as TallyRecord[]).find((r) => r.kind === 'company') as
      TallyRecord<'company'> | undefined;
    c.records = opened;
    c.name = company?.data.name ?? c.name;
    pending.set(id, password);
    changed = true;
  }
  return { ok: true, text: changed ? JSON.stringify(file) : text };
}

/**
 * Call right BEFORE writing the restored records of company `fromId` (its id in the file) as
 * `toId`: when it came encrypted, `toId` gets TallyVault with the same password first, so its
 * rows reach IndexedDB (and the cloud) encrypted.
 */
export async function vaultRestored(
  app: Pick<TallyApp, 'store'>,
  fromId: string,
  toId: string,
): Promise<void> {
  const password = pending.get(fromId);
  if (!password) return;
  pending.delete(fromId);
  if (app.store.vault.isLocked(toId)) app.store.vault.forgetLocked(toId);
  await app.store.vault.setPassword(toId, password);
}

/** openVaultBackup for the bytes of a chosen file (.json, or the .zip of export-tools). */
export async function openVaultBackupBytes(
  app: Pick<TallyApp, 'openDialog'>,
  bytes: Uint8Array,
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; error: string }> {
  let text: string;
  if (isZip(bytes)) {
    try {
      const files = await unzip(bytes);
      const json = files.find((f) => /\.json$/i.test(f.name)) ?? files[0];
      if (!json) return { ok: true, bytes };
      text = decodeText(json.data);
    } catch {
      return { ok: true, bytes }; // parseBackupBytes reports the damaged file
    }
  } else text = decodeText(bytes);
  if (!text.includes('"ct"')) return { ok: true, bytes };
  const opened = await openVaultBackup(app, text);
  if (!opened.ok) return opened;
  return { ok: true, bytes: opened.text === text ? bytes : new TextEncoder().encode(opened.text) };
}
