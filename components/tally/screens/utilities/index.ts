/**
 * Screens of the "utilities" area: Banking, Data (backup / restore / import /
 * export / sync / repair), Help, Company Features (F11) and Configuration (F12).
 * Merged by screens/registry.ts.
 */
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { BankingMenu, BankReconciliation, ChequeRegister, DepositSlip, PostDatedSummary } from './Banking';
import { DataBackup, DataRepair, DataRestore, DataSync } from './DataScreens';
import { HelpAbout, HelpShortcuts } from './Help';
import { DataExport, DataImport, exportTitle, importTitle } from './ImportExport';
import { CompanyFeaturesScreen, ConfigureScreen } from './Settings';

export const screens: ScreenRegistry = {
  'utility.banking': { title: 'Banking', component: BankingMenu, needsCompany: true },
  'utility.brs': {
    title: (p: { ledgerId?: string }) => (p.ledgerId ? 'Bank Reconciliation' : 'Select Bank'),
    component: BankReconciliation,
    needsCompany: true,
  },
  'utility.cheque-register': {
    title: (p: { ledgerId?: string }) => (p.ledgerId ? 'Cheque Register' : 'Select Bank'),
    component: ChequeRegister,
    needsCompany: true,
  },
  'utility.post-dated': { title: 'Post-Dated Summary', component: PostDatedSummary, needsCompany: true },
  'utility.deposit-slip': {
    title: (p: { ledgerId?: string }) => (p.ledgerId ? 'Deposit Slip' : 'Select Bank'),
    component: DepositSlip,
    needsCompany: true,
  },
  'data.backup': { title: 'Backup', component: DataBackup },
  'data.restore': { title: 'Restore', component: DataRestore },
  'data.sync': { title: 'Data Synchronisation', component: DataSync },
  'data.repair': { title: 'Repair', component: DataRepair },
  'data.import': { title: importTitle, component: DataImport },
  'data.export': { title: exportTitle, component: DataExport, needsCompany: true },
  'help.shortcuts': { title: 'Keyboard Shortcuts', component: HelpShortcuts },
  'help.about': { title: 'About', component: HelpAbout },
  features: { title: 'Company Features', component: CompanyFeaturesScreen, needsCompany: true },
  configure: { title: 'Configuration', component: ConfigureScreen, needsCompany: true },
};

export const gotoEntries: GotoEntry[] = [
  { label: 'Banking', group: 'Utilities', screen: 'utility.banking', keywords: 'bank utilities' },
  {
    label: 'Bank Reconciliation',
    group: 'Utilities',
    screen: 'utility.brs',
    keywords: 'brs bank date reconcile statement',
  },
  {
    label: 'Cheque Register',
    group: 'Utilities',
    screen: 'utility.cheque-register',
    keywords: 'cheque bank instrument',
  },
  {
    label: 'Post-Dated Summary',
    group: 'Utilities',
    screen: 'utility.post-dated',
    keywords: 'pdc post dated cheque',
  },
  {
    label: 'Deposit Slip',
    group: 'Utilities',
    screen: 'utility.deposit-slip',
    keywords: 'pay in slip cheque deposit bank',
  },
  {
    label: 'Import Bank Statement',
    group: 'Utilities',
    screen: 'data.import',
    params: { type: 'bank' },
    keywords: 'auto reconcile csv statement',
  },
  {
    label: 'Open Tally File (Import XML)',
    group: 'Data',
    screen: 'data.import',
    params: { type: 'tally' },
    keywords: 'tallyprime tally.erp erp9 xml import open file migrate',
  },
  {
    label: 'Import Masters',
    group: 'Data',
    screen: 'data.import',
    params: { type: 'masters' },
    keywords: 'csv excel json ledgers items',
  },
  {
    label: 'Import Transactions',
    group: 'Data',
    screen: 'data.import',
    params: { type: 'transactions' },
    keywords: 'vouchers xml json',
  },
  {
    label: 'Export in Tally Format (XML)',
    group: 'Data',
    screen: 'data.export',
    params: { type: 'tally' },
    keywords: 'tallyprime xml export',
  },
  {
    label: 'Export Masters',
    group: 'Data',
    screen: 'data.export',
    params: { type: 'masters' },
    keywords: 'csv excel json ledgers items',
  },
  {
    label: 'Export Transactions',
    group: 'Data',
    screen: 'data.export',
    params: { type: 'transactions' },
    keywords: 'vouchers csv excel json xml',
  },
  { label: 'Backup', group: 'Data', screen: 'data.backup', keywords: 'save copy download' },
  { label: 'Restore', group: 'Data', screen: 'data.restore', keywords: 'backup load' },
  {
    label: 'Data Synchronisation',
    group: 'Data',
    screen: 'data.sync',
    keywords: 'sync cloud save conflicts pending',
  },
  { label: 'Repair', group: 'Data', screen: 'data.repair', keywords: 'download again rewrite' },
  {
    label: 'Configuration (F12)',
    group: 'Data',
    screen: 'configure',
    keywords: 'f12 single entry dr cr narration vertical',
  },
  { label: 'Keyboard Shortcuts', group: 'Help', screen: 'help.shortcuts', keywords: 'keys hotkeys f1 help' },
  { label: 'About', group: 'Help', screen: 'help.about', keywords: 'version' },
];
