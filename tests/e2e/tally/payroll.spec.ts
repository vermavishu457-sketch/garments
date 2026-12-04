/**
 * Payroll end to end (keyboard first, like a TallyPrime user):
 *  · F11 "Maintain Payroll" activates the Attendance / Payroll voucher types and
 *    the payroll masters in List of Masters;
 *  · Attendance type, pay heads (On Attendance + As Computed Value with a slab),
 *    employee group with Salary Details, employee — created from the keyboard;
 *  · Attendance voucher with Ctrl+F auto fill (non-accounting), Ctrl+F4 → Payroll
 *    voucher with Ctrl+F Payroll Auto Fill → balanced ledger entries;
 *  · Pay Sheet → Pay Slip, Payroll Register → vouchers → alteration, Display More
 *    Reports → Payroll Reports, Day Book, Alt+C from a voucher list.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts payroll.spec --output=test-results/tally-payroll
 */
import { expect, test, type Page } from '@playwright/test';
import {
  confirmBox,
  expectScreen,
  expectTitle,
  openTally,
  press,
  seedSample,
  typeText,
  withTally,
} from './support';

type Rec = { id: string; data: Record<string, unknown> };

async function records(page: Page, kind: string): Promise<Rec[]> {
  return withTally(page, (t, k: string) => t.store.list(t.app.companyId!, k) as Rec[], kind);
}
async function byName(page: Page, kind: string, name: string): Promise<Rec | undefined> {
  return (await records(page, kind)).find((r) => r.data.name === name);
}
async function yes(page: Page) {
  await expect(confirmBox(page)).toBeVisible();
  await press(page, 'y');
  await expect(confirmBox(page)).toBeHidden();
}
async function goTo(page: Page, text: string) {
  await press(page, 'Alt+G');
  await typeText(page, text);
  await press(page, 'Enter');
}

/** Payroll on + masters (Present, Basic Pay / HRA / Employee PF, group with Salary Details, 2 employees, Salary Payable). */
async function seedPayroll(page: Page) {
  return withTally(page, (t) => {
    const cid = t.app.companyId!;
    const store = t.store;
    const id = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
    const rec = (kind: string, data: Record<string, unknown>, rid = id()) => ({
      id: rid,
      companyId: cid,
      kind,
      deleted: false,
      updatedAt: '',
      data,
    });
    const group = (name: string) => store.list(cid, 'group').find((g) => g.data.name === name)!.id;
    const company = store.get(cid)!;
    const out: unknown[] = [];
    out.push({
      ...company,
      data: { ...company.data, features: { ...(company.data.features as object), payroll: true } },
    });
    for (const vt of store.list(cid, 'voucherType')) {
      if (vt.data.base === 'Payroll' || vt.data.base === 'Attendance')
        out.push({
          ...vt,
          companyId: cid,
          kind: 'voucherType',
          deleted: false,
          updatedAt: '',
          data: { ...vt.data, isActive: true },
        });
    }
    const led = (name: string, g: string) => {
      const r = rec('ledger', {
        name,
        groupId: group(g),
        openingBalance: 0,
        billWise: false,
        inventoryAffected: false,
        costCentresApplicable: false,
      });
      out.push(r);
      return r.id;
    };
    const salaryPayable = led('Salary Payable', 'Current Liabilities');
    const present = rec('attendanceType', {
      name: 'Present',
      type: 'attendance',
      parentId: null,
      unitName: 'Days',
    });
    out.push(present);
    const head = (name: string, type: string, g: string, extra: Record<string, unknown>) => {
      const r = rec('payHead', {
        name,
        payHeadType: type,
        ledgerId: led(name, g),
        groupId: group(g),
        ...extra,
      });
      out.push(r);
      return r.id;
    };
    const basic = head('Basic Pay', 'Earnings for Employees', 'Indirect Expenses', {
      calculation: 'on-attendance',
      attendanceTypeId: present.id,
      calculationPeriod: 'months',
      perDayBasis: 'calendar',
    });
    const hra = head('HRA', 'Earnings for Employees', 'Indirect Expenses', {
      calculation: 'computed',
      computeOn: 'specified',
      computeAdd: [basic],
      slabs: [{ from: 0, upTo: null, type: 'percentage', value: 40 }],
    });
    const pf = head('Employee PF', "Employees' Statutory Deductions", 'Current Liabilities', {
      calculation: 'computed',
      computeOn: 'specified',
      computeAdd: [basic],
      slabs: [
        { from: 0, upTo: 15000, type: 'percentage', value: 12 },
        { from: 15000, upTo: null, type: 'value', value: 1800 },
      ],
    });
    const staff = rec('employeeGroup', {
      name: 'Office Staff',
      parentId: null,
      defineSalary: true,
      salary: [
        {
          effectiveFrom: '2000-01-01',
          lines: [
            { payHeadId: basic, rate: 30000 },
            { payHeadId: hra, rate: 0 },
            { payHeadId: pf, rate: 0 },
          ],
        },
      ],
    });
    out.push(staff);
    const ravi = rec('employee', {
      name: 'Ravi Kumar',
      groupId: staff.id,
      joinedOn: '2000-01-01',
      employeeNo: 'E001',
      designation: 'Accountant',
    });
    const meena = rec('employee', {
      name: 'Meena Shah',
      groupId: staff.id,
      joinedOn: '2000-01-01',
      employeeNo: 'E002',
      designation: 'Cashier',
    });
    out.push(ravi, meena);
    store.putMany(out);
    return {
      salaryPayable,
      present: present.id,
      basic,
      hra,
      pf,
      staff: staff.id,
      ravi: ravi.id,
      meena: meena.id,
    };
  });
}

test.describe('payroll', () => {
  test('F11 payroll on; masters, pay heads and Salary Details from the keyboard', async ({ page }) => {
    await openTally(page);
    await seedSample(page);

    // F11 → Maintain Payroll = Yes → Ctrl+A.
    await press(page, 'F11');
    await expectScreen(page, 'features');
    await page.getByTestId('t-feature-payroll').focus();
    await press(page, 'y');
    await press(page, 'Ctrl+A');
    await expect(page.getByTestId('t-gateway')).toBeVisible();
    const types = await records(page, 'voucherType');
    expect(
      types
        .filter((t) => t.data.base === 'Payroll' || t.data.base === 'Attendance')
        .every((t) => t.data.isActive),
    ).toBe(true);

    // Gateway → Create → "a" Attendance/Production Type.
    await press(page, 'c');
    await expectScreen(page, 'masters.create');
    await expect(page.getByTestId('t-masters-create')).toContainText('Payroll Masters');
    await press(page, 'a');
    await expectScreen(page, 'attendanceType.create');
    await expectTitle(page, 'Attendance/Production Type Creation');
    await expect(page.getByTestId('t-pr-att-name')).toBeFocused();
    await typeText(page, 'Present');
    await press(page, 'Ctrl+A');
    await expect
      .poll(async () => (await byName(page, 'attendanceType', 'Present'))?.data.type)
      .toBe('attendance');
    await press(page, 'Esc');
    await expectScreen(page, 'masters.create');

    // Pay head "Basic Pay": On Attendance (Present).
    await press(page, 'h');
    await expectScreen(page, 'payHead.create');
    await expect(page.getByTestId('t-pr-payhead-name')).toBeFocused();
    await typeText(page, 'Basic Pay');
    await press(page, 'Enter'); // alias
    await press(page, 'Enter'); // → pay head type
    await expect(page.getByTestId('t-pr-payhead-type')).toBeFocused();
    await press(page, 'Enter'); // Earnings for Employees
    await press(page, 'Enter'); // Under: Indirect Expenses
    await press(page, 'Enter'); // Affect net salary: Yes
    await press(page, 'Enter'); // payslip name
    await expect(page.getByTestId('t-pr-payhead-calc')).toBeFocused();
    await press(page, 'Enter'); // On Attendance
    await expect(page.getByTestId('t-pr-payhead-att')).toBeFocused();
    await typeText(page, 'Pres');
    await press(page, 'Enter');
    await press(page, 'Enter'); // calculation period: Months
    await press(page, 'Enter'); // per day basis: calendar
    await expect(page.getByTestId('t-pr-payhead-rounding')).toBeFocused();
    await press(page, 'Enter');
    await yes(page);
    const present = await byName(page, 'attendanceType', 'Present');
    const basic = await byName(page, 'payHead', 'Basic Pay');
    expect(basic?.data).toMatchObject({
      payHeadType: 'Earnings for Employees',
      calculation: 'on-attendance',
      attendanceTypeId: present!.id,
    });
    const basicLedger = await byName(page, 'ledger', 'Basic Pay');
    expect(basicLedger?.id).toBe(basic!.data.ledgerId);
    const indirect = await withTally(
      page,
      (t) => t.store.list(t.app.companyId!, 'group').find((g) => g.data.name === 'Indirect Expenses')!.id,
    );
    expect(basicLedger!.data.groupId).toBe(indirect);

    // Pay head "HRA": As Computed Value, 40 % of Basic Pay (form cleared for the next master).
    await expect(page.getByTestId('t-pr-payhead-name')).toBeFocused();
    await typeText(page, 'HRA');
    for (let i = 0; i < 6; i++) await press(page, 'Enter'); // → alias, type, under, affect, payslip, calculation
    await expect(page.getByTestId('t-pr-payhead-calc')).toBeFocused();
    await typeText(page, 'As Comp');
    await press(page, 'Enter');
    await press(page, 'Enter'); // calculation period
    await press(page, 'Enter'); // rounding
    await expect(page.getByTestId('t-pr-payhead-computeon')).toBeFocused();
    await press(page, 'Enter'); // On Specified Formula
    await expect(page.getByTestId('t-pr-formula-new')).toBeFocused();
    await typeText(page, 'Basic');
    await press(page, 'Enter');
    await expect(page.getByTestId('t-pr-formula-head-0')).toHaveValue('Basic Pay');
    await expect(page.getByTestId('t-pr-formula-new')).toBeFocused();
    await press(page, 'Enter'); // ♦ End of List
    await expect(page.getByTestId('t-pr-slab-upto-0')).toBeFocused();
    await press(page, 'Enter'); // no upper limit
    await typeText(page, 'Perc');
    await press(page, 'Enter');
    await expect(page.getByTestId('t-pr-slab-value-0')).toBeFocused();
    await typeText(page, '40');
    await press(page, 'Enter');
    await yes(page);
    const hra = await byName(page, 'payHead', 'HRA');
    expect(hra?.data).toMatchObject({
      calculation: 'computed',
      computeOn: 'specified',
      computeAdd: [basic!.id],
      slabs: [{ from: 0, upTo: null, type: 'percentage', value: 40 }],
    });
    await press(page, 'Esc');
    await expectScreen(page, 'masters.create');

    // Employee group with "Define salary details" → Salary Details: Basic 30,000 + HRA.
    await press(page, 'p');
    await expectScreen(page, 'employeeGroup.create');
    await expect(page.getByTestId('t-pr-group-name')).toBeFocused();
    await typeText(page, 'Office Staff');
    await press(page, 'Enter'); // alias
    await press(page, 'Enter'); // under → Primary
    await press(page, 'Enter');
    await expect(page.getByTestId('t-pr-group-salary')).toBeFocused();
    await press(page, 'y');
    await press(page, 'Enter');
    await yes(page);
    await expectScreen(page, 'payroll.salary');
    await expect(page.getByTestId('t-pr-salary-name')).toHaveText('Office Staff');
    await expect(page.getByTestId('t-pr-salary-from')).toBeFocused();
    await press(page, 'Enter');
    await expect(page.getByTestId('t-pr-salary-head-0')).toBeFocused();
    await typeText(page, 'Basic');
    await press(page, 'Enter');
    await expect(page.getByTestId('t-pr-salary-rate-0')).toBeFocused();
    await typeText(page, '30000');
    await press(page, 'Enter');
    await typeText(page, 'HRA');
    await press(page, 'Enter'); // computed: no rate → next line
    await expect(page.getByTestId('t-pr-salary-head-2')).toBeFocused();
    await press(page, 'Enter'); // ♦ End of List → Accept ?
    await yes(page);
    await expectScreen(page, 'employeeGroup.create');
    const staff = await byName(page, 'employeeGroup', 'Office Staff');
    expect((staff!.data.salary as { lines: unknown[] }[])[0]!.lines).toEqual([
      { payHeadId: basic!.id, rate: 30000 },
      { payHeadId: hra!.id, rate: 0 },
    ]);
    await press(page, 'Esc');

    // Employee under the group (Ctrl+A accepts at once).
    await press(page, 'm');
    await expectScreen(page, 'employee.create');
    await expect(page.getByTestId('t-pr-employee-name')).toBeFocused();
    await typeText(page, 'Ravi Kumar');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await expect(page.getByTestId('t-pr-employee-under')).toBeFocused();
    await typeText(page, 'Office');
    await press(page, 'Enter');
    await press(page, 'Ctrl+A');
    await expect
      .poll(async () => (await byName(page, 'employee', 'Ravi Kumar'))?.data.groupId)
      .toBe(staff!.id);

    // Chart: List of Employees; Enter alters.
    await press(page, 'Esc');
    await press(page, 'Esc');
    await goTo(page, 'List of Employees');
    await expectScreen(page, 'employee.list');
    await expect(page.getByTestId('t-pr-list-employee')).toContainText('Ravi Kumar');
    await press(page, 'Enter');
    await expectScreen(page, 'employee.alter');
    await expect(page.getByTestId('t-pr-employee-name')).toHaveValue('Ravi Kumar');
    // Pay head in Salary Details cannot be deleted.
    await press(page, 'Esc');
    await press(page, 'Esc');
    await goTo(page, 'Alter Pay Head');
    await typeText(page, 'Basic');
    await press(page, 'Enter');
    await expectScreen(page, 'payHead.alter');
    await expect(page.getByTestId('t-pr-payhead-name')).toHaveValue('Basic Pay');
    await press(page, 'Alt+D');
    await expect(page.getByText('Cannot delete: this pay head is used in Salary Details.')).toBeVisible();
  });

  test('attendance + payroll vouchers with auto fill, reports and drill-down', async ({ page }) => {
    await openTally(page);
    await seedSample(page);
    const ids = await seedPayroll(page);
    const date = await withTally(page, (t) => t.app.date);
    const days = Number(
      new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).getUTCDate(),
    );

    // Attendance voucher: Ctrl+F auto fill Present = days in the month for everyone.
    await goTo(page, 'Attendance Voucher');
    await expect(page.getByTestId('t-pr-vch-attendance')).toBeVisible();
    await expectTitle(page, 'Attendance Voucher Creation');
    await press(page, 'Ctrl+F');
    await expect(page.getByTestId('t-pr-att-autofill')).toBeVisible();
    await expect(page.getByTestId('t-pr-aaf-type')).toBeFocused();
    await press(page, 'Enter'); // Present
    await press(page, 'Enter'); // All Items
    await expect(page.getByTestId('t-pr-aaf-value')).toHaveValue(String(days));
    await press(page, 'Enter');
    await expect(page.getByTestId('t-pr-att-autofill')).toBeHidden();
    await expect(page.getByTestId('t-pr-emp-0')).toHaveValue('Meena Shah');
    await expect(page.getByTestId('t-pr-emp-1')).toHaveValue('Ravi Kumar');
    await expect(page.getByTestId('t-vch-narration')).toBeFocused();
    await press(page, 'Enter');
    await yes(page);
    const att = (await records(page, 'voucher')).find((v) => Array.isArray(v.data.attendance));
    expect(att?.data.ledgerEntries).toEqual([]);
    expect((att?.data.attendance as unknown[]).length).toBe(2);

    // Ctrl+F4 → Payroll voucher; Ctrl+F Payroll Auto Fill.
    await expect(page.getByTestId('t-pr-vch-attendance')).toBeVisible();
    await press(page, 'Ctrl+F4');
    await expect(page.getByTestId('t-pr-vch-payroll')).toBeVisible();
    await expectTitle(page, 'Payroll Voucher Creation');
    await expect(page.getByTestId('t-pr-vch-account')).toHaveValue('Salary Payable');
    await press(page, 'Ctrl+F');
    await expect(page.getByTestId('t-pr-autofill')).toBeVisible();
    await press(page, 'Enter'); // from
    await press(page, 'Enter'); // to
    await press(page, 'Enter'); // All Items
    await press(page, 'Enter'); // Salary Payable
    await expect(page.getByTestId('t-pr-autofill')).toBeHidden();
    await expect(page.getByTestId('t-vch-total')).toHaveText('80,400.00'); // 2 × (30,000 + 12,000 − 1,800)
    await expect(page.getByTestId('t-pr-emp-net-0')).toHaveText('40,200.00');
    await expect(page.getByTestId('t-vch-narration')).toBeFocused();
    await typeText(page, 'Salary for the month');
    await press(page, 'Enter');
    await yes(page);
    const pv = (await records(page, 'voucher')).find((v) => v.data.payroll);
    expect(pv).toBeTruthy();
    const entries = new Map(
      (pv!.data.ledgerEntries as { ledgerId: string; amount: number }[]).map((e) => [e.ledgerId, e.amount]),
    );
    const ledgerOf = async (headId: string) =>
      (await records(page, 'payHead')).find((p) => p.id === headId)!.data.ledgerId as string;
    expect(entries.get(await ledgerOf(ids.basic))).toBe(60000);
    expect(entries.get(await ledgerOf(ids.hra))).toBe(24000);
    expect(entries.get(await ledgerOf(ids.pf))).toBe(-3600);
    expect(entries.get(ids.salaryPayable)).toBe(-80400);
    expect(pv!.data.partyLedgerId).toBe(ids.salaryPayable);

    // Day Book lists both; the payroll voucher posts, the attendance voucher does not.
    await press(page, 'Esc');
    await press(page, 'Alt+G');
    await typeText(page, 'Day Book');
    await press(page, 'Enter');
    await expectScreen(page, 'report.daybook');
    await expect(page.getByTestId('t-screen')).toContainText('Attendance');
    await expect(page.getByTestId('t-screen')).toContainText('Salary Payable');
    await press(page, 'Esc');

    // Pay Sheet → Enter → Pay Slip.
    await goTo(page, 'Pay Sheet');
    await expectScreen(page, 'report.pay-sheet');
    await expect(page.getByTestId('t-pr-sheet-net')).toHaveText('80,400.00');
    await press(page, 'Enter');
    await expectScreen(page, 'report.pay-slip');
    await expect(page.getByTestId('t-pr-slip-name')).toHaveText('Meena Shah');
    await expect(page.getByTestId('t-pr-slip-earnings')).toHaveText('42,000.00');
    await expect(page.getByTestId('t-pr-slip-deductions')).toHaveText('1,800.00');
    await expect(page.getByTestId('t-pr-slip-net')).toHaveText('40,200.00');
    await press(page, 'PageDown');
    await expect(page.getByTestId('t-pr-slip-name')).toHaveText('Ravi Kumar');
    await press(page, 'Esc');
    await press(page, 'Esc');

    // Display More Reports → Payroll Reports → Payroll Register → month → voucher.
    await press(page, 'd');
    await expectScreen(page, 'report.more');
    await press(page, 'p');
    await expect(page.getByTestId('t-more-payroll-reports')).toBeVisible();
    await press(page, 'r');
    await expectScreen(page, 'report.payroll-register');
    await expect(page.getByTestId('t-pr-register-net')).toHaveText('80,400.00');
    const month = Number(date.slice(5, 7));
    const steps = (month + 12 - 4) % 12; // April is the first row
    for (let i = 0; i < steps; i++) await press(page, 'Down');
    await press(page, 'Enter');
    await expectScreen(page, 'report.payroll-vouchers');
    await press(page, 'Enter');
    await expect(page.getByTestId('t-pr-vch-payroll')).toBeVisible();
    await expectTitle(page, 'Payroll Voucher Alteration');
    await expect(page.getByTestId('t-vch-total')).toHaveText('80,400.00');
    await press(page, 'Esc');
    await press(page, 'Esc');
    await press(page, 'Esc');

    // Attendance Sheet and Payroll Statement (F4-less: picker first).
    await press(page, 'a');
    await expectScreen(page, 'report.attendance-sheet');
    await expect(page.getByTestId('t-pr-attsheet-table')).toContainText(String(days * 2));
    await press(page, 'Esc');
    await press(page, 't');
    await expectScreen(page, 'report.payroll-statement');
    await typeText(page, 'Employee PF');
    await press(page, 'Enter');
    await expect(page.getByTestId('t-pr-statement-total')).toHaveText('3,600.00');
  });

  test('Alt+C creates an employee from the voucher list; Ctrl+D removes a line; Esc asks Quit', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    await seedPayroll(page);
    await goTo(page, 'Payroll Voucher');
    await expect(page.getByTestId('t-pr-vch-payroll')).toBeVisible();
    await expect(page.getByTestId('t-pr-vch-account')).toBeFocused();
    await press(page, 'Enter');
    await expect(page.getByTestId('t-pr-emp-0')).toBeFocused();
    await typeText(page, 'Arjun Rao');
    await press(page, 'Alt+C');
    await expect(page.getByTestId('t-master-dialog')).toContainText('Employee Creation (Secondary)');
    await expect(page.getByTestId('t-pr-employee-name')).toHaveValue('Arjun Rao');
    await press(page, 'Ctrl+A');
    await expect(page.getByTestId('t-master-dialog')).toBeHidden();
    await expect(page.getByTestId('t-pr-emp-0')).toHaveValue('Arjun Rao');
    await press(page, 'Enter');
    // No Salary Details for him: pick a pay head by hand.
    await expect(page.getByTestId('t-pr-ref-0-0')).toBeFocused();
    await typeText(page, 'Basic');
    await press(page, 'Enter');
    await typeText(page, '12000');
    await press(page, 'Enter');
    await typeText(page, 'HRA');
    await press(page, 'Enter');
    await typeText(page, '4000');
    await press(page, 'Enter');
    await expect(page.getByTestId('t-vch-total')).toHaveText('16,000.00');
    // Ctrl+D on the HRA line.
    await page.getByTestId('t-pr-ref-0-1').focus();
    await press(page, 'Ctrl+D');
    await expect(page.getByTestId('t-vch-total')).toHaveText('12,000.00');
    await press(page, 'Esc');
    await expect(confirmBox(page)).toContainText('Quit');
    await press(page, 'y');
    await expect(page.getByTestId('t-gateway')).toBeVisible();
    expect((await records(page, 'voucher')).some((v) => v.data.payroll)).toBe(false);
  });
});
