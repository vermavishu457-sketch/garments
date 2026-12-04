/**
 * Area "company-tools" (completion wave):
 *
 *   company.group          { id? }                       Group Company Creation / Alteration (Alt+K → Create → Alt+R)
 *   company.from-masters                                  Create Company from existing masters (Alt+K → Create → Alt+X)
 *   data.split                                            Split Company Data (Alt+Y → Split)
 *   group.balance-sheet    { groupId?, member?, from?, to? }   consolidated Balance Sheet (column per member + Total)
 *   group.profit-loss      { groupId?, member?, from?, to? }   consolidated Profit & Loss A/c (vertical)
 *   group.trial-balance    { groupId?, member?, from?, to? }   consolidated Trial Balance
 *   group.group-summary    { groupId?, groupName?, member?, from?, to? }
 *   group.ledger           { groupId?, memberId, ledgerId, from?, to? }  a member's Ledger Vouchers
 *   voucher.pos            Go To → POS Invoice (the first Sales type with "Use for POS invoicing")
 *   report.pos-register    { from?, to? }                 POS Register
 *
 * Voucher entry of a POS type goes to PosInvoice and voucher entry in a Group Company is
 * refused (both wired in vouchers/VoucherRouter). Engine: lib/tally/engine/consolidate.ts.
 */
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { GroupCompanyScreen, type GroupParams } from './GroupCompany';
import {
  GroupBalanceSheet,
  GroupGroupSummary,
  GroupProfitLoss,
  groupReportTitle,
  GroupTrialBalance,
  MemberLedger,
  type GroupReportParams,
} from './GroupReports';
import { PosShortcut } from './PosInvoice';
import { PosRegister } from './PosRegister';
import { CompanyFromMasters, SplitCompany } from './Split';

export const screens: ScreenRegistry = {
  'company.group': {
    title: (p: GroupParams) => (p.id ? 'Group Company Alteration' : 'Group Company Creation'),
    component: GroupCompanyScreen,
  },
  'company.from-masters': { title: 'Create Company from Existing Masters', component: CompanyFromMasters },
  'data.split': { title: 'Split Company Data', component: SplitCompany },
  'group.balance-sheet': {
    title: (p: GroupReportParams) => groupReportTitle('balance-sheet', p),
    component: GroupBalanceSheet,
    needsCompany: true,
  },
  'group.profit-loss': {
    title: (p: GroupReportParams) => groupReportTitle('profit-loss', p),
    component: GroupProfitLoss,
    needsCompany: true,
  },
  'group.trial-balance': {
    title: (p: GroupReportParams) => groupReportTitle('trial-balance', p),
    component: GroupTrialBalance,
    needsCompany: true,
  },
  'group.group-summary': {
    title: (p: GroupReportParams) => groupReportTitle('group-summary', p),
    component: GroupGroupSummary,
    needsCompany: true,
  },
  'group.ledger': { title: 'Ledger Vouchers', component: MemberLedger, needsCompany: true },
  'voucher.pos': { title: 'Accounting Voucher Creation', component: PosShortcut, needsCompany: true },
  'report.pos-register': { title: 'POS Register', component: PosRegister, needsCompany: true },
};

export const gotoEntries: GotoEntry[] = [
  {
    label: 'Group Company Creation',
    group: 'Company',
    screen: 'company.group',
    keywords: 'create group company consolidate members',
  },
  {
    label: 'Create Company from Masters',
    group: 'Company',
    screen: 'company.from-masters',
    keywords: 'copy masters new year branch',
  },
  { label: 'Split Company Data', group: 'Data', screen: 'data.split', keywords: 'split year new company' },
  {
    label: 'Group Balance Sheet',
    group: 'Group Company',
    screen: 'group.balance-sheet',
    keywords: 'consolidated balance sheet group company',
  },
  {
    label: 'Group Profit & Loss A/c',
    group: 'Group Company',
    screen: 'group.profit-loss',
    keywords: 'consolidated profit loss group company',
  },
  {
    label: 'Group Trial Balance',
    group: 'Group Company',
    screen: 'group.trial-balance',
    keywords: 'consolidated trial balance group company',
  },
  {
    label: 'Group Company Group Summary',
    group: 'Group Company',
    screen: 'group.group-summary',
    keywords: 'consolidated group summary',
  },
  {
    label: 'POS Invoice',
    group: 'Transactions',
    screen: 'voucher.pos',
    keywords: 'point of sale retail bill pos',
  },
  {
    label: 'POS Register',
    group: 'Account Books',
    screen: 'report.pos-register',
    keywords: 'pos register point of sale',
  },
];
