'use client';

/**
 * "Changed on another computer" — shown automatically when a Save (app.save →
 * sync.save) reports conflicts: rows this computer edited that someone else saved
 * to the cloud in the meantime. For each row the user keeps their own version
 * (it is uploaded over the other one) or takes the other computer's version.
 *
 * Keys: Up/Down move · M or Enter keep mine · T keep theirs · Alt+M / Alt+T for all ·
 * Esc close (the rows stay unsaved; the next Save asks again).
 */
import { useState, useSyncExternalStore } from 'react';
import { formatDate } from '@/lib/tally/format';
import type { Kind, RemoteRow, TallyRecord, Voucher } from '@/lib/tally/types';
import { useTally } from '../../core/app';
import { KeyLayer, PRIORITY, useKeys } from '../../core/keys';
import { CloseButton } from '../../ui/Dialog';
import styles from './company.module.css';

const KIND_LABEL: Record<Kind, string> = {
  company: 'Company',
  group: 'Group',
  ledger: 'Ledger',
  voucherType: 'Voucher Type',
  currency: 'Currency',
  costCategory: 'Cost Category',
  costCentre: 'Cost Centre',
  stockGroup: 'Stock Group',
  stockCategory: 'Stock Category',
  unit: 'Unit',
  godown: 'Godown',
  stockItem: 'Stock Item',
  voucher: 'Voucher',
  budget: 'Budget',
  scenario: 'Scenario',
  employeeGroup: 'Employee Group',
  employee: 'Employee',
  payHead: 'Pay Head',
  attendanceType: 'Attendance Type',
  gstPortal: 'GST Portal Return',
  editLog: 'Edit Log Entry',
  tdsNature: 'TDS Nature of Payment',
  tcsNature: 'TCS Nature of Goods',
  securityRole: 'Security Level',
  securityUser: 'User',
};

export function SyncConflicts() {
  const app = useTally();
  const status = useSyncExternalStore(app.sync.subscribe, app.sync.getStatus, app.sync.getStatus);
  const [dismissed, setDismissed] = useState('');
  const conflicts = status.conflicts;
  const key = conflicts.map((c) => `${c.id}:${c.seq}`).join(',');
  if (!conflicts.length || key === dismissed) return null;
  return (
    <KeyLayer>
      <ConflictBox conflicts={conflicts} onClose={() => setDismissed(key)} />
    </KeyLayer>
  );
}

function recordName(app: ReturnType<typeof useTally>, kind: Kind, data: unknown): string {
  if (kind === 'voucher') {
    const v = data as Voucher;
    const type = app.store.get<'voucherType'>(v.voucherTypeId)?.data.name ?? 'Voucher';
    return `${type} No. ${v.number} dated ${formatDate(v.date)}`;
  }
  const d = data as { name?: string; symbol?: string };
  return d.name ?? d.symbol ?? '';
}

function ConflictBox({ conflicts, onClose }: { conflicts: RemoteRow[]; onClose: () => void }) {
  const app = useTally();
  const [cursor, setCursor] = useState(0);
  const at = Math.min(cursor, conflicts.length - 1);
  const [mineSoFar, setMineSoFar] = useState(0);

  const finish = (mine: number) => {
    if (mine > 0) {
      app.notify(`Keeping your version of ${mine} record(s) — saving to the cloud…`, 'info');
      void app.save();
    } else app.notify('Took the other computer’s version.', 'success');
  };

  const resolve = (c: RemoteRow, keep: 'mine' | 'theirs') => {
    const remaining = conflicts.length - 1;
    app.sync.resolve(c, keep);
    const mine = mineSoFar + (keep === 'mine' ? 1 : 0);
    setMineSoFar(mine);
    if (remaining === 0) finish(mine);
  };

  const resolveAll = (keep: 'mine' | 'theirs') => {
    for (const c of [...conflicts]) app.sync.resolve(c, keep);
    finish(mineSoFar + (keep === 'mine' ? conflicts.length : 0));
  };

  useKeys(
    (k) => {
      const current = conflicts[at];
      switch (k.combo) {
        case 'Up':
          setCursor(Math.max(0, at - 1));
          return true;
        case 'Down':
          setCursor(Math.min(conflicts.length - 1, at + 1));
          return true;
        case 'Enter':
        case 'm':
        case 'M':
          if (current) resolve(current, 'mine');
          return true;
        case 't':
        case 'T':
          if (current) resolve(current, 'theirs');
          return true;
        case 'Alt+M':
          resolveAll('mine');
          return true;
        case 'Alt+T':
          resolveAll('theirs');
          return true;
        case 'Esc':
          onClose();
          return true;
      }
      return true; // the box owns the keyboard while open
    },
    { modal: true, priority: PRIORITY.dialog },
  );

  return (
    <div className="t-dialog-backdrop">
      <div
        className={`t-dialog ${styles.conflicts}`}
        role="dialog"
        aria-modal="true"
        aria-label="Changed on another computer"
        data-testid="t-conflicts"
      >
        <div className="t-dialog-title">
          <span>Changed on another computer</span>
          <CloseButton onClick={onClose} />
        </div>
        <div className="t-dialog-body">
          <p className={styles.conflictsIntro}>
            Someone saved these {conflicts.length === 1 ? 'record' : `${conflicts.length} records`} from
            another computer after you changed {conflicts.length === 1 ? 'it' : 'them'} here. Choose which
            version to keep.
          </p>
          <div className={styles.conflictsHead}>
            <span>Type</span>
            <span>Name</span>
            <span>Other computer</span>
            <span />
          </div>
          <div className={styles.conflictsList} role="listbox" aria-label="Conflicts">
            {conflicts.map((c, i) => {
              const mine = app.store.getRow(c.id) as (TallyRecord & { deleted: boolean }) | undefined;
              const name = recordName(app, c.kind, mine && !mine.deleted ? mine.data : c.data) || '(no name)';
              return (
                <div
                  key={c.id}
                  role="option"
                  aria-selected={i === at}
                  className={`${styles.conflictRow} ${i === at ? ` ${styles.isActive}` : ''}`}
                  onMouseEnter={() => setCursor(i)}
                  data-testid="t-conflict-row"
                >
                  <span>{KIND_LABEL[c.kind] ?? c.kind}</span>
                  <span className={styles.conflictName}>{name}</span>
                  <span className={styles.conflictWhat}>
                    {c.deleted
                      ? 'deleted on another computer'
                      : mine?.deleted
                        ? 'changed on another computer (you deleted it)'
                        : 'changed on another computer'}
                  </span>
                  <span className={styles.conflictActions}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => resolve(c, 'mine')}
                    >
                      <span className="t-hot">M</span>ine
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => resolve(c, 'theirs')}
                    >
                      <span className="t-hot">T</span>heirs
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
          <div className={styles.conflictsFoot}>
            <button
              type="button"
              className="t-confirm-btn"
              onClick={() => resolveAll('mine')}
              data-testid="t-conflicts-mine-all"
            >
              Keep Mine for All <span className={styles.key}>Alt+M</span>
            </button>
            <button
              type="button"
              className="t-confirm-btn"
              onClick={() => resolveAll('theirs')}
              data-testid="t-conflicts-theirs-all"
            >
              Keep Theirs for All <span className={styles.key}>Alt+T</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
