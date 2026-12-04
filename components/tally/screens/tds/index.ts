/**
 * Area "tds" (completion wave): TallyPrime TDS and TCS for business payments.
 *
 *   tdsNature.create {name?} | .alter {id} | .display {id} | .list      TDS Nature of Payment
 *   tcsNature.create {name?} | .alter {id} | .display {id} | .list      TCS Nature of Goods
 *   report.tds-outstanding {tax, natureId?}   TDS / TCS Outstandings (+ interest u/s 201(1A) / 206C(7))
 *   report.tds-computation {tax}              TDS / TCS Computation
 *   report.tds-return {form}                  Form 26Q / 27Q / 27EQ (quarterly)
 *   report.tds-challans {tax}                 Challan Reconciliation
 *   report.tds-certificate {tax, partyId?}    Form 16A / Form 27D
 *
 * Also: F11 Enable TDS / TCS + deductor details (utilities/Settings.tsx → ./Features), ledger
 * fields (masters/LedgerForm.tsx → ./LedgerFields), voucher calculation (accounting/logic.ts and
 * Editor.tsx → lib/tally/engine/tds.ts, ./voucher), Stat Payment providers 'TDS' and 'TCS'
 * (lib/tally/engine/stat-payment.ts) registered below. Calculations: lib/tally/engine/tds.ts.
 */
import { registerStatTax } from '@/lib/tally/engine/stat-payment';
import { pendingStatPayment, statNatureOptions, type StatTax } from '@/lib/tally/engine/tds';
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { registerMasterDialog } from '../masters/quick-create';
import { STAT_KIND_INFO, STAT_KINDS } from './common';
import { makeStatScreens, TcsNatureForm, TdsNatureForm } from './Natures';
import {
  StatCertificateScreen,
  StatChallansScreen,
  StatComputationScreen,
  StatOutstandingScreen,
  StatReturnScreen,
} from './reports';

const FORMS = { tdsNature: TdsNatureForm, tcsNature: TcsNatureForm };
for (const kind of STAT_KINDS) registerMasterDialog(kind, FORMS[kind]);

const CHALLAN_FIELDS = [
  { key: 'bsrCode', label: 'BSR Code' },
  { key: 'challanNo', label: 'Challan Serial No.' },
  { key: 'challanDate', label: 'Challan Date', type: 'date' as const },
  { key: 'bankName', label: 'Bank Name' },
];

for (const tax of ['TDS', 'TCS'] as StatTax[]) {
  registerStatTax({
    id: tax,
    label: tax,
    options: (books) => statNatureOptions(books, tax),
    pendingPayment: (ctx) =>
      pendingStatPayment(ctx.books, tax, {
        date: ctx.date,
        from: ctx.from,
        to: ctx.to,
        natureId: ctx.option,
      }).map((l) => ({
        ledgerId: l.ledgerId,
        amount: l.amount,
        note: l.note,
        meta: { tax, natureId: l.natureId },
      })),
    challanFields: CHALLAN_FIELDS,
  });
}

export const screens: ScreenRegistry = {
  'report.tds-outstanding': {
    title: (p: { tax?: StatTax }) => `${p?.tax === 'TCS' ? 'TCS' : 'TDS'} Outstandings`,
    component: StatOutstandingScreen,
    needsCompany: true,
  },
  'report.tds-computation': {
    title: (p: { tax?: StatTax }) => `${p?.tax === 'TCS' ? 'TCS' : 'TDS'} Computation`,
    component: StatComputationScreen,
    needsCompany: true,
  },
  'report.tds-return': {
    title: (p: { form?: string }) => `Form ${p?.form === '27Q' || p?.form === '27EQ' ? p.form : '26Q'}`,
    component: StatReturnScreen,
    needsCompany: true,
  },
  'report.tds-challans': {
    title: 'Challan Reconciliation',
    component: StatChallansScreen,
    needsCompany: true,
  },
  'report.tds-certificate': {
    title: (p: { tax?: StatTax }) => (p?.tax === 'TCS' ? 'Form 27D' : 'Form 16A'),
    component: StatCertificateScreen,
    needsCompany: true,
  },
};

for (const kind of STAT_KINDS) {
  const s = makeStatScreens(kind, FORMS[kind]);
  const { label, list } = STAT_KIND_INFO[kind];
  screens[`${kind}.create`] = { title: `${label} Creation`, component: s.create, needsCompany: true };
  screens[`${kind}.alter`] = { title: `${label} Alteration`, component: s.alter, needsCompany: true };
  screens[`${kind}.display`] = { title: `${label} Display`, component: s.display, needsCompany: true };
  screens[`${kind}.list`] = { title: list, component: s.list, needsCompany: true };
}

const G_MASTERS = 'Statutory Masters';
const G_TDS = 'TDS Reports';
const G_TCS = 'TCS Reports';

export const gotoEntries: GotoEntry[] = [
  ...STAT_KINDS.flatMap((kind): GotoEntry[] => {
    const { label, list, keywords } = STAT_KIND_INFO[kind];
    return [
      {
        label: `Create ${label}`,
        group: G_MASTERS,
        screen: `${kind}.create`,
        keywords: `new master ${keywords}`,
      },
      {
        label: `Alter ${label}`,
        group: G_MASTERS,
        screen: 'master.pick',
        params: { kind, target: 'alter' },
        keywords: `edit master ${keywords}`,
      },
      { label: list, group: G_MASTERS, screen: `${kind}.list`, keywords: `chart ${keywords}` },
    ];
  }),
  {
    label: 'TDS Outstandings',
    group: G_TDS,
    screen: 'report.tds-outstanding',
    params: { tax: 'TDS' },
    keywords: 'tds payable deducted interest 201',
  },
  {
    label: 'TDS Computation',
    group: G_TDS,
    screen: 'report.tds-computation',
    params: { tax: 'TDS' },
    keywords: 'tds deductible deducted short',
  },
  {
    label: 'Form 26Q',
    group: G_TDS,
    screen: 'report.tds-return',
    params: { form: '26Q' },
    keywords: 'tds return quarterly',
  },
  {
    label: 'Form 27Q',
    group: G_TDS,
    screen: 'report.tds-return',
    params: { form: '27Q' },
    keywords: 'tds return non resident quarterly',
  },
  {
    label: 'Challan Reconciliation (TDS)',
    group: G_TDS,
    screen: 'report.tds-challans',
    params: { tax: 'TDS' },
    keywords: 'tds challan bsr 281',
  },
  {
    label: 'Form 16A',
    group: G_TDS,
    screen: 'report.tds-certificate',
    params: { tax: 'TDS' },
    keywords: 'tds certificate deductee',
  },
  {
    label: 'TCS Outstandings',
    group: G_TCS,
    screen: 'report.tds-outstanding',
    params: { tax: 'TCS' },
    keywords: 'tcs payable collected interest',
  },
  {
    label: 'TCS Computation',
    group: G_TCS,
    screen: 'report.tds-computation',
    params: { tax: 'TCS' },
    keywords: 'tcs collectable collected',
  },
  {
    label: 'Form 27EQ',
    group: G_TCS,
    screen: 'report.tds-return',
    params: { form: '27EQ' },
    keywords: 'tcs return quarterly',
  },
  {
    label: 'Challan Reconciliation (TCS)',
    group: G_TCS,
    screen: 'report.tds-challans',
    params: { tax: 'TCS' },
    keywords: 'tcs challan bsr',
  },
  {
    label: 'Form 27D',
    group: G_TCS,
    screen: 'report.tds-certificate',
    params: { tax: 'TCS' },
    keywords: 'tcs certificate collectee',
  },
];
