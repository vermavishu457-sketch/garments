/**
 * Area "export-tools" (completion wave): TallyPrime-grade downloads.
 *   export.others          Alt+E → Others: several reports → one .xlsx / combined PDF / .zip
 *   export.multi-voucher   Alt+P → Multi Voucher: all vouchers of a type in a period → one PDF
 *   data.auto-backups      Alt+Y → Restore → F6 Automatic Backups (daily snapshots)
 * Ctrl+E / Ctrl+P / Ctrl+M / Ctrl+Alt+W live in utilities/GlobalUtilityKeys (Excel .xlsx, PDF …).
 * Merged by screens/registry.ts.
 */
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { AutoBackups, ExportOthers, MultiVoucherPrint } from './screens';

export const screens: ScreenRegistry = {
  'export.others': { title: 'Export Others', component: ExportOthers, needsCompany: true },
  'export.multi-voucher': {
    title: 'Multi Voucher Printing',
    component: MultiVoucherPrint,
    needsCompany: true,
  },
  'data.auto-backups': { title: 'Automatic Backups', component: AutoBackups },
};

export const gotoEntries: GotoEntry[] = [
  {
    label: 'Export Others (Multi-report)',
    group: 'Data',
    screen: 'export.others',
    keywords: 'export excel xlsx pdf zip multi report several balance sheet trial balance day book',
  },
  {
    label: 'Multi Voucher Printing',
    group: 'Data',
    screen: 'export.multi-voucher',
    keywords: 'print invoices pdf all vouchers multi voucher',
  },
  {
    label: 'Automatic Backups',
    group: 'Data',
    screen: 'data.auto-backups',
    keywords: 'auto backup restore snapshot daily',
  },
];
