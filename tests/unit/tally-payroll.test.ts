import { describe, expect, it } from 'vitest';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import {
  attendanceSheet,
  attendanceTotals,
  computeEmployeePay,
  employeeBreakup,
  getPayroll,
  payHeadEffect,
  paySheet,
  paySlip,
  payrollAutoFill,
  payrollDeleteBlocker,
  payrollLedgerEntries,
  payrollRegister,
  payrollStatement,
  payrollVoucherTypesToActivate,
  payTotals,
  roundPay,
  slabAmount,
} from '@/lib/tally/engine/payroll';
import { newId } from '@/lib/tally/ids';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { KindData, PayHead, TallyRecord, Voucher } from '@/lib/tally/types';
import {
  buildBackup,
  parseBackup,
  restoreAsNew,
  serializeBackup,
} from '@/components/tally/screens/utilities/io';

async function setup() {
  const store = new TallyStore();
  await store.open('test', { db: memoryDb() });
  const company = defaultCompany({ name: 'Payroll Garments', fyStart: '2026-04-01', state: 'Maharashtra' });
  company.features.payroll = true;
  const records = seedCompany(company);
  store.putMany(records);
  const companyId = records[0]!.id;
  const books0 = getBooks(store, companyId);
  const gid = (name: string) => books0.groupByName(name)!.id;
  const put = <K extends keyof KindData>(kind: K, data: KindData[K], id = newId()) => {
    store.put({ id, companyId, kind, deleted: false, updatedAt: '', data } as TallyRecord<K>);
    return id;
  };
  const ledger = (name: string, group: string) =>
    put('ledger', {
      name,
      groupId: gid(group),
      openingBalance: 0,
      billWise: false,
      inventoryAffected: false,
      costCentresApplicable: false,
    });
  const salaryPayable = ledger('Salary Payable', 'Current Liabilities');
  const payHead = (name: string, payHeadType: string, group: string, extra: Partial<PayHead> = {}) =>
    put('payHead', { name, payHeadType, ledgerId: ledger(name, group), groupId: gid(group), ...extra });

  const present = put('attendanceType', {
    name: 'Present',
    type: 'attendance',
    parentId: null,
    unitName: 'Days',
  });
  const absent = put('attendanceType', {
    name: 'Absent',
    type: 'leave-without-pay',
    parentId: null,
    unitName: 'Days',
  });
  const pieces = put('attendanceType', {
    name: 'Pieces Stitched',
    type: 'production',
    parentId: null,
    unitName: 'Pcs',
  });

  const basic = payHead('Basic Pay', 'Earnings for Employees', 'Indirect Expenses', {
    calculation: 'on-attendance',
    attendanceTypeId: present,
    calculationPeriod: 'months',
    perDayBasis: 'calendar',
  });
  const hra = payHead('HRA', 'Earnings for Employees', 'Indirect Expenses', {
    calculation: 'computed',
    computeOn: 'specified',
    computeAdd: [basic],
    slabs: [{ from: 0, upTo: null, type: 'percentage', value: 40 }],
  });
  const conveyance = payHead('Conveyance', 'Earnings for Employees', 'Indirect Expenses', {
    calculation: 'flat-rate',
    calculationPeriod: 'months',
  });
  const piece = payHead('Piece Rate Wages', 'Earnings for Employees', 'Indirect Expenses', {
    calculation: 'on-production',
    productionTypeId: pieces,
  });
  const pf = payHead('Employee PF', "Employees' Statutory Deductions", 'Current Liabilities', {
    calculation: 'computed',
    computeOn: 'specified',
    computeAdd: [basic],
    slabs: [
      { from: 0, upTo: 15000, type: 'percentage', value: 12 },
      { from: 15000, upTo: null, type: 'value', value: 1800 },
    ],
    rounding: 'normal',
    roundingLimit: 1,
  });
  const advance = payHead('Advance Recovery', 'Deductions from Employees', 'Loans & Advances (Asset)', {
    calculation: 'user-defined',
  });
  const erPf = payHead('Employer PF', "Employer's Statutory Contributions", 'Indirect Expenses', {
    calculation: 'computed',
    computeOn: 'specified',
    computeAdd: [basic],
    slabs: [{ from: 0, upTo: null, type: 'percentage', value: 12 }],
    payableLedgerId: ledger('PF Payable', 'Current Liabilities'),
  });

  const staff = put('employeeGroup', {
    name: 'Office Staff',
    parentId: null,
    defineSalary: true,
    salary: [
      {
        effectiveFrom: '2026-04-01',
        lines: [
          { payHeadId: basic, rate: 30000 },
          { payHeadId: hra, rate: 0 },
          { payHeadId: conveyance, rate: 1600 },
          { payHeadId: pf, rate: 0 },
        ],
      },
    ],
  });
  const tailors = put('employeeGroup', { name: 'Tailors', parentId: null });
  const ravi = put('employee', {
    name: 'Ravi Kumar',
    groupId: staff,
    joinedOn: '2026-04-01',
    employeeNo: 'E001',
    designation: 'Accountant',
  });
  const sita = put('employee', {
    name: 'Sita Devi',
    groupId: tailors,
    joinedOn: '2026-04-01',
    salary: [
      {
        effectiveFrom: '2026-04-01',
        lines: [
          { payHeadId: basic, rate: 12000 },
          { payHeadId: piece, rate: 2.5 },
          { payHeadId: pf, rate: 0 },
          { payHeadId: advance, rate: 500 },
          { payHeadId: erPf, rate: 0 },
        ],
      },
      {
        effectiveFrom: '2026-07-01',
        lines: [{ payHeadId: basic, rate: 15000 }],
      },
    ],
  });

  const vtId = (base: string) =>
    [...getBooks(store, companyId).voucherTypes.values()].find((t) => t.data.base === base)!.id;
  const voucher = (base: string, date: string, extra: Partial<Voucher>) =>
    put('voucher', {
      voucherTypeId: vtId(base),
      number: '1',
      date,
      mode: 'as-voucher',
      ledgerEntries: [],
      inventoryEntries: [],
      ...extra,
    });

  return {
    store,
    companyId,
    gid,
    salaryPayable,
    present,
    absent,
    pieces,
    basic,
    hra,
    conveyance,
    piece,
    pf,
    advance,
    erPf,
    staff,
    tailors,
    ravi,
    sita,
    voucher,
    put,
  };
}

describe('payroll calculations', () => {
  it('rounds pay like TallyPrime (method + limit)', () => {
    expect(roundPay(1234.567)).toBe(1234.57);
    expect(roundPay(1234.4, 'normal', 1)).toBe(1234);
    expect(roundPay(1234.5, 'normal', 1)).toBe(1235);
    expect(roundPay(1234.01, 'upward', 1)).toBe(1235);
    expect(roundPay(1234.99, 'downward', 1)).toBe(1234);
    expect(roundPay(1234, 'upward', 10)).toBe(1240);
    expect(roundPay(1800.0000000002, 'upward', 1)).toBe(1800);
  });

  it('applies the first slab whose range holds the basis', () => {
    const slabs = [
      { from: 0, upTo: 15000, type: 'percentage' as const, value: 12 },
      { from: 15000, upTo: null, type: 'value' as const, value: 1800 },
    ];
    expect(slabAmount(10000, slabs)).toBe(1200); // 12 % of 10,000
    expect(slabAmount(15000, slabs)).toBe(1800); // 12 % of 15,000 (up to is inclusive)
    expect(slabAmount(30000, slabs)).toBe(1800); // flat value above 15,000
    expect(slabAmount(5000, [])).toBe(0);
  });

  it('computes on attendance, flat rate, production, computed and user-defined heads', async () => {
    const s = await setup();
    const pay = getPayroll(s.store, s.companyId);
    // Ravi: 26 of 30 days present in April.
    const lines = computeEmployeePay(pay.structureFor(s.ravi, '2026-04-30')!.structure.lines, pay.payHeads, {
      from: '2026-04-01',
      to: '2026-04-30',
      attendance: new Map([[s.present, 26]]),
    });
    const amt = (id: string) => lines.find((l) => l.payHeadId === id)!.amount;
    expect(amt(s.basic)).toBe(26000); // 30,000 × 26 ÷ 30
    expect(amt(s.hra)).toBe(10400); // 40 % of 26,000
    expect(amt(s.conveyance)).toBe(1600); // flat per month
    expect(amt(s.pf)).toBe(1800); // basic 26,000 > 15,000 → 1,800
    const t = payTotals(lines, pay.payHeads);
    expect(t).toEqual({ earnings: 38000, deductions: 1800, net: 36200, employer: 0 });

    // Sita (own structure, April): 20 of 30 days, 1,000 pieces.
    const sl = computeEmployeePay(pay.structureFor(s.sita, '2026-04-30')!.structure.lines, pay.payHeads, {
      from: '2026-04-01',
      to: '2026-04-30',
      attendance: new Map([
        [s.present, 20],
        [s.pieces, 1000],
      ]),
    });
    const a2 = (id: string) => sl.find((l) => l.payHeadId === id)!.amount;
    expect(a2(s.basic)).toBe(8000); // 12,000 × 20 ÷ 30
    expect(a2(s.piece)).toBe(2500); // 2.50 × 1,000
    expect(a2(s.pf)).toBe(960); // 12 % of 8,000
    expect(a2(s.advance)).toBe(500); // user-defined default
    expect(a2(s.erPf)).toBe(960); // employer 12 % of 8,000
    expect(payTotals(sl, pay.payHeads)).toEqual({
      earnings: 10500,
      deductions: 1460,
      net: 9040,
      employer: 960,
    });
  });

  it('on attendance with a leave-without-pay type and a fixed per-day basis', async () => {
    const s = await setup();
    const pay = getPayroll(s.store, s.companyId);
    const lopHead = {
      ...pay.payHeads.get(s.basic)!,
      data: {
        ...pay.payHeads.get(s.basic)!.data,
        attendanceTypeId: null,
        lopTypeId: s.absent,
        perDayBasis: 'user-defined' as const,
        perDayDays: 26,
      },
    };
    const heads = new Map(pay.payHeads).set(s.basic, lopHead);
    // 31-day month, 3 days absent → 28 payable; per-day basis 26 days → 26,000 × 28 ÷ 26 = 28,000.
    const lines = computeEmployeePay([{ payHeadId: s.basic, rate: 26000 }], heads, {
      from: '2026-05-01',
      to: '2026-05-31',
      attendance: new Map([[s.absent, 3]]),
    });
    expect(lines[0]!.amount).toBe(28000);
    // Days period: rate is per day.
    const perDay = new Map(pay.payHeads).set(s.basic, {
      ...lopHead,
      data: { ...lopHead.data, calculationPeriod: 'days' as const },
    });
    expect(
      computeEmployeePay([{ payHeadId: s.basic, rate: 500 }], perDay, {
        from: '2026-05-01',
        to: '2026-05-31',
        attendance: new Map([[s.absent, 3]]),
      })[0]!.amount,
    ).toBe(14000);
  });

  it('picks the latest effective structure (employee first, else group)', async () => {
    const s = await setup();
    const pay = getPayroll(s.store, s.companyId);
    expect(pay.structureFor(s.sita, '2026-06-30')!.structure.effectiveFrom).toBe('2026-04-01');
    expect(pay.structureFor(s.sita, '2026-07-31')!.structure.lines).toEqual([
      { payHeadId: s.basic, rate: 15000 },
    ]);
    const r = pay.structureFor(s.ravi, '2026-04-30')!;
    expect(r.inherited).toBe(true);
    expect(r.ownerId).toBe(s.staff);
    expect(pay.structureFor(s.ravi, '2026-03-31')).toBeNull();
  });

  it('classifies pay heads', async () => {
    const s = await setup();
    const pay = getPayroll(s.store, s.companyId);
    expect(payHeadEffect(pay.payHeads.get(s.basic)!.data)).toBe('earning');
    expect(payHeadEffect(pay.payHeads.get(s.pf)!.data)).toBe('deduction');
    expect(payHeadEffect(pay.payHeads.get(s.erPf)!.data)).toBe('employer');
    expect(payHeadEffect({ ...pay.payHeads.get(s.conveyance)!.data, affectNetSalary: false })).toBe('none');
  });
});

describe('payroll vouchers', () => {
  it('attendance vouchers are non-accounting; auto fill + ledger entries balance; reports agree', async () => {
    const s = await setup();
    s.voucher('Attendance', '2026-04-30', {
      attendance: [
        { employeeId: s.ravi, attendanceTypeId: s.present, value: 26 },
        { employeeId: s.sita, attendanceTypeId: s.present, value: 20 },
        { employeeId: s.sita, attendanceTypeId: s.pieces, value: 1000 },
      ],
    });
    // A cancelled attendance voucher counts for nothing.
    s.voucher('Attendance', '2026-04-15', {
      isCancelled: true,
      attendance: [{ employeeId: s.ravi, attendanceTypeId: s.present, value: 99 }],
    });
    let books = getBooks(s.store, s.companyId);
    expect(books.postsToAccounts(books.vouchers.find((v) => books.baseOf(v) === 'Attendance')!)).toBe(false);
    expect(books.voucherAmount(books.vouchers.find((v) => books.baseOf(v) === 'Attendance')!)).toBe(0);
    const att = attendanceTotals(books, '2026-04-01', '2026-04-30');
    expect(att.get(s.ravi)!.get(s.present)).toBe(26);

    const pay = getPayroll(s.store, s.companyId);
    const filled = payrollAutoFill(pay, books, { from: '2026-04-01', to: '2026-04-30' });
    expect(filled.employees.map((e) => e.employeeId).sort()).toEqual([s.ravi, s.sita].sort());

    const { entries, net, error } = payrollLedgerEntries(pay, filled.employees, s.salaryPayable, newId);
    expect(error).toBeNull();
    expect(net).toBe(45240); // 36,200 + 9,040
    const sum = entries.reduce((a, e) => a + e.amount, 0);
    expect(Math.round(sum * 100)).toBe(0);
    const byLedger = new Map(entries.map((e) => [e.ledgerId, e.amount]));
    const led = (ph: string) => pay.payHeads.get(ph)!.data.ledgerId!;
    expect(byLedger.get(led(s.basic))).toBe(34000); // 26,000 + 8,000
    expect(byLedger.get(led(s.pf))).toBe(-2760); // 1,800 + 960 (Cr)
    expect(byLedger.get(led(s.erPf))).toBe(960); // employer Dr
    expect(byLedger.get(pay.payHeads.get(s.erPf)!.data.payableLedgerId!)).toBe(-960);
    expect(byLedger.get(s.salaryPayable)).toBe(-45240);

    s.voucher('Payroll', '2026-04-30', {
      mode: 'double-entry',
      partyLedgerId: s.salaryPayable,
      ledgerEntries: entries,
      payroll: filled,
    });
    books = getBooks(s.store, s.companyId);
    expect(books.ledgerBalance(s.salaryPayable, '2026-04-30')).toBe(-45240);
    expect(books.ledgerBalance(led(s.hra), '2027-03-31')).toBe(10400);

    const sheet = paySheet(pay, books, '2026-04-01', '2026-04-30');
    expect(sheet.rows.length).toBe(2);
    expect(sheet.totals.net).toBe(45240);
    expect(sheet.totals.earnings).toBe(48500); // 38,000 + 10,500
    expect(sheet.totals.deductions).toBe(3260); // 1,800 + 1,460
    expect(sheet.payHeadIds.indexOf(s.basic)).toBeLessThan(sheet.payHeadIds.indexOf(s.pf));
    expect(paySheet(pay, books, '2026-04-01', '2026-04-30', s.tailors).rows.map((r) => r.employeeId)).toEqual(
      [s.sita],
    );

    const slip = paySlip(pay, books, s.sita, '2026-04-01', '2026-04-30');
    expect(slip.totalEarnings).toBe(10500);
    expect(slip.totalDeductions).toBe(1460);
    expect(slip.net).toBe(9040);
    expect(slip.employer.map((l) => l.amount)).toEqual([960]);
    expect(slip.attendance.find((a) => a.typeId === s.pieces)).toMatchObject({ value: 1000, unit: 'Pcs' });

    expect(payrollStatement(pay, books, s.pf, '2026-04-01', '2027-03-31')).toEqual({
      rows: [
        { employeeId: s.ravi, amount: 1800 },
        { employeeId: s.sita, amount: 960 },
      ],
      total: 2760,
    });
    const reg = payrollRegister(pay, books, '2026-04-01', '2027-03-31');
    expect(reg.months[0]).toMatchObject({
      label: 'April',
      earnings: 48500,
      deductions: 3260,
      net: 45240,
      vouchers: 1,
    });
    expect(reg.totals.vouchers).toBe(1);
    const br = employeeBreakup(pay, books, s.ravi, '2026-04-01', '2027-03-31');
    expect(br.months.length).toBe(12);
    expect(br.amounts.get(s.basic)![0]).toBe(26000);
    expect(br.totals.get(s.hra)).toBe(10400);
    const as = attendanceSheet(pay, books, '2026-04-01', '2026-04-30');
    expect(as.totals.get(s.present)).toBe(46);
    expect(as.rows.length).toBe(2);
  });

  it('rejects a negative net pay and a missing account', async () => {
    const s = await setup();
    const pay = getPayroll(s.store, s.companyId);
    expect(
      payrollLedgerEntries(
        pay,
        [{ employeeId: s.ravi, lines: [{ payHeadId: s.advance, amount: 100 }] }],
        s.salaryPayable,
        newId,
      ).error,
    ).toMatch(/negative/);
    expect(
      payrollLedgerEntries(
        pay,
        [{ employeeId: s.ravi, lines: [{ payHeadId: s.basic, amount: 100 }] }],
        null,
        newId,
      ).error,
    ).toMatch(/Account/);
  });

  it('blocks deleting masters in use, activates payroll voucher types', async () => {
    const s = await setup();
    const books = getBooks(s.store, s.companyId);
    expect(payrollDeleteBlocker(s.store, books, 'payHead', s.basic)).toMatch(/Salary Details/);
    expect(payrollDeleteBlocker(s.store, books, 'employeeGroup', s.staff)).toMatch(/employees/);
    expect(payrollDeleteBlocker(s.store, books, 'attendanceType', s.present)).toMatch(/pay head/);
    expect(payrollDeleteBlocker(s.store, books, 'employee', s.ravi)).toBeNull();
    const act = payrollVoucherTypesToActivate(s.store, s.companyId);
    expect(act.map((t) => t.data.base).sort()).toEqual(['Attendance', 'Payroll']);
    expect(act.every((t) => t.data.isActive)).toBe(true);
    s.store.putMany(act);
    expect(payrollVoucherTypesToActivate(s.store, s.companyId)).toEqual([]);
  });

  it('backup → restore as a new company keeps payroll masters and their links', async () => {
    const s = await setup();
    s.voucher('Attendance', '2026-04-30', {
      attendance: [{ employeeId: s.ravi, attendanceTypeId: s.present, value: 26 }],
    });
    const file = buildBackup(s.store, [s.companyId]);
    const parsed = parseBackup(serializeBackup(file));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const restored = restoreAsNew(parsed.value.companies[0]!, ['Payroll Garments']);
    const kinds = (k: string) => restored.filter((r) => r.kind === k);
    expect(kinds('employee').length).toBe(2);
    expect(kinds('payHead').length).toBe(7);
    expect(kinds('employeeGroup').length).toBe(2);
    expect(kinds('attendanceType').length).toBe(3);
    const ids = new Set(restored.map((r) => r.id));
    const sita = kinds('employee').find((r) => (r.data as { name: string }).name === 'Sita Devi')!;
    const sitaData = sita.data as KindData['employee'];
    expect(ids.has(sitaData.groupId!)).toBe(true);
    expect(sitaData.salary![0]!.lines.every((l) => ids.has(l.payHeadId))).toBe(true);
    const att = kinds('voucher')
      .map((r) => r.data as Voucher)
      .find((v) => v.attendance?.length)!;
    expect(ids.has(att.attendance![0]!.employeeId)).toBe(true);
    for (const ph of kinds('payHead')) expect(ids.has((ph.data as PayHead).ledgerId!)).toBe(true);
  });
});

describe('Tally XML: payroll objects survive import → export', () => {
  it('keeps EMPLOYEE / EMPLOYEEGROUP / PAYHEAD / ATTENDANCETYPE elements verbatim', async () => {
    const msg = (inner: string) => `    <TALLYMESSAGE xmlns:UDF="TallyUDF">\n${inner}\n    </TALLYMESSAGE>`;
    const employeeGroup =
      '     <EMPLOYEEGROUP NAME="Office Staff">\n      <PARENT/>\n      <DEFINESALARY>Yes</DEFINESALARY>\n     </EMPLOYEEGROUP>';
    const employee =
      '     <EMPLOYEE NAME="Ravi Kumar">\n      <PARENT>Office Staff</PARENT>\n      <DATEOFJOIN>20260401</DATEOFJOIN>\n      <DESIGNATION>Accountant</DESIGNATION>\n     </EMPLOYEE>';
    const payHead =
      '     <PAYHEAD NAME="Basic Pay">\n      <PAYTYPE>Earnings for Employees</PAYTYPE>\n      <CALCULATIONTYPE>On Attendance</CALCULATIONTYPE>\n     </PAYHEAD>';
    const attendance =
      '     <ATTENDANCETYPE NAME="Present">\n      <ATTENDANCETYPE>Attendance/Leave with Pay</ATTENDANCETYPE>\n     </ATTENDANCETYPE>';
    const ledger =
      '     <LEDGER NAME="Salary Payable">\n      <PARENT>Current Liabilities</PARENT>\n      <OPENINGBALANCE>0</OPENINGBALANCE>\n     </LEDGER>';
    const xml = [
      '<ENVELOPE>',
      ' <HEADER>',
      '  <TALLYREQUEST>Import Data</TALLYREQUEST>',
      ' </HEADER>',
      ' <BODY>',
      '  <IMPORTDATA>',
      '   <REQUESTDESC>',
      '    <REPORTNAME>All Masters</REPORTNAME>',
      '    <STATICVARIABLES>',
      '     <SVCURRENTCOMPANY>Payroll Garments</SVCURRENTCOMPANY>',
      '    </STATICVARIABLES>',
      '   </REQUESTDESC>',
      '   <REQUESTDATA>',
      msg(employeeGroup),
      msg(employee),
      msg(payHead),
      msg(attendance),
      msg(ledger),
      '   </REQUESTDATA>',
      '  </IMPORTDATA>',
      ' </BODY>',
      '</ENVELOPE>',
      '',
    ].join('\n');
    const { parseTallyXml, buildTallyXml } = await import('@/lib/tally/tallyxml');
    const result = parseTallyXml(xml, { books: null, fileName: 'payroll.xml' });
    expect(result.counts.preserved).toBe(4);
    const store = new TallyStore();
    await store.open('xml-payroll', { db: memoryDb() });
    store.putMany(result.records);
    const companyId = result.records.find((r) => r.kind === 'company')!.id;
    const out = buildTallyXml(getBooks(store, companyId), { scope: 'masters' }).text;
    for (const el of [employeeGroup, employee, payHead, attendance]) expect(out).toContain(el.trim());
    expect(out).toContain('<LEDGER NAME="Salary Payable"');
  });
});
