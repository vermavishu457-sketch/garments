/**
 * Payroll engine (TallyPrime "Maintain Payroll"): pure calculations over the
 * store records — no React.
 *
 *   const pay = getPayroll(store, companyId);          // memoised per store slices
 *   pay.structureFor(employeeId, date)                 // effective Salary Details (own or group's)
 *   computeEmployeePay(lines, pay.payHeads, ctx)       // one employee's pay for a period
 *   payrollAutoFill(pay, books, { from, to, groupId }) // Ctrl+F "Payroll Auto Fill"
 *   payrollLedgerEntries(pay, employees, accountId)    // the balanced accounting entries
 *
 * Accounting: every pay head posts through its ledger (payHead.ledgerId), so the
 * books engine needs nothing special — a Payroll voucher is an ordinary accounting
 * voucher (Dr earnings ledgers, Cr deduction ledgers, Cr the salary account for the
 * net pay) whose per-employee breakdown is kept in `voucher.payroll`. Attendance
 * vouchers keep `voucher.attendance` and post nothing.
 *
 * Statutory payroll (PF / ESI / PT / TDS on salary, F11 "Enable Payroll Statutory")
 * lives in ./payroll-statutory.ts: a pay head with a `statutoryType` is computed by
 * the statutory hook passed in `PayContext.statutory` (payrollStatutoryAutoFill);
 * without the hook it is an ordinary As Computed Value head (its slabs apply).
 */
import { daysBetween, monthsOfPeriod, round2 } from '../format';
import type { TallyStore } from '../store/store';
import type {
  AttendanceType,
  Employee,
  EmployeeGroup,
  ISODate,
  LedgerEntry,
  PayHead,
  PayHeadCalculation,
  SalaryLine,
  SalaryStructure,
  StatutoryPayType,
  TallyRecord,
  VoucherPayroll,
} from '../types';
import type { Books } from './books';

type R<K extends 'employee' | 'employeeGroup' | 'payHead' | 'attendanceType' | 'voucher'> = TallyRecord<K>;

/* ------------------------------------------------------------ pay head types */

export type PayHeadSide = 'earning' | 'deduction' | 'employer';

export interface PayHeadTypeInfo {
  type: string;
  side: PayHeadSide;
  /** Group a new pay head of this type starts under. */
  group: string;
}

/** TallyPrime's pay head types, in its list order. */
export const PAY_HEAD_TYPES: readonly PayHeadTypeInfo[] = [
  { type: 'Bonus', side: 'earning', group: 'Indirect Expenses' },
  { type: 'Deductions from Employees', side: 'deduction', group: 'Current Liabilities' },
  { type: 'Earnings for Employees', side: 'earning', group: 'Indirect Expenses' },
  { type: "Employees' Statutory Deductions", side: 'deduction', group: 'Duties & Taxes' },
  { type: "Employer's Other Charges", side: 'employer', group: 'Indirect Expenses' },
  { type: "Employer's Statutory Contributions", side: 'employer', group: 'Indirect Expenses' },
  { type: 'Loans and Advances', side: 'earning', group: 'Loans & Advances (Asset)' },
  { type: 'Reimbursements to Employees', side: 'earning', group: 'Indirect Expenses' },
];

export function payHeadTypeInfo(type: string): PayHeadTypeInfo {
  return PAY_HEAD_TYPES.find((t) => t.type === type) ?? { type, side: 'earning', group: 'Indirect Expenses' };
}

export const CALCULATION_LABEL: Record<PayHeadCalculation, string> = {
  computed: 'As Computed Value',
  'user-defined': 'As User Defined Value',
  'flat-rate': 'Flat Rate',
  'on-attendance': 'On Attendance',
  'on-production': 'On Production',
};

export const ATTENDANCE_TYPE_LABEL: Record<AttendanceType['type'], string> = {
  attendance: 'Attendance / Leave with Pay',
  'leave-without-pay': 'Leave without Pay',
  production: 'Production',
};

/** Default "Affect net salary": Yes, except employer contributions. */
export function defaultAffectNet(type: string): boolean {
  return payHeadTypeInfo(type).side !== 'employer';
}

/**
 * How a pay head acts in a payroll voucher:
 *  earning   → Dr its ledger, adds to net pay
 *  deduction → Cr its ledger, reduces net pay
 *  employer  → Dr its ledger, Cr its payable ledger (no effect on net pay)
 *  none      → shown only (affect net salary = No on an employee head)
 */
export function payHeadEffect(ph: PayHead | undefined): PayHeadSide | 'none' {
  if (!ph) return 'none';
  const side = payHeadTypeInfo(ph.payHeadType).side;
  if (side === 'employer') return 'employer';
  const affects = ph.affectNetSalary ?? true;
  return affects ? side : 'none';
}

/* -------------------------------------------------------------- rounding */

/** Round a pay amount (TallyPrime "Rounding method" + "Limit"). */
export function roundPay(amount: number, method: PayHead['rounding'] = 'none', limit = 1): number {
  if (!method || method === 'none' || !(limit > 0)) return round2(amount);
  const q = amount / limit;
  // Kill float noise before ceil/floor (e.g. 1800.0000000002).
  const qn = Math.round(q * 1e6) / 1e6;
  const n = method === 'upward' ? Math.ceil(qn) : method === 'downward' ? Math.floor(qn) : Math.round(qn);
  return round2(n * limit);
}

/** Amount of an As Computed Value head for a basis, from its slabs (first matching slab). */
export function slabAmount(basis: number, slabs: PayHead['slabs']): number {
  if (!slabs?.length) return 0;
  for (const s of slabs) {
    const above = basis > (s.from ?? 0) || (s.from ?? 0) === 0;
    const within = s.upTo === null || s.upTo === undefined || basis <= s.upTo;
    if (above && within) return s.type === 'value' ? s.value : (basis * s.value) / 100;
  }
  return 0;
}

/* -------------------------------------------------------------- compute */

export interface PayContext {
  from: ISODate;
  to: ISODate;
  /** The employee's attendance/production values in the period, by attendance type id. */
  attendance: ReadonlyMap<string, number>;
  /** Payroll statutory rules (PF, ESI, PT, income tax) for heads with a statutory type. */
  statutory?: StatutoryPayHook;
}

/** Computes a statutory pay head's amount from its wage basis (lib/tally/engine/payroll-statutory.ts). */
export interface StatutoryPayHook {
  amount(
    type: StatutoryPayType,
    basis: number,
    state: { earnings: number; deductions: number; amountOf: ReadonlyMap<string, number> },
  ): number;
}

export interface PayLine {
  payHeadId: string;
  amount: number;
}

/** Days in a period (both ends included). */
export function periodDays(from: ISODate, to: ISODate): number {
  return daysBetween(from, to) + 1;
}

/**
 * One employee's pay for a period from his salary structure, line by line in
 * structure order (a computed head sees the amounts of the lines above it):
 *
 *  Flat Rate        rate × months (or × days when the period is Days)
 *  On Attendance    rate × payable days ÷ days in the period (Days period: rate × payable days)
 *                   payable days = the "with pay" type's value, else days − "without pay" value
 *  On Production    rate × produced quantity
 *  User Defined     the structure's rate as the default value (edited in the voucher)
 *  As Computed      slabs applied to: specified heads (+/−), current earnings,
 *                   current deductions or current sub total (earnings − deductions)
 */
export function computeEmployeePay(
  lines: readonly SalaryLine[],
  payHeads: ReadonlyMap<string, R<'payHead'>>,
  ctx: PayContext,
): PayLine[] {
  const out: PayLine[] = [];
  const amountOf = new Map<string, number>();
  let earnings = 0;
  let deductions = 0;
  const days = periodDays(ctx.from, ctx.to);
  const months = Math.max(1, monthsOfPeriod(ctx.from, ctx.to).length);
  const att = (id: string | null | undefined) => (id ? (ctx.attendance.get(id) ?? 0) : 0);

  for (const line of lines) {
    const rec = payHeads.get(line.payHeadId);
    if (!rec) continue;
    const ph = rec.data;
    const calc: PayHeadCalculation = ph.calculation ?? 'user-defined';
    const rate = line.rate || 0;
    let amount = 0;
    if (ph.statutoryType && ctx.statutory) {
      // Statutory head: the wage basis comes from its formula (PF: Basic + DA …) or the
      // current earnings (ESI / PT / income tax); the statutory rules give the amount.
      const on = ph.computeOn ?? (ph.computeAdd?.length ? 'specified' : 'earnings');
      let basis = 0;
      if (on === 'earnings') basis = earnings;
      else if (on === 'deductions') basis = deductions;
      else if (on === 'subtotal') basis = earnings - deductions;
      else {
        for (const id of ph.computeAdd ?? []) basis += amountOf.get(id) ?? 0;
        for (const id of ph.computeSubtract ?? []) basis -= amountOf.get(id) ?? 0;
      }
      amount = Math.max(
        0,
        round2(
          ctx.statutory.amount(ph.statutoryType, Math.max(0, round2(basis)), {
            earnings,
            deductions,
            amountOf,
          }),
        ),
      );
      amountOf.set(line.payHeadId, round2((amountOf.get(line.payHeadId) ?? 0) + amount));
      const effect = payHeadEffect(ph);
      if (effect === 'earning') earnings = round2(earnings + amount);
      else if (effect === 'deduction') deductions = round2(deductions + amount);
      out.push({ payHeadId: line.payHeadId, amount });
      continue;
    }
    switch (calc) {
      case 'flat-rate':
        amount = ph.calculationPeriod === 'days' ? rate * days : rate * months;
        break;
      case 'on-attendance': {
        const payable = ph.attendanceTypeId
          ? att(ph.attendanceTypeId)
          : ph.lopTypeId
            ? Math.max(0, days - att(ph.lopTypeId))
            : days;
        if (ph.calculationPeriod === 'days') amount = rate * payable;
        else {
          const basis =
            ph.perDayBasis === 'user-defined' && ph.perDayDays && ph.perDayDays > 0
              ? ph.perDayDays * months
              : days;
          amount = basis > 0 ? (rate * months * payable) / basis : 0;
        }
        break;
      }
      case 'on-production':
        amount = rate * att(ph.productionTypeId);
        break;
      case 'computed': {
        let basis = 0;
        switch (ph.computeOn ?? 'specified') {
          case 'earnings':
            basis = earnings;
            break;
          case 'deductions':
            basis = deductions;
            break;
          case 'subtotal':
            basis = earnings - deductions;
            break;
          default:
            for (const id of ph.computeAdd ?? []) basis += amountOf.get(id) ?? 0;
            for (const id of ph.computeSubtract ?? []) basis -= amountOf.get(id) ?? 0;
        }
        amount = slabAmount(Math.max(0, round2(basis)), ph.slabs);
        break;
      }
      default:
        amount = rate;
    }
    amount = Math.max(0, roundPay(amount, ph.rounding, ph.roundingLimit ?? 1));
    amountOf.set(line.payHeadId, round2((amountOf.get(line.payHeadId) ?? 0) + amount));
    const effect = payHeadEffect(ph);
    if (effect === 'earning') earnings = round2(earnings + amount);
    else if (effect === 'deduction') deductions = round2(deductions + amount);
    out.push({ payHeadId: line.payHeadId, amount });
  }
  return out;
}

/** Earnings, deductions, net pay and employer contributions of one employee's lines. */
export function payTotals(
  lines: readonly PayLine[],
  payHeads: ReadonlyMap<string, R<'payHead'>>,
): { earnings: number; deductions: number; net: number; employer: number } {
  let earnings = 0;
  let deductions = 0;
  let employer = 0;
  for (const l of lines) {
    const e = payHeadEffect(payHeads.get(l.payHeadId)?.data);
    if (e === 'earning') earnings += l.amount;
    else if (e === 'deduction') deductions += l.amount;
    else if (e === 'employer') employer += l.amount;
  }
  return {
    earnings: round2(earnings),
    deductions: round2(deductions),
    net: round2(earnings - deductions),
    employer: round2(employer),
  };
}

/* ------------------------------------------------------------- the data */

/** Payroll masters of a company, with lookups. Built once per change of the payroll kinds. */
export class Payroll {
  readonly employees: Map<string, R<'employee'>>;
  readonly groups: Map<string, R<'employeeGroup'>>;
  readonly payHeads: Map<string, R<'payHead'>>;
  readonly attendanceTypes: Map<string, R<'attendanceType'>>;

  constructor(store: TallyStore, companyId: string) {
    const map = <K extends 'employee' | 'employeeGroup' | 'payHead' | 'attendanceType'>(kind: K) =>
      new Map(store.list(companyId, kind).map((r) => [r.id, r as R<K>]));
    this.employees = map('employee');
    this.groups = map('employeeGroup');
    this.payHeads = map('payHead');
    this.attendanceTypes = map('attendanceType');
  }

  /** Employees by name. */
  sortedEmployees(): R<'employee'>[] {
    return [...this.employees.values()].sort((a, b) => a.data.name.localeCompare(b.data.name));
  }

  /** Is `groupId` the group or below it? */
  isUnderGroup(groupId: string | null | undefined, ancestorId: string): boolean {
    let g = groupId ?? null;
    const seen = new Set<string>();
    while (g && !seen.has(g)) {
      if (g === ancestorId) return true;
      seen.add(g);
      g = this.groups.get(g)?.data.parentId ?? null;
    }
    return false;
  }

  /** Employees of a group (and its sub-groups); all when groupId is null. Resigned before `from` are left out. */
  employeesIn(groupId: string | null, from?: ISODate): R<'employee'>[] {
    return this.sortedEmployees().filter(
      (e) =>
        (!groupId || this.isUnderGroup(e.data.groupId, groupId)) &&
        !(from && e.data.resignedOn && e.data.resignedOn < from),
    );
  }

  /**
   * Effective Salary Details on a date: the employee's own latest structure on/before
   * the date, else the nearest group's (walking up the group tree).
   */
  structureFor(
    employeeId: string,
    date: ISODate,
  ): { structure: SalaryStructure; ownerId: string; inherited: boolean } | null {
    const emp = this.employees.get(employeeId);
    if (!emp) return null;
    const own = latestStructure(emp.data.salary, date);
    if (own) return { structure: own, ownerId: emp.id, inherited: false };
    let g = emp.data.groupId;
    const seen = new Set<string>();
    while (g && !seen.has(g)) {
      seen.add(g);
      const grp = this.groups.get(g);
      if (!grp) break;
      const s = latestStructure(grp.data.salary, date);
      if (s) return { structure: s, ownerId: grp.id, inherited: true };
      g = grp.data.parentId;
    }
    return null;
  }

  /** Display name of a pay head on a pay slip. */
  payslipName(payHeadId: string): string {
    const ph = this.payHeads.get(payHeadId)?.data;
    return ph ? ph.payslipName?.trim() || ph.name : '';
  }

  /** Pay heads in pay-slip order: earnings, deductions, employer contributions, then by name. */
  orderPayHeads(ids: Iterable<string>): string[] {
    const rank: Record<string, number> = { earning: 0, deduction: 1, employer: 2, none: 3 };
    return [...new Set(ids)]
      .filter((id) => this.payHeads.has(id))
      .sort((a, b) => {
        const pa = this.payHeads.get(a)!.data;
        const pb = this.payHeads.get(b)!.data;
        return rank[payHeadEffect(pa)]! - rank[payHeadEffect(pb)]! || pa.name.localeCompare(pb.name);
      });
  }
}

/** The structure in effect on `date` (latest effectiveFrom ≤ date). */
export function latestStructure(
  list: readonly SalaryStructure[] | undefined,
  date: ISODate,
): SalaryStructure | null {
  let best: SalaryStructure | null = null;
  for (const s of list ?? []) {
    if (s.effectiveFrom <= date && (!best || s.effectiveFrom > best.effectiveFrom)) best = s;
  }
  return best;
}

const cache = new WeakMap<TallyStore, Map<string, { key: string; value: Payroll }>>();

/** Payroll masters of a company (rebuilt only when one of the payroll kinds changed). */
export function getPayroll(store: TallyStore, companyId: string): Payroll {
  let per = cache.get(store);
  if (!per) {
    per = new Map();
    cache.set(store, per);
  }
  const key = (['employee', 'employeeGroup', 'payHead', 'attendanceType'] as const)
    .map((k) => store.kindVersion(companyId, k))
    .join('|');
  const hit = per.get(companyId);
  if (hit && hit.key === key) return hit.value;
  const value = new Payroll(store, companyId);
  per.set(companyId, { key, value });
  return value;
}

/* ------------------------------------------------------------ attendance */

/** Is this voucher counted (not cancelled / optional)? */
function live(v: R<'voucher'>): boolean {
  return !v.data.isCancelled && !v.data.isOptional;
}

/** Attendance/production totals per employee per type in a period (Attendance vouchers). */
export function attendanceTotals(books: Books, from: ISODate, to: ISODate): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const v of books.vouchersIn(from, to, ['Attendance'])) {
    if (!live(v)) continue;
    for (const l of v.data.attendance ?? []) {
      if (!l.employeeId || !l.attendanceTypeId) continue;
      let m = out.get(l.employeeId);
      if (!m) out.set(l.employeeId, (m = new Map()));
      m.set(l.attendanceTypeId, round2((m.get(l.attendanceTypeId) ?? 0) + (l.value || 0)));
    }
  }
  return out;
}

/* ------------------------------------------------------------- auto fill */

export interface AutoFillInput {
  from: ISODate;
  to: ISODate;
  /** Employee group (null → all employees). */
  groupId?: string | null;
  /** A single employee instead of a group. */
  employeeId?: string | null;
  /** Payroll statutory hook for an employee (payroll-statutory.ts `statutoryHook`). */
  statutory?: (employee: R<'employee'>, ctx: PayContext) => StatutoryPayHook | undefined;
}

/** Ctrl+F "Payroll Auto Fill": every employee's computed pay for the period (employees without Salary Details are left out). */
export function payrollAutoFill(pay: Payroll, books: Books, input: AutoFillInput): VoucherPayroll {
  const att = attendanceTotals(books, input.from, input.to);
  const emps = input.employeeId
    ? [pay.employees.get(input.employeeId)].filter((e): e is R<'employee'> => Boolean(e))
    : pay.employeesIn(input.groupId ?? null, input.from);
  const employees: VoucherPayroll['employees'] = [];
  for (const e of emps) {
    if (e.data.joinedOn && e.data.joinedOn > input.to) continue;
    const eff = pay.structureFor(e.id, input.to);
    if (!eff || !eff.structure.lines.length) continue;
    const ctx: PayContext = { from: input.from, to: input.to, attendance: att.get(e.id) ?? new Map() };
    if (input.statutory) ctx.statutory = input.statutory(e, ctx);
    const lines = computeEmployeePay(eff.structure.lines, pay.payHeads, ctx);
    employees.push({ employeeId: e.id, lines });
  }
  return { from: input.from, to: input.to, employees };
}

/* ------------------------------------------------------------ accounting */

/**
 * Balanced ledger entries of a payroll voucher: Dr each earning head's ledger,
 * Cr each deduction head's ledger, Cr the account with the net pay; employer
 * contributions Dr their ledger and Cr their payable ledger. Entries are summed
 * per ledger (one line per ledger, in pay-head order). Zero lines are dropped.
 */
export function payrollLedgerEntries(
  pay: Payroll,
  employees: VoucherPayroll['employees'],
  accountLedgerId: string | null,
  newId: () => string,
): { entries: LedgerEntry[]; net: number; error: string | null } {
  const byLedger = new Map<string, number>();
  const add = (ledgerId: string, amount: number) =>
    byLedger.set(ledgerId, round2((byLedger.get(ledgerId) ?? 0) + amount));
  let net = 0;
  for (const e of employees) {
    for (const l of e.lines) {
      if (!l.amount) continue;
      const ph = pay.payHeads.get(l.payHeadId)?.data;
      if (!ph) return { entries: [], net: 0, error: 'A pay head in this voucher no longer exists.' };
      const effect = payHeadEffect(ph);
      if (effect === 'none') continue;
      if (!ph.ledgerId) return { entries: [], net: 0, error: `Pay head "${ph.name}" has no ledger.` };
      if (effect === 'earning') {
        add(ph.ledgerId, l.amount);
        net += l.amount;
      } else if (effect === 'deduction') {
        add(ph.ledgerId, -l.amount);
        net -= l.amount;
      } else if (ph.payableLedgerId) {
        add(ph.ledgerId, l.amount);
        add(ph.payableLedgerId, -l.amount);
      }
    }
  }
  net = round2(net);
  if (net < 0)
    return {
      entries: [],
      net,
      error: 'Deductions are more than the earnings: the net pay cannot be negative.',
    };
  if (net > 0) {
    if (!accountLedgerId)
      return { entries: [], net, error: 'Select the Account (salary payable, bank or cash).' };
    add(accountLedgerId, -net);
  }
  const entries: LedgerEntry[] = [];
  // Debits first (TallyPrime lists Dr lines above Cr lines), then credits.
  for (const [ledgerId, amount] of byLedger) if (amount > 0) entries.push({ id: newId(), ledgerId, amount });
  for (const [ledgerId, amount] of byLedger) if (amount < 0) entries.push({ id: newId(), ledgerId, amount });
  return { entries, net, error: null };
}

/* -------------------------------------------------------------- reports */

export interface PayRecord {
  voucherId: string;
  date: ISODate;
  employeeId: string;
  payHeadId: string;
  amount: number;
}

/** Every employee × pay head amount of the live payroll vouchers in a period. */
export function payRecords(books: Books, from: ISODate, to: ISODate): PayRecord[] {
  const out: PayRecord[] = [];
  for (const v of books.vouchersIn(from, to, ['Payroll'])) {
    if (!live(v)) continue;
    for (const e of v.data.payroll?.employees ?? []) {
      for (const l of e.lines) {
        if (!l.amount) continue;
        out.push({
          voucherId: v.id,
          date: v.data.date,
          employeeId: e.employeeId,
          payHeadId: l.payHeadId,
          amount: l.amount,
        });
      }
    }
  }
  return out;
}

export interface PaySheetRow {
  employeeId: string;
  amounts: Map<string, number>;
  earnings: number;
  deductions: number;
  net: number;
  employer: number;
}

export interface PaySheet {
  /** Pay heads used (pay-slip order). */
  payHeadIds: string[];
  rows: PaySheetRow[];
  totals: PaySheetRow;
}

/** Pay Sheet: employees × pay heads for a period (optionally one employee group). */
export function paySheet(
  pay: Payroll,
  books: Books,
  from: ISODate,
  to: ISODate,
  groupId: string | null = null,
): PaySheet {
  const rows = new Map<string, PaySheetRow>();
  const used = new Set<string>();
  const blank = (employeeId: string): PaySheetRow => ({
    employeeId,
    amounts: new Map(),
    earnings: 0,
    deductions: 0,
    net: 0,
    employer: 0,
  });
  for (const r of payRecords(books, from, to)) {
    const emp = pay.employees.get(r.employeeId);
    if (groupId && !pay.isUnderGroup(emp?.data.groupId, groupId)) continue;
    let row = rows.get(r.employeeId);
    if (!row) rows.set(r.employeeId, (row = blank(r.employeeId)));
    row.amounts.set(r.payHeadId, round2((row.amounts.get(r.payHeadId) ?? 0) + r.amount));
    used.add(r.payHeadId);
  }
  const totals = blank('');
  for (const row of rows.values()) {
    const t = payTotals(
      [...row.amounts].map(([payHeadId, amount]) => ({ payHeadId, amount })),
      pay.payHeads,
    );
    Object.assign(row, t);
    for (const [id, a] of row.amounts) totals.amounts.set(id, round2((totals.amounts.get(id) ?? 0) + a));
    totals.earnings = round2(totals.earnings + t.earnings);
    totals.deductions = round2(totals.deductions + t.deductions);
    totals.net = round2(totals.net + t.net);
    totals.employer = round2(totals.employer + t.employer);
  }
  const name = (id: string) => pay.employees.get(id)?.data.name ?? '';
  return {
    payHeadIds: pay.orderPayHeads(used),
    rows: [...rows.values()].sort((a, b) => name(a.employeeId).localeCompare(name(b.employeeId))),
    totals,
  };
}

/** Payroll Statement: one pay head, employee-wise amounts in a period. */
export function payrollStatement(
  pay: Payroll,
  books: Books,
  payHeadId: string,
  from: ISODate,
  to: ISODate,
): { rows: { employeeId: string; amount: number }[]; total: number } {
  const map = new Map<string, number>();
  for (const r of payRecords(books, from, to)) {
    if (r.payHeadId !== payHeadId) continue;
    map.set(r.employeeId, round2((map.get(r.employeeId) ?? 0) + r.amount));
  }
  const name = (id: string) => pay.employees.get(id)?.data.name ?? '';
  const rows = [...map]
    .map(([employeeId, amount]) => ({ employeeId, amount }))
    .sort((a, b) => name(a.employeeId).localeCompare(name(b.employeeId)));
  return { rows, total: round2(rows.reduce((s, r) => s + r.amount, 0)) };
}

/** Employee Pay Head Breakup: one employee's pay heads month by month. */
export function employeeBreakup(
  pay: Payroll,
  books: Books,
  employeeId: string,
  from: ISODate,
  to: ISODate,
): {
  months: { from: ISODate; to: ISODate; label: string }[];
  payHeadIds: string[];
  amounts: Map<string, number[]>;
  totals: Map<string, number>;
} {
  const months = monthsOfPeriod(from, to);
  const amounts = new Map<string, number[]>();
  for (const r of payRecords(books, from, to)) {
    if (r.employeeId !== employeeId) continue;
    const mi = months.findIndex((m) => r.date >= m.from && r.date <= m.to);
    if (mi < 0) continue;
    let arr = amounts.get(r.payHeadId);
    if (!arr) amounts.set(r.payHeadId, (arr = months.map(() => 0)));
    arr[mi] = round2(arr[mi]! + r.amount);
  }
  const totals = new Map<string, number>();
  for (const [id, arr] of amounts) totals.set(id, round2(arr.reduce((s, a) => s + a, 0)));
  return { months, payHeadIds: pay.orderPayHeads(amounts.keys()), amounts, totals };
}

/** Attendance Sheet: employees × attendance/production types in a period. */
export function attendanceSheet(
  pay: Payroll,
  books: Books,
  from: ISODate,
  to: ISODate,
  groupId: string | null = null,
): {
  typeIds: string[];
  rows: { employeeId: string; values: Map<string, number> }[];
  totals: Map<string, number>;
} {
  const totals = attendanceTotals(books, from, to);
  const typeSet = new Set<string>();
  const rows: { employeeId: string; values: Map<string, number> }[] = [];
  for (const e of pay.sortedEmployees()) {
    if (groupId && !pay.isUnderGroup(e.data.groupId, groupId)) continue;
    const values = totals.get(e.id);
    if (!values?.size) continue;
    for (const t of values.keys()) typeSet.add(t);
    rows.push({ employeeId: e.id, values });
  }
  const typeIds = [...typeSet]
    .filter((t) => pay.attendanceTypes.has(t))
    .sort((a, b) =>
      pay.attendanceTypes.get(a)!.data.name.localeCompare(pay.attendanceTypes.get(b)!.data.name),
    );
  const sums = new Map<string, number>();
  for (const r of rows) for (const [t, v] of r.values) sums.set(t, round2((sums.get(t) ?? 0) + v));
  return { typeIds, rows, totals: sums };
}

/** Payroll Register: month-wise earnings, deductions, net pay and voucher count. */
export function payrollRegister(
  pay: Payroll,
  books: Books,
  from: ISODate,
  to: ISODate,
): {
  months: {
    from: ISODate;
    to: ISODate;
    label: string;
    earnings: number;
    deductions: number;
    net: number;
    vouchers: number;
  }[];
  totals: { earnings: number; deductions: number; net: number; vouchers: number };
} {
  const months = monthsOfPeriod(from, to).map((m) => ({
    ...m,
    earnings: 0,
    deductions: 0,
    net: 0,
    vouchers: 0,
  }));
  for (const v of books.vouchersIn(from, to, ['Payroll'])) {
    if (!live(v)) continue;
    const m = months.find((x) => v.data.date >= x.from && v.data.date <= x.to);
    if (!m) continue;
    m.vouchers++;
    for (const e of v.data.payroll?.employees ?? []) {
      const t = payTotals(e.lines, pay.payHeads);
      m.earnings = round2(m.earnings + t.earnings);
      m.deductions = round2(m.deductions + t.deductions);
      m.net = round2(m.net + t.net);
    }
  }
  const totals = months.reduce(
    (s, m) => ({
      earnings: round2(s.earnings + m.earnings),
      deductions: round2(s.deductions + m.deductions),
      net: round2(s.net + m.net),
      vouchers: s.vouchers + m.vouchers,
    }),
    { earnings: 0, deductions: 0, net: 0, vouchers: 0 },
  );
  return { months, totals };
}

export interface PaySlip {
  employeeId: string;
  from: ISODate;
  to: ISODate;
  earnings: { payHeadId: string; name: string; amount: number }[];
  deductions: { payHeadId: string; name: string; amount: number }[];
  employer: { payHeadId: string; name: string; amount: number }[];
  totalEarnings: number;
  totalDeductions: number;
  net: number;
  attendance: { typeId: string; name: string; value: number; unit: string }[];
}

/** Pay Slip of one employee for a period (normally one month). */
export function paySlip(pay: Payroll, books: Books, employeeId: string, from: ISODate, to: ISODate): PaySlip {
  const amounts = new Map<string, number>();
  for (const r of payRecords(books, from, to)) {
    if (r.employeeId === employeeId)
      amounts.set(r.payHeadId, round2((amounts.get(r.payHeadId) ?? 0) + r.amount));
  }
  const slip: PaySlip = {
    employeeId,
    from,
    to,
    earnings: [],
    deductions: [],
    employer: [],
    totalEarnings: 0,
    totalDeductions: 0,
    net: 0,
    attendance: [],
  };
  for (const id of pay.orderPayHeads(amounts.keys())) {
    const line = { payHeadId: id, name: pay.payslipName(id), amount: amounts.get(id)! };
    const effect = payHeadEffect(pay.payHeads.get(id)?.data);
    if (effect === 'earning') slip.earnings.push(line);
    else if (effect === 'deduction') slip.deductions.push(line);
    else slip.employer.push(line);
  }
  slip.totalEarnings = round2(slip.earnings.reduce((s, l) => s + l.amount, 0));
  slip.totalDeductions = round2(slip.deductions.reduce((s, l) => s + l.amount, 0));
  slip.net = round2(slip.totalEarnings - slip.totalDeductions);
  const att = attendanceTotals(books, from, to).get(employeeId);
  for (const [typeId, value] of att ?? []) {
    const t = pay.attendanceTypes.get(typeId)?.data;
    if (t) slip.attendance.push({ typeId, name: t.name, value, unit: attendanceUnit(t) });
  }
  slip.attendance.sort((a, b) => a.name.localeCompare(b.name));
  return slip;
}

/** Unit of an attendance/production type ("Days" by default). */
export function attendanceUnit(t: AttendanceType | undefined): string {
  if (!t) return '';
  return t.unitName?.trim() || (t.type === 'production' ? 'Nos' : 'Days');
}

/* ------------------------------------------------------------- masters */

/** Payroll voucher types (Attendance, Payroll) to activate when "Maintain Payroll" is switched on. */
export function payrollVoucherTypesToActivate(
  store: TallyStore,
  companyId: string,
): TallyRecord<'voucherType'>[] {
  return store
    .list(companyId, 'voucherType')
    .filter(
      (t) =>
        (t.data.base === 'Attendance' || t.data.base === 'Payroll') &&
        !t.data.isActive &&
        (t.data.reserved || t.data.name === t.data.base),
    )
    .map((t) => ({ ...t, data: { ...t.data, isActive: true } }));
}

/** Why a payroll master cannot be deleted (null → it can). */
export function payrollDeleteBlocker(
  store: TallyStore,
  books: Books,
  kind: 'employee' | 'employeeGroup' | 'payHead' | 'attendanceType',
  id: string,
): string | null {
  const companyId = books.companyId;
  const usedInVouchers = (test: (v: R<'voucher'>) => boolean) => books.vouchers.some(test);
  const inStructures = (pred: (l: SalaryLine) => boolean) =>
    [...store.list(companyId, 'employee'), ...store.list(companyId, 'employeeGroup')].some((r) =>
      ((r.data as Employee | EmployeeGroup).salary ?? []).some((s) => s.lines.some(pred)),
    );
  switch (kind) {
    case 'employeeGroup':
      if (store.list(companyId, 'employee').some((e) => e.data.groupId === id))
        return 'Cannot delete: employees are under this group.';
      if (store.list(companyId, 'employeeGroup').some((g) => g.data.parentId === id))
        return 'Cannot delete: other employee groups are under this group.';
      return null;
    case 'employee':
      if (
        usedInVouchers((v) =>
          Boolean(
            v.data.payroll?.employees.some((e) => e.employeeId === id) ||
            v.data.attendance?.some((a) => a.employeeId === id),
          ),
        )
      ) {
        return 'Cannot delete: this employee has attendance or payroll vouchers.';
      }
      return null;
    case 'payHead':
      if (inStructures((l) => l.payHeadId === id))
        return 'Cannot delete: this pay head is used in Salary Details.';
      if (
        store
          .list(companyId, 'payHead')
          .some(
            (p) => p.id !== id && (p.data.computeAdd?.includes(id) || p.data.computeSubtract?.includes(id)),
          )
      ) {
        return 'Cannot delete: other pay heads are computed on this one.';
      }
      if (
        usedInVouchers((v) =>
          Boolean(v.data.payroll?.employees.some((e) => e.lines.some((l) => l.payHeadId === id))),
        )
      ) {
        return 'Cannot delete: this pay head is used in payroll vouchers.';
      }
      return null;
    case 'attendanceType':
      if (store.list(companyId, 'attendanceType').some((t) => t.data.parentId === id))
        return 'Cannot delete: other attendance types are under this one.';
      if (
        store
          .list(companyId, 'payHead')
          .some(
            (p) =>
              p.data.attendanceTypeId === id || p.data.lopTypeId === id || p.data.productionTypeId === id,
          )
      ) {
        return 'Cannot delete: a pay head is calculated on this attendance type.';
      }
      if (usedInVouchers((v) => Boolean(v.data.attendance?.some((a) => a.attendanceTypeId === id)))) {
        return 'Cannot delete: this attendance type is used in attendance vouchers.';
      }
      return null;
  }
}

export type { AttendanceType, Employee, EmployeeGroup, PayHead, SalaryLine, SalaryStructure };
