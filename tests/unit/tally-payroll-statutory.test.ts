/**
 * Payroll statutory (India, FY 2025-26 rules): PF, ESI, Professional Tax, income tax
 * on salary (section 192), Payroll Auto Fill with statutory heads, PF Monthly Statement
 * + ECR, ESI monthly contribution, liability / Stat Payment providers, Form 16 / 24Q.
 * Every expected figure is worked out by hand in the test name or a comment.
 */
import { describe, expect, it } from 'vitest';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import { getPayroll, payrollLedgerEntries } from '@/lib/tally/engine/payroll';
import {
  ageOn,
  annualTax,
  ecrText,
  ECR_FIELDS,
  epsApplicable,
  esiContribution,
  esiCovered,
  esiMcRows,
  esiMonthly,
  esiPeriodStart,
  ESI_DEFAULTS,
  form24qAnnexure1,
  incomeTaxOn,
  monthlyTds,
  monthsLeftInFy,
  payrollStatProviders,
  payrollStatutoryAutoFill,
  pfAdminCharges,
  pfContribution,
  pfMonthly,
  PF_DEFAULTS,
  ptComputation,
  ptForMonth,
  ptRule,
  quarterPeriod,
  roundTen,
  slabTax,
  NEW_REGIME_SLABS,
  statLiability,
  statutoryConfig,
  taxableSalary,
} from '@/lib/tally/engine/payroll-statutory';
import { newId } from '@/lib/tally/ids';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { KindData, PayHead, TallyRecord, Voucher } from '@/lib/tally/types';

/* ------------------------------------------------------------------ PF */

describe('PF (EPF Scheme 1952 para 29, EPS 1995 para 3: 12% / 8.33% on ₹15,000 ceiling)', () => {
  it('wages ₹15,000: EE 12% = 1,800; EPS 8.33% = 1,249.50 → 1,250; ER EPF 1,800 − 1,250 = 550; EDLI 0.5% = 75; admin 0.5% = 75', () => {
    expect(pfContribution(15000)).toEqual({
      epfWages: 15000,
      epsWages: 15000,
      edliWages: 15000,
      ee: 1800,
      eps: 1250,
      erEpf: 550,
      edli: 75,
      admin: 75,
      edliAdmin: 0,
    });
  });
  it('wages ₹25,000 restricted to the ceiling: same as ₹15,000 (EPF wages 15,000)', () => {
    const r = pfContribution(25000);
    expect([r.epfWages, r.ee, r.eps, r.erEpf, r.edli]).toEqual([15000, 1800, 1250, 550, 75]);
  });
  it('wages ₹25,000 NOT restricted: EE 3,000; EPS still capped 1,250; ER EPF 3,000 − 1,250 = 1,750; EDLI capped 75; admin 125', () => {
    const r = pfContribution(25000, { ...PF_DEFAULTS, restrictToCeiling: false });
    expect([r.epfWages, r.epsWages, r.edliWages, r.ee, r.eps, r.erEpf, r.edli, r.admin]).toEqual([
      25000, 15000, 15000, 3000, 1250, 1750, 75, 125,
    ]);
  });
  it('wages ₹12,000 (below ceiling): EE 1,440; EPS 999.60 → 1,000; ER EPF 440; EDLI 60', () => {
    const r = pfContribution(12000);
    expect([r.ee, r.eps, r.erEpf, r.edli, r.admin]).toEqual([1440, 1000, 440, 60, 60]);
  });
  it('EPS not applicable (EPS 1995 para 3): whole 12% employer share goes to EPF (1,800)', () => {
    const r = pfContribution(15000, PF_DEFAULTS, { eps: false });
    expect([r.eps, r.epsWages, r.erEpf]).toEqual([0, 0, 1800]);
  });
  it('EPS stops after 58 years (EPS 1995 para 6): born 10-Mar-1968 → applicable in Mar-2026, not in Apr-2026', () => {
    expect(epsApplicable({ dateOfBirth: '1968-03-10' }, '2026-03-01')).toBe(true);
    expect(epsApplicable({ dateOfBirth: '1968-03-10' }, '2026-04-01')).toBe(false);
    expect(epsApplicable({ epsApplicable: false }, '2026-04-01')).toBe(false);
  });
  it('admin charges A/c 2: 0.5% of EPF wages with ₹500 monthly minimum (EPFO notification 2018)', () => {
    expect(pfAdminCharges(30000)).toBe(500); // 150 → minimum 500
    expect(pfAdminCharges(150000)).toBe(750);
    expect(pfAdminCharges(0)).toBe(0);
  });
});

/* ----------------------------------------------------------------- ESI */

describe('ESI (ESI Act s.2(9) ₹21,000 ceiling; rates 0.75% / 3.25%, rounded up — Rule 51)', () => {
  it('gross ₹18,000: EE 135, ER 585', () => {
    expect(esiContribution(18000)).toEqual({ wages: 18000, ee: 135, er: 585 });
  });
  it('gross ₹15,500: EE 116.25 → 117, ER 503.75 → 504 (next higher rupee)', () => {
    expect(esiContribution(15500)).toEqual({ wages: 15500, ee: 117, er: 504 });
  });
  it('gross exactly ₹21,000 is covered (≤ ceiling): EE 157.50 → 158, ER 682.50 → 683', () => {
    expect(esiContribution(21000)).toEqual({ wages: 21000, ee: 158, er: 683 });
  });
  it('gross ₹21,001 at the start of the period: not covered', () => {
    expect(esiContribution(21001)).toEqual({ wages: 0, ee: 0, er: 0 });
    expect(esiCovered(21001, ESI_DEFAULTS, '2026-04-01', new Map())).toBe(false);
  });
  it('contribution period rule (s.2(9) proviso): covered in Apr at ₹20,000 → still covered in Jul at ₹22,000 (EE 165, ER 715)', () => {
    const earlier = new Map([['2026-04-01', 20000]]);
    expect(esiCovered(22000, ESI_DEFAULTS, '2026-07-01', earlier)).toBe(true);
    expect(esiContribution(22000, ESI_DEFAULTS, { covered: true })).toEqual({
      wages: 22000,
      ee: 165,
      er: 715,
    });
  });
  it('new contribution period from October: ₹22,000 in Oct is not covered', () => {
    const earlier = new Map([
      ['2026-04-01', 20000],
      ['2026-09-01', 22000],
    ]);
    expect(esiPeriodStart('2026-10-15')).toBe('2026-10-01');
    expect(esiPeriodStart('2027-02-01')).toBe('2026-10-01');
    expect(esiCovered(22000, ESI_DEFAULTS, '2026-10-01', earlier)).toBe(false);
  });
  it('average daily wage ≤ ₹176 (ESI Rule 53 proviso): no employee share; ₹4,500 / 30 days = 150 → EE 0, ER 146.25 → 147', () => {
    expect(esiContribution(4500, ESI_DEFAULTS, { payableDays: 30 })).toEqual({ wages: 4500, ee: 0, er: 147 });
  });
});

/* ------------------------------------------------------------------ PT */

describe('Professional Tax slabs (monthly gross)', () => {
  const mh = ptRule('Maharashtra')!;
  it('Maharashtra men: ≤7,500 nil; 7,501–10,000 ₹175; above ₹200, February ₹300 (Schedule I entry 1)', () => {
    expect(ptForMonth({ ...mh, halfYearly: false }, 7500, '2026-05-01')).toBe(0);
    expect(ptForMonth({ ...mh, halfYearly: false }, 9000, '2026-05-01')).toBe(175);
    expect(ptForMonth({ ...mh, halfYearly: false }, 12000, '2026-05-01')).toBe(200);
    expect(ptForMonth({ ...mh, halfYearly: false }, 12000, '2027-02-01')).toBe(300);
  });
  it('Maharashtra women: ≤25,000 nil; above ₹200 (₹300 February)', () => {
    const cfg = { ...mh, halfYearly: false };
    expect(ptForMonth(cfg, 20000, '2026-05-01', { gender: 'female' })).toBe(0);
    expect(ptForMonth(cfg, 30000, '2026-05-01', { gender: 'female' })).toBe(200);
    expect(ptForMonth(cfg, 30000, '2027-02-01', { gender: 'female' })).toBe(300);
  });
  it('Karnataka: below ₹25,000 nil; ₹25,000+ ₹200, February ₹300', () => {
    const cfg = { ...ptRule('Karnataka')!, halfYearly: false };
    expect(ptForMonth(cfg, 24999, '2026-05-01')).toBe(0);
    expect(ptForMonth(cfg, 25000, '2026-05-01')).toBe(200);
    expect(ptForMonth(cfg, 25000, '2027-02-01')).toBe(300);
  });
  it('West Bengal: 10,001–15,000 ₹110; 15,001–25,000 ₹130; 25,001–40,000 ₹150; above ₹200', () => {
    const cfg = { ...ptRule('West Bengal')!, halfYearly: false };
    expect([10000, 12000, 20000, 30000, 50000].map((g) => ptForMonth(cfg, g, '2026-05-01'))).toEqual([
      0, 110, 130, 150, 200,
    ]);
  });
  it('Gujarat: below ₹12,000 nil, ₹12,000+ ₹200; Telangana: 15,001–20,000 ₹150, above ₹200', () => {
    const gj = { ...ptRule('Gujarat')!, halfYearly: false };
    const ts = { ...ptRule('Telangana')!, halfYearly: false };
    expect([ptForMonth(gj, 11999, '2026-05-01'), ptForMonth(gj, 12000, '2026-05-01')]).toEqual([0, 200]);
    expect([15000, 18000, 25000].map((g) => ptForMonth(ts, g, '2026-05-01'))).toEqual([0, 150, 200]);
  });
  it('Tamil Nadu half-yearly: nothing in Aug; in Sep on the half year 6 × 6,000 = 36,000 → ₹425', () => {
    const cfg = { ...ptRule('Tamil Nadu')!, halfYearly: true };
    expect(ptForMonth(cfg, 6000, '2026-08-01', { halfYearGrossBefore: 24000 })).toBe(0);
    expect(ptForMonth(cfg, 6000, '2026-09-01', { halfYearGrossBefore: 30000 })).toBe(425);
  });
  it('edited slabs on the company replace the state slabs', () => {
    const cfg = statutoryConfig({
      state: 'Maharashtra',
      payrollStatutory: {
        pt: {
          slabs: [
            { upTo: 5000, amount: 0 },
            { upTo: null, amount: 150 },
          ],
        },
      },
    });
    expect(ptForMonth(cfg.pt, 6000, '2026-05-01')).toBe(150);
  });
});

/* ------------------------------------------------------------ income tax */

describe('Income tax on salary FY 2025-26 (section 192)', () => {
  it('new regime slabs (115BAC(1A)): 0–4L nil, 4–8L 5%, 8–12L 10%, 12–16L 15%, 16–20L 20%, 20–24L 25%, >24L 30% → tax on ₹30L = 4,80,000', () => {
    expect(slabTax(3000000, NEW_REGIME_SLABS)).toBe(480000);
    expect(slabTax(1425000, NEW_REGIME_SLABS)).toBe(93750);
  });
  it('87A rebate (new regime): taxable ₹12,00,000 → tax 60,000 fully rebated → 0', () => {
    expect(incomeTaxOn(1200000, 'new')).toMatchObject({ tax: 60000, rebate: 60000, cess: 0, total: 0 });
  });
  it('87A marginal relief: taxable ₹12,10,000 → tax 61,500 limited to 10,000 (income above 12L) + 4% cess 400 = 10,400', () => {
    expect(incomeTaxOn(1210000, 'new')).toMatchObject({ tax: 61500, rebate: 51500, cess: 400, total: 10400 });
  });
  it('marginal relief: ₹12,70,000 → 70,500 limited to 70,000 + cess 2,800 = 72,800; ₹12,75,000 → no relief: 71,250 + 2,850 = 74,100', () => {
    expect(incomeTaxOn(1270000, 'new').total).toBe(72800);
    expect(incomeTaxOn(1275000, 'new')).toMatchObject({ rebate: 0, total: 74100 });
  });
  it('new regime salary ₹15,00,000: SD 75,000 → taxable 14,25,000 → tax 93,750 + cess 3,750 = 97,500', () => {
    const t = taxableSalary({ gross: 1500000, regime: 'new', professionalTax: 2500 });
    expect(t).toMatchObject({ standardDeduction: 75000, professionalTax: 0, taxable: 1425000 });
    expect(incomeTaxOn(t.taxable, 'new').total).toBe(97500);
  });
  it('old regime: ₹10L salary, 80C 2L capped at 1.5L, PT 2,500, SD 50,000 → taxable 7,97,500 → 12,500 + 59,500 = 72,000 + cess 2,880 = 74,880', () => {
    const t = taxableSalary({
      gross: 1000000,
      regime: 'old',
      declarations: { sec80C: 200000 },
      professionalTax: 2500,
    });
    expect(t).toMatchObject({
      standardDeduction: 50000,
      professionalTax: 2500,
      chapterVIA: 150000,
      taxable: 797500,
    });
    expect(incomeTaxOn(t.taxable, 'old')).toMatchObject({ tax: 72000, cess: 2880, total: 74880 });
  });
  it('old regime 87A: taxable ₹5,00,000 → tax 12,500 rebated → 0; ₹5,10,000 → 14,500 + 580 = 15,080 (no marginal relief)', () => {
    expect(incomeTaxOn(500000, 'old').total).toBe(0);
    expect(incomeTaxOn(510000, 'old')).toMatchObject({ tax: 14500, rebate: 0, total: 15080 });
  });
  it('old regime senior citizen (60+): basic exemption ₹3L → taxable ₹6L: 10,000 + 20,000 = 30,000 + cess 1,200 = 31,200', () => {
    expect(incomeTaxOn(600000, 'old', 65).total).toBe(31200);
    expect(ageOn('1960-06-15', '2027-03-31')).toBe(66);
  });
  it('surcharge 10% above ₹50L with marginal relief: ₹51L new regime → tax 11,10,000; surcharge limited to 70,000; cess 47,200 → 12,27,200', () => {
    expect(incomeTaxOn(5100000, 'new')).toMatchObject({
      tax: 1110000,
      surcharge: 70000,
      cess: 47200,
      total: 1227200,
    });
    // ₹60L: surcharge 10% = 1,38,000 (no relief) → 15,18,000 + cess 60,720 = 15,78,720
    expect(incomeTaxOn(6000000, 'new').total).toBe(1578720);
  });
  it('section 288A/288B: income and tax rounded to the nearest ₹10 (paise dropped, 5 rounds up)', () => {
    expect([roundTen(1234), roundTen(1235), roundTen(1239.99)]).toEqual([1230, 1240, 1240]);
  });
  it('monthly TDS (s.192(1)): annual 97,500 in April (12 months left) → 8,125; October with 48,750 deducted (6 left) → 8,125', () => {
    expect(monthsLeftInFy('2026-04-01')).toBe(12);
    expect(monthsLeftInFy('2026-10-01')).toBe(6);
    expect(monthsLeftInFy('2027-02-01')).toBe(2);
    expect(monthsLeftInFy('2027-03-01')).toBe(1);
    expect(monthlyTds(97500, 0, 12)).toBe(8125);
    expect(monthlyTds(97500, 48750, 6)).toBe(8125);
    expect(monthlyTds(1000, 5000, 3)).toBe(0);
  });
});

/* ---------------------------------------------------------- integration */

async function setup() {
  const store = new TallyStore();
  await store.open('test', { db: memoryDb() });
  const company = defaultCompany({ name: 'Statutory Garments', fyStart: '2026-04-01', state: 'Maharashtra' });
  company.features.payroll = true;
  company.features.payrollStatutory = true;
  company.payrollStatutory = {
    pf: { establishmentCode: 'MHBAN0012345000' },
    esi: { employerCode: '31000123450000999' },
    pt: { registrationNo: '27123456789P' },
    incomeTax: { tan: 'MUMA12345B' },
  };
  const records = seedCompany(company);
  store.putMany(records);
  const companyId = records[0]!.id;
  const books0 = getBooks(store, companyId);
  const gid = (name: string) => books0.groupByName(name)!.id;
  const put = <K extends keyof KindData>(kind: K, data: KindData[K], id = newId()) => {
    store.put({ id, companyId, kind, deleted: false, updatedAt: '', data } as TallyRecord<K>);
    return id;
  };
  const ledger = (name: string, group: string, openingBalance = 0) =>
    put('ledger', {
      name,
      groupId: gid(group),
      openingBalance,
      billWise: false,
      inventoryAffected: false,
      costCentresApplicable: false,
    });
  const salaryPayable = ledger('Salary Payable', 'Current Liabilities');
  const bank = ledger('HDFC Bank', 'Bank Accounts');
  const pfPayable = ledger('PF Payable', 'Current Liabilities');
  const esiPayable = ledger('ESI Payable', 'Current Liabilities');
  const head = (name: string, payHeadType: string, group: string, extra: Partial<PayHead> = {}) =>
    put('payHead', { name, payHeadType, ledgerId: ledger(name, group), groupId: gid(group), ...extra });
  const basic = head('Basic Pay', 'Earnings for Employees', 'Indirect Expenses', {
    calculation: 'flat-rate',
    calculationPeriod: 'months',
  });
  const hra = head('HRA', 'Earnings for Employees', 'Indirect Expenses', {
    calculation: 'flat-rate',
    calculationPeriod: 'months',
  });
  const stat = (type: PayHead['statutoryType'], formula: boolean): Partial<PayHead> => ({
    calculation: 'computed',
    computeOn: formula ? 'specified' : 'earnings',
    computeAdd: formula ? [basic] : undefined,
    statutoryType: type,
  });
  const pfEe = head(
    'Employee PF',
    "Employees' Statutory Deductions",
    'Current Liabilities',
    stat('pf-ee', true),
  );
  const esiEe = head(
    'Employee ESI',
    "Employees' Statutory Deductions",
    'Current Liabilities',
    stat('esi-ee', false),
  );
  const pt = head('Professional Tax', "Employees' Statutory Deductions", 'Duties & Taxes', stat('pt', false));
  const tds = head(
    'TDS on Salary',
    "Employees' Statutory Deductions",
    'Duties & Taxes',
    stat('income-tax', false),
  );
  const eps = head('Employer EPS', "Employer's Statutory Contributions", 'Indirect Expenses', {
    ...stat('eps', true),
    payableLedgerId: pfPayable,
  });
  const erPf = head('Employer EPF', "Employer's Statutory Contributions", 'Indirect Expenses', {
    ...stat('pf-er', true),
    payableLedgerId: pfPayable,
  });
  const edli = head('EDLI', "Employer's Other Charges", 'Indirect Expenses', {
    ...stat('edli', true),
    payableLedgerId: pfPayable,
  });
  const admin = head('PF Admin Charges', "Employer's Other Charges", 'Indirect Expenses', {
    ...stat('pf-admin', true),
    payableLedgerId: pfPayable,
  });
  const esiEr = head('Employer ESI', "Employer's Statutory Contributions", 'Indirect Expenses', {
    ...stat('esi-er', false),
    payableLedgerId: esiPayable,
  });
  const structure = (b: number, h: number) => [
    {
      effectiveFrom: '2026-04-01',
      lines: [
        { payHeadId: basic, rate: b },
        { payHeadId: hra, rate: h },
        { payHeadId: pfEe, rate: 0 },
        { payHeadId: esiEe, rate: 0 },
        { payHeadId: pt, rate: 0 },
        { payHeadId: tds, rate: 0 },
        { payHeadId: eps, rate: 0 },
        { payHeadId: erPf, rate: 0 },
        { payHeadId: edli, rate: 0 },
        { payHeadId: admin, rate: 0 },
        { payHeadId: esiEr, rate: 0 },
      ],
    },
  ];
  const amit = put('employee', {
    name: 'Amit Shah',
    groupId: null,
    joinedOn: '2026-04-01',
    gender: 'male',
    uan: '100200300400',
    pan: 'ABCPS1234K',
    salary: structure(20000, 8000),
  });
  const bina = put('employee', {
    name: 'Bina Rao',
    groupId: null,
    joinedOn: '2026-04-01',
    gender: 'male',
    uan: '100200300401',
    esiNo: '3100123456',
    pan: 'ABCPR1234L',
    salary: structure(12000, 4000),
  });
  const chetan = put('employee', {
    name: 'Chetan Mehta',
    groupId: null,
    joinedOn: '2026-04-01',
    gender: 'male',
    uan: '100200300402',
    pan: 'ABCPM1234M',
    salary: structure(100000, 25000),
  });
  const vtId = (base: string) =>
    [...getBooks(store, companyId).voucherTypes.values()].find((t) => t.data.base === base)!.id;
  /** Auto fill a month and save it as a Payroll voucher (like Ctrl+F then Ctrl+A). */
  const runPayroll = (month: string) => {
    const books = getBooks(store, companyId);
    const pay = getPayroll(store, companyId);
    const to = `${month.slice(0, 8)}${new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()}`;
    const filled = payrollStatutoryAutoFill(pay, books, { from: month, to });
    const { entries, error } = payrollLedgerEntries(pay, filled.employees, salaryPayable, newId);
    expect(error).toBeNull();
    put('voucher', {
      voucherTypeId: vtId('Payroll'),
      number: month,
      date: to,
      mode: 'double-entry',
      partyLedgerId: salaryPayable,
      ledgerEntries: entries,
      inventoryEntries: [],
      payroll: filled,
    } as Voucher);
    return filled;
  };
  const pay = (date: string, ledgerId: string, amount: number, reference?: string) =>
    put('voucher', {
      voucherTypeId: vtId('Payment'),
      number: newId().slice(0, 4),
      date,
      reference,
      mode: 'double-entry',
      ledgerEntries: [
        { id: newId(), ledgerId, amount },
        { id: newId(), ledgerId: bank, amount: -amount },
      ],
      inventoryEntries: [],
    } as Voucher);
  return {
    store,
    companyId,
    heads: { basic, hra, pfEe, esiEe, pt, tds, eps, erPf, edli, admin, esiEr },
    amit,
    bina,
    chetan,
    pfPayable,
    esiPayable,
    runPayroll,
    pay,
  };
}

describe('Payroll Auto Fill with statutory heads', () => {
  it('April: PF on Basic (ceiling), ESI on gross ≤ 21,000, PT Maharashtra ₹200, TDS (new regime) for ₹1.25L a month = 8,125', async () => {
    const s = await setup();
    const filled = s.runPayroll('2026-04-01');
    const amt = (emp: string, head: string) =>
      filled.employees.find((e) => e.employeeId === emp)!.lines.find((l) => l.payHeadId === head)?.amount;
    // Amit: Basic 20,000 (PF wages capped 15,000), gross 28,000 (no ESI), annual 3.36L → no TDS.
    expect(
      [s.heads.pfEe, s.heads.eps, s.heads.erPf, s.heads.edli, s.heads.admin].map((h) => amt(s.amit, h)),
    ).toEqual([1800, 1250, 550, 75, 75]);
    expect([
      amt(s.amit, s.heads.esiEe),
      amt(s.amit, s.heads.esiEr),
      amt(s.amit, s.heads.pt),
      amt(s.amit, s.heads.tds),
    ]).toEqual([0, 0, 200, 0]);
    // Bina: Basic 12,000 → EE 1,440, EPS 1,000, ER 440; gross 16,000 → ESI 120 / 520; PT 200.
    expect(
      [s.heads.pfEe, s.heads.eps, s.heads.erPf, s.heads.esiEe, s.heads.esiEr, s.heads.pt].map((h) =>
        amt(s.bina, h),
      ),
    ).toEqual([1440, 1000, 440, 120, 520, 200]);
    // Chetan: gross 1,25,000 × 12 = 15,00,000 → tax 97,500 ÷ 12 = 8,125.
    expect(amt(s.chetan, s.heads.tds)).toBe(8125);
  });

  it('May TDS uses the tax already deducted: (97,500 − 8,125) ÷ 11 = 8,125', async () => {
    const s = await setup();
    s.runPayroll('2026-04-01');
    const filled = s.runPayroll('2026-05-01');
    const tds = filled.employees
      .find((e) => e.employeeId === s.chetan)!
      .lines.find((l) => l.payHeadId === s.heads.tds);
    expect(tds?.amount).toBe(8125);
  });

  it('old regime with 80C declaration: ₹15L − SD 50,000 − PT 2,400 − 80C 1,50,000 = 12,97,600 → tax 2,01,780 + cess → 2,09,850 → 17,488 a month', async () => {
    const s = await setup();
    const emp = s.store.get<'employee'>(s.chetan)!;
    s.store.put({ ...emp, data: { ...emp.data, taxRegime: 'old', taxDeclarations: { sec80C: 150000 } } });
    const filled = s.runPayroll('2026-04-01');
    const tds = filled.employees
      .find((e) => e.employeeId === s.chetan)!
      .lines.find((l) => l.payHeadId === s.heads.tds);
    // 15,00,000 − 50,000 SD − 2,400 PT (200 × 12) − 1,50,000 = 12,97,600 taxable.
    // Tax: 12,500 + 1,00,000 + 2,97,600 × 30% = 89,280 → 2,01,780; cess 8,071.20 → 2,09,851.20 → 2,09,850 (288B).
    // Monthly: 2,09,850 ÷ 12 = 17,487.50 → 17,488.
    expect(tds?.amount).toBe(17488);
  });

  it('without Payroll Statutory the statutory heads fall back to their slabs (no slabs → 0)', async () => {
    const s = await setup();
    const c = s.store.get<'company'>(s.companyId)!;
    s.store.put({ ...c, data: { ...c.data, features: { ...c.data.features, payrollStatutory: false } } });
    const filled = s.runPayroll('2026-04-01');
    const line = filled.employees
      .find((e) => e.employeeId === s.amit)!
      .lines.find((l) => l.payHeadId === s.heads.pfEe);
    expect(line?.amount).toBe(0);
  });
});

describe('PF Monthly Statement, ECR and Stat Payment', () => {
  it('PF statement totals and EPFO accounts: A/c 1 = EE + ER EPF; A/c 2 admin with ₹500 minimum; A/c 10 EPS; A/c 21 EDLI', async () => {
    const s = await setup();
    s.runPayroll('2026-04-01');
    const books = getBooks(s.store, s.companyId);
    const pay = getPayroll(s.store, s.companyId);
    const st = pfMonthly(pay, books, '2026-04-01', '2026-04-30');
    expect(st.rows.map((r) => r.name)).toEqual(['Amit Shah', 'Bina Rao', 'Chetan Mehta']);
    // EE: 1,800 + 1,440 + 1,800 = 5,040; ER EPF: 550 + 440 + 550 = 1,540; EPS: 1,250 + 1,000 + 1,250 = 3,500
    expect([st.totals.ee, st.totals.erEpf, st.totals.eps, st.totals.edli]).toEqual([5040, 1540, 3500, 210]);
    // EPF wages 15,000 + 12,000 + 15,000 = 42,000 → admin 0.5% = 210 → minimum 500.
    expect(st.totals.epfWages).toBe(42000);
    expect(st.accounts).toEqual({ ac1: 6580, ac2: 500, ac10: 3500, ac21: 210, ac22: 0, total: 10790 });
  });

  it('ECR v2 text: 11 #~# fields in EPFO order (UAN … REFUND OF ADVANCES), whole rupees, one row per member', async () => {
    const s = await setup();
    s.runPayroll('2026-04-01');
    const st = pfMonthly(
      getPayroll(s.store, s.companyId),
      getBooks(s.store, s.companyId),
      '2026-04-01',
      '2026-04-30',
    );
    const text = ecrText(st);
    const lines = text.split('\n');
    expect(ECR_FIELDS).toHaveLength(11);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(
      '100200300400#~#AMIT SHAH#~#28000#~#15000#~#15000#~#15000#~#1800#~#1250#~#550#~#0#~#0',
    );
    expect(lines[1]!.split('#~#')).toEqual([
      '100200300401',
      'BINA RAO',
      '16000',
      '12000',
      '12000',
      '12000',
      '1440',
      '1000',
      '440',
      '0',
      '0',
    ]);
  });

  it('ESI monthly: only covered members; MC template rows (IP no., name, days, wages, reason 0, blank)', async () => {
    const s = await setup();
    s.runPayroll('2026-04-01');
    const esi = esiMonthly(
      getPayroll(s.store, s.companyId),
      getBooks(s.store, s.companyId),
      '2026-04-01',
      '2026-04-30',
    );
    expect(esi.rows.map((r) => r.name)).toEqual(['Bina Rao']);
    expect(esi.totals).toEqual({ wages: 16000, ee: 120, er: 520, total: 640 });
    expect(esiMcRows(esi.rows)).toEqual([['3100123456', 'Bina Rao', 30, 16000, 0, '']]);
  });

  it('PT computation: deducted equals the slab (3 × ₹200 = 600, Maharashtra)', async () => {
    const s = await setup();
    s.runPayroll('2026-04-01');
    const pt = ptComputation(
      getPayroll(s.store, s.companyId),
      getBooks(s.store, s.companyId),
      '2026-04-01',
      '2026-04-30',
    );
    expect(pt.totals).toMatchObject({ deducted: 600, asPerSlab: 600 });
    expect(pt.state).toBe('Maharashtra');
  });

  it('Stat Payment PF: pending A/c 1+10+21+2 = 10,580 on two ledgers + admin minimum shortfall 290; a payment clears it', async () => {
    const s = await setup();
    s.runPayroll('2026-04-01');
    const [pf] = payrollStatProviders((b) => getPayroll(s.store, b.companyId));
    let books = getBooks(s.store, s.companyId);
    const ctx = { books, companyId: s.companyId, date: '2026-05-10', from: '2026-04-01', to: '2026-04-30' };
    const lines = pf!.pendingPayment!(ctx);
    const empPf = s.heads.pfEe && s.store.get<'payHead'>(s.heads.pfEe)!.data.ledgerId!;
    const byLedger = new Map(lines.map((l) => [l.ledgerId, l.amount]));
    // Employee PF ledger 5,040; PF Payable (EPS 3,500 + ER EPF 1,540 + EDLI 210 + admin 210) = 5,460.
    expect(byLedger.get(empPf)).toBe(5040);
    expect(byLedger.get(s.pfPayable)).toBe(5460);
    const adminLedger = s.store.get<'payHead'>(s.heads.admin)!.data.ledgerId!;
    expect(byLedger.get(adminLedger)).toBe(290); // 500 − 210
    expect(pf!.challanFields?.map((f) => f.label)).toContain('TRRN');
    // Pay employee PF fully, PF Payable partly.
    s.pay('2026-05-12', empPf, 5040, 'TRRN 1234567890123');
    s.pay('2026-05-12', s.pfPayable, 5000);
    books = getBooks(s.store, s.companyId);
    const l = statLiability(
      getPayroll(s.store, s.companyId),
      books,
      'PF',
      '2026-04-01',
      '2026-04-30',
      '2026-05-31',
    );
    expect([l.accrued, l.paid, l.pending]).toEqual([10500, 10040, 460]);
  });

  it('altering a stat payment: its own lines do not count as paid; the admin minimum paid once is not asked again', async () => {
    const s = await setup();
    s.runPayroll('2026-04-01');
    const [pf] = payrollStatProviders((b) => getPayroll(s.store, b.companyId));
    const ctx = (voucherId?: string) => ({
      books: getBooks(s.store, s.companyId),
      companyId: s.companyId,
      date: '2026-05-10',
      from: '2026-04-01',
      to: '2026-04-30',
      voucherId,
    });
    const lines = pf!.pendingPayment!(ctx());
    // Save them as one Payment voucher with the stat details (what Ctrl+F Stat Payment does).
    const total = lines.reduce((a, l) => a + l.amount, 0);
    expect(total).toBe(10790);
    const bankId = getBooks(s.store, s.companyId).ledgerByName('HDFC Bank')!.id;
    const id = newId();
    s.store.put({
      id,
      companyId: s.companyId,
      kind: 'voucher',
      deleted: false,
      updatedAt: '',
      data: {
        voucherTypeId: [...getBooks(s.store, s.companyId).voucherTypes.values()].find(
          (t) => t.data.base === 'Payment',
        )!.id,
        number: '1',
        date: '2026-05-10',
        mode: 'double-entry',
        ledgerEntries: [
          ...lines.map((l) => ({ id: newId(), ledgerId: l.ledgerId, amount: l.amount })),
          { id: newId(), ledgerId: bankId, amount: -total },
        ],
        inventoryEntries: [],
        stat: {
          taxType: 'PF',
          kind: 'payment',
          from: '2026-04-01',
          to: '2026-04-30',
          challan: { trrn: '1' },
        },
      } as Voucher,
    } as TallyRecord<'voucher'>);
    expect(pf!.pendingPayment!(ctx())).toEqual([]); // fully paid, minimum included
    // Altering that same payment: everything is pending again (its own lines excluded).
    expect(pf!.pendingPayment!(ctx(id)).reduce((a, l) => a + l.amount, 0)).toBe(10790);
  });

  it('payments settle the oldest month first (May pending stays after paying only April)', async () => {
    const s = await setup();
    s.runPayroll('2026-04-01');
    s.runPayroll('2026-05-01');
    const esiPayable = s.esiPayable;
    const empEsi = s.store.get<'payHead'>(s.heads.esiEe)!.data.ledgerId!;
    s.pay('2026-05-14', empEsi, 120);
    s.pay('2026-05-14', esiPayable, 520);
    const books = getBooks(s.store, s.companyId);
    const pay = getPayroll(s.store, s.companyId);
    expect(statLiability(pay, books, 'ESI', '2026-04-01', '2026-04-30', '2026-06-30').pending).toBe(0);
    expect(statLiability(pay, books, 'ESI', '2026-05-01', '2026-05-31', '2026-06-30').pending).toBe(640);
  });

  it('Form 24Q Annexure I and Form 16 Part B: TDS of Q1 and the year computation', async () => {
    const s = await setup();
    s.runPayroll('2026-04-01');
    s.runPayroll('2026-05-01');
    s.runPayroll('2026-06-01');
    const tdsLedger = s.store.get<'payHead'>(s.heads.tds)!.data.ledgerId!;
    s.pay('2026-05-07', tdsLedger, 8125, 'CIN 0510308 07052026 12345');
    const books = getBooks(s.store, s.companyId);
    const pay = getPayroll(s.store, s.companyId);
    const q1 = quarterPeriod('2026-04-01', 1);
    expect(q1).toEqual({ from: '2026-04-01', to: '2026-06-30' });
    const rows = form24qAnnexure1(pay, books, q1.from, q1.to).filter((r) => r.employeeId === s.chetan);
    expect(rows.map((r) => [r.paidOn, r.amountPaid, r.tds])).toEqual([
      ['2026-04-30', 125000, 8125],
      ['2026-05-31', 125000, 8125],
      ['2026-06-30', 125000, 8125],
    ]);
    expect(rows[0]!.depositedOn).toBe('2026-05-07');
    expect(rows[0]!.challan).toContain('CIN');
    expect(rows[1]!.depositedOn).toBe('');
    const year = annualTax(pay, books, s.chetan, '2026-04-01');
    // Actual salary to date 3 × 1,25,000 = 3,75,000 → taxable 3,00,000 → nil; TDS 24,375 (excess).
    expect(year.salary.taxable).toBe(300000);
    expect(year.tax.total).toBe(0);
    expect(year.tdsDeducted).toBe(24375);
    expect(year.balance).toBe(-24375);
  });
});
