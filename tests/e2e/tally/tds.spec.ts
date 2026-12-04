/**
 * TDS / TCS end to end (keyboard first, like a TallyPrime user):
 *  · F11 "Enable Tax Deducted at Source (TDS)" + "Set/alter TDS details" (TAN) seeds the TDS Nature
 *    of Payment masters (FY 2025-26 table);
 *  · a contractor ledger made in Ledger Creation (Is TDS Deductable, deductee type, nature, PAN);
 *  · three bills below ₹30,000 (₹73,000), then a Purchase of ₹35,000 crosses the ₹1,00,000 aggregate:
 *    the TDS row works out 1% of ₹1,08,000 = ₹1,080 by itself, the TDS Details sub-screen explains it;
 *  · Payment (F5) → Ctrl+F Stat Payment → TDS → the ₹1,080 with challan details;
 *  · Display More Reports → TDS Reports → TDS Outstandings, Form 26Q deductee row, Challan
 *    Reconciliation; TCS on a scrap sale and its Form 27EQ row.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts tds.spec --output=test-results/tally-tds
 */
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
  topScreen,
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
async function focused(page: Page, testId: string) {
  await expect(page.getByTestId(testId)).toBeFocused();
}
async function pick(page: Page, testId: string, typed: string, full: string) {
  await focused(page, testId);
  await typeText(page, typed);
  await expect(listPopup(page)).toContainText(full);
  await press(page, 'Enter');
  await expect(page.getByTestId(testId)).toHaveValue(full);
}
async function push(page: Page, screen: string, params: Record<string, unknown> = {}) {
  await withTally(
    page,
    (t, a: { screen: string; params: Record<string, unknown> }) =>
      (t as unknown as { nav: { push(s: string, p: Record<string, unknown>): void } }).nav.push(
        a.screen,
        a.params,
      ),
    {
      screen,
      params,
    },
  );
}

/** F11: switch a Yes/No feature on with the mouse + Y (field order changes as features are added). */
async function featureOn(page: Page, key: string) {
  await page.getByTestId(`t-feature-${key}`).click();
  await press(page, 'y');
  await expect(page.getByTestId(`t-feature-${key}`)).toHaveValue('Yes');
}

/** Ledgers and earlier bills the scenario needs (created in the test, never in the sample). */
async function seedTdsMasters(page: Page, partyId: string) {
  return withTally(
    page,
    (t, pid: string) => {
      const cid = t.app.companyId!;
      const store = t.store;
      const id = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
      const group = (name: string) => store.list(cid, 'group').find((g) => g.data.name === name)!.id;
      const c194 = store.list(cid, 'tdsNature').find((n) => n.data.section === '194C')!.id;
      const led = (name: string, g: string, extra: Record<string, unknown>) => ({
        id: id(),
        companyId: cid,
        kind: 'ledger',
        deleted: false,
        updatedAt: '',
        data: {
          name,
          groupId: group(g),
          openingBalance: 0,
          billWise: false,
          inventoryAffected: false,
          costCentresApplicable: false,
          ...extra,
        },
      });
      const work = led('Stitching Contract Charges', 'Direct Expenses', {
        tdsApplicable: true,
        tdsNatureId: c194,
      });
      const tds = led('TDS on Contractors', 'Duties & Taxes', { taxType: 'tds', tdsNatureId: c194 });
      const journal = store.list(cid, 'voucherType').find((v) => v.data.name === 'Journal')!.id;
      const fy = (store.get(cid)!.data as { fyStart: string }).fyStart;
      const y = Number(fy.slice(0, 4));
      const bills = [
        [`${y}-05-01`, 20000],
        [`${y}-06-01`, 25000],
        [`${y}-07-01`, 28000],
      ].map(([date, amount], i) => ({
        id: id(),
        companyId: cid,
        kind: 'voucher',
        deleted: false,
        updatedAt: '',
        data: {
          voucherTypeId: journal,
          number: `TDS-${i + 1}`,
          date,
          mode: 'double-entry',
          ledgerEntries: [
            { id: id(), ledgerId: work.id, amount },
            { id: id(), ledgerId: pid, amount: -(amount as number) },
          ],
          inventoryEntries: [],
          createdAt: new Date(Date.UTC(y, 3, i + 1)).toISOString(),
        },
      }));
      store.putMany([work, tds, ...bills]);
      return { work: work.id, tds: tds.id };
    },
    partyId,
  );
}

test('TDS: F11 + contractor ledger, purchase crossing ₹1,00,000 deducts ₹1,080, Ctrl+F stat payment, Form 26Q', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await openTally(page);
  await seedSample(page);

  /* ---- F11: Enable TDS + TDS details ---- */
  await press(page, 'F11');
  await expectScreen(page, 'features');
  await featureOn(page, 'tds');
  await page.getByTestId('t-feature-tds-details').click();
  await press(page, 'y');
  await expect(page.getByTestId('t-tds-details')).toBeVisible();
  await focused(page, 't-tds-tan');
  await typeText(page, 'MUMT12345A');
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-tds-details')).toBeHidden();
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  const natures = await records(page, 'tdsNature');
  expect(natures.length).toBeGreaterThanOrEqual(19);
  expect(natures.find((n) => n.data.section === '194C')?.data).toMatchObject({
    rateIndividual: 1,
    rateOther: 2,
    thresholdSingle: 30000,
    thresholdAnnual: 100000,
  });
  const company = await withTally(
    page,
    (t) => t.store.get(t.app.companyId!)!.data as Record<string, unknown>,
  );
  expect(company.tdsDetails).toMatchObject({ tan: 'MUMT12345A' });

  /* ---- contractor ledger from Ledger Creation ---- */
  await push(page, 'ledger.create');
  await expectTitle(page, 'Ledger Creation');
  await focused(page, 't-ledger-name');
  await typeText(page, 'Ravi Tailoring Works');
  await press(page, 'Enter');
  await press(page, 'Enter'); // (alias)
  await pick(page, 't-ledger-under', 'Sundry Cred', 'Sundry Creditors');
  await page.getByTestId('t-ledger-tds-deductible').click();
  await press(page, 'y');
  await page.getByTestId('t-ledger-deductee-type').click();
  await typeText(page, 'Individual/HUF - R');
  await expect(listPopup(page)).toContainText('Individual/HUF - Resident');
  await press(page, 'Enter');
  await focused(page, 't-ledger-party-tds-nature'); // Enter moved on to the next field
  await typeText(page, 'Payment to Con');
  await expect(listPopup(page)).toContainText('Payment to Contractors');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-ledger-tds-nopan')).toBeVisible();
  await page.getByTestId('t-ledger-pan').click();
  await typeText(page, 'ABCPR1234K');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('Ravi Tailoring Works');
  await press(page, 'Esc');
  const party = (await byName(page, 'ledger', 'Ravi Tailoring Works'))!;
  expect(party.data).toMatchObject({ tdsDeductible: true, deducteeType: 'individual', pan: 'ABCPR1234K' });
  const { tds } = await seedTdsMasters(page, party.id);

  /* ---- Purchase (F9) of ₹35,000: the aggregate crosses ₹1,00,000 ---- */
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  await press(page, 'v');
  await expect(page.getByTestId('t-vch')).toBeVisible();
  await press(page, 'F9');
  await expect(page.getByTestId('t-vch-type')).toHaveText('Purchase');
  if ((await page.locator('.t-vch[data-mode="accounting-invoice"]').count()) === 0) {
    await press(page, 'Ctrl+H');
    await typeText(page, 'Accounting');
    await press(page, 'Enter');
  }
  await expect(page.locator('.t-vch[data-mode="accounting-invoice"]')).toBeVisible();
  await page.getByTestId('t-vch-party').click();
  await typeText(page, 'Ravi Tail');
  await expect(listPopup(page)).toContainText('Ravi Tailoring Works');
  await press(page, 'Enter');
  await page.getByTestId('t-vch-ledger-inv-0').click();
  await typeText(page, 'Stitching Con');
  await expect(listPopup(page)).toContainText('Stitching Contract Charges');
  await press(page, 'Enter');
  await typeText(page, '35000');
  await press(page, 'Enter');
  await pick(page, 't-vch-ledger-inv-1', 'TDS on Con', 'TDS on Contractors');
  await expect(page.getByTestId('t-vch-total')).toHaveText('33,920.00');
  await press(page, 'Enter'); // the TDS amount → TDS Details
  const details = page.getByTestId('t-stat-details');
  await expect(details).toBeVisible();
  await expect(page.getByTestId('t-stat-aggregate')).toHaveText('73,000.00');
  await expect(page.getByTestId('t-stat-base')).toHaveText('1,08,000.00');
  await expect(page.getByTestId('t-stat-amount')).toHaveText('1,080.00');
  await press(page, 'Enter');
  await expect(details).toBeHidden();
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('saved');
  const purchase = (await records(page, 'voucher')).find((v) =>
    (v.data.ledgerEntries as { ledgerId: string; amount: number }[]).some((e) => e.ledgerId === tds),
  )!;
  const entries = purchase.data.ledgerEntries as { ledgerId: string; amount: number }[];
  expect(entries.find((e) => e.ledgerId === tds)?.amount).toBe(-1080);
  expect(entries.find((e) => e.ledgerId === party.id)?.amount).toBe(-33920);
  await press(page, 'Esc');
  if (await confirmBox(page).isVisible()) await press(page, 'y');

  /* ---- Payment (F5) → Ctrl+F Stat Payment → TDS ---- */
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  await press(page, 'v');
  await expect(page.getByTestId('t-vch')).toBeVisible();
  await press(page, 'F5');
  await expect(page.getByTestId('t-vch-type')).toHaveText('Payment');
  const date = String(purchase.data.date);
  await focused(page, 't-vch-account');
  await typeText(page, 'HDFC');
  await expect(listPopup(page)).toContainText('HDFC Bank A/c');
  await press(page, 'Enter');
  await press(page, 'Ctrl+F');
  await expect(page.getByTestId('t-stat-form')).toBeVisible();
  await focused(page, 't-stat-tax');
  await typeText(page, 'TDS');
  await press(page, 'Enter');
  await focused(page, 't-stat-from');
  const [y, m] = date.split('-');
  await typeText(page, `1-${m}-${y}`);
  await press(page, 'Enter');
  await typeText(page, `28-${m}-${y}`);
  await press(page, 'Enter');
  await press(page, 'Enter'); // Type of payment (section)
  await focused(page, 't-stat-ch-bsrCode');
  await typeText(page, '0510308');
  await press(page, 'Enter');
  await typeText(page, '00077');
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-stat-form')).toBeHidden();
  await expect(page.locator('[data-testid^="t-vch-amount"]').first()).toHaveValue('1,080.00');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('saved');
  await press(page, 'Esc');
  if (await confirmBox(page).isVisible()) await press(page, 'y');

  /* ---- Display More Reports → TDS Reports → TDS Outstandings ---- */
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  await push(page, 'report.more', { path: 'tds-reports' });
  await expect(page.getByText('TDS Outstandings')).toBeVisible();
  await press(page, 'o');
  await expectScreen(page, 'report.tds-outstanding');
  const out = topScreen(page).getByTestId('t-tds-outstanding-table');
  await expect(out).toContainText('Payment to Contractors (194C)');
  await expect(out).toContainText('1,080.00');
  await press(page, 'Enter');
  await expect(topScreen(page).getByTestId('t-tds-outstanding-table')).toContainText('Ravi Tailoring Works');
  await press(page, 'Esc');
  await press(page, 'Esc');

  /* ---- Form 26Q ---- */
  await push(page, 'report.tds-return', { form: '26Q' });
  await expectScreen(page, 'report.tds-return');
  await expect(topScreen(page).getByTestId('t-tds-return-tan')).toHaveText('MUMT12345A');
  const ded = topScreen(page).getByTestId('t-tds-return-deductees');
  await expect(ded).toContainText('ABCPR1234K');
  await expect(ded).toContainText('94C');
  await expect(ded).toContainText('1,08,000.00');
  await expect(ded).toContainText('1,080.00');
  await press(page, 'F6');
  await expect(topScreen(page).getByTestId('t-tds-return-challans')).toContainText('0510308');
  await press(page, 'F7');
  await expect(topScreen(page).getByTestId('t-tds-return-exceptions')).toContainText('No exceptions');
  await press(page, 'Esc');

  /* ---- Challan Reconciliation: Enter edits the challan date ---- */
  await push(page, 'report.tds-challans', { tax: 'TDS' });
  const ch = topScreen(page).getByTestId('t-tds-challans-table');
  await expect(ch).toContainText('00077');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-tds-challan-form')).toBeVisible();
  await page.getByTestId('t-tds-challan-date').click();
  await typeText(page, `${Number(date.slice(8, 10))}-${m}-${y}`);
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-tds-challan-form')).toBeHidden();
  await expect(ch).toContainText('0510308');
});

test('TCS: scrap sale collects 1% on the invoice value and shows in Form 27EQ', async ({ page }) => {
  test.setTimeout(180_000);
  await openTally(page);
  await seedSample(page);
  await press(page, 'F11');
  await expectScreen(page, 'features');
  await featureOn(page, 'tcs');
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  expect((await records(page, 'tcsNature')).find((n) => n.data.section === '206C(1H)')?.data.inactive).toBe(
    true,
  );
  await withTally(page, (t) => {
    const cid = t.app.companyId!;
    const store = t.store;
    const id = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
    const group = (name: string) => store.list(cid, 'group').find((g) => g.data.name === name)!.id;
    const scrap = store.list(cid, 'tcsNature').find((n) => n.data.name === 'Scrap')!.id;
    const led = (name: string, g: string, extra: Record<string, unknown>) => ({
      id: id(),
      companyId: cid,
      kind: 'ledger',
      deleted: false,
      updatedAt: '',
      data: {
        name,
        groupId: group(g),
        openingBalance: 0,
        billWise: false,
        inventoryAffected: false,
        costCentresApplicable: false,
        ...extra,
      },
    });
    store.putMany([
      led('Kabadi Traders', 'Sundry Debtors', {
        tcsApplicable: true,
        collecteeType: 'firm',
        pan: 'AAFFK1234M',
      }),
      led('Scrap Sales', 'Sales Accounts', { tcsNatureId: scrap }),
      led('TCS on Scrap', 'Duties & Taxes', { taxType: 'tcs', tcsNatureId: scrap }),
    ]);
  });
  await press(page, 'v');
  await expect(page.getByTestId('t-vch')).toBeVisible();
  await press(page, 'F8');
  await expect(page.getByTestId('t-vch-type')).toHaveText('Sales');
  if ((await page.locator('.t-vch[data-mode="accounting-invoice"]').count()) === 0) {
    await press(page, 'Ctrl+H');
    await typeText(page, 'Accounting');
    await press(page, 'Enter');
  }
  await page.getByTestId('t-vch-party').click();
  await typeText(page, 'Kabadi');
  await expect(listPopup(page)).toContainText('Kabadi Traders');
  await press(page, 'Enter');
  await page.getByTestId('t-vch-ledger-inv-0').click();
  await typeText(page, 'Scrap Sal');
  await expect(listPopup(page)).toContainText('Scrap Sales');
  await press(page, 'Enter');
  await typeText(page, '100000');
  await press(page, 'Enter');
  await pick(page, 't-vch-ledger-inv-1', 'TCS on', 'TCS on Scrap');
  await expect(page.getByTestId('t-vch-total')).toHaveText('1,01,000.00');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('saved');
  await press(page, 'Esc');
  if (await confirmBox(page).isVisible()) await press(page, 'y');
  await push(page, 'report.tds-return', { form: '27EQ' });
  const ded = topScreen(page).getByTestId('t-tds-return-deductees');
  await expect(ded).toContainText('AAFFK1234M');
  await expect(ded).toContainText('6CE');
  await expect(ded).toContainText('1,000.00');
});
