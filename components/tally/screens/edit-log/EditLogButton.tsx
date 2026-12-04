'use client';

/**
 * "Q: Edit Log" (Alt+Q, SPEC §3.7 / §4.5) for alteration screens of vouchers and masters:
 *
 *   const editLog = useEditLogButton(alter ? recordId : null);
 *   useButtons([..., ...editLog]);
 *
 * Registers Alt+Q (opens report.edit-log for the record) and returns the button — or nothing
 * when the company's Edit Log is off and the record has no logged changes. Master forms keep
 * it in the right bar; the voucher screens, whose right bar is already full at 1366×768,
 * pass `{ bar: 'bottom' }` so it takes a free bottom-bar slot instead of pushing Accept off.
 */
import { editLogEnabled, logByRecord } from '@/lib/tally/store/edit-log';
import { useMaybeBooks, useNav, useTally } from '../../core/app';
import { useKeys } from '../../core/keys';
import type { ButtonDef } from '../../core/screens';

export function useEditLogButton(
  recordId: string | null | undefined,
  opts: { bar?: ButtonDef['bar'] } = {},
): ButtonDef[] {
  const app = useTally();
  const nav = useNav();
  const books = useMaybeBooks();
  const logged = Boolean(
    recordId && books && (logByRecord(app.store, books.companyId).get(recordId)?.length ?? 0) > 0,
  );
  const shown = Boolean(recordId && books && (editLogEnabled(books.data) || logged));
  useKeys(
    (k) => {
      if (k.combo !== 'Alt+Q' || !recordId) return false;
      nav.push('report.edit-log', { recordId });
      return true;
    },
    { active: shown },
  );
  return shown ? [{ key: 'Alt+Q', label: 'Edit Log', ...(opts.bar ? { bar: opts.bar } : {}) }] : [];
}
