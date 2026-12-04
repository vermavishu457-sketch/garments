/**
 * Screens of the "reports-books" area: Day Book, Display More Reports (and its
 * sub-menus), Account Books, Cash/Bank Book(s), registers, outstandings,
 * exception reports, List of Accounts, Statistics and the report pickers.
 *
 *   report.daybook            { from?, to?, voucherTypeId? }
 *   report.more               { path? }        Display More Reports / sub-menus
 *   report.account-books
 *   report.cash-bank          { from?, to? }
 *   report.register           { base | voucherTypeId, from?, to? }   month-wise
 *   report.register-vouchers  { base | voucherTypeId, from, to }     a month's vouchers
 *   report.outstandings       { kind? }        menu, or the report when kind is given
 *   report.outstanding        { kind, ledgerId?, groupId?, overdueOnly?, asOf? }
 *   report.exceptions                          Exception Reports menu (Ctrl+J = popup)
 *   report.exception-vouchers { filter: optional | cancelled | post-dated | unbalanced }
 *   report.negative-ledgers, report.negative-stock-items
 *   report.voucher-clearing, report.list-of-accounts, report.statistics
 *   report.pick-ledger | pick-group | pick-stock-item | pick-stock-group | pick-godown
 *                             { next, nextParams? } → next { ...nextParams, <kind>Id }
 *
 * Other areas can open the Ctrl+J popup with openExceptionReports() from ./Exceptions.
 */
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { ListOfAccounts, Statistics } from './Accounts';
import { CashBank } from './CashBank';
import { DayBook, ExceptionVouchers, RegisterVouchers } from './DayBook';
import { NegativeLedgers, NegativeStockItems } from './Exceptions';
import { registerTitle, VOUCHER_FILTER_TITLES, type RegisterBase, type VoucherFilter } from './logic';
import { AccountBooks, ExceptionReportsMenu, MoreReports, moreTitle } from './MoreReports';
import { Outstanding, Outstandings, outstandingTitle, type OutstandingParams } from './Outstanding';
import {
  GodownPicker,
  GroupPicker,
  LedgerPicker,
  pickerTitle,
  StockGroupPicker,
  StockItemPicker,
} from './Pickers';
import { Register, VoucherClearing } from './Register';

type RegParams = { base?: RegisterBase; voucherTypeId?: string };

export const screens: ScreenRegistry = {
  'report.daybook': { title: 'Day Book', component: DayBook, needsCompany: true },
  'report.register-vouchers': { title: 'Voucher Register', component: RegisterVouchers, needsCompany: true },
  'report.exception-vouchers': {
    title: (p: { filter?: VoucherFilter }) => VOUCHER_FILTER_TITLES[p.filter ?? 'optional'],
    component: ExceptionVouchers,
    needsCompany: true,
  },
  'report.more': {
    title: (p: { path?: string }) => moreTitle(p.path),
    component: MoreReports,
    needsCompany: true,
  },
  'report.account-books': { title: 'Account Books', component: AccountBooks, needsCompany: true },
  'report.exceptions': { title: 'Exception Reports', component: ExceptionReportsMenu, needsCompany: true },
  'report.cash-bank': { title: 'Cash/Bank Summary', component: CashBank, needsCompany: true },
  'report.register': {
    title: (p: RegParams) =>
      p.voucherTypeId ? 'Voucher Register' : registerTitle(null, { base: p.base ?? 'Sales' }),
    component: Register,
    needsCompany: true,
  },
  'report.voucher-clearing': {
    title: 'Voucher Clearing Statement',
    component: VoucherClearing,
    needsCompany: true,
  },
  'report.outstandings': {
    title: (p: OutstandingParams) => outstandingTitle(p),
    component: Outstandings,
    needsCompany: true,
  },
  'report.outstanding': {
    title: (p: OutstandingParams) => outstandingTitle(p),
    component: Outstanding,
    needsCompany: true,
  },
  'report.negative-ledgers': { title: 'Negative Ledgers', component: NegativeLedgers, needsCompany: true },
  'report.negative-stock-items': {
    title: 'Negative Stock',
    component: NegativeStockItems,
    needsCompany: true,
  },
  'report.list-of-accounts': { title: 'List of Accounts', component: ListOfAccounts, needsCompany: true },
  'report.statistics': { title: 'Statistics', component: Statistics, needsCompany: true },
  'report.pick-ledger': { title: pickerTitle('ledger'), component: LedgerPicker, needsCompany: true },
  'report.pick-group': { title: pickerTitle('group'), component: GroupPicker, needsCompany: true },
  'report.pick-stock-item': {
    title: pickerTitle('stock-item'),
    component: StockItemPicker,
    needsCompany: true,
  },
  'report.pick-stock-group': {
    title: pickerTitle('stock-group'),
    component: StockGroupPicker,
    needsCompany: true,
  },
  'report.pick-godown': { title: pickerTitle('godown'), component: GodownPicker, needsCompany: true },
};

const ACC = 'Accounting Reports';
const BOOKS = 'Account Books';
const EXC = 'Exception Reports';
const INV = 'Inventory Books';

const register = (label: string, base: RegisterBase, keywords: string, group = BOOKS): GotoEntry => ({
  label,
  group,
  screen: 'report.register',
  params: { base },
  keywords: `register ${keywords}`,
});

export const gotoEntries: GotoEntry[] = [
  {
    label: 'Day Book',
    group: ACC,
    screen: 'report.daybook',
    keywords: 'daybook vouchers today transactions',
  },
  { label: 'Display More Reports', group: ACC, screen: 'report.more', keywords: 'reports menu' },
  { label: 'Account Books', group: BOOKS, screen: 'report.account-books', keywords: 'books registers' },
  {
    label: 'Cash/Bank Book(s)',
    group: BOOKS,
    screen: 'report.cash-bank',
    keywords: 'cash book bank book summary',
  },
  register('Sales Register', 'Sales', 'sales invoices'),
  register('Purchase Register', 'Purchase', 'purchase bills'),
  register('Payment Register', 'Payment', 'payments'),
  register('Receipt Register', 'Receipt', 'receipts'),
  register('Contra Register', 'Contra', 'contra cash bank'),
  register('Journal Register', 'Journal', 'journal'),
  register('Credit Note Register', 'Credit Note', 'sales return'),
  register('Debit Note Register', 'Debit Note', 'purchase return'),
  register('Memorandum Register', 'Memorandum', 'memo', EXC),
  register('Reversing Journal Register', 'Reversing Journal', 'reversing', EXC),
  register('Physical Stock Register', 'Physical Stock', 'stock count', INV),
  register('Stock Journal Register', 'Stock Journal', 'stock transfer', INV),
  register('Delivery Note Register', 'Delivery Note', 'delivery', INV),
  register('Receipt Note Register', 'Receipt Note', 'goods receipt', INV),
  register('Rejections In Register', 'Rejections In', 'rejection', INV),
  register('Rejections Out Register', 'Rejections Out', 'rejection', INV),
  register('Sales Order Book', 'Sales Order', 'orders', INV),
  register('Purchase Order Book', 'Purchase Order', 'orders', INV),
  {
    label: 'Voucher Clearing Statement',
    group: BOOKS,
    screen: 'report.voucher-clearing',
    keywords: 'bills cleared agst ref',
  },
  {
    label: 'Outstandings',
    group: 'Statements of Accounts',
    screen: 'report.outstandings',
    keywords: 'bills pending',
  },
  {
    label: 'Bills Receivable',
    group: 'Statements of Accounts',
    screen: 'report.outstanding',
    params: { kind: 'receivables' },
    keywords: 'outstanding receivables debtors pending bills',
  },
  {
    label: 'Bills Payable',
    group: 'Statements of Accounts',
    screen: 'report.outstanding',
    params: { kind: 'payables' },
    keywords: 'outstanding payables creditors pending bills',
  },
  {
    label: 'Ledger Outstandings',
    group: 'Statements of Accounts',
    screen: 'report.pick-ledger',
    params: { next: 'report.outstanding', nextParams: { kind: 'ledger' } },
    keywords: 'outstanding party bills',
  },
  {
    label: 'Group Outstandings',
    group: 'Statements of Accounts',
    screen: 'report.pick-group',
    params: { next: 'report.outstanding', nextParams: { kind: 'group' } },
    keywords: 'outstanding bills',
  },
  {
    label: 'Statistics',
    group: 'Statements of Accounts',
    screen: 'report.statistics',
    keywords: 'count vouchers masters',
  },
  {
    label: 'List of Accounts',
    group: 'Statements of Accounts',
    screen: 'report.list-of-accounts',
    keywords: 'chart ledgers groups',
  },
  { label: 'Exception Reports', group: EXC, screen: 'report.exceptions', keywords: 'ctrl+j exceptions' },
  {
    label: 'Negative Ledgers',
    group: EXC,
    screen: 'report.negative-ledgers',
    keywords: 'negative balance cash',
  },
  {
    label: 'Optional Vouchers',
    group: EXC,
    screen: 'report.exception-vouchers',
    params: { filter: 'optional' },
    keywords: 'optional register',
  },
  {
    label: 'Cancelled Vouchers',
    group: EXC,
    screen: 'report.exception-vouchers',
    params: { filter: 'cancelled' },
    keywords: 'cancelled',
  },
  {
    label: 'Post-Dated Vouchers',
    group: EXC,
    screen: 'report.exception-vouchers',
    params: { filter: 'post-dated' },
    keywords: 'post dated pdc',
  },
  {
    label: 'Voucher Verification',
    group: EXC,
    screen: 'report.exception-vouchers',
    params: { filter: 'unbalanced' },
    keywords: 'verify unbalanced errors',
  },
];
