/**
 * Area "job-work" (completion wave): TallyPrime Job Order Processing. Merged by screens/registry.ts.
 *
 *   report.jw-order-book {kind: 'out'|'in'}                Job Work Out / In Order Book
 *   report.jw-material-register {base: 'Material Out'|'Material In'}  Material Movement Register
 *   report.jw-outstanding {kind}                          Job Work Outstandings
 *   report.jw-stock {kind}                                Stock with Job Worker / Stock of Principal
 *   report.jw-analysis {kind}                             Job Work Analysis (consumption vs BoM, scrap)
 *   report.itc04 {freq?}                                  ITC-04 (Table 4 / 5A, JSON + .xlsx)
 *
 * Voucher entry: Job Work Out / In Order and Material Out / In open JobWorkVoucher (via
 * vouchers/VoucherRouter) when F11 "Enable Job Order Processing" is on. Engine:
 * lib/tally/engine/job-work.ts. Godown flags: "Our stock with third party" (thirdParty) and
 * "Third party stock with us" (thirdPartyWithUs, left out of closing stock by engine/books.ts).
 */
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import {
  Itc04Screen,
  JwAnalysisScreen,
  JwMaterialRegisterScreen,
  JwOrderBookScreen,
  JwOutstandingScreen,
  JwStockScreen,
} from './reports';

export const screens: ScreenRegistry = {
  'report.jw-order-book': {
    title: (p: { kind?: string }) => (p.kind === 'in' ? 'Job Work In Order Book' : 'Job Work Out Order Book'),
    component: JwOrderBookScreen,
    needsCompany: true,
  },
  'report.jw-material-register': {
    title: (p: { base?: string }) =>
      p.base === 'Material In' ? 'Material In Register' : 'Material Out Register',
    component: JwMaterialRegisterScreen,
    needsCompany: true,
  },
  'report.jw-outstanding': {
    title: (p: { kind?: string }) =>
      p.kind === 'in' ? 'Job Work In Order Outstandings' : 'Job Work Out Order Outstandings',
    component: JwOutstandingScreen,
    needsCompany: true,
  },
  'report.jw-stock': {
    title: (p: { kind?: string }) => (p.kind === 'in' ? 'Stock of Principal' : 'Stock with Job Worker'),
    component: JwStockScreen,
    needsCompany: true,
  },
  'report.jw-analysis': {
    title: 'Job Work Analysis',
    component: JwAnalysisScreen,
    needsCompany: true,
  },
  'report.itc04': { title: 'ITC-04', component: Itc04Screen, needsCompany: true },
};

const JW = 'Job Work Reports';

export const gotoEntries: GotoEntry[] = [
  {
    label: 'Job Work Out Order Book',
    group: JW,
    screen: 'report.jw-order-book',
    params: { kind: 'out' },
    keywords: 'job work out orders job worker fabricator stitching',
  },
  {
    label: 'Job Work In Order Book',
    group: JW,
    screen: 'report.jw-order-book',
    params: { kind: 'in' },
    keywords: 'job work in orders principal',
  },
  {
    label: 'Material Out Register',
    group: JW,
    screen: 'report.jw-material-register',
    params: { base: 'Material Out' },
    keywords: 'material movement register out sent job worker challan',
  },
  {
    label: 'Material In Register',
    group: JW,
    screen: 'report.jw-material-register',
    params: { base: 'Material In' },
    keywords: 'material movement register in received job worker',
  },
  {
    label: 'Job Work Out Order Outstandings',
    group: JW,
    screen: 'report.jw-outstanding',
    params: { kind: 'out' },
    keywords: 'job work outstandings pending components finished goods job worker',
  },
  {
    label: 'Job Work In Order Outstandings',
    group: JW,
    screen: 'report.jw-outstanding',
    params: { kind: 'in' },
    keywords: 'job work outstandings principal pending',
  },
  {
    label: 'Stock with Job Worker',
    group: JW,
    screen: 'report.jw-stock',
    params: { kind: 'out' },
    keywords: 'our stock with third party job worker godown',
  },
  {
    label: 'Stock of Principal',
    group: JW,
    screen: 'report.jw-stock',
    params: { kind: 'in' },
    keywords: 'third party stock with us principal material',
  },
  {
    label: 'Job Work Analysis',
    group: JW,
    screen: 'report.jw-analysis',
    params: { kind: 'out' },
    keywords: 'consumption variance bom scrap wastage job work',
  },
  {
    label: 'ITC-04',
    group: 'Statutory Reports',
    screen: 'report.itc04',
    keywords: 'itc 04 itc04 gst job work return challan quarterly half yearly',
  },
];
