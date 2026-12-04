/**
 * Area "gst-filing" (completion wave). Merged by screens/registry.ts.
 *
 *   gst.filing {ret?: 'R1' | 'R3B', view?: 'issues', from?, to?}   GST Returns – Export JSON (GSTR-1 / GSTR-3B
 *                                                                portal JSON, Not ready for filing, filing status)
 *   gst.return-status {from?}                                    Return Filing Status of each month of the FY
 *   gst.challan-recon {taxType?, view?, from?, to?}              Challan Reconciliation of stat payments
 *
 * Also: the GST provider of the Stat Payment / Stat Adjustment registry (Payment Ctrl+F, Journal
 * Alt+J — dialogs in ./Stat.tsx) and "Alt+J: Export JSON" on the GSTR-1 / GSTR-3B reports
 * (./actions.tsx). Calculations: lib/tally/engine/gst-filing.ts.
 */
import { GST_STAT_PROVIDER } from '@/lib/tally/engine/gst-filing';
import { registerStatTax } from '@/lib/tally/engine/stat-payment';
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { ChallanReconScreen, challanTitle } from './Challan';
import { filingTitle, GstFilingScreen, ReturnStatusScreen } from './Filing';

registerStatTax(GST_STAT_PROVIDER);

export const screens: ScreenRegistry = {
  'gst.filing': { title: filingTitle, component: GstFilingScreen, needsCompany: true },
  'gst.return-status': { title: 'Return Filing Status', component: ReturnStatusScreen, needsCompany: true },
  'gst.challan-recon': { title: challanTitle, component: ChallanReconScreen, needsCompany: true },
};

const STAT = 'Statutory Reports';

export const gotoEntries: GotoEntry[] = [
  {
    label: 'GST Returns – Export JSON',
    group: STAT,
    screen: 'gst.filing',
    params: { ret: 'R1' },
    keywords: 'gstr-1 gstr-3b gstr1 gstr3b json portal offline tool upload file return filing arn',
  },
  {
    label: 'Return Filing Status',
    group: STAT,
    screen: 'gst.return-status',
    keywords: 'gst return filed arn status gstr-1 gstr-3b',
  },
  {
    label: 'Challan Reconciliation',
    group: STAT,
    screen: 'gst.challan-recon',
    keywords: 'gst stat payment challan cpin cin brn reconcile tax paid',
  },
];
