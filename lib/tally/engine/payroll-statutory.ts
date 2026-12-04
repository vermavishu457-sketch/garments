/**
 * Payroll statutory for India (TallyPrime F11 "Enable Payroll Statutory"): pure
 * calculations, no React.
 *
 *   statutoryConfig(company)                 company details merged with the statutory defaults
 *   pfContribution(wages, cfg.pf, opts)      EPF / EPS / EDLI / admin of one month
 *   esiContribution(gross, cfg.esi, opts)    ESI employee / employer of one month
 *   ptForMonth(cfg.pt, gross, month, …)      Professional Tax by the state's slabs
 *   incomeTaxOn(taxable, regime, age)        tax, 87A rebate (+ marginal relief), surcharge, cess
 *   taxableSalary(…) / monthlyTds(…)         TDS on salary (section 192)
 *   payrollStatutoryAutoFill(pay, books, …)  Payroll Auto Fill (Ctrl+F) with the statutory heads
 *   pfMonthly / ecrText / esiMonthly / esiMcRows / ptComputation / form24q / annualTax
 *   statLiability / STAT_PROVIDERS           pending PF / ESI / PT / income tax for Stat Payment
 *
 * Rules (FY 2025-26, re-checked; cited in tests/unit/tally-payroll-statutory.test.ts):
 *  · EPF: employee 12% of EPF wages (A/c 1); employer 12% split into EPS 8.33% of wages
 *    capped at the ₹15,000 ceiling (A/c 10, max ₹1,250) and EPF = 12% − EPS (A/c 1);
 *    EDLI 0.5% of wages capped at ₹15,000 (A/c 21, max ₹75); admin charges 0.5% of EPF
 *    wages (A/c 2), minimum ₹500 a month per establishment; EDLI admin (A/c 22) nil since
 *    1-Apr-2017. Contributions are rounded to the nearest rupee. EPS stops at age 58.
 *  · ESI: employees with gross wages up to ₹21,000 a month; employee 0.75%, employer 3.25%,
 *    each rounded up to the next rupee; no employee share when the average daily wage is
 *    ₹176 or less. Contribution periods Apr–Sep and Oct–Mar: an employee covered at the
 *    start of a period keeps contributing to its end even when his wages go above ₹21,000.
 *  · Professional Tax: monthly slabs of the state (Maharashtra ₹300 in February).
 *  · Income tax (section 192): new regime (115BAC) standard deduction ₹75,000, slabs
 *    0–4L nil, 4–8L 5%, 8–12L 10%, 12–16L 15%, 16–20L 20%, 20–24L 25%, above 30%; 87A
 *    rebate up to ₹60,000 when taxable income ≤ ₹12 lakh, with marginal relief above it.
 *    Old regime: standard deduction ₹50,000, slabs 0–2.5L nil (3L at 60+, 5L at 80+),
 *    –5L 5%, –10L 20%, above 30%; 80C ≤ ₹1.5 lakh, 80CCD(1B) ≤ ₹50,000; 87A ≤ ₹12,500
 *    up to ₹5 lakh. Surcharge 10/15/25% (old regime 37% above ₹5 crore) with marginal
 *    relief; health & education cess 4%. Total income rounded to ₹10 (288A), tax to ₹10
 *    (288B). Monthly TDS = (annual tax − TDS so far) ÷ months left in the year.
 */
import { addDays, addMonths, endOfMonth, parseISO, round2, startOfMonth } from '../format';
import type {
  Company,
  Employee,
  ISODate,
  PayHead,
  PtSlabDef,
  StatutoryPayType,
  TallyRecord,
  TaxDeclarations,
} from '../types';
import type { Books } from './books';
import {
  attendanceTotals,
  payHeadEffect,
  payRecords,
  payrollAutoFill,
  periodDays,
  type AutoFillInput,
  type Payroll,
  type PayContext,
  type StatutoryPayHook,
} from './payroll';
import type { StatContext, StatLine, StatTaxProvider } from './stat-payment';

/* ================================================================ types */

export type StatTaxId = 'PF' | 'ESI' | 'PT' | 'Income Tax';

export interface StatutoryTypeInfo {
  type: StatutoryPayType;
  /** TallyPrime's "Statutory pay type" label. */
  label: string;
  /** The pay head type it belongs under. */
  payHeadType: string;
  tax: StatTaxId;
  /** EPFO account number (1, 2, 10, 21, 22). */
  account?: string;
}

/** Statutory pay types in TallyPrime's list order, per pay head type. */
export const STATUTORY_PAY_TYPES: readonly StatutoryTypeInfo[] = [
  {
    type: 'pf-ee',
    label: 'PF Account (A/c No. 1)',
    payHeadType: "Employees' Statutory Deductions",
    tax: 'PF',
    account: '1',
  },
  {
    type: 'esi-ee',
    label: 'Employee State Insurance',
    payHeadType: "Employees' Statutory Deductions",
    tax: 'ESI',
  },
  { type: 'pt', label: 'Professional Tax', payHeadType: "Employees' Statutory Deductions", tax: 'PT' },
  {
    type: 'income-tax',
    label: 'Income Tax',
    payHeadType: "Employees' Statutory Deductions",
    tax: 'Income Tax',
  },
  {
    type: 'eps',
    label: 'EPS Account (A/c No. 10)',
    payHeadType: "Employer's Statutory Contributions",
    tax: 'PF',
    account: '10',
  },
  {
    type: 'pf-er',
    label: 'PF Account (A/c No. 1)',
    payHeadType: "Employer's Statutory Contributions",
    tax: 'PF',
    account: '1',
  },
  {
    type: 'esi-er',
    label: 'Employee State Insurance',
    payHeadType: "Employer's Statutory Contributions",
    tax: 'ESI',
  },
  {
    type: 'pf-admin',
    label: 'Admin Charges (A/c No. 2)',
    payHeadType: "Employer's Other Charges",
    tax: 'PF',
    account: '2',
  },
  {
    type: 'edli',
    label: 'EDLI Contribution (A/c No. 21)',
    payHeadType: "Employer's Other Charges",
    tax: 'PF',
    account: '21',
  },
  {
    type: 'edli-admin',
    label: 'EDLI Admin Charges (A/c No. 22)',
    payHeadType: "Employer's Other Charges",
    tax: 'PF',
    account: '22',
  },
];

export function statutoryTypeInfo(type: StatutoryPayType | undefined): StatutoryTypeInfo | undefined {
  return type ? STATUTORY_PAY_TYPES.find((t) => t.type === type) : undefined;
}

/** Statutory pay types offered for a pay head type (empty → the field is not shown). */
export function statutoryTypesFor(payHeadType: string): StatutoryTypeInfo[] {
  return STATUTORY_PAY_TYPES.filter((t) => t.payHeadType === payHeadType);
}

/** Long description of a statutory pay type for reports ("Employer's EPS (A/c No. 10)"). */
export const STATUTORY_TYPE_TITLE: Record<StatutoryPayType, string> = {
  'pf-ee': "Employee's PF Contribution (A/c No. 1)",
  'pf-er': "Employer's EPF Contribution (A/c No. 1)",
  eps: "Employer's EPS Contribution (A/c No. 10)",
  'pf-admin': 'PF Admin Charges (A/c No. 2)',
  edli: 'EDLI Contribution (A/c No. 21)',
  'edli-admin': 'EDLI Admin Charges (A/c No. 22)',
  'esi-ee': "Employee's ESI Contribution",
  'esi-er': "Employer's ESI Contribution",
  pt: 'Professional Tax',
  'income-tax': 'Income Tax (TDS on Salary)',
};

/* ============================================================== config */

export interface PfConfig {
  establishmentCode: string;
  establishmentName: string;
  wageCeiling: number;
  restrictToCeiling: boolean;
  eeRate: number;
  erRate: number;
  epsRate: number;
  adminRate: number;
  adminMin: number;
  edliRate: number;
  edliAdminRate: number;
}

export interface EsiConfig {
  employerCode: string;
  branchOffice: string;
  eligibility: number;
  eeRate: number;
  erRate: number;
  eeExemptDailyWage: number;
}

export interface PtConfig {
  state: string;
  registrationNo: string;
  slabs: PtSlabDef[];
  femaleSlabs?: PtSlabDef[];
  /** Half-yearly tax (Tamil Nadu): deducted in September and March on the half year's gross. */
  halfYearly: boolean;
}

export interface IncomeTaxConfig {
  tan: string;
  circle: string;
  responsiblePerson: string;
  designation: string;
  defaultRegime: TaxRegime;
}

export interface StatutoryConfig {
  pf: PfConfig;
  esi: EsiConfig;
  pt: PtConfig;
  incomeTax: IncomeTaxConfig;
}

export const PF_DEFAULTS: PfConfig = {
  establishmentCode: '',
  establishmentName: '',
  wageCeiling: 15000,
  restrictToCeiling: true,
  eeRate: 12,
  erRate: 12,
  epsRate: 8.33,
  adminRate: 0.5,
  adminMin: 500,
  edliRate: 0.5,
  edliAdminRate: 0,
};

export const ESI_DEFAULTS: EsiConfig = {
  employerCode: '',
  branchOffice: '',
  eligibility: 21000,
  eeRate: 0.75,
  erRate: 3.25,
  eeExemptDailyWage: 176,
};

export interface PtRule {
  state: string;
  slabs: PtSlabDef[];
  femaleSlabs?: PtSlabDef[];
  halfYearly?: boolean;
  /** Where the slabs come from (shown in the PT details). */
  source: string;
}

/** Built-in Professional Tax slabs (monthly gross, inclusive upper limits). Editable per company. */
export const PT_RULES: readonly PtRule[] = [
  {
    state: 'Maharashtra',
    slabs: [
      { upTo: 7500, amount: 0 },
      { upTo: 10000, amount: 175 },
      { upTo: null, amount: 200, febAmount: 300 },
    ],
    femaleSlabs: [
      { upTo: 25000, amount: 0 },
      { upTo: null, amount: 200, febAmount: 300 },
    ],
    source: 'Maharashtra Profession Tax Act, Schedule I entry 1 (women up to ₹25,000 nil); ₹300 in February',
  },
  {
    state: 'Karnataka',
    slabs: [
      { upTo: 24999, amount: 0 },
      { upTo: null, amount: 200, febAmount: 300 },
    ],
    source: 'Karnataka Tax on Professions Act: ₹25,000 and above ₹200 (₹300 in February from 2025-26)',
  },
  {
    state: 'West Bengal',
    slabs: [
      { upTo: 10000, amount: 0 },
      { upTo: 15000, amount: 110 },
      { upTo: 25000, amount: 130 },
      { upTo: 40000, amount: 150 },
      { upTo: null, amount: 200 },
    ],
    source: 'West Bengal State Tax on Professions Act, Schedule entry 1',
  },
  {
    state: 'Tamil Nadu',
    halfYearly: true,
    slabs: [
      { upTo: 21000, amount: 0 },
      { upTo: 30000, amount: 180 },
      { upTo: 45000, amount: 425 },
      { upTo: 60000, amount: 930 },
      { upTo: 75000, amount: 1025 },
      { upTo: null, amount: 1250 },
    ],
    source: 'Tamil Nadu (Greater Chennai Corporation) half-yearly slabs on the half year’s gross',
  },
  {
    state: 'Gujarat',
    slabs: [
      { upTo: 11999, amount: 0 },
      { upTo: null, amount: 200 },
    ],
    source: 'Gujarat State Tax on Professions Act: ₹12,000 and above ₹200',
  },
  {
    state: 'Telangana',
    slabs: [
      { upTo: 15000, amount: 0 },
      { upTo: 20000, amount: 150 },
      { upTo: null, amount: 200 },
    ],
    source: 'Telangana Tax on Professions Act, Schedule entry 1',
  },
];

export function ptRule(state: string | undefined): PtRule | undefined {
  return PT_RULES.find((r) => r.state === state);
}

/** Company payroll statutory details merged with the statutory defaults. */
export function statutoryConfig(company: Pick<Company, 'state' | 'payrollStatutory'>): StatutoryConfig {
  const d = company.payrollStatutory ?? {};
  const num = (v: number | undefined, def: number) => (typeof v === 'number' && Number.isFinite(v) ? v : def);
  const pf: PfConfig = {
    establishmentCode: d.pf?.establishmentCode ?? '',
    establishmentName: d.pf?.establishmentName ?? '',
    wageCeiling: num(d.pf?.wageCeiling, PF_DEFAULTS.wageCeiling),
    restrictToCeiling: d.pf?.restrictToCeiling ?? PF_DEFAULTS.restrictToCeiling,
    eeRate: num(d.pf?.eeRate, PF_DEFAULTS.eeRate),
    erRate: num(d.pf?.erRate, PF_DEFAULTS.erRate),
    epsRate: num(d.pf?.epsRate, PF_DEFAULTS.epsRate),
    adminRate: num(d.pf?.adminRate, PF_DEFAULTS.adminRate),
    adminMin: num(d.pf?.adminMin, PF_DEFAULTS.adminMin),
    edliRate: num(d.pf?.edliRate, PF_DEFAULTS.edliRate),
    edliAdminRate: num(d.pf?.edliAdminRate, PF_DEFAULTS.edliAdminRate),
  };
  const esi: EsiConfig = {
    employerCode: d.esi?.employerCode ?? '',
    branchOffice: d.esi?.branchOffice ?? '',
    eligibility: num(d.esi?.eligibility, ESI_DEFAULTS.eligibility),
    eeRate: num(d.esi?.eeRate, ESI_DEFAULTS.eeRate),
    erRate: num(d.esi?.erRate, ESI_DEFAULTS.erRate),
    eeExemptDailyWage: num(d.esi?.eeExemptDailyWage, ESI_DEFAULTS.eeExemptDailyWage),
  };
  const state = d.pt?.state ?? company.state ?? '';
  const rule = ptRule(state);
  const pt: PtConfig = {
    state,
    registrationNo: d.pt?.registrationNo ?? '',
    slabs: d.pt?.slabs?.length ? d.pt.slabs : (rule?.slabs ?? []),
    femaleSlabs: d.pt?.femaleSlabs?.length ? d.pt.femaleSlabs : rule?.femaleSlabs,
    halfYearly: Boolean(rule?.halfYearly),
  };
  const incomeTax: IncomeTaxConfig = {
    tan: d.incomeTax?.tan ?? '',
    circle: d.incomeTax?.circle ?? '',
    responsiblePerson: d.incomeTax?.responsiblePerson ?? '',
    designation: d.incomeTax?.designation ?? '',
    defaultRegime: d.incomeTax?.defaultRegime ?? 'new',
  };
  return { pf, esi, pt, incomeTax };
}

/* ============================================================ rounding */

/** Nearest rupee (EPFO): 0.5 goes up. */
export function roundRupee(n: number): number {
  return Math.round(round2(n) + 1e-9);
}

/** Next higher rupee (ESIC). */
export function ceilRupee(n: number): number {
  return Math.ceil(round2(n) - 1e-9);
}

/** Nearest ₹10 after dropping paise (sections 288A / 288B). */
export function roundTen(n: number): number {
  return Math.round(Math.floor(round2(n) + 1e-9) / 10) * 10;
}

/* ================================================================== PF */

export interface PfResult {
  epfWages: number;
  epsWages: number;
  edliWages: number;
  /** Employee's share (A/c 1). */
  ee: number;
  /** Employer's EPS (A/c 10). */
  eps: number;
  /** Employer's EPF = employer 12% − EPS (A/c 1). */
  erEpf: number;
  /** EDLI contribution (A/c 21). */
  edli: number;
  /** Admin charges of this member (A/c 2; the ₹500 monthly minimum applies per establishment). */
  admin: number;
  /** EDLI admin charges (A/c 22). */
  edliAdmin: number;
}

/** One member's PF for a month from his PF wages (Basic + DA …). */
export function pfContribution(
  pfWages: number,
  cfg: PfConfig = PF_DEFAULTS,
  opts: { eps?: boolean } = {},
): PfResult {
  const wages = Math.max(0, round2(pfWages));
  const capped = Math.min(wages, cfg.wageCeiling);
  const epfWages = roundRupee(cfg.restrictToCeiling ? capped : wages);
  const epsOn = opts.eps ?? true;
  const epsWages = epsOn ? roundRupee(capped) : 0;
  const edliWages = roundRupee(capped);
  const ee = roundRupee((epfWages * cfg.eeRate) / 100);
  const eps = epsOn ? roundRupee((epsWages * cfg.epsRate) / 100) : 0;
  const erTotal = roundRupee((epfWages * cfg.erRate) / 100);
  return {
    epfWages,
    epsWages,
    edliWages,
    ee,
    eps,
    erEpf: Math.max(0, erTotal - eps),
    edli: roundRupee((edliWages * cfg.edliRate) / 100),
    admin: roundRupee((epfWages * cfg.adminRate) / 100),
    edliAdmin: roundRupee((edliWages * cfg.edliAdminRate) / 100),
  };
}

/** Admin charges (A/c 2) of an establishment for a month: 0.5% of EPF wages, at least the minimum when it has members. */
export function pfAdminCharges(totalEpfWages: number, cfg: PfConfig = PF_DEFAULTS): number {
  if (!(totalEpfWages > 0)) return 0;
  return Math.max(cfg.adminMin, roundRupee((totalEpfWages * cfg.adminRate) / 100));
}

/** Is EPS applicable to the employee in the month (switch, and below 58 years)? */
export function epsApplicable(
  emp: Pick<Employee, 'epsApplicable' | 'dateOfBirth'>,
  monthStart: ISODate,
): boolean {
  if (emp.epsApplicable === false) return false;
  if (emp.dateOfBirth) {
    const { y, m, d } = parseISO(emp.dateOfBirth);
    const at58 = `${String(y + 58).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (at58 < monthStart) return false;
  }
  return true;
}

/* ================================================================= ESI */

/** First month (ISO) of the ESI contribution period holding `date`: April or October. */
export function esiPeriodStart(date: ISODate): ISODate {
  const { y, m } = parseISO(date);
  if (m >= 4 && m <= 9) return `${y}-04-01`;
  if (m >= 10) return `${y}-10-01`;
  return `${y - 1}-10-01`;
}

/**
 * ESI coverage in a month: wages up to the eligibility limit, or covered at the start of
 * the contribution period (the first month in it with wages) — then he stays covered
 * to the end of the period.
 */
export function esiCovered(
  gross: number,
  cfg: EsiConfig,
  monthStart: ISODate,
  earlierMonths: ReadonlyMap<ISODate, number>,
): boolean {
  if (gross > 0 && gross <= cfg.eligibility) return true;
  const ps = esiPeriodStart(monthStart);
  for (let m = ps; m < monthStart; m = addMonths(m, 1)) {
    const g = earlierMonths.get(m);
    if (g && g > 0) return g <= cfg.eligibility;
  }
  return false;
}

export interface EsiResult {
  wages: number;
  ee: number;
  er: number;
}

/** ESI of one month: employee 0.75% and employer 3.25% of gross, rounded up to the rupee. */
export function esiContribution(
  gross: number,
  cfg: EsiConfig = ESI_DEFAULTS,
  opts: { covered?: boolean; payableDays?: number } = {},
): EsiResult {
  const wages = Math.max(0, round2(gross));
  const covered = opts.covered ?? wages <= cfg.eligibility;
  if (!covered || wages <= 0) return { wages: covered ? wages : 0, ee: 0, er: 0 };
  const days = opts.payableDays && opts.payableDays > 0 ? opts.payableDays : 0;
  const lowWage = days > 0 && wages / days <= cfg.eeExemptDailyWage;
  return {
    wages,
    ee: lowWage ? 0 : ceilRupee((wages * cfg.eeRate) / 100),
    er: ceilRupee((wages * cfg.erRate) / 100),
  };
}

/* ================================================================== PT */

/** The slab amount for a gross (first slab whose upper limit holds it). */
export function ptSlab(slabs: readonly PtSlabDef[], gross: number, february = false): number {
  for (const s of slabs) {
    if (s.upTo === null || s.upTo === undefined || gross <= s.upTo) {
      return february && typeof s.febAmount === 'number' ? s.febAmount : s.amount;
    }
  }
  return 0;
}

/**
 * Professional Tax of a month. Monthly states: slab on the month's gross (February's own
 * amount where the state has one). Half-yearly states: nothing until the last month of
 * the half year (September / March), then the slab on the half year's gross.
 */
export function ptForMonth(
  cfg: Pick<PtConfig, 'slabs' | 'femaleSlabs' | 'halfYearly'>,
  gross: number,
  monthStart: ISODate,
  opts: { gender?: Employee['gender']; halfYearGrossBefore?: number } = {},
): number {
  if (!(gross > 0)) return 0;
  const { m } = parseISO(monthStart);
  const slabs = opts.gender === 'female' && cfg.femaleSlabs?.length ? cfg.femaleSlabs : cfg.slabs;
  if (cfg.halfYearly) {
    if (m !== 9 && m !== 3) return 0;
    return ptSlab(slabs, round2((opts.halfYearGrossBefore ?? 0) + gross));
  }
  return ptSlab(slabs, gross, m === 2);
}

/** First month of the PT half year (April / October) holding `date`. */
export function halfYearStart(date: ISODate): ISODate {
  return esiPeriodStart(date);
}

/* ========================================================== income tax */

export type TaxRegime = 'new' | 'old';

export interface TaxSlab {
  upTo: number | null;
  rate: number;
}

/** New regime (section 115BAC(1A)) from FY 2025-26. */
export const NEW_REGIME_SLABS: readonly TaxSlab[] = [
  { upTo: 400000, rate: 0 },
  { upTo: 800000, rate: 5 },
  { upTo: 1200000, rate: 10 },
  { upTo: 1600000, rate: 15 },
  { upTo: 2000000, rate: 20 },
  { upTo: 2400000, rate: 25 },
  { upTo: null, rate: 30 },
];

/** Old regime slabs by age (60+: ₹3 lakh, 80+: ₹5 lakh basic exemption). */
export function oldRegimeSlabs(age = 0): TaxSlab[] {
  const basic = age >= 80 ? 500000 : age >= 60 ? 300000 : 250000;
  const slabs: TaxSlab[] = [{ upTo: basic, rate: 0 }];
  if (basic < 500000) slabs.push({ upTo: 500000, rate: 5 });
  slabs.push({ upTo: 1000000, rate: 20 }, { upTo: null, rate: 30 });
  return slabs;
}

export const TAX_RULES = {
  new: { standardDeduction: 75000, rebateLimit: 1200000, rebateMax: 60000 },
  old: { standardDeduction: 50000, rebateLimit: 500000, rebateMax: 12500 },
  cess: 4,
  cap80C: 150000,
  cap80CCD1B: 50000,
  cap80D: 100000,
  capHomeLoan: 200000,
  capPT: 2500,
} as const;

/** Progressive tax on income over slabs. */
export function slabTax(income: number, slabs: readonly TaxSlab[]): number {
  let tax = 0;
  let lower = 0;
  for (const s of slabs) {
    const upper = s.upTo ?? Infinity;
    if (income > lower) tax += ((Math.min(income, upper) - lower) * s.rate) / 100;
    lower = upper;
    if (income <= upper) break;
  }
  return round2(tax);
}

export interface TaxResult {
  taxable: number;
  /** Tax on total income (slabs). */
  tax: number;
  /** Rebate u/s 87A including marginal relief. */
  rebate: number;
  surcharge: number;
  cess: number;
  /** Tax payable rounded to ₹10 (288B). */
  total: number;
}

const SURCHARGE_BANDS = (regime: TaxRegime): [number, number][] => [
  [5000000, 10],
  [10000000, 15],
  [20000000, 25],
  [50000000, regime === 'new' ? 25 : 37],
];

/** Tax on a total income in a regime (age decides the old regime's basic exemption). */
export function incomeTaxOn(taxableIncome: number, regime: TaxRegime, age = 0): TaxResult {
  const taxable = Math.max(0, roundTen(taxableIncome));
  const slabs = regime === 'new' ? NEW_REGIME_SLABS : oldRegimeSlabs(age);
  const rule = TAX_RULES[regime];
  const tax = slabTax(taxable, slabs);
  let rebate = 0;
  if (taxable <= rule.rebateLimit) rebate = Math.min(tax, rule.rebateMax);
  else if (regime === 'new' && tax > taxable - rule.rebateLimit) {
    // Marginal relief (proviso to 87A): tax cannot exceed the income above ₹12 lakh.
    rebate = round2(tax - (taxable - rule.rebateLimit));
  }
  const afterRebate = round2(tax - rebate);
  let surcharge = 0;
  const bands = SURCHARGE_BANDS(regime);
  let idx = -1;
  for (let i = 0; i < bands.length; i++) if (taxable > bands[i]![0]) idx = i;
  if (idx >= 0) {
    const [threshold, rate] = bands[idx]!;
    const prevRate = idx > 0 ? bands[idx - 1]![1] : 0;
    const full = (afterRebate * rate) / 100;
    // Marginal relief: tax + surcharge ≤ tax + surcharge at the threshold + income above it.
    const atT = slabTax(threshold, slabs);
    const cap = atT + (atT * prevRate) / 100 + (taxable - threshold);
    surcharge = round2(Math.max(0, Math.min(full, cap - afterRebate)));
  }
  const cess = round2(((afterRebate + surcharge) * TAX_RULES.cess) / 100);
  return { taxable, tax, rebate, surcharge, cess, total: roundTen(afterRebate + surcharge + cess) };
}

export interface TaxableSalary {
  gross: number;
  standardDeduction: number;
  hraExemption: number;
  professionalTax: number;
  /** Income chargeable under the head Salaries. */
  salaryIncome: number;
  homeLoanInterest: number;
  /** Chapter VI-A (80C, 80CCD(1B), 80D, others). */
  chapterVIA: number;
  taxable: number;
}

/** Taxable income from an annual salary (old regime: exemptions, PT and declarations; new regime: standard deduction only). */
export function taxableSalary(input: {
  gross: number;
  regime: TaxRegime;
  declarations?: TaxDeclarations;
  professionalTax?: number;
}): TaxableSalary {
  const gross = Math.max(0, round2(input.gross));
  const rule = TAX_RULES[input.regime];
  const standardDeduction = Math.min(rule.standardDeduction, gross);
  const d = input.declarations ?? {};
  const old = input.regime === 'old';
  const hraExemption = old ? Math.max(0, d.hraExemption ?? 0) : 0;
  const professionalTax = old ? Math.min(TAX_RULES.capPT, Math.max(0, input.professionalTax ?? 0)) : 0;
  const salaryIncome = Math.max(0, round2(gross - standardDeduction - hraExemption - professionalTax));
  const homeLoanInterest = old ? Math.min(TAX_RULES.capHomeLoan, Math.max(0, d.homeLoanInterest ?? 0)) : 0;
  const chapterVIA = old
    ? round2(
        Math.min(TAX_RULES.cap80C, Math.max(0, d.sec80C ?? 0)) +
          Math.min(TAX_RULES.cap80CCD1B, Math.max(0, d.sec80CCD1B ?? 0)) +
          Math.min(TAX_RULES.cap80D, Math.max(0, d.sec80D ?? 0)) +
          Math.max(0, d.otherDeductions ?? 0),
      )
    : 0;
  const gti = Math.max(0, salaryIncome - homeLoanInterest);
  const taxable = roundTen(Math.max(0, gti - Math.min(chapterVIA, gti)));
  return {
    gross,
    standardDeduction,
    hraExemption,
    professionalTax,
    salaryIncome,
    homeLoanInterest,
    chapterVIA: Math.min(chapterVIA, gti),
    taxable,
  };
}

/** Months left in the financial year (Apr–Mar) from the month of `date`, that month included. */
export function monthsLeftInFy(date: ISODate): number {
  const { m } = parseISO(date);
  return m >= 4 ? 16 - m : 4 - m;
}

/** First day of the financial year (1-Apr) holding `date`. */
export function fyStartOf(date: ISODate): ISODate {
  const { y, m } = parseISO(date);
  return `${m >= 4 ? y : y - 1}-04-01`;
}

/** Monthly TDS on salary: (annual tax − TDS already deducted) ÷ months left, to the rupee. */
export function monthlyTds(annualTax: number, tdsSoFar: number, monthsLeft: number): number {
  if (!(monthsLeft > 0)) return 0;
  return Math.max(0, roundRupee((annualTax - tdsSoFar) / monthsLeft));
}

/** Age in completed years on a date. */
export function ageOn(dateOfBirth: ISODate | undefined, on: ISODate): number {
  if (!dateOfBirth) return 0;
  const b = parseISO(dateOfBirth);
  const d = parseISO(on);
  let age = d.y - b.y;
  if (d.m < b.m || (d.m === b.m && d.d < b.d)) age--;
  return Math.max(0, age);
}

/* ======================================================== payroll data */

type R<K extends 'employee' | 'payHead' | 'voucher'> = TallyRecord<K>;

export interface EmployeeYtd {
  /** Gross earnings. */
  gross: number;
  /** Amounts by statutory pay type. */
  byType: Partial<Record<StatutoryPayType, number>>;
  /** Gross earnings by month (first day of the month). */
  months: Map<ISODate, number>;
}

/** Per employee: gross, statutory amounts and monthly gross of the payroll vouchers in a period (memoised on Books). */
export function payrollTotals(
  pay: Payroll,
  books: Books,
  from: ISODate,
  to: ISODate,
): Map<string, EmployeeYtd> {
  return books.memo(`prs-tot|${from}|${to}`, () => {
    const out = new Map<string, EmployeeYtd>();
    if (to < from) return out;
    for (const r of payRecords(books, from, to)) {
      const ph = pay.payHeads.get(r.payHeadId)?.data;
      if (!ph) continue;
      let e = out.get(r.employeeId);
      if (!e) out.set(r.employeeId, (e = { gross: 0, byType: {}, months: new Map() }));
      if (payHeadEffect(ph) === 'earning') {
        e.gross = round2(e.gross + r.amount);
        const m = startOfMonth(r.date);
        e.months.set(m, round2((e.months.get(m) ?? 0) + r.amount));
      }
      if (ph.statutoryType) e.byType[ph.statutoryType] = round2((e.byType[ph.statutoryType] ?? 0) + r.amount);
    }
    return out;
  });
}

const EMPTY_YTD: EmployeeYtd = { gross: 0, byType: {}, months: new Map() };

/** Payable and NCP (non-contributory) days of an employee in a period from his attendance. */
export function employeeDays(
  pay: Payroll,
  attendance: ReadonlyMap<string, number> | undefined,
  from: ISODate,
  to: ISODate,
): { days: number; payable: number; ncp: number } {
  const days = periodDays(from, to);
  let withPay = 0;
  let lop = 0;
  let hasWithPay = false;
  for (const [typeId, value] of attendance ?? []) {
    const t = pay.attendanceTypes.get(typeId)?.data;
    if (!t) continue;
    if (t.type === 'attendance') {
      withPay += value;
      hasWithPay = true;
    } else if (t.type === 'leave-without-pay') lop += value;
  }
  const payable = hasWithPay ? Math.min(days, withPay) : Math.max(0, days - lop);
  return { days, payable: round2(payable), ncp: round2(Math.max(0, days - payable)) };
}

/** The statutory hook of Payroll Auto Fill (undefined when Payroll Statutory is off). */
export function statutoryHook(pay: Payroll, books: Books): AutoFillInput['statutory'] {
  const company = books.company.data;
  if (!company.features?.payroll || !company.features?.payrollStatutory) return undefined;
  const cfg = statutoryConfig(company);
  return (employee: R<'employee'>, ctx: PayContext): StatutoryPayHook => {
    const emp = employee.data;
    const monthStart = startOfMonth(ctx.to);
    const fy = fyStartOf(monthStart);
    const before = payrollTotals(pay, books, fy, addDays(monthStart, -1)).get(employee.id) ?? EMPTY_YTD;
    const { payable } = employeeDays(pay, ctx.attendance, ctx.from, ctx.to);
    const ptOf = (gross: number) =>
      emp.ptApplicable === false
        ? 0
        : ptForMonth(cfg.pt, gross, monthStart, {
            gender: emp.gender,
            halfYearGrossBefore: halfYearGross(before, monthStart),
          });
    return {
      amount(type, basis, state) {
        switch (type) {
          case 'pf-ee':
          case 'pf-er':
          case 'eps':
          case 'edli':
          case 'pf-admin':
          case 'edli-admin': {
            if (emp.pfApplicable === false) return 0;
            const pf = pfContribution(basis, cfg.pf, { eps: epsApplicable(emp, monthStart) });
            return type === 'pf-ee'
              ? pf.ee
              : type === 'pf-er'
                ? pf.erEpf
                : type === 'eps'
                  ? pf.eps
                  : type === 'edli'
                    ? pf.edli
                    : type === 'pf-admin'
                      ? pf.admin
                      : pf.edliAdmin;
          }
          case 'esi-ee':
          case 'esi-er': {
            if (emp.esiApplicable === false) return 0;
            const covered = esiCovered(basis, cfg.esi, monthStart, before.months);
            const esi = esiContribution(basis, cfg.esi, { covered, payableDays: payable });
            return type === 'esi-ee' ? esi.ee : esi.er;
          }
          case 'pt':
            return ptOf(basis);
          case 'income-tax': {
            const regime: TaxRegime = emp.taxRegime ?? cfg.incomeTax.defaultRegime;
            const left = monthsLeftInFy(monthStart);
            const decl = emp.taxDeclarations ?? {};
            const projectedGross = round2(before.gross + basis * left + (decl.previousSalary ?? 0));
            const projectedPt = round2((before.byType.pt ?? 0) + ptOf(state.earnings) * left);
            const t = taxableSalary({
              gross: projectedGross,
              regime,
              declarations: decl,
              professionalTax: projectedPt,
            });
            const age = ageOn(emp.dateOfBirth, addDays(addMonths(fy, 12), -1));
            const annual = incomeTaxOn(t.taxable, regime, age).total;
            const soFar = round2((before.byType['income-tax'] ?? 0) + (decl.previousTds ?? 0));
            return monthlyTds(annual, soFar, left);
          }
        }
        return 0;
      },
    };
  };
}

function halfYearGross(ytd: EmployeeYtd, monthStart: ISODate): number {
  const hs = halfYearStart(monthStart);
  let sum = 0;
  for (const [m, g] of ytd.months) if (m >= hs && m < monthStart) sum += g;
  return round2(sum);
}

/** Payroll Auto Fill (Ctrl+F) with the statutory pay heads computed (plain auto fill when Payroll Statutory is off). */
export function payrollStatutoryAutoFill(pay: Payroll, books: Books, input: AutoFillInput) {
  return payrollAutoFill(pay, books, { ...input, statutory: input.statutory ?? statutoryHook(pay, books) });
}

/* ============================================================ wages from vouchers */

/** The wage basis of a statutory head from an employee's voucher lines (formula, or the earnings total). */
export function headBasis(pay: Payroll, ph: PayHead, amounts: ReadonlyMap<string, number>): number {
  const on = ph.computeOn ?? (ph.computeAdd?.length ? 'specified' : 'earnings');
  let earnings = 0;
  let deductions = 0;
  for (const [id, a] of amounts) {
    const e = payHeadEffect(pay.payHeads.get(id)?.data);
    if (e === 'earning') earnings += a;
    else if (e === 'deduction' && !pay.payHeads.get(id)?.data.statutoryType) deductions += a;
  }
  if (on === 'earnings') return round2(earnings);
  if (on === 'deductions') return round2(deductions);
  if (on === 'subtotal') return round2(earnings - deductions);
  let b = 0;
  for (const id of ph.computeAdd ?? []) b += amounts.get(id) ?? 0;
  for (const id of ph.computeSubtract ?? []) b -= amounts.get(id) ?? 0;
  return round2(Math.max(0, b));
}

interface EmpMonth {
  employeeId: string;
  amounts: Map<string, number>;
  gross: number;
  byType: Partial<Record<StatutoryPayType, number>>;
  lastDate: ISODate;
}

/** Employee-wise pay head amounts of the payroll vouchers in a period. */
function employeeAmounts(pay: Payroll, books: Books, from: ISODate, to: ISODate): EmpMonth[] {
  const map = new Map<string, EmpMonth>();
  for (const r of payRecords(books, from, to)) {
    const ph = pay.payHeads.get(r.payHeadId)?.data;
    if (!ph) continue;
    let e = map.get(r.employeeId);
    if (!e)
      map.set(
        r.employeeId,
        (e = { employeeId: r.employeeId, amounts: new Map(), gross: 0, byType: {}, lastDate: r.date }),
      );
    e.amounts.set(r.payHeadId, round2((e.amounts.get(r.payHeadId) ?? 0) + r.amount));
    if (payHeadEffect(ph) === 'earning') e.gross = round2(e.gross + r.amount);
    if (ph.statutoryType) e.byType[ph.statutoryType] = round2((e.byType[ph.statutoryType] ?? 0) + r.amount);
    if (r.date > e.lastDate) e.lastDate = r.date;
  }
  const name = (id: string) => pay.employees.get(id)?.data.name ?? '';
  return [...map.values()].sort((a, b) => name(a.employeeId).localeCompare(name(b.employeeId)));
}

function firstHeadOf(pay: Payroll, types: readonly StatutoryPayType[], amounts: ReadonlyMap<string, number>) {
  for (const id of amounts.keys()) {
    const ph = pay.payHeads.get(id)?.data;
    if (ph?.statutoryType && types.includes(ph.statutoryType)) return ph;
  }
  return undefined;
}

/* ================================================== PF monthly statement / ECR */

export interface PfRow {
  employeeId: string;
  uan: string;
  name: string;
  gross: number;
  epfWages: number;
  epsWages: number;
  edliWages: number;
  /** EPF contribution remitted (employee share, A/c 1). */
  ee: number;
  /** EPS contribution remitted (A/c 10). */
  eps: number;
  /** EPF − EPS difference remitted (employer's EPF, A/c 1). */
  erEpf: number;
  ncpDays: number;
  refund: number;
  edli: number;
  admin: number;
}

export interface PfStatement {
  rows: PfRow[];
  totals: Omit<PfRow, 'employeeId' | 'uan' | 'name'>;
  /** EPFO accounts: A/c 1 (EE + ER EPF), 2 (admin, with the minimum), 10 (EPS), 21 (EDLI), 22 (EDLI admin). */
  accounts: { ac1: number; ac2: number; ac10: number; ac21: number; ac22: number; total: number };
  /** Members without a UAN (left out of the ECR). */
  missingUan: string[];
}

/** PF Monthly Statement of a period (normally a month) from the payroll vouchers. */
export function pfMonthly(pay: Payroll, books: Books, from: ISODate, to: ISODate): PfStatement {
  const cfg = statutoryConfig(books.company.data);
  const att = attendanceTotals(books, from, to);
  const rows: PfRow[] = [];
  const PF_TYPES: StatutoryPayType[] = ['pf-ee', 'pf-er', 'eps', 'edli', 'pf-admin', 'edli-admin'];
  const list = employeeAmounts(pay, books, from, to);
  for (const e of list) {
    const t = e.byType;
    if (!PF_TYPES.some((x) => t[x])) continue;
    const emp = pay.employees.get(e.employeeId)?.data;
    const head = firstHeadOf(pay, ['pf-ee', 'pf-er', 'eps'], e.amounts);
    const basis = head ? headBasis(pay, head, e.amounts) : e.gross;
    const capped = Math.min(basis, cfg.pf.wageCeiling);
    rows.push({
      employeeId: e.employeeId,
      uan: emp?.uan ?? '',
      name: emp?.name ?? '',
      gross: roundRupee(e.gross),
      epfWages: roundRupee(cfg.pf.restrictToCeiling ? capped : basis),
      epsWages: t.eps ? roundRupee(capped) : 0,
      edliWages: roundRupee(capped),
      ee: t['pf-ee'] ?? 0,
      eps: t.eps ?? 0,
      erEpf: t['pf-er'] ?? 0,
      ncpDays: Math.round(employeeDays(pay, att.get(e.employeeId), from, to).ncp),
      refund: 0,
      edli: t.edli ?? 0,
      admin: t['pf-admin'] ?? 0,
    });
  }
  const sum = (k: keyof PfRow) => round2(rows.reduce((s, r) => s + (r[k] as number), 0));
  const totals = {
    gross: sum('gross'),
    epfWages: sum('epfWages'),
    epsWages: sum('epsWages'),
    edliWages: sum('edliWages'),
    ee: sum('ee'),
    eps: sum('eps'),
    erEpf: sum('erEpf'),
    ncpDays: sum('ncpDays'),
    refund: 0,
    edli: sum('edli'),
    admin: sum('admin'),
  };
  const edliAdmin = round2(list.reduce((s, e) => s + (e.byType['edli-admin'] ?? 0), 0));
  const ac2 = rows.length ? Math.max(totals.admin, pfAdminCharges(totals.epfWages, cfg.pf)) : 0;
  const ac1 = round2(totals.ee + totals.erEpf);
  return {
    rows,
    totals,
    accounts: {
      ac1,
      ac2,
      ac10: totals.eps,
      ac21: totals.edli,
      ac22: edliAdmin,
      total: round2(ac1 + ac2 + totals.eps + totals.edli + edliAdmin),
    },
    missingUan: rows.filter((r) => !r.uan).map((r) => r.name),
  };
}

/** ECR field order (EPFO ECR 2.0 member rows, `#~#` separated). */
export const ECR_FIELDS = [
  'UAN',
  'MEMBER NAME',
  'GROSS WAGES',
  'EPF WAGES',
  'EPS WAGES',
  'EDLI WAGES',
  'EPF CONTRI REMITTED',
  'EPS CONTRI REMITTED',
  'EPF EPS DIFF REMITTED',
  'NCP DAYS',
  'REFUND OF ADVANCES',
] as const;

/** EPFO ECR text file: one line per member with a UAN, 11 fields separated by #~#, whole rupees, no header. */
export function ecrText(st: PfStatement): string {
  const clean = (s: string) =>
    s
      .replace(/#~#/g, ' ')
      .replace(/[\r\n]+/g, ' ')
      .trim();
  return st.rows
    .filter((r) => r.uan)
    .map((r) =>
      [
        r.uan.replace(/\D/g, ''),
        clean(r.name).toUpperCase(),
        roundRupee(r.gross),
        roundRupee(r.epfWages),
        roundRupee(r.epsWages),
        roundRupee(r.edliWages),
        roundRupee(r.ee),
        roundRupee(r.eps),
        roundRupee(r.erEpf),
        r.ncpDays,
        roundRupee(r.refund),
      ].join('#~#'),
    )
    .join('\n');
}

/* ============================================================== ESI monthly */

export interface EsiRow {
  employeeId: string;
  ipNumber: string;
  name: string;
  days: number;
  wages: number;
  ee: number;
  er: number;
  /** ESIC reason code for zero working days (0 otherwise; 2 = left service). */
  reasonCode: number;
  lastWorkingDay: ISODate | '';
}

/** ESI Monthly Contribution of a period from the payroll vouchers. */
export function esiMonthly(
  pay: Payroll,
  books: Books,
  from: ISODate,
  to: ISODate,
): { rows: EsiRow[]; totals: { wages: number; ee: number; er: number; total: number }; missingIp: string[] } {
  const att = attendanceTotals(books, from, to);
  const rows: EsiRow[] = [];
  for (const e of employeeAmounts(pay, books, from, to)) {
    const ee = e.byType['esi-ee'] ?? 0;
    const er = e.byType['esi-er'] ?? 0;
    if (!ee && !er) continue;
    const emp = pay.employees.get(e.employeeId)?.data;
    const head = firstHeadOf(pay, ['esi-ee', 'esi-er'], e.amounts);
    const wages = head ? headBasis(pay, head, e.amounts) : e.gross;
    const d = employeeDays(pay, att.get(e.employeeId), from, to);
    const left = emp?.resignedOn && emp.resignedOn >= from && emp.resignedOn <= to ? emp.resignedOn : '';
    const days = Math.round(d.payable);
    rows.push({
      employeeId: e.employeeId,
      ipNumber: emp?.esiNo ?? '',
      name: emp?.name ?? '',
      days,
      wages: roundRupee(wages),
      ee,
      er,
      reasonCode: days === 0 ? (left ? 2 : 0) : 0,
      lastWorkingDay: left,
    });
  }
  const wages = round2(rows.reduce((s, r) => s + r.wages, 0));
  const ee = round2(rows.reduce((s, r) => s + r.ee, 0));
  const er = round2(rows.reduce((s, r) => s + r.er, 0));
  return {
    rows,
    totals: { wages, ee, er, total: round2(ee + er) },
    missingIp: rows.filter((r) => !r.ipNumber).map((r) => r.name),
  };
}

/** ESIC monthly contribution upload template (MC template) columns. */
export const ESI_MC_COLUMNS = [
  'IP Number (10 Digits)',
  'IP Name ( Only alphabets and space )',
  'No of Days for which wages paid/payable during the month',
  'Total Monthly Wages',
  'Reason Code for Zero workings days(numeric only; provide 0 for all other reasons- Click on the link for reference)',
  'Last Working Day( Format DD/MM/YYYY  or DD-MM-YYYY)',
] as const;

/** Rows of the ESIC MC template. */
export function esiMcRows(rows: readonly EsiRow[]): (string | number)[][] {
  const dmy = (d: ISODate | '') => {
    if (!d) return '';
    const { y, m, d: day } = parseISO(d);
    return `${String(day).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
  };
  return rows.map((r) => [
    r.ipNumber.replace(/\D/g, ''),
    r.name
      .replace(/[^A-Za-z ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
    r.days,
    roundRupee(r.wages),
    r.reasonCode,
    dmy(r.lastWorkingDay),
  ]);
}

/* ===================================================================== PT */

export interface PtRow {
  employeeId: string;
  name: string;
  gross: number;
  /** PT deducted in the payroll vouchers. */
  deducted: number;
  /** PT as per the slabs (for checking). */
  asPerSlab: number;
}

export function ptComputation(
  pay: Payroll,
  books: Books,
  from: ISODate,
  to: ISODate,
): { rows: PtRow[]; totals: { gross: number; deducted: number; asPerSlab: number }; state: string } {
  const cfg = statutoryConfig(books.company.data);
  const rows: PtRow[] = [];
  const monthStart = startOfMonth(to);
  const fy = fyStartOf(monthStart);
  const before = payrollTotals(pay, books, fy, addDays(startOfMonth(from), -1));
  for (const e of employeeAmounts(pay, books, from, to)) {
    const emp = pay.employees.get(e.employeeId)?.data;
    const head = firstHeadOf(pay, ['pt'], e.amounts);
    if (!head && !e.byType.pt) continue;
    const gross = head ? headBasis(pay, head, e.amounts) : e.gross;
    const asPerSlab =
      emp?.ptApplicable === false
        ? 0
        : ptForMonth(cfg.pt, gross, monthStart, {
            gender: emp?.gender,
            halfYearGrossBefore: halfYearGross(before.get(e.employeeId) ?? EMPTY_YTD, monthStart),
          });
    rows.push({
      employeeId: e.employeeId,
      name: emp?.name ?? '',
      gross,
      deducted: e.byType.pt ?? 0,
      asPerSlab,
    });
  }
  const s = (k: 'gross' | 'deducted' | 'asPerSlab') => round2(rows.reduce((a, r) => a + r[k], 0));
  return {
    rows,
    totals: { gross: s('gross'), deducted: s('deducted'), asPerSlab: s('asPerSlab') },
    state: cfg.pt.state,
  };
}

/* =========================================================== income tax / 24Q */

export interface AnnualTax {
  employeeId: string;
  regime: TaxRegime;
  from: ISODate;
  to: ISODate;
  salary: TaxableSalary;
  tax: TaxResult;
  /** TDS deducted in the year (this employer + previous employer). */
  tdsDeducted: number;
  /** Tax payable − TDS (negative → excess deducted). */
  balance: number;
}

/** Form 16 Part B / Form 24Q Annexure II: an employee's salary and tax for a financial year from the vouchers. */
export function annualTax(pay: Payroll, books: Books, employeeId: string, fyFrom: ISODate): AnnualTax {
  const cfg = statutoryConfig(books.company.data);
  const fyTo = addDays(addMonths(fyFrom, 12), -1);
  const t = payrollTotals(pay, books, fyFrom, fyTo).get(employeeId) ?? EMPTY_YTD;
  const emp = pay.employees.get(employeeId)?.data;
  const regime: TaxRegime = emp?.taxRegime ?? cfg.incomeTax.defaultRegime;
  const decl = emp?.taxDeclarations ?? {};
  const salary = taxableSalary({
    gross: round2(t.gross + (decl.previousSalary ?? 0)),
    regime,
    declarations: decl,
    professionalTax: t.byType.pt ?? 0,
  });
  const tax = incomeTaxOn(salary.taxable, regime, ageOn(emp?.dateOfBirth, fyTo));
  const tdsDeducted = round2((t.byType['income-tax'] ?? 0) + (decl.previousTds ?? 0));
  const from = emp?.joinedOn && emp.joinedOn > fyFrom ? emp.joinedOn : fyFrom;
  const to = emp?.resignedOn && emp.resignedOn < fyTo ? emp.resignedOn : fyTo;
  return { employeeId, regime, from, to, salary, tax, tdsDeducted, balance: round2(tax.total - tdsDeducted) };
}

/** Quarter (1–4) of the financial year → its months. */
export function quarterPeriod(fyFrom: ISODate, quarter: 1 | 2 | 3 | 4): { from: ISODate; to: ISODate } {
  const from = addMonths(fyFrom, (quarter - 1) * 3);
  return { from, to: endOfMonth(addMonths(from, 2)) };
}

export interface Form24QRow {
  employeeId: string;
  pan: string;
  name: string;
  /** Date of payment / credit (the payroll voucher). */
  paidOn: ISODate;
  amountPaid: number;
  tds: number;
  /** Payments that deposited this deduction (FIFO): voucher date and number/reference. */
  depositedOn: ISODate | '';
  challan: string;
}

/** Form 24Q Annexure I (deductee-wise salary and TDS of a quarter). */
export function form24qAnnexure1(pay: Payroll, books: Books, from: ISODate, to: ISODate): Form24QRow[] {
  const rows: Form24QRow[] = [];
  const deposits = depositMap(pay, books, 'Income Tax', to);
  for (const m of monthsBetween(from, to)) {
    const dep = deposits.get(m.from);
    for (const e of employeeAmounts(pay, books, m.from, m.to)) {
      const tds = e.byType['income-tax'] ?? 0;
      if (!tds && !e.gross) continue;
      const emp = pay.employees.get(e.employeeId)?.data;
      rows.push({
        employeeId: e.employeeId,
        pan: emp?.pan ?? '',
        name: emp?.name ?? '',
        paidOn: e.lastDate,
        amountPaid: e.gross,
        tds,
        depositedOn: tds && dep ? dep.date : '',
        challan: tds && dep ? dep.ref : '',
      });
    }
  }
  return rows;
}

function monthsBetween(from: ISODate, to: ISODate): { from: ISODate; to: ISODate }[] {
  const out: { from: ISODate; to: ISODate }[] = [];
  for (let m = startOfMonth(from); m <= to; m = addMonths(m, 1)) out.push({ from: m, to: endOfMonth(m) });
  return out;
}

/* ====================================================== liability & payment */

/** Ledgers a statutory tax is accrued on: deduction heads' own ledgers, employer heads' payable ledgers. */
function taxLedgers(pay: Payroll, tax: StatTaxId): Map<string, StatutoryPayType[]> {
  const out = new Map<string, StatutoryPayType[]>();
  for (const r of pay.payHeads.values()) {
    const info = statutoryTypeInfo(r.data.statutoryType);
    if (!info || info.tax !== tax) continue;
    const effect = payHeadEffect(r.data);
    const ledgerId = effect === 'employer' ? r.data.payableLedgerId : r.data.ledgerId;
    if (!ledgerId) continue;
    const list = out.get(ledgerId) ?? [];
    list.push(info.type);
    out.set(ledgerId, list);
  }
  return out;
}

/** Accrued amounts per payable ledger of a tax from the payroll vouchers of a period. */
function accrued(
  pay: Payroll,
  books: Books,
  tax: StatTaxId,
  from: ISODate,
  to: ISODate,
): Map<string, number> {
  return books.memo(`prs-acc|${tax}|${from}|${to}`, () => {
    const out = new Map<string, number>();
    if (to < from) return out;
    for (const r of payRecords(books, from, to)) {
      const ph = pay.payHeads.get(r.payHeadId)?.data;
      const info = statutoryTypeInfo(ph?.statutoryType);
      if (!ph || !info || info.tax !== tax) continue;
      const ledgerId = payHeadEffect(ph) === 'employer' ? ph.payableLedgerId : ph.ledgerId;
      if (!ledgerId) continue;
      out.set(ledgerId, round2((out.get(ledgerId) ?? 0) + r.amount));
    }
    return out;
  });
}

/** Payments (Dr) to a ledger by vouchers other than payroll vouchers, up to a date, in date order. */
function paymentsTo(
  books: Books,
  ledgerId: string,
  upTo: ISODate,
  excludeVoucherId?: string,
): { date: ISODate; amount: number; voucherId: string }[] {
  const out: { date: ISODate; amount: number; voucherId: string }[] = [];
  for (const p of books.ledgerPostings(ledgerId, undefined, upTo)) {
    if (p.voucherId === excludeVoucherId) continue;
    const v = books.voucherById.get(p.voucherId);
    if (!v || books.baseOf(v) === 'Payroll') continue;
    out.push({ date: p.date, amount: p.amount, voucherId: p.voucherId });
  }
  return out;
}

export interface LiabilityLine {
  ledgerId: string;
  types: StatutoryPayType[];
  accrued: number;
  paid: number;
  pending: number;
}

export interface Liability {
  tax: StatTaxId;
  lines: LiabilityLine[];
  accrued: number;
  paid: number;
  pending: number;
  /** PF only: admin charges minimum not yet booked (paid with the challan, debited to the admin charges ledger). */
  adminShortfall: number;
  adminLedgerId: string | null;
}

/**
 * Liability of a statutory tax for a period (normally a month): what the payroll vouchers
 * of the period credited to its payable ledgers, less what payments (any non-payroll
 * voucher debiting those ledgers up to `upTo`) have cleared — payments settle the oldest
 * liability first (opening balance, then earlier months).
 */
export function statLiability(
  pay: Payroll,
  books: Books,
  tax: StatTaxId,
  from: ISODate,
  to: ISODate,
  upTo: ISODate,
  /** A stat payment being altered: its own lines do not count as paid. */
  excludeVoucherId?: string,
): Liability {
  const ledgers = taxLedgers(pay, tax);
  const inPeriod = accrued(pay, books, tax, from, to);
  const earlier = accrued(pay, books, tax, books.booksFrom, addDays(from, -1));
  const lines: LiabilityLine[] = [];
  for (const [ledgerId, types] of ledgers) {
    const a = inPeriod.get(ledgerId) ?? 0;
    if (!a) continue;
    const opening = Math.max(0, -(books.ledgers.get(ledgerId)?.data.openingBalance ?? 0));
    const before = round2(opening + (earlier.get(ledgerId) ?? 0));
    const paidTotal = round2(
      paymentsTo(books, ledgerId, upTo, excludeVoucherId).reduce((s, p) => s + p.amount, 0),
    );
    const paid = round2(Math.min(a, Math.max(0, paidTotal - before)));
    lines.push({ ledgerId, types, accrued: a, paid, pending: round2(a - paid) });
  }
  const sum = (k: 'accrued' | 'paid' | 'pending') => round2(lines.reduce((s, l) => s + l[k], 0));
  let adminShortfall = 0;
  let adminLedgerId: string | null = null;
  if (tax === 'PF') {
    const st = pfMonthly(pay, books, from, to);
    adminShortfall = round2(Math.max(0, st.accounts.ac2 - st.totals.admin));
    adminLedgerId =
      [...pay.payHeads.values()].find((p) => p.data.statutoryType === 'pf-admin')?.data.ledgerId ?? null;
    if (!adminLedgerId) adminShortfall = 0;
    else if (adminShortfall > 0) {
      // The minimum already paid by a PF stat payment for this period.
      for (const p of paymentsTo(books, adminLedgerId, upTo, excludeVoucherId)) {
        const st2 = books.voucherById.get(p.voucherId)?.data.stat;
        if (st2?.taxType === 'PF' && st2.from <= from && st2.to >= to)
          adminShortfall = round2(Math.max(0, adminShortfall - p.amount));
      }
    }
  }
  return {
    tax,
    lines,
    accrued: sum('accrued'),
    paid: sum('paid'),
    pending: sum('pending'),
    adminShortfall,
    adminLedgerId,
  };
}

/** Deposit date and reference per month of a tax (FIFO over the payments). */
function depositMap(
  pay: Payroll,
  books: Books,
  tax: StatTaxId,
  upTo: ISODate,
): Map<ISODate, { date: ISODate; ref: string }> {
  const out = new Map<ISODate, { date: ISODate; ref: string }>();
  const ledgers = [...taxLedgers(pay, tax).keys()];
  if (!ledgers.length) return out;
  const fy = fyStartOf(upTo);
  const months = monthsBetween(books.booksFrom > fy ? books.booksFrom : fy, upTo);
  const due = months.map((m) => ({
    month: m.from,
    amount: round2([...accrued(pay, books, tax, m.from, m.to).values()].reduce((s, a) => s + a, 0)),
  }));
  const pays = ledgers
    .flatMap((l) => paymentsTo(books, l, addMonths(upTo, 12)))
    .filter((p) => p.date >= fy && p.amount > 0)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  let i = 0;
  let left = pays[0]?.amount ?? 0;
  for (const d of due) {
    let need = d.amount;
    while (need > 0.005 && i < pays.length) {
      const p = pays[i]!;
      const take = Math.min(need, left);
      need = round2(need - take);
      left = round2(left - take);
      if (need <= 0.005) {
        const v = books.voucherById.get(p.voucherId);
        const c = v?.data.stat?.challan;
        const challan = c
          ? [
              c.bsrCode && `BSR ${c.bsrCode}`,
              c.challanNo && `Challan ${c.challanNo}`,
              c.cin && `CIN ${c.cin}`,
              c.trrn && `TRRN ${c.trrn}`,
            ]
              .filter(Boolean)
              .join(', ')
          : '';
        out.set(d.month, {
          date: c?.challanDate || p.date,
          ref: v ? challan || v.data.reference || `${books.voucherTypeName(v)} No. ${v.data.number}` : '',
        });
      }
      if (left <= 0.005) {
        i++;
        left = pays[i]?.amount ?? 0;
      }
    }
  }
  return out;
}

/* ============================================================= providers */

const CHALLAN: Record<StatTaxId, { key: string; label: string }[]> = {
  PF: [
    { key: 'trrn', label: 'TRRN' },
    { key: 'challanDate', label: 'Challan date' },
  ],
  ESI: [
    { key: 'challanNo', label: 'Challan No.' },
    { key: 'challanDate', label: 'Challan date' },
  ],
  PT: [
    { key: 'challanNo', label: 'Challan No.' },
    { key: 'challanDate', label: 'Challan date' },
  ],
  'Income Tax': [
    { key: 'bsrCode', label: 'BSR code' },
    { key: 'challanNo', label: 'Challan serial No.' },
    { key: 'cin', label: 'CIN' },
    { key: 'challanDate', label: 'Challan date' },
  ],
};

/** The payroll masters of a Books' company (null when they cannot be read). */
export type PayrollGetter = (books: Books) => Payroll | null;

/** Stat Payment providers for PF, ESI, PT and Income Tax (registered from screens/payroll/index.ts). */
export function payrollStatProviders(getPay: PayrollGetter): StatTaxProvider[] {
  const make = (tax: StatTaxId, label: string): StatTaxProvider => ({
    id: tax,
    label,
    challanFields: CHALLAN[tax],
    pendingPayment(ctx: StatContext): StatLine[] {
      const company = ctx.books.company.data;
      if (!company.features?.payroll || !company.features?.payrollStatutory) return [];
      const pay = getPay(ctx.books);
      if (!pay) return [];
      const l = statLiability(pay, ctx.books, tax, ctx.from, ctx.to, ctx.date, ctx.voucherId);
      const out: StatLine[] = l.lines
        .filter((x) => x.pending > 0)
        .map((x) => ({
          ledgerId: x.ledgerId,
          amount: x.pending,
          note: x.types.map((t) => STATUTORY_TYPE_TITLE[t]).join(', '),
          meta: { tax, from: ctx.from, to: ctx.to, types: x.types },
        }));
      if (tax === 'PF' && l.adminShortfall > 0 && l.adminLedgerId && out.length) {
        out.push({
          ledgerId: l.adminLedgerId,
          amount: l.adminShortfall,
          note: 'PF admin charges minimum (A/c No. 2)',
          meta: { tax, from: ctx.from, to: ctx.to, types: ['pf-admin'], minimum: true },
        });
      }
      return out;
    },
  });
  return [
    make('PF', 'Provident Fund (PF)'),
    make('ESI', 'Employee State Insurance (ESI)'),
    make('PT', 'Professional Tax'),
    make('Income Tax', 'Income Tax (TDS on Salary)'),
  ];
}
