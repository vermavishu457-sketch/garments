/**
 * Vouchers area. `voucher.entry` routes to the accounting/invoice entry screen or
 * the inventory voucher screen by the voucher type's base.
 *
 * Params of voucher.entry: { voucherTypeId?, base?, voucherId?, date?, duplicateOf?, insertBefore? }
 *   voucherId  → alteration of an existing voucher
 *   base       → pick the first active voucher type with that base (e.g. 'Sales')
 */
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { OtherVouchers } from './OtherVouchers';
import { VoucherRouter } from './VoucherRouter';

export const screens: ScreenRegistry = {
  'voucher.entry': { title: 'Accounting Voucher Creation', component: VoucherRouter, needsCompany: true },
  // F10 "List of Voucher Types": params { current?: voucherTypeId, date? }; Enter → nav.replace('voucher.entry', { voucherTypeId }).
  'voucher.other': { title: 'Change Voucher Type', component: OtherVouchers, needsCompany: true },
};

export const gotoEntries: GotoEntry[] = [
  { label: 'Vouchers', group: 'Transactions', screen: 'voucher.entry', keywords: 'entry voucher' },
  {
    label: 'Sales Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Sales' },
    keywords: 'invoice bill f8',
  },
  {
    label: 'Purchase Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Purchase' },
    keywords: 'f9 bill',
  },
  {
    label: 'Payment Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Payment' },
    keywords: 'f5',
  },
  {
    label: 'Receipt Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Receipt' },
    keywords: 'f6',
  },
  {
    label: 'Contra Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Contra' },
    keywords: 'f4 bank cash',
  },
  {
    label: 'Journal Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Journal' },
    keywords: 'f7',
  },
  {
    label: 'Credit Note Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Credit Note' },
    keywords: 'return',
  },
  {
    label: 'Debit Note Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Debit Note' },
    keywords: 'return',
  },
  {
    label: 'Stock Journal Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Stock Journal' },
    keywords: 'transfer manufacture',
  },
  {
    label: 'Other Vouchers',
    group: 'Transactions',
    screen: 'voucher.other',
    keywords: 'f10 voucher types list change',
  },
  {
    label: 'Delivery Note Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Delivery Note' },
    keywords: 'alt+f8 dispatch challan',
  },
  {
    label: 'Receipt Note Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Receipt Note' },
    keywords: 'alt+f9 grn goods received',
  },
  {
    label: 'Sales Order Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Sales Order' },
    keywords: 'ctrl+f8 order',
  },
  {
    label: 'Purchase Order Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Purchase Order' },
    keywords: 'ctrl+f9 po order',
  },
  {
    label: 'Physical Stock Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Physical Stock' },
    keywords: 'ctrl+f7 count',
  },
  {
    label: 'Rejections In Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Rejections In' },
    keywords: 'ctrl+f6 return',
  },
  {
    label: 'Rejections Out Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Rejections Out' },
    keywords: 'ctrl+f5 return',
  },
  {
    label: 'Memorandum Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Memorandum' },
    keywords: 'ctrl+f10 memo',
  },
  {
    label: 'Reversing Journal Voucher',
    group: 'Transactions',
    screen: 'voucher.entry',
    params: { base: 'Reversing Journal' },
    keywords: 'journal',
  },
];
