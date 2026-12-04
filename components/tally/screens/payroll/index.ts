/**
 * Payroll area (TallyPrime "Maintain Payroll", F11). Screens:
 *
 *   <kind>.create {name?, defaults?} | <kind>.alter {id} | <kind>.display {id} | <kind>.list
 *       kind ∈ employeeGroup, employee, payHead, attendanceType
 *   payroll.salary {employeeId} | {groupId}     Salary Details (effective-dated pay heads + rates)
 *   payroll.salary.pick                         choose whose Salary Details
 *   report.pay-slip | report.pay-sheet | report.attendance-sheet | report.payroll-statement |
 *   report.employee-breakup | report.payroll-register | report.payroll-vouchers | report.payroll-pick
 *
 * Vouchers: voucher.entry routes the bases 'Attendance' and 'Payroll' here
 * (screens/vouchers/VoucherRouter.tsx). The calculations live in lib/tally/engine/payroll.ts.
 *
 * Payroll statutory (F11 "Enable Payroll Statutory"; lib/tally/engine/payroll-statutory.ts):
 *   payroll.statutory-details {home?}   company PF / ESI / PT / income tax details
 *   report.pf-monthly | report.esi-monthly | report.pt-computation | report.form-24q |
 *   report.form-16 | report.payroll-stat-computation
 * and the Stat Payment providers PF, ESI, PT and Income Tax (lib/tally/engine/stat-payment.ts).
 */
import { getPayroll } from '@/lib/tally/engine/payroll';
import { payrollStatProviders } from '@/lib/tally/engine/payroll-statutory';
import { registerStatTax } from '@/lib/tally/engine/stat-payment';
import type { GotoEntry, ScreenRegistry } from '../../core/screens';
import { registerMasterDialog } from '../masters/quick-create';
import { PAYROLL_KIND_INFO, PAYROLL_KINDS, type PayrollKind } from './common';
import { makePayrollScreens } from './lists';
import { AttendanceTypeForm, EmployeeForm, EmployeeGroupForm, PayHeadForm } from './masters';
import {
  AttendanceSheetScreen,
  EmployeeBreakupScreen,
  PayrollPick,
  PayrollRegisterScreen,
  PayrollStatementScreen,
  PayrollVouchersScreen,
  PaySheetScreen,
  PaySlipScreen,
} from './reports';
import { SalaryDetails, SalaryPick } from './salary';
import { PayrollStatutoryDetailsScreen } from './statutory';
import {
  EsiMonthlyScreen,
  Form16Screen,
  Form24QScreen,
  PayrollStatComputationScreen,
  PfMonthlyScreen,
  PtComputationScreen,
} from './statutory-reports';

const FORMS = {
  employeeGroup: EmployeeGroupForm,
  employee: EmployeeForm,
  payHead: PayHeadForm,
  attendanceType: AttendanceTypeForm,
} satisfies Record<PayrollKind, unknown>;

for (const kind of PAYROLL_KINDS) registerMasterDialog(kind, FORMS[kind]);

// Stat Payment (Payment voucher Ctrl+F): PF, ESI, PT and Income Tax pending liabilities.
for (const p of payrollStatProviders((books) =>
  books.store ? getPayroll(books.store, books.companyId) : null,
))
  registerStatTax(p);

export const screens: ScreenRegistry = {
  'payroll.salary': {
    title: (p: { employeeId?: string }) =>
      p?.employeeId ? 'Employee Salary Details' : 'Employee Group Salary Details',
    component: SalaryDetails,
    needsCompany: true,
  },
  'payroll.salary.pick': { title: 'Salary Details', component: SalaryPick, needsCompany: true },
  'report.pay-slip': { title: 'Pay Slip', component: PaySlipScreen, needsCompany: true },
  'report.pay-sheet': { title: 'Pay Sheet', component: PaySheetScreen, needsCompany: true },
  'report.attendance-sheet': {
    title: 'Attendance Sheet',
    component: AttendanceSheetScreen,
    needsCompany: true,
  },
  'report.payroll-statement': {
    title: 'Payroll Statement',
    component: PayrollStatementScreen,
    needsCompany: true,
  },
  'report.employee-breakup': {
    title: 'Employee Pay Head Breakup',
    component: EmployeeBreakupScreen,
    needsCompany: true,
  },
  'report.payroll-register': {
    title: 'Payroll Register',
    component: PayrollRegisterScreen,
    needsCompany: true,
  },
  'report.payroll-vouchers': {
    title: 'Payroll Vouchers',
    component: PayrollVouchersScreen,
    needsCompany: true,
  },
  'report.payroll-pick': { title: 'Payroll Reports', component: PayrollPick, needsCompany: true },
  'payroll.statutory-details': {
    title: 'Payroll Statutory Details',
    component: PayrollStatutoryDetailsScreen,
    needsCompany: true,
  },
  'report.pf-monthly': { title: 'PF Monthly Statement', component: PfMonthlyScreen, needsCompany: true },
  'report.esi-monthly': {
    title: 'ESI Monthly Contribution',
    component: EsiMonthlyScreen,
    needsCompany: true,
  },
  'report.pt-computation': {
    title: 'Professional Tax Computation',
    component: PtComputationScreen,
    needsCompany: true,
  },
  'report.form-24q': { title: 'Form 24Q', component: Form24QScreen, needsCompany: true },
  'report.form-16': { title: 'Form 16', component: Form16Screen, needsCompany: true },
  'report.payroll-stat-computation': {
    title: 'Payroll Statutory Computation',
    component: PayrollStatComputationScreen,
    needsCompany: true,
  },
};

for (const kind of PAYROLL_KINDS) {
  const s = makePayrollScreens(kind, FORMS[kind]);
  const { label, plural } = PAYROLL_KIND_INFO[kind];
  screens[`${kind}.create`] = { title: `${label} Creation`, component: s.create, needsCompany: true };
  screens[`${kind}.alter`] = { title: `${label} Alteration`, component: s.alter, needsCompany: true };
  screens[`${kind}.display`] = { title: `${label} Display`, component: s.display, needsCompany: true };
  screens[`${kind}.list`] = { title: `List of ${plural}`, component: s.list, needsCompany: true };
}

const G_MASTERS = 'Payroll Masters';
const G_REPORTS = 'Payroll Reports';
const G_VOUCHERS = 'Transactions';
const G_STAT = 'Payroll Statutory Reports';

export const gotoEntries: GotoEntry[] = [
  ...PAYROLL_KINDS.flatMap((kind): GotoEntry[] => {
    const { label, plural, keywords } = PAYROLL_KIND_INFO[kind];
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
        keywords: `edit modify master ${keywords}`,
      },
      {
        label: `Display ${label}`,
        group: G_MASTERS,
        screen: 'master.pick',
        params: { kind, target: 'display' },
        keywords: `view master ${keywords}`,
      },
      { label: `List of ${plural}`, group: G_MASTERS, screen: `${kind}.list`, keywords: `chart ${keywords}` },
    ];
  }),
  {
    label: 'Salary Details',
    group: G_MASTERS,
    screen: 'payroll.salary.pick',
    keywords: 'payroll salary structure pay heads rates',
  },
  {
    label: 'Attendance Voucher',
    group: G_VOUCHERS,
    screen: 'voucher.entry',
    params: { base: 'Attendance' },
    keywords: 'payroll attendance production leave',
  },
  {
    label: 'Payroll Voucher',
    group: G_VOUCHERS,
    screen: 'voucher.entry',
    params: { base: 'Payroll' },
    keywords: 'ctrl+f4 salary payroll process',
  },
  { label: 'Pay Slip', group: G_REPORTS, screen: 'report.pay-slip', keywords: 'payroll payslip salary slip' },
  {
    label: 'Pay Sheet',
    group: G_REPORTS,
    screen: 'report.pay-sheet',
    keywords: 'payroll paysheet salary sheet',
  },
  {
    label: 'Attendance Sheet',
    group: G_REPORTS,
    screen: 'report.attendance-sheet',
    keywords: 'payroll attendance',
  },
  {
    label: 'Payroll Statement',
    group: G_REPORTS,
    screen: 'report.payroll-statement',
    keywords: 'payroll pay head statement',
  },
  {
    label: 'Employee Pay Head Breakup',
    group: G_REPORTS,
    screen: 'report.employee-breakup',
    keywords: 'payroll employee breakup',
  },
  {
    label: 'Payroll Register',
    group: G_REPORTS,
    screen: 'report.payroll-register',
    keywords: 'payroll register monthly',
  },
  {
    label: 'Payroll Statutory Details',
    group: G_MASTERS,
    screen: 'payroll.statutory-details',
    keywords: 'pf esi professional tax pt tan establishment code statutory payroll',
  },
  {
    label: 'PF Monthly Statement',
    group: G_STAT,
    screen: 'report.pf-monthly',
    keywords: 'provident fund epf eps edli ecr epfo challan uan',
  },
  {
    label: 'PF ECR File',
    group: G_STAT,
    screen: 'report.pf-monthly',
    keywords: 'electronic challan cum return epfo upload text',
  },
  {
    label: 'ESI Monthly Contribution',
    group: G_STAT,
    screen: 'report.esi-monthly',
    keywords: 'esic employee state insurance mc template upload',
  },
  {
    label: 'Professional Tax Computation',
    group: G_STAT,
    screen: 'report.pt-computation',
    keywords: 'pt profession tax slabs',
  },
  {
    label: 'Form 24Q',
    group: G_STAT,
    screen: 'report.form-24q',
    keywords: 'tds salary quarterly return annexure income tax',
  },
  {
    label: 'Form 16',
    group: G_STAT,
    screen: 'report.form-16',
    keywords: 'part b tds certificate salary income tax computation',
  },
  {
    label: 'Payroll Statutory Computation',
    group: G_STAT,
    screen: 'report.payroll-stat-computation',
    keywords: 'pf esi pt tds liability paid balance statutory payroll',
  },
];
