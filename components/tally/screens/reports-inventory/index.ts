/**
 * Screens of the "reports-inventory" area: inventory reports and GST returns.
 * Merged by screens/registry.ts.
 *
 *   report.stock-summary {stockGroupId?, from?, to?}          Stock Summary / Stock Group Summary
 *   report.stock-item {stockItemId | stockGroupId | all, godownId?, from?, to?}  Monthly Summary
 *   report.stock-vouchers {stockItemId, from?, to?, godownId?} Stock Item Vouchers
 *   report.godown-summary {godownId?, stockGroupId?}          Godown Summary (list of godowns → stock in one)
 *   report.stock-category-summary {categoryId?}               Stock Category Summary
 *   report.movement-analysis {stockItemId?}                   Movement Analysis
 *   report.reorder-status {stockGroupId?}                     Reorder Status
 *   report.negative-stock                                     Negative Stock
 *   report.order-outstanding {kind: 'sales' | 'purchase'}     Sales / Purchase Order Outstandings
 *   report.gstr1 {section?}                                   GSTR-1
 *   report.gstr3b {section?}                                  GSTR-3B
 *   report.gst-hsn {direction?, hsn?}                         HSN/SAC Summary
 */
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { Gstr1Screen, Gstr3bScreen, GstHsnScreen } from './Gst';
import {
  MovementAnalysisScreen,
  NegativeStockScreen,
  OrderOutstandingScreen,
  ReorderStatusScreen,
} from './OtherInventory';
import { StockItemMonthlyScreen, StockItemVouchersScreen } from './StockItem';
import { CategorySummaryScreen, GodownSummaryScreen, StockSummaryScreen } from './StockSummary';

const GSTR1_TITLES: Record<string, string> = {
  b2b: 'GSTR-1 — B2B Invoices',
  b2cl: 'GSTR-1 — B2C (Large) Invoices',
  b2cs: 'GSTR-1 — B2C (Small) Invoices',
  exp: 'GSTR-1 — Exports',
  cdnr: 'GSTR-1 — Credit/Debit Notes (Registered)',
  cdnur: 'GSTR-1 — Credit/Debit Notes (Unregistered)',
  nil: 'GSTR-1 — Nil Rated Invoices',
  docs: 'GSTR-1 — Document Summary',
  included: 'GSTR-1 — Included in Return',
  uncertain: 'GSTR-1 — Uncertain Transactions',
  'not-relevant': 'GSTR-1 — Not Relevant',
};

export const screens: ScreenRegistry = {
  'report.stock-summary': {
    title: (p: { stockGroupId?: string }) => (p.stockGroupId ? 'Stock Group Summary' : 'Stock Summary'),
    component: StockSummaryScreen,
    needsCompany: true,
  },
  'report.stock-item': {
    title: (p: { stockItemId?: string; stockGroupId?: string; all?: boolean }) =>
      p.stockItemId
        ? 'Stock Item Monthly Summary'
        : p.stockGroupId || p.all
          ? 'Stock Group Monthly Summary'
          : 'Select Stock Item',
    component: StockItemMonthlyScreen,
    needsCompany: true,
  },
  'report.stock-vouchers': {
    title: (p: { stockItemId?: string }) => (p.stockItemId ? 'Stock Item Vouchers' : 'Select Stock Item'),
    component: StockItemVouchersScreen,
    needsCompany: true,
  },
  'report.godown-summary': {
    title: (p: { godownId?: string }) => (p.godownId ? 'Godown Summary' : 'Godowns'),
    component: GodownSummaryScreen,
    needsCompany: true,
  },
  'report.stock-category-summary': {
    title: 'Stock Category Summary',
    component: CategorySummaryScreen,
    needsCompany: true,
  },
  'report.movement-analysis': {
    title: (p: { stockItemId?: string }) => (p.stockItemId ? 'Item Movement Analysis' : 'Movement Analysis'),
    component: MovementAnalysisScreen,
    needsCompany: true,
  },
  'report.reorder-status': { title: 'Reorder Status', component: ReorderStatusScreen, needsCompany: true },
  'report.negative-stock': { title: 'Negative Stock', component: NegativeStockScreen, needsCompany: true },
  'report.order-outstanding': {
    title: (p: { kind?: string }) =>
      p.kind === 'purchase' ? 'Purchase Order Outstandings' : 'Sales Order Outstandings',
    component: OrderOutstandingScreen,
    needsCompany: true,
  },
  'report.gstr1': {
    title: (p: { section?: string }) => (p.section ? (GSTR1_TITLES[p.section] ?? 'GSTR-1') : 'GSTR-1'),
    component: Gstr1Screen,
    needsCompany: true,
  },
  'report.gstr3b': {
    title: (p: { section?: string }) =>
      p.section === 'payment' ? 'GSTR-3B — Payment of Tax' : p.section ? 'GSTR-3B — Vouchers' : 'GSTR-3B',
    component: Gstr3bScreen,
    needsCompany: true,
  },
  'report.gst-hsn': {
    title: (p: { hsn?: string }) => (p.hsn !== undefined ? 'HSN/SAC Vouchers' : 'HSN/SAC Summary'),
    component: GstHsnScreen,
    needsCompany: true,
  },
};

const INV = 'Inventory Reports';
const STAT = 'Statutory Reports';

export const gotoEntries: GotoEntry[] = [
  { label: 'Stock Summary', group: INV, screen: 'report.stock-summary', keywords: 'inventory closing stock' },
  {
    label: 'Stock Item',
    group: INV,
    screen: 'report.stock-item',
    keywords: 'monthly summary item inventory',
  },
  {
    label: 'Stock Item Vouchers',
    group: INV,
    screen: 'report.stock-vouchers',
    keywords: 'stock item register inward outward',
  },
  { label: 'Godown Summary', group: INV, screen: 'report.godown-summary', keywords: 'location warehouse' },
  {
    label: 'Stock Category Summary',
    group: INV,
    screen: 'report.stock-category-summary',
    keywords: 'categories',
  },
  {
    label: 'Movement Analysis',
    group: INV,
    screen: 'report.movement-analysis',
    keywords: 'inward outward party supplier customer',
  },
  {
    label: 'Reorder Status',
    group: INV,
    screen: 'report.reorder-status',
    keywords: 'minimum level shortfall',
  },
  { label: 'Negative Stock', group: INV, screen: 'report.negative-stock', keywords: 'exception' },
  {
    label: 'Sales Order Outstandings',
    group: INV,
    screen: 'report.order-outstanding',
    params: { kind: 'sales' },
    keywords: 'pending orders due',
  },
  {
    label: 'Purchase Order Outstandings',
    group: INV,
    screen: 'report.order-outstanding',
    params: { kind: 'purchase' },
    keywords: 'pending orders due',
  },
  { label: 'GSTR-1', group: STAT, screen: 'report.gstr1', keywords: 'gst return outward sales b2b b2c' },
  { label: 'GSTR-3B', group: STAT, screen: 'report.gstr3b', keywords: 'gst return itc payment' },
  {
    label: 'HSN/SAC Summary',
    group: STAT,
    screen: 'report.gst-hsn',
    params: { direction: 'outward' },
    keywords: 'gst hsn sac',
  },
];
