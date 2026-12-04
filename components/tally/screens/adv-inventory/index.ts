/**
 * Advanced area "adv-inventory": stock query, batches, stock ageing, price levels /
 * price lists and bills of materials. Merged by screens/registry.ts.
 *
 *   report.stock-query {itemId? | stockItemId?, date?}          Stock Query (Alt+S in vouchers)
 *   report.batch-summary {stockItemId?, from?, to?}             Batch Summary (items → batches)
 *   report.batch-vouchers {stockItemId, batch, from?, to?}      Vouchers of one batch
 *   report.ageing-analysis {stockGroupId?, stockItemId?, date?, bounds?}  Stock Ageing Analysis
 *   priceLevels.edit                                           Price Levels (names)
 *   priceList.edit {stockGroupId?, level?, from?}              Price List (Stock Group)
 *   priceLevel.parties                                         Party Price Levels
 *   stockItem.bom {id? | stockItemId?}                          Bill of Materials of an item
 *
 * Voucher hooks: BatchCell (batch line of batch-wise items in item grids), fillFromBom
 * (Stock / Manufacturing Journal consumption from a BoM).
 */
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { AgeingScreen } from './Ageing';
import { BatchSummaryScreen, BatchVouchersScreen } from './BatchReports';
import { BomScreen } from './BomForm';
import { PartyPriceLevelsScreen, PriceLevelsScreen, PriceListScreen } from './PriceList';
import { StockQueryScreen } from './StockQuery';

export const screens: ScreenRegistry = {
  'report.stock-query': {
    title: (p: { itemId?: string; stockItemId?: string }) =>
      p.itemId || p.stockItemId ? 'Stock Query' : 'Select Stock Item',
    component: StockQueryScreen,
    needsCompany: true,
  },
  'report.batch-summary': {
    title: (p: { stockItemId?: string }) => (p.stockItemId ? 'Batch Summary (Stock Item)' : 'Batch Summary'),
    component: BatchSummaryScreen,
    needsCompany: true,
  },
  'report.batch-vouchers': { title: 'Batch Vouchers', component: BatchVouchersScreen, needsCompany: true },
  'report.ageing-analysis': {
    title: (p: { stockItemId?: string }) =>
      p.stockItemId ? 'Ageing Analysis (Stock Item)' : 'Stock Ageing Analysis',
    component: AgeingScreen,
    needsCompany: true,
  },
  'priceLevels.edit': { title: 'Price Levels', component: PriceLevelsScreen, needsCompany: true },
  'priceList.edit': { title: 'Price List (Stock Group)', component: PriceListScreen, needsCompany: true },
  'priceLevel.parties': {
    title: 'Party Price Levels',
    component: PartyPriceLevelsScreen,
    needsCompany: true,
  },
  'stockItem.bom': {
    title: (p: { id?: string; stockItemId?: string }) =>
      p.id || p.stockItemId ? 'Bill of Materials' : 'Select Stock Item',
    component: BomScreen,
    needsCompany: true,
  },
};

const INV = 'Inventory Reports';
const MASTERS = 'Inventory Masters';

export const gotoEntries: GotoEntry[] = [
  {
    label: 'Stock Query',
    group: INV,
    screen: 'report.stock-query',
    keywords: 'item details godown batch last purchase sales price alt+s',
  },
  {
    label: 'Batch Summary',
    group: INV,
    screen: 'report.batch-summary',
    keywords: 'batches lot expiry inventory books',
  },
  {
    label: 'Stock Ageing Analysis',
    group: INV,
    screen: 'report.ageing-analysis',
    keywords: 'ageing analysis age fifo old stock days inventory',
  },
  {
    label: 'Price Levels',
    group: MASTERS,
    screen: 'priceLevels.edit',
    keywords: 'price level wholesale retail dealer',
  },
  {
    label: 'Price List',
    group: MASTERS,
    screen: 'priceList.edit',
    keywords: 'price list stock group rate discount slab',
  },
  {
    label: 'Party Price Levels',
    group: MASTERS,
    screen: 'priceLevel.parties',
    keywords: 'customer price level debtors',
  },
  {
    label: 'Bill of Materials',
    group: MASTERS,
    screen: 'stockItem.bom',
    keywords: 'bom components manufacturing journal',
  },
];
