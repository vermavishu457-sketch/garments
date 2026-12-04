/**
 * Screens of the "reports-financial" area: Balance Sheet, Profit & Loss A/c, Trial
 * Balance, Group Summary / Vouchers, Ledger Vouchers / Monthly Summary, Ratio
 * Analysis, Cash Flow, Funds Flow and the Dashboard. Merged by screens/registry.ts.
 */
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { CashFlowScreen, FundsFlowScreen, RatioAnalysisScreen } from './Analysis';
import { GroupSummaryScreen, TrialBalanceScreen } from './Balances';
import { DashboardScreen } from './Dashboard';
import { BalanceSheetScreen, ProfitLossScreen } from './Statements';
import { GroupVouchersScreen, LedgerMonthlyScreen, LedgerVouchersScreen } from './Vouchers';

export const screens: ScreenRegistry = {
  'report.balance-sheet': { title: 'Balance Sheet', component: BalanceSheetScreen, needsCompany: true },
  'report.profit-loss': { title: 'Profit & Loss A/c', component: ProfitLossScreen, needsCompany: true },
  'report.trial-balance': { title: 'Trial Balance', component: TrialBalanceScreen, needsCompany: true },
  'report.group-summary': { title: 'Group Summary', component: GroupSummaryScreen, needsCompany: true },
  'report.group-vouchers': { title: 'Group Vouchers', component: GroupVouchersScreen, needsCompany: true },
  'report.ledger-vouchers': { title: 'Ledger Vouchers', component: LedgerVouchersScreen, needsCompany: true },
  'report.ledger-monthly': {
    title: (p: { groupId?: string }) => (p.groupId ? 'Group Monthly Summary' : 'Ledger Monthly Summary'),
    component: LedgerMonthlyScreen,
    needsCompany: true,
  },
  'report.ratio': { title: 'Ratio Analysis', component: RatioAnalysisScreen, needsCompany: true },
  'report.cash-flow': { title: 'Cash Flow', component: CashFlowScreen, needsCompany: true },
  'report.funds-flow': { title: 'Funds Flow', component: FundsFlowScreen, needsCompany: true },
  'report.dashboard': { title: 'Dashboard', component: DashboardScreen, needsCompany: true },
};

export const gotoEntries: GotoEntry[] = [
  {
    label: 'Balance Sheet',
    group: 'Financial Statements',
    screen: 'report.balance-sheet',
    keywords: 'bs assets liabilities',
  },
  {
    label: 'Profit & Loss A/c',
    group: 'Financial Statements',
    screen: 'report.profit-loss',
    keywords: 'p&l pl income expenses trading',
  },
  { label: 'Trial Balance', group: 'Financial Statements', screen: 'report.trial-balance', keywords: 'tb' },
  {
    label: 'Ratio Analysis',
    group: 'Financial Statements',
    screen: 'report.ratio',
    keywords: 'ratios working capital',
  },
  {
    label: 'Cash Flow',
    group: 'Accounting Reports',
    screen: 'report.cash-flow',
    keywords: 'cash inflow outflow',
  },
  {
    label: 'Funds Flow',
    group: 'Accounting Reports',
    screen: 'report.funds-flow',
    keywords: 'working capital funds',
  },
  {
    label: 'Ledger Vouchers',
    group: 'Accounting Reports',
    screen: 'report.ledger-vouchers',
    keywords: 'ledger account statement book',
  },
  {
    label: 'Ledger Monthly Summary',
    group: 'Accounting Reports',
    screen: 'report.ledger-monthly',
    keywords: 'ledger month',
  },
  { label: 'Group Summary', group: 'Accounting Reports', screen: 'report.group-summary', keywords: 'group' },
  {
    label: 'Group Vouchers',
    group: 'Accounting Reports',
    screen: 'report.group-vouchers',
    keywords: 'group transactions',
  },
  { label: 'Dashboard', group: 'Accounting Reports', screen: 'report.dashboard', keywords: 'tiles overview' },
];
