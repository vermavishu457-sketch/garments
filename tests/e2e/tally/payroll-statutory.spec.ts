/**
 * Payroll statutory end to end (keyboard first):
 *  · F11 "Enable Payroll Statutory" → "Set/alter payroll statutory details" → the
 *    Payroll Statutory Details screen (PF establishment code, TAN …);
 *  · an employee with UAN / ESI number created from the keyboard under a group with
 *    statutory pay heads; Payroll voucher Ctrl+F auto fill computes PF / ESI / PT / TDS;
 *  · PF Monthly Statement totals, F8 → ECR file downloaded and parsed (#~#, 11 fields);
 *    ESI Monthly Contribution, PT, Form 24Q, Form 16, Payroll Statutory Computation;
 *  · Payment voucher → Ctrl+F Stat Payment → PF fills the pending PF liability.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts payroll-statutory.spec --output=test-results/tally-payroll-statutory
 */
import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  confirmBox,
  expectScreen,
  expectTitle,
  listPopup,
  message,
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
async function goTo(page: Page, text: string) {
  await press(page, 'Alt+G');
  await typeText(page, text);
  await press(page, 'Enter');
}
async function yes(page: Page) {
  await expect(confirmBox(page)).toBeVisible();
  await press(page, 'y');
  await expect(confirmBox(page)).toBeHidden();
}
/** window.__tally.nav (push / replace / home) — not in the shared TallyHook type. */
async function nav(
  page: Page,
  method: 'push' | 'replace' | 'home',
  screen = '',
  params: Record<string, unknown> = {},
) {
  await withTally(
    page,
    (t, a: { method: string; screen: string; params: Record<string, unknown> }) => {
      const n = (t as unknown as { nav: Record<string, (s?: string, p?: object) => void> }).nav;
      n[a.method]!(a.screen, a.params);
    },
    { method, screen, params },
  );
}
async function home(page: Page) {
  await nav(page, 'home');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
}

/**
 * Payroll on (statutory off), ledgers, Basic/HRA + the ten statutory pay heads, group
 * "Office Staff" (Basic 12,000 + HRA 4,000), Amit (20,000 + 8,000) and Chetan
 * (1,00,000 + 25,000) with their own Salary Details.
 */
async function seedPayroll(page: Page, statutory = false) {
  return withTally(
    page,
    (t, on: boolean) => {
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
        data: {
          ...company.data,
          state: 'Maharashtra',
          features: { ...(company.data.features as object), payroll: true, payrollStatutory: on },
          ...(on
            ? {
                payrollStatutory: {
                  pf: { establishmentCode: 'MHBAN0012345000' },
                  esi: { employerCode: '31000123450000999' },
                  incomeTax: { tan: 'MUMA12345B' },
                },
              }
            : {}),
        },
      });
      for (const vt of store.list(cid, 'voucherType'))
        if (vt.data.base === 'Payroll' || vt.data.base === 'Attendance')
          out.push({ ...vt, data: { ...vt.data, isActive: true } });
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
      const pfPayable = led('PF Payable', 'Current Liabilities');
      const esiPayable = led('ESI Payable', 'Current Liabilities');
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
      const flat = { calculation: 'flat-rate', calculationPeriod: 'months' };
      const basic = head('Basic Pay', 'Earnings for Employees', 'Indirect Expenses', flat);
      const hra = head('HRA', 'Earnings for Employees', 'Indirect Expenses', flat);
      const st = (type: string, pf: boolean) => ({
        calculation: 'computed',
        computeOn: pf ? 'specified' : 'earnings',
        computeAdd: pf ? [basic] : undefined,
        statutoryType: type,
      });
      const DED = "Employees' Statutory Deductions";
      const CON = "Employer's Statutory Contributions";
      const OTH = "Employer's Other Charges";
      const heads = [
        head('Employee PF', DED, 'Current Liabilities', st('pf-ee', true)),
        head('Employee ESI', DED, 'Current Liabilities', st('esi-ee', false)),
        head('Professional Tax', DED, 'Duties & Taxes', st('pt', false)),
        head('TDS on Salary', DED, 'Duties & Taxes', st('income-tax', false)),
        head('Employer EPS', CON, 'Indirect Expenses', { ...st('eps', true), payableLedgerId: pfPayable }),
        head('Employer EPF', CON, 'Indirect Expenses', { ...st('pf-er', true), payableLedgerId: pfPayable }),
        head('EDLI Contribution', OTH, 'Indirect Expenses', {
          ...st('edli', true),
          payableLedgerId: pfPayable,
        }),
        head('PF Admin Charges', OTH, 'Indirect Expenses', {
          ...st('pf-admin', true),
          payableLedgerId: pfPayable,
        }),
        head('Employer ESI', CON, 'Indirect Expenses', {
          ...st('esi-er', false),
          payableLedgerId: esiPayable,
        }),
      ];
      const structure = (b: number, h: number) => [
        {
          effectiveFrom: '2000-01-01',
          lines: [
            { payHeadId: basic, rate: b },
            { payHeadId: hra, rate: h },
            ...heads.map((p) => ({ payHeadId: p, rate: 0 })),
          ],
        },
      ];
      const staff = rec('employeeGroup', {
        name: 'Office Staff',
        parentId: null,
        defineSalary: true,
        salary: structure(12000, 4000),
      });
      out.push(staff);
      const emp = (name: string, extra: Record<string, unknown>, b: number, h: number) => {
        const r = rec('employee', {
          name,
          groupId: staff.id,
          joinedOn: '2020-04-01',
          gender: 'male',
          defineSalary: true,
          salary: structure(b, h),
          ...extra,
        });
        out.push(r);
        return r.id;
      };
      const amit = emp('Amit Shah', { uan: '100200300400', pan: 'ABCPS1234K' }, 20000, 8000);
      const chetan = emp('Chetan Mehta', { uan: '100200300402', pan: 'ABCPM1234M' }, 100000, 25000);
      store.putMany(out as never);
      return { salaryPayable, pfPayable, esiPayable, basic, hra, heads, amit, chetan, staff: staff.id };
    },
    statutory,
  );
}

/** Bina Rao (group Office Staff: Basic 12,000 + HRA 4,000) created from the keyboard with UAN and ESI number. */
async function createEmployee(page: Page) {
  await nav(page, 'push', 'employee.create');
  await expectScreen(page, 'employee.create');
  await expectTitle(page, 'Employee Creation');
  await expect(page.getByTestId('t-pr-employee-name')).toBeFocused();
  await typeText(page, 'Bina Rao');
  await press(page, 'Enter'); // alias
  await press(page, 'Enter'); // → Under
  await expect(page.getByTestId('t-pr-employee-under')).toBeFocused();
  await typeText(page, 'Office');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-pr-employee-doj')).toBeFocused();
  await typeText(page, '1-4-2026');
  await press(page, 'Enter');
  await page.getByTestId('t-pr-employee-pan').focus();
  await typeText(page, 'ABCPR1234L');
  await press(page, 'Enter'); // → Aadhaar
  await press(page, 'Enter'); // → UAN
  await expect(page.getByTestId('t-pr-employee-uan')).toBeFocused();
  await typeText(page, '100200300401');
  await press(page, 'Enter'); // → PF account number
  await press(page, 'Enter'); // → PF joining date (statutory)
  await expect(page.getByTestId('t-pr-employee-pfdoj')).toBeFocused();
  await press(page, 'Enter');
  await expect(page.getByTestId('t-pr-employee-eps')).toBeFocused();
  await press(page, 'Enter');
  await expect(page.getByTestId('t-pr-employee-esi')).toBeFocused();
  await typeText(page, '3100123456');
  await press(page, 'Ctrl+A');
  await expect.poll(async () => (await byName(page, 'employee', 'Bina Rao'))?.data.uan).toBe('100200300401');
  const bina = await byName(page, 'employee', 'Bina Rao');
  expect(bina?.data).toMatchObject({ esiNo: '3100123456', pan: 'ABCPR1234L' });
  await home(page);
}

/** Payroll voucher for April 2026 by Ctrl+F Payroll Auto Fill; returns nothing (checks the totals). */
async function payrollForApril(page: Page) {
  await goTo(page, 'Payroll Voucher');
  await expect(page.getByTestId('t-pr-vch-payroll')).toBeVisible();
  await expectTitle(page, 'Payroll Voucher Creation');
  await press(page, 'F2');
  await typeText(page, '30-4-2026');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-date')).toContainText('30-Apr-26');
  await press(page, 'Ctrl+F');
  await expect(page.getByTestId('t-pr-autofill')).toBeVisible();
  await press(page, 'Enter'); // from
  await press(page, 'Enter'); // to
  await press(page, 'Enter'); // All Items
  await press(page, 'Enter'); // Salary Payable
  await expect(page.getByTestId('t-pr-autofill')).toBeHidden();
  // Amit 28,000 − PF 1,800 − PT 200 = 26,000; Bina 16,000 − PF 1,440 − ESI 120 − PT 200 = 14,240;
  // Chetan 1,25,000 − PF 1,800 − PT 200 − TDS 8,125 (₹15L a year, new regime) = 1,14,875.
  await expect(page.getByTestId('t-pr-emp-net-0')).toHaveText('26,000.00');
  await expect(page.getByTestId('t-pr-emp-net-1')).toHaveText('14,240.00');
  await expect(page.getByTestId('t-pr-emp-net-2')).toHaveText('1,14,875.00');
  await expect(page.getByTestId('t-vch-total')).toHaveText('1,55,115.00');
  await expect(page.getByTestId('t-vch-narration')).toBeFocused();
  await typeText(page, 'Salary for April 2026');
  await press(page, 'Enter');
  await yes(page);
  await expect(message(page)).toContainText('saved');
  await home(page);
}

test.describe('payroll statutory', () => {
  test('F11 statutory details, employee with UAN, auto fill PF/ESI/PT/TDS, PF statement and ECR file', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    await seedPayroll(page, false);

    // F11 → Enable Payroll Statutory = Yes → Set/alter details = Yes → Ctrl+A → details screen.
    await press(page, 'F11');
    await expectScreen(page, 'features');
    await page.getByTestId('t-feature-payrollStatutory').focus();
    await press(page, 'y');
    await expect(page.getByTestId('t-feature-payrollStatutoryDetails')).toHaveValue('Yes');
    await press(page, 'Ctrl+A');
    await expectScreen(page, 'payroll.statutory-details');
    await expectTitle(page, 'Payroll Statutory Details');
    await expect(page.getByTestId('t-prs-pf-code')).toBeFocused();
    await typeText(page, 'mhban0012345000');
    await press(page, 'Enter');
    await expect(page.getByTestId('t-prs-pf-name')).toBeFocused();
    await expect(page.getByTestId('t-prs-pf-ceiling')).toHaveValue('15,000.00');
    await expect(page.getByTestId('t-prs-pt-state')).toHaveValue('Maharashtra');
    await page.getByTestId('t-prs-esi-code').focus();
    await typeText(page, '31000123450000999');
    await page.getByTestId('t-prs-it-tan').focus();
    await typeText(page, 'MUMA12345B');
    await press(page, 'Ctrl+A');
    await expect(page.getByTestId('t-gateway')).toBeVisible();
    const company = await withTally(
      page,
      (t) => t.store.get(t.app.companyId!)!.data as { features: object; payrollStatutory: object },
    );
    expect(company.features).toMatchObject({ payroll: true, payrollStatutory: true });
    expect(company.payrollStatutory).toMatchObject({
      pf: { establishmentCode: 'MHBAN0012345000' },
      esi: { employerCode: '31000123450000999' },
      incomeTax: { tan: 'MUMA12345B' },
    });

    // Pay head alteration shows the statutory pay type.
    const pf = await byName(page, 'payHead', 'Employee PF');
    await nav(page, 'push', 'payHead.alter', { id: pf!.id });
    await expect(page.getByTestId('t-pr-payhead-stattype')).toHaveValue('PF Account (A/c No. 1)');
    await expect(page.getByTestId('t-pr-payhead-statnote')).toContainText('12% of PF wages');
    await home(page);

    await createEmployee(page);
    await payrollForApril(page);
    const pv = (await records(page, 'voucher')).find((v) => v.data.payroll);
    expect(pv).toBeTruthy();

    // PF Monthly Statement (Go To) → totals → F8 ECR file.
    await goTo(page, 'PF Monthly Statement');
    await expectScreen(page, 'report.pf-monthly');
    await expect(page.getByTestId('t-pr-report-period')).toHaveText('April 2026');
    await expect(page.getByTestId('t-pr-pf-ee-total')).toHaveText('5,040.00'); // 1,800 + 1,440 + 1,800
    // A/c 1 6,580 + A/c 2 500 (minimum) + A/c 10 3,500 + A/c 21 210 = 10,790
    await expect(page.getByTestId('t-pr-pf-challan')).toHaveText('10,790.00');
    const [download] = await Promise.all([page.waitForEvent('download'), press(page, 'F8')]);
    expect(download.suggestedFilename()).toBe('ECR_MHBAN0012345000_202604.txt');
    const ecr = fs
      .readFileSync((await download.path())!, 'utf8')
      .trim()
      .split('\n');
    expect(ecr).toHaveLength(3);
    const rows = ecr.map((l) => l.split('#~#'));
    expect(rows.every((r) => r.length === 11)).toBe(true);
    const bina = rows.find((r) => r[0] === '100200300401')!;
    // UAN, name, gross, EPF, EPS, EDLI wages, EPF / EPS / diff remitted, NCP days, refund.
    expect(bina).toEqual([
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
    // Enter → Pay Slip of the highlighted member.
    await press(page, 'Enter');
    await expectScreen(page, 'report.pay-slip');
    await press(page, 'Esc');
    await expectScreen(page, 'report.pf-monthly');
    await press(page, 'Esc');

    // ESI Monthly Contribution: only Bina (gross 16,000 ≤ 21,000): 120 + 520.
    await goTo(page, 'ESI Monthly Contribution');
    await expectScreen(page, 'report.esi-monthly');
    await expect(page.getByTestId('t-pr-esi-ee-total')).toHaveText('120.00');
    await expect(page.getByTestId('t-pr-esimonthly-table')).toContainText('3100123456');
    await press(page, 'Esc');

    // PT: 3 × 200.
    await goTo(page, 'Professional Tax Computation');
    await expectScreen(page, 'report.pt-computation');
    await expect(page.getByTestId('t-pr-pt-total')).toHaveText('600.00');
    await press(page, 'Esc');
  });

  test('Stat Payment PF from a Payment voucher; statutory computation, Form 24Q and Form 16', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    const ids = await seedPayroll(page, true);
    await withTally(
      page,
      (t, a: { staff: string }) => {
        const cid = t.app.companyId!;
        t.store.putMany([
          {
            id: `bina-${Date.now()}`,
            companyId: cid,
            kind: 'employee',
            deleted: false,
            updatedAt: '',
            data: {
              name: 'Bina Rao',
              groupId: a.staff,
              joinedOn: '2020-04-01',
              gender: 'male',
              uan: '100200300401',
              esiNo: '3100123456',
              pan: 'ABCPR1234L',
            },
          },
        ] as never);
      },
      { staff: ids.staff },
    );
    await payrollForApril(page);

    // Payroll Statutory Computation (April): PF 10,790 pending (incl. the 290 admin minimum).
    await goTo(page, 'Payroll Statutory Computation');
    await expectScreen(page, 'report.payroll-stat-computation');
    await expect(page.getByTestId('t-pr-stat-bal-PF')).toHaveText('10,790.00');
    await expect(page.getByTestId('t-pr-stat-bal-Income-Tax')).toHaveText('8,125.00');
    await press(page, 'Enter'); // PF row → PF Monthly Statement
    await expectScreen(page, 'report.pf-monthly');
    await press(page, 'Esc');
    await press(page, 'Esc');

    // Payment (F5) → bank → Ctrl+F Stat Payment → PF (April) → TRRN → lines.
    await expect(page.getByTestId('t-gateway')).toBeVisible();
    await press(page, 'v');
    await expect(page.getByTestId('t-vch')).toBeVisible();
    await press(page, 'F5');
    await expect(page.getByTestId('t-vch-type')).toHaveText('Payment');
    await typeText(page, 'HDFC'); // Account (the cursor starts here)
    await expect(listPopup(page)).toContainText('HDFC Bank A/c');
    await press(page, 'Enter');
    await press(page, 'Ctrl+F');
    await expect(page.getByTestId('t-stat-form')).toBeVisible();
    await expect(page.getByTestId('t-stat-tax')).toBeFocused();
    await typeText(page, 'Provident');
    await expect(listPopup(page)).toContainText('Provident Fund (PF)');
    await press(page, 'Enter');
    await expect(page.getByTestId('t-stat-from')).toBeFocused();
    await typeText(page, '1-4-2026');
    await press(page, 'Enter');
    await typeText(page, '30-4-2026');
    await press(page, 'Enter');
    await expect(page.getByTestId('t-stat-ch-trrn')).toBeFocused();
    await typeText(page, '1234567890123');
    await press(page, 'Ctrl+A');
    await expect(page.getByTestId('t-stat-form')).toBeHidden();
    // Employee PF 5,040 + PF Payable 5,460 + admin minimum 290 = 10,790.
    await expect(page.getByTestId('t-vch-total')).toHaveText('10,790.00');
    await press(page, 'Ctrl+A');
    if (await confirmBox(page).isVisible()) await press(page, 'y');
    await expect(message(page)).toContainText('saved');
    const payment = (await records(page, 'voucher')).find(
      (v) => (v.data.stat as { taxType?: string } | undefined)?.taxType === 'PF',
    );
    expect(payment?.data.stat).toMatchObject({
      from: '2026-04-01',
      to: '2026-04-30',
      challan: { trrn: '1234567890123' },
    });
    const lines = new Map(
      (payment!.data.ledgerEntries as { ledgerId: string; amount: number }[]).map((e) => [
        e.ledgerId,
        e.amount,
      ]),
    );
    expect(lines.get(ids.pfPayable)).toBe(5460);
    await press(page, 'Esc');
    if (await confirmBox(page).isVisible()) await press(page, 'y');
    await home(page);

    // PF now paid: balance 0.
    await goTo(page, 'Payroll Statutory Computation');
    await expect(page.getByTestId('t-pr-stat-bal-PF')).toHaveText('0.00');
    await press(page, 'Esc');

    // Display More Reports → Payroll Reports → Statutory Reports → Form 24Q (Q1).
    await nav(page, 'push', 'report.more', { path: 'payroll-reports' });
    await expect(page.getByText('Statutory Reports')).toBeVisible();
    await press(page, 'u');
    await expect(page.getByText('PF Monthly Statement')).toBeVisible();
    await press(page, '2');
    await expectScreen(page, 'report.form-24q');
    await nav(page, 'replace', 'report.form-24q', { fy: '2026-04-01', quarter: 1 });
    await expect(page.getByTestId('t-pr-24q-tds')).toHaveText('8,125.00');
    await expect(page.getByTestId('t-pr-24q-ann1')).toContainText('ABCPM1234M');
    // Enter on Amit's row → Form 16 Part B (salary 28,000 so far → no tax).
    await press(page, 'Enter');
    await expectScreen(page, 'report.form-16');
    await expect(page.getByTestId('t-pr-f16-g')).toHaveText('28,000.00');
    await press(page, 'PageDown'); // next employee (Bina)
    await press(page, 'PageDown'); // Chetan
    await expect(page.getByTestId('t-pr-f16-g')).toHaveText('1,25,000.00');
    await expect(page.getByTestId('t-pr-f16-tds')).toHaveText('8,125.00');
    await press(page, 'Esc');
  });
});
