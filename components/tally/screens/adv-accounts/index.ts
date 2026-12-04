/**
 * Advanced accounts reports (area "adv-accounts"):
 *
 *   report.cost-centres       { view?: category | centre | vouchers | ledger | group, centreId?, ledgerId?, groupId?, categoryId?, from?, to? }
 *   report.budgets            { budgetId?, from?, to? }                Budget Variance
 *   report.interest           { view?: receivable | payable | ledger, ledgerId?, from?, to? }
 *   utility.interest-params   { ledgerId? }                            Interest Parameters of a ledger
 *   report.bills-pending      { kind: sales | purchase, asOf? }        Sales / Purchase Bills Pending
 *   report.outstanding-ageing { kind: receivables | payables | ledger, ledgerId?, asOf?, config? }
 *
 * Engines: lib/tally/engine/costing.ts, lib/tally/engine/interest.ts, ./logic.ts.
 */
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { Ageing, ageingTitle, type AgeingParams } from './Ageing';
import { BillsPending, type BillsPendingParams } from './BillsPending';
import { Budgets } from './Budgets';
import { CostCentres, costTitle, type CostParams } from './CostCentres';
import { InterestParamsScreen, InterestReport, interestTitle, type InterestReportParams } from './Interest';
import { billsPendingTitle } from './logic';

export const screens: ScreenRegistry = {
  'report.cost-centres': {
    title: (p: CostParams) => costTitle(p),
    component: CostCentres,
    needsCompany: true,
  },
  'report.budgets': {
    title: (p: { budgetId?: string | null }) => (p.budgetId ? 'Budget Variance' : 'Budgets'),
    component: Budgets,
    needsCompany: true,
  },
  'report.interest': {
    title: (p: InterestReportParams) => interestTitle(p),
    component: InterestReport,
    needsCompany: true,
  },
  'utility.interest-params': {
    title: 'Interest Parameters',
    component: InterestParamsScreen,
    needsCompany: true,
  },
  'report.bills-pending': {
    title: (p: BillsPendingParams) => billsPendingTitle(p.kind === 'purchase' ? 'purchase' : 'sales'),
    component: BillsPending,
    needsCompany: true,
  },
  'report.outstanding-ageing': {
    title: (p: AgeingParams) => ageingTitle(p),
    component: Ageing,
    needsCompany: true,
  },
};

const SOA = 'Statements of Accounts';
const SOI = 'Statements of Inventory';

export const gotoEntries: GotoEntry[] = [
  {
    label: 'Cost Centres',
    group: SOA,
    screen: 'report.cost-centres',
    keywords: 'cost centre category break-up',
  },
  {
    label: 'Cost Category Summary',
    group: SOA,
    screen: 'report.cost-centres',
    params: { view: 'category' },
    keywords: 'cost centres summary',
  },
  {
    label: 'Cost Centre Break-up',
    group: SOA,
    screen: 'report.cost-centres',
    params: { view: 'centre' },
    keywords: 'cost centre ledger-wise',
  },
  {
    label: 'Ledger Cost Centre Break-up',
    group: SOA,
    screen: 'report.cost-centres',
    params: { view: 'ledger' },
    keywords: 'cost centre ledger break-up',
  },
  {
    label: 'Group Cost Centre Break-up',
    group: SOA,
    screen: 'report.cost-centres',
    params: { view: 'group' },
    keywords: 'cost centre group break-up',
  },
  { label: 'Budget Variance', group: SOA, screen: 'report.budgets', keywords: 'budgets actuals variance' },
  {
    label: 'Interest Calculations',
    group: SOA,
    screen: 'report.interest',
    keywords: 'interest receivable payable',
  },
  {
    label: 'Interest Receivable',
    group: SOA,
    screen: 'report.interest',
    params: { view: 'receivable' },
    keywords: 'interest debtors',
  },
  {
    label: 'Interest Payable',
    group: SOA,
    screen: 'report.interest',
    params: { view: 'payable' },
    keywords: 'interest creditors',
  },
  {
    label: 'Ledger Interest',
    group: SOA,
    screen: 'report.interest',
    params: { view: 'ledger' },
    keywords: 'interest ledger',
  },
  {
    label: 'Interest Parameters',
    group: SOA,
    screen: 'utility.interest-params',
    keywords: 'interest rate ledger settings',
  },
  {
    label: 'Ageing Analysis (Bills)',
    group: SOA,
    screen: 'report.outstanding-ageing',
    params: { kind: 'receivables' },
    keywords: 'ageing outstanding receivables payables overdue bills',
  },
  {
    label: 'Sales Bills Pending',
    group: SOI,
    screen: 'report.bills-pending',
    params: { kind: 'sales' },
    keywords: 'delivery notes not invoiced tracking',
  },
  {
    label: 'Purchase Bills Pending',
    group: SOI,
    screen: 'report.bills-pending',
    params: { kind: 'purchase' },
    keywords: 'receipt notes not invoiced tracking',
  },
];
