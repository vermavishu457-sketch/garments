/**
 * Area "edit-log" (completion wave): TallyPrime Edit Log — the audit trail of masters and vouchers.
 *
 *   report.edit-log-vouchers                Voucher Edit Log (period: F2 / Alt+F2)
 *   report.edit-log-masters                 Master Edit Log
 *   report.edit-log { recordId }            Edit Log of one voucher / master (Alt+Q in its alteration)
 *   report.edit-log-version { recordId, version, compare? }
 *                                           one version, read only; Alt+C compares with the current one
 *
 * The log itself: lib/tally/store/edit-log.ts (store write hook). F11 "Enable Edit Log":
 * ./EditLogFeature.tsx (rendered by utilities/Settings.tsx). "Q: Edit Log" for alteration
 * screens: ./EditLogButton.tsx.
 */
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { MasterEditLog, RecordEditLog, VoucherEditLog } from './EditLogReports';
import { EditLogVersion } from './VersionView';

export const screens: ScreenRegistry = {
  'report.edit-log-vouchers': {
    title: 'Voucher Edit Log',
    component: VoucherEditLog,
    needsCompany: true,
  },
  'report.edit-log-masters': {
    title: 'Master Edit Log',
    component: MasterEditLog,
    needsCompany: true,
  },
  'report.edit-log': {
    title: 'Edit Log',
    component: RecordEditLog,
    needsCompany: true,
  },
  'report.edit-log-version': {
    title: 'Edit Log',
    component: EditLogVersion,
    needsCompany: true,
  },
};

export const gotoEntries: GotoEntry[] = [
  {
    label: 'Voucher Edit Log',
    group: 'Exception Reports',
    screen: 'report.edit-log-vouchers',
    keywords: 'edit log audit trail changes altered deleted versions vouchers',
  },
  {
    label: 'Master Edit Log',
    group: 'Exception Reports',
    screen: 'report.edit-log-masters',
    keywords: 'edit log audit trail changes altered deleted versions masters ledgers',
  },
];
