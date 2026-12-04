/**
 * Advanced area "adv-gst": GST returns beyond GSTR-1 / GSTR-3B. Merged by screens/registry.ts.
 *
 *   report.gstr2a {section?, from?, to?}     GSTR-2A import (Alt+O) + reconciliation with the books
 *   report.gstr2b {section?, from?, to?}     GSTR-2B import (Alt+O) + reconciliation with the books
 *   report.gstr9 {section?, from?, to?}      GSTR-9 annual return (tables 4–9, 17, 18) → vouchers
 *   report.eway-bill {view?, from?, to?}     e-Way Bill register, details (Enter), NIC JSON (Alt+E)
 *   report.einvoice {view?, from?, to?}      e-Invoice register, IRN details (Enter), INV-01 JSON (Alt+E)
 *   report.gst-rate-setup                    HSN/SAC + GST rate of stock groups, items and ledgers
 *
 * Calculations: lib/tally/engine/gst-returns.ts.
 */
import { RECON_LABELS, type ReconStatus } from '@/lib/tally/engine/gst-returns';
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { EInvoiceScreen, einvoiceTitle } from './EInvoice';
import { EwayBillScreen, ewayTitle } from './EwayBill';
import { Gstr2aScreen, Gstr2bScreen } from './Gstr2';
import { Gstr9Screen, titleOfGstr9 } from './Gstr9';
import { GstRateSetupScreen } from './RateSetup';

const gstr2Title = (rt: string) => (p: { section?: ReconStatus }) =>
  p.section && RECON_LABELS[p.section] ? `${rt} — ${RECON_LABELS[p.section]}` : rt;

export const screens: ScreenRegistry = {
  'report.gstr2a': { title: gstr2Title('GSTR-2A'), component: Gstr2aScreen, needsCompany: true },
  'report.gstr2b': { title: gstr2Title('GSTR-2B'), component: Gstr2bScreen, needsCompany: true },
  'report.gstr9': { title: titleOfGstr9, component: Gstr9Screen, needsCompany: true },
  'report.eway-bill': { title: ewayTitle, component: EwayBillScreen, needsCompany: true },
  'report.einvoice': { title: einvoiceTitle, component: EInvoiceScreen, needsCompany: true },
  'report.gst-rate-setup': { title: 'GST Rate Setup', component: GstRateSetupScreen, needsCompany: true },
};

const STAT = 'Statutory Reports';

export const gotoEntries: GotoEntry[] = [
  {
    label: 'GSTR-2A',
    group: STAT,
    screen: 'report.gstr2a',
    keywords: 'gst return inward purchase reconciliation portal json itc',
  },
  {
    label: 'GSTR-2B',
    group: STAT,
    screen: 'report.gstr2b',
    keywords: 'gst return inward purchase reconciliation portal json itc',
  },
  { label: 'GSTR-9', group: STAT, screen: 'report.gstr9', keywords: 'gst annual return' },
  {
    label: 'e-Way Bill',
    group: STAT,
    screen: 'report.eway-bill',
    keywords: 'eway ewb transport vehicle json gst',
  },
  { label: 'e-Invoice', group: STAT, screen: 'report.einvoice', keywords: 'einvoice irn ack irp json gst' },
  {
    label: 'GST Rate Setup',
    group: STAT,
    screen: 'report.gst-rate-setup',
    keywords: 'hsn sac gst rate taxability',
  },
];
