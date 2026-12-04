/**
 * Display More Reports (Gateway > D) — the menu tree of SPEC §3.22. Every leaf
 * names the screen id it opens (core/screens.ts conventions); sub-menus open
 * `report.more { path }`. Pure data so it can be unit tested.
 */
import type { CompanyFeatures } from '@/lib/tally/types';

export type MoreNode =
  | { type: 'header'; label: string }
  | { type: 'gap' }
  | {
      type?: 'item';
      label: string;
      hotkey?: string;
      /** Leaf: screen id + params. */
      screen?: string;
      params?: Record<string, unknown>;
      /** Sub-menu: key into MORE_MENUS. */
      path?: string;
      /** Only shown when this company feature is on. */
      feature?: keyof CompanyFeatures;
    };

export interface MoreMenu {
  title: string;
  items: MoreNode[];
}

const reg = (label: string, base: string, hotkey?: string): MoreNode => ({
  label,
  hotkey,
  screen: 'report.register',
  params: { base },
});

const pick = (
  label: string,
  kind: string,
  next: string,
  hotkey?: string,
  nextParams?: Record<string, unknown>,
): MoreNode => ({
  label,
  hotkey,
  screen: `report.pick-${kind}`,
  params: { next, ...(nextParams ? { nextParams } : {}) },
});

export const MORE_MENUS: Record<string, MoreMenu> = {
  '': {
    title: 'Display More Reports',
    items: [
      { type: 'header', label: 'ACCOUNTING' },
      { label: 'Trial Balance', hotkey: 't', screen: 'report.trial-balance' },
      { label: 'Day Book', hotkey: 'd', screen: 'report.daybook' },
      { label: 'Cash Flow', hotkey: 'c', screen: 'report.cash-flow' },
      { label: 'Funds Flow', hotkey: 'f', screen: 'report.funds-flow' },
      { label: 'Account Books', hotkey: 'a', path: 'account-books' },
      { label: 'Statements of Accounts', hotkey: 's', path: 'statements-of-accounts' },
      { type: 'header', label: 'INVENTORY' },
      { label: 'Inventory Books', hotkey: 'i', path: 'inventory-books', feature: 'inventory' },
      {
        label: 'Statements of Inventory',
        hotkey: 'n',
        path: 'statements-of-inventory',
        feature: 'inventory',
      },
      { type: 'header', label: 'STATUTORY' },
      { label: 'GST Reports', hotkey: 'g', path: 'gst-reports', feature: 'gst' },
      { label: 'Payroll Reports', hotkey: 'p', path: 'payroll-reports', feature: 'payroll' },
      // TDS / TCS area (screens/tds); shown when F11 Enable TDS / TCS is on.
      { label: 'TDS Reports', hotkey: 'r', path: 'tds-reports', feature: 'tds' },
      { label: 'TCS Reports', hotkey: 'o', path: 'tcs-reports', feature: 'tcs' },
      { type: 'header', label: 'EXCEPTION' },
      { label: 'Exception Reports', hotkey: 'e', path: 'exception-reports' },
      { label: 'Analysis & Verification', hotkey: 'v', path: 'analysis-verification' },
      { label: 'Edit Log', hotkey: 'l', path: 'edit-log', feature: 'editLog' },
      { type: 'gap' },
      { label: 'Quit', hotkey: 'q', screen: '__quit__' },
    ],
  },
  'account-books': {
    title: 'Account Books',
    items: [
      { type: 'header', label: 'ACCOUNT BOOKS' },
      { label: 'Cash/Bank Book(s)', hotkey: 'c', screen: 'report.cash-bank' },
      pick('Ledger', 'ledger', 'report.ledger-vouchers', 'l'),
      pick('Group Summary', 'group', 'report.group-summary', 'g'),
      pick('Group Vouchers', 'group', 'report.group-vouchers', 'v'),
      { type: 'header', label: 'REGISTERS' },
      reg('Contra Register', 'Contra', 'o'),
      reg('Payment Register', 'Payment', 'p'),
      reg('Receipt Register', 'Receipt', 'r'),
      reg('Sales Register', 'Sales', 's'),
      // company-tools: POS invoices by payment mode.
      { label: 'POS Register', hotkey: 'i', screen: 'report.pos-register' },
      reg('Purchase Register', 'Purchase', 'u'),
      reg('Journal Register', 'Journal', 'j'),
      reg('Debit Note Register', 'Debit Note', 'd'),
      reg('Credit Note Register', 'Credit Note', 'e'),
      reg('Memorandum Register', 'Memorandum', 'm'),
      reg('Reversing Journal Register', 'Reversing Journal', 'n'),
      reg('Optional Vouchers', 'Optional', 't'),
      { type: 'gap' },
      { label: 'Voucher Clearing Statement', hotkey: 'a', screen: 'report.voucher-clearing' },
      { type: 'gap' },
      { label: 'Quit', hotkey: 'q', screen: '__quit__' },
    ],
  },
  'statements-of-accounts': {
    title: 'Statements of Accounts',
    items: [
      { type: 'header', label: 'STATEMENTS OF ACCOUNTS' },
      { label: 'Outstandings', hotkey: 'o', path: 'outstandings' },
      { label: 'Statistics', hotkey: 's', screen: 'report.statistics' },
      { label: 'List of Accounts', hotkey: 'l', screen: 'report.list-of-accounts' },
      { label: 'Interest Calculations', hotkey: 'i', screen: 'report.interest', feature: 'interest' },
      { label: 'Cost Centres', hotkey: 'c', screen: 'report.cost-centres', feature: 'costCentres' },
      { label: 'Budgets', hotkey: 'b', screen: 'report.budgets', feature: 'budgets' },
      { type: 'gap' },
      { label: 'Quit', hotkey: 'q', screen: '__quit__' },
    ],
  },
  outstandings: {
    title: 'Outstandings',
    items: [
      { type: 'header', label: 'OUTSTANDINGS' },
      { label: 'Receivables', hotkey: 'r', screen: 'report.outstanding', params: { kind: 'receivables' } },
      { label: 'Payables', hotkey: 'p', screen: 'report.outstanding', params: { kind: 'payables' } },
      pick('Ledger', 'ledger', 'report.outstanding', 'l', { kind: 'ledger' }),
      pick('Group', 'group', 'report.outstanding', 'g', { kind: 'group' }),
      { type: 'gap' },
      { label: 'Quit', hotkey: 'q', screen: '__quit__' },
    ],
  },
  'inventory-books': {
    title: 'Inventory Books',
    items: [
      { type: 'header', label: 'INVENTORY BOOKS' },
      pick('Stock Item', 'stock-item', 'report.stock-vouchers', 's'),
      pick('Group Summary', 'stock-group', 'report.stock-summary', 'g'),
      { label: 'Batch', hotkey: 'b', screen: 'report.batch-summary', feature: 'batches' },
      reg('Stock Transfers', 'Stock Journal', 't'),
      reg('Physical Stock Register', 'Physical Stock', 'p'),
      { type: 'header', label: 'REGISTERS' },
      reg('Delivery Note Register', 'Delivery Note', 'd'),
      reg('Receipt Note Register', 'Receipt Note', 'r'),
      reg('Rejections In Register', 'Rejections In', 'i'),
      reg('Rejections Out Register', 'Rejections Out', 'o'),
      reg('Sales Order Book', 'Sales Order', 'l'),
      reg('Purchase Order Book', 'Purchase Order', 'u'),
      reg('Material In Register', 'Material In', 'm'),
      reg('Material Out Register', 'Material Out', 'a'),
      { type: 'gap' },
      { label: 'Quit', hotkey: 'q', screen: '__quit__' },
    ],
  },
  'statements-of-inventory': {
    title: 'Statements of Inventory',
    items: [
      { type: 'header', label: 'STATEMENTS OF INVENTORY' },
      { label: 'Godowns', hotkey: 'g', screen: 'report.godown-summary' },
      { label: 'Categories', hotkey: 'c', screen: 'report.stock-category-summary' },
      { label: 'Stock Query', hotkey: 'k', screen: 'report.stock-query' },
      { label: 'Movement Analysis', hotkey: 'm', screen: 'report.movement-analysis' },
      { label: 'Ageing Analysis', hotkey: 'a', screen: 'report.ageing-analysis' },
      { label: 'Reorder Status', hotkey: 'r', screen: 'report.reorder-status' },
      { type: 'header', label: 'ORDER DETAILS' },
      {
        label: 'Sales Order Outstandings',
        hotkey: 's',
        screen: 'report.order-outstanding',
        params: { kind: 'sales' },
      },
      {
        label: 'Purchase Order Outstandings',
        hotkey: 'p',
        screen: 'report.order-outstanding',
        params: { kind: 'purchase' },
      },
      {
        label: 'Sales Bills Pending',
        hotkey: 'b',
        screen: 'report.bills-pending',
        params: { kind: 'sales' },
      },
      {
        label: 'Purchase Bills Pending',
        hotkey: 'u',
        screen: 'report.bills-pending',
        params: { kind: 'purchase' },
      },
      // Job-work area; shown when F11 "Enable Job Order Processing" is on.
      { type: 'header', label: 'JOB WORK' },
      { label: 'Job Work Reports', hotkey: 'j', path: 'job-work-reports', feature: 'jobWork' },
      { type: 'gap' },
      { label: 'Quit', hotkey: 'q', screen: '__quit__' },
    ],
  },
  // Job-work area (screens/job-work/reports.tsx).
  'job-work-reports': {
    title: 'Job Work Reports',
    items: [
      { type: 'header', label: 'ORDER DETAILS' },
      {
        label: 'Job Work Out Order Book',
        hotkey: 'o',
        screen: 'report.jw-order-book',
        params: { kind: 'out' },
      },
      {
        label: 'Job Work In Order Book',
        hotkey: 'i',
        screen: 'report.jw-order-book',
        params: { kind: 'in' },
      },
      {
        label: 'Job Work Out Order Outstandings',
        hotkey: 't',
        screen: 'report.jw-outstanding',
        params: { kind: 'out' },
      },
      {
        label: 'Job Work In Order Outstandings',
        hotkey: 'n',
        screen: 'report.jw-outstanding',
        params: { kind: 'in' },
      },
      { type: 'header', label: 'MATERIAL MOVEMENT' },
      {
        label: 'Material Out Register',
        hotkey: 'm',
        screen: 'report.jw-material-register',
        params: { base: 'Material Out' },
      },
      {
        label: 'Material In Register',
        hotkey: 'a',
        screen: 'report.jw-material-register',
        params: { base: 'Material In' },
      },
      { type: 'header', label: 'STOCK' },
      { label: 'Stock with Job Worker', hotkey: 'w', screen: 'report.jw-stock', params: { kind: 'out' } },
      { label: 'Stock of Principal', hotkey: 'p', screen: 'report.jw-stock', params: { kind: 'in' } },
      { label: 'Job Work Analysis', hotkey: 'y', screen: 'report.jw-analysis', params: { kind: 'out' } },
      { type: 'header', label: 'STATUTORY' },
      { label: 'ITC-04', hotkey: '4', screen: 'report.itc04' },
      { type: 'gap' },
      { label: 'Quit', hotkey: 'q', screen: '__quit__' },
    ],
  },
  // Payroll area (screens/payroll/reports.tsx); shown when F11 "Maintain Payroll" is on.
  'payroll-reports': {
    title: 'Payroll Reports',
    items: [
      { type: 'header', label: 'STATEMENTS OF PAYROLL' },
      { label: 'Pay Slip', hotkey: 's', screen: 'report.pay-slip' },
      { label: 'Pay Sheet', hotkey: 'p', screen: 'report.pay-sheet' },
      { label: 'Payroll Statement', hotkey: 't', screen: 'report.payroll-statement' },
      { label: 'Payroll Register', hotkey: 'r', screen: 'report.payroll-register' },
      { label: 'Employee Pay Head Breakup', hotkey: 'e', screen: 'report.employee-breakup' },
      { type: 'header', label: 'ATTENDANCE' },
      { label: 'Attendance Sheet', hotkey: 'a', screen: 'report.attendance-sheet' },
      reg('Attendance Register', 'Attendance', 'g'),
      // payroll-statutory (F11 "Enable Payroll Statutory").
      {
        label: 'Statutory Reports',
        hotkey: 'u',
        path: 'payroll-statutory-reports',
        feature: 'payrollStatutory',
      },
      { type: 'gap' },
      { label: 'Quit', hotkey: 'q', screen: '__quit__' },
    ],
  },
  // payroll-statutory (screens/payroll/statutory-reports.tsx).
  'payroll-statutory-reports': {
    title: 'Statutory Reports',
    items: [
      { type: 'header', label: 'PROVIDENT FUND' },
      { label: 'PF Monthly Statement', hotkey: 'p', screen: 'report.pf-monthly' },
      { type: 'header', label: 'EMPLOYEE STATE INSURANCE' },
      { label: 'ESI Monthly Contribution', hotkey: 'e', screen: 'report.esi-monthly' },
      { type: 'header', label: 'PROFESSIONAL TAX' },
      { label: 'Professional Tax Computation', hotkey: 't', screen: 'report.pt-computation' },
      { type: 'header', label: 'INCOME TAX' },
      { label: 'Form 24Q', hotkey: '2', screen: 'report.form-24q' },
      { label: 'Form 16', hotkey: '1', screen: 'report.form-16' },
      { type: 'header', label: 'STATUTORY' },
      { label: 'Payroll Statutory Computation', hotkey: 'c', screen: 'report.payroll-stat-computation' },
      { type: 'gap' },
      { label: 'Quit', hotkey: 'q', screen: '__quit__' },
    ],
  },
  // TDS / TCS area (screens/tds/reports.tsx).
  'tds-reports': {
    title: 'TDS Reports',
    items: [
      { type: 'header', label: 'TDS REPORTS' },
      { label: 'TDS Outstandings', hotkey: 'o', screen: 'report.tds-outstanding', params: { tax: 'TDS' } },
      { label: 'TDS Computation', hotkey: 'c', screen: 'report.tds-computation', params: { tax: 'TDS' } },
      { label: 'Challan Reconciliation', hotkey: 'r', screen: 'report.tds-challans', params: { tax: 'TDS' } },
      { type: 'header', label: 'RETURNS' },
      { label: 'Form 26Q', hotkey: '2', screen: 'report.tds-return', params: { form: '26Q' } },
      { label: 'Form 27Q', hotkey: '7', screen: 'report.tds-return', params: { form: '27Q' } },
      { label: 'Form 16A', hotkey: 'a', screen: 'report.tds-certificate', params: { tax: 'TDS' } },
      { type: 'gap' },
      { label: 'Quit', hotkey: 'q', screen: '__quit__' },
    ],
  },
  'tcs-reports': {
    title: 'TCS Reports',
    items: [
      { type: 'header', label: 'TCS REPORTS' },
      { label: 'TCS Outstandings', hotkey: 'o', screen: 'report.tds-outstanding', params: { tax: 'TCS' } },
      { label: 'TCS Computation', hotkey: 'c', screen: 'report.tds-computation', params: { tax: 'TCS' } },
      { label: 'Challan Reconciliation', hotkey: 'r', screen: 'report.tds-challans', params: { tax: 'TCS' } },
      { type: 'header', label: 'RETURNS' },
      { label: 'Form 27EQ', hotkey: 'e', screen: 'report.tds-return', params: { form: '27EQ' } },
      { label: 'Form 27D', hotkey: 'd', screen: 'report.tds-certificate', params: { tax: 'TCS' } },
      { type: 'gap' },
      { label: 'Quit', hotkey: 'q', screen: '__quit__' },
    ],
  },
  'gst-reports': {
    title: 'GST Reports',
    items: [
      { type: 'header', label: 'GST RETURNS' },
      { label: 'GSTR-1', hotkey: '1', screen: 'report.gstr1' },
      { label: 'GSTR-3B', hotkey: '3', screen: 'report.gstr3b' },
      { label: 'GSTR-2A', hotkey: 'a', screen: 'report.gstr2a' },
      { label: 'GSTR-2B', hotkey: 'b', screen: 'report.gstr2b' },
      { label: 'GSTR-9', hotkey: '9', screen: 'report.gstr9' },
      { label: 'HSN/SAC Summary', hotkey: 'h', screen: 'report.gst-hsn' },
      // gst-filing: portal JSON of GSTR-1 / GSTR-3B, filing status, stat payment challans.
      { label: 'GST Returns – Export JSON', hotkey: 'j', screen: 'gst.filing', params: { ret: 'R1' } },
      { label: 'Return Filing Status', hotkey: 's', screen: 'gst.return-status' },
      { label: 'Challan Reconciliation', hotkey: 'c', screen: 'gst.challan-recon' },
      { type: 'header', label: 'OTHERS' },
      { label: 'e-Way Bill', hotkey: 'w', screen: 'report.eway-bill' },
      { label: 'e-Invoice', hotkey: 'e', screen: 'report.einvoice' },
      { label: 'GST Rate Setup', hotkey: 'r', screen: 'report.gst-rate-setup' },
      // Job-work area: ITC-04 (goods sent to / received from job workers).
      { label: 'ITC-04', hotkey: '4', screen: 'report.itc04', feature: 'jobWork' },
      { type: 'gap' },
      { label: 'Quit', hotkey: 'q', screen: '__quit__' },
    ],
  },
  'exception-reports': {
    title: 'Exception Reports',
    items: [
      { type: 'header', label: 'EXCEPTION REPORTS' },
      { label: 'Negative Stock', hotkey: 's', screen: 'report.negative-stock' },
      { label: 'Negative Ledgers', hotkey: 'l', screen: 'report.negative-ledgers' },
      reg('Memorandum Register', 'Memorandum', 'm'),
      {
        label: 'Optional Vouchers',
        hotkey: 'o',
        screen: 'report.exception-vouchers',
        params: { filter: 'optional' },
      },
      {
        label: 'Post-Dated Vouchers',
        hotkey: 'p',
        screen: 'report.exception-vouchers',
        params: { filter: 'post-dated' },
      },
      {
        label: 'Cancelled Vouchers',
        hotkey: 'c',
        screen: 'report.exception-vouchers',
        params: { filter: 'cancelled' },
      },
      reg('Reversing Journals', 'Reversing Journal', 'r'),
      {
        label: 'Overdue Receivables',
        hotkey: 'v',
        screen: 'report.outstanding',
        params: { kind: 'receivables', overdueOnly: true },
      },
      {
        label: 'Overdue Payables',
        hotkey: 'y',
        screen: 'report.outstanding',
        params: { kind: 'payables', overdueOnly: true },
      },
      // Forex area: unrealised gain/loss of forex ledgers (F11 "Enable multiple currencies").
      {
        label: 'Unadjusted Forex Gain/Loss',
        hotkey: 'f',
        screen: 'report.forex-gain-loss',
        feature: 'multiCurrency',
      },
      { type: 'gap' },
      { label: 'Quit', hotkey: 'q', screen: '__quit__' },
    ],
  },
  'analysis-verification': {
    title: 'Analysis & Verification',
    items: [
      { type: 'header', label: 'DATA ANALYSIS' },
      pick('Ledger Analysis', 'ledger', 'report.ledger-monthly', 'l'),
      { label: 'Voucher Analysis', hotkey: 'v', screen: 'report.statistics' },
      pick('Stock Item Analysis', 'stock-item', 'report.stock-item', 's'),
      { type: 'header', label: 'VERIFICATION' },
      {
        label: 'Voucher Verification',
        hotkey: 'e',
        screen: 'report.exception-vouchers',
        params: { filter: 'unbalanced' },
      },
      { label: 'Verification of Balances', hotkey: 'b', screen: 'report.trial-balance' },
      { type: 'gap' },
      { label: 'Quit', hotkey: 'q', screen: '__quit__' },
    ],
  },
  // Edit Log area (screens/edit-log); shown when F11 "Enable Edit Log" is on.
  'edit-log': {
    title: 'Edit Log',
    items: [
      { type: 'header', label: 'EDIT LOG' },
      { label: 'Voucher Edit Log', hotkey: 'v', screen: 'report.edit-log-vouchers' },
      { label: 'Master Edit Log', hotkey: 'm', screen: 'report.edit-log-masters' },
      { type: 'gap' },
      { label: 'Quit', hotkey: 'q', screen: '__quit__' },
    ],
  },
};

/** Every screen id a leaf of the tree opens (for tests / diagnostics). */
export function leafScreens(): string[] {
  const out = new Set<string>();
  for (const menu of Object.values(MORE_MENUS)) {
    for (const n of menu.items) {
      if (n.type === 'header' || n.type === 'gap') continue;
      if (n.screen && n.screen !== '__quit__') out.add(n.screen);
    }
  }
  return [...out];
}
