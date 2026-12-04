/**
 * Financial reports end-to-end: Balance Sheet, P&L, Trial Balance, drill-downs to
 * Group Summary → Ledger Vouchers → voucher, Esc back keeping the cursor, Ratio
 * Analysis, Cash / Funds Flow, Dashboard, and a 20k-voucher ledger staying fast.
 *
 *   npx playwright test -c playwright.tally.config.ts reports-financial
 */
import { expect, test, type Page } from '@playwright/test';
import { expectScreen, openTally, press, seedSample, typeText } from './support';

// Page loads can be slow while the dev server recompiles; give each test room.
test.describe.configure({ timeout: 600_000 });

const parseAmt = (s: string | null) => Number((s ?? '').replace(/[^\d.-]/g, '') || 0);

async function goTo(page: Page, label: string) {
  await press(page, 'Alt+G');
  await expect(page.getByTestId('t-goto')).toBeVisible();
  await typeText(page, label);
  await press(page, 'Enter');
}

test('balance sheet, P&L and trial balance agree and drill down', async ({ page }) => {
  await openTally(page);
  await seedSample(page);

  // Balance Sheet: both totals equal.
  await goTo(page, 'Balance Sheet');
  await expectScreen(page, 'report.balance-sheet');
  const left = await page.getByTestId('t-balance-sheet-total-left').textContent();
  const right = await page.getByTestId('t-balance-sheet-total-right').textContent();
  expect(parseAmt(left)).toBeGreaterThan(0);
  expect(left).toBe(right);
  // Current Period of the P&L A/c line.
  const currentRow = page.locator('[data-screen="report.balance-sheet"] [data-row="L:pl/pl-cur"]');
  const current = parseAmt(await currentRow.locator('.t-fin-num').first().textContent());

  // P&L: Nett Profit equals the Current Period line.
  await press(page, 'Esc');
  await goTo(page, 'Profit & Loss');
  await expectScreen(page, 'report.profit-loss');
  const np = page.locator(
    '[data-screen="report.profit-loss"] [data-row="PL:np"], [data-screen="report.profit-loss"] [data-row="PR:nl"]',
  );
  const npAmount = parseAmt(await np.locator('.t-fin-num').last().textContent());
  const isLoss = (await np.getAttribute('data-row')) === 'PR:nl';
  expect(isLoss ? -npAmount : npAmount).toBeCloseTo(current, 2);
  await expect(page.getByTestId('t-profit-loss-total-left')).toHaveText(
    (await page.getByTestId('t-profit-loss-total-right').textContent()) ?? '',
  );

  // Trial Balance: Dr = Cr; Alt+F1 shows ledgers; drill to group summary and back.
  await press(page, 'Esc');
  await goTo(page, 'Trial Balance');
  await expectScreen(page, 'report.trial-balance');
  const dr = await page.getByTestId('t-trial-balance-total-cdr').textContent();
  const cr = await page.getByTestId('t-trial-balance-total-ccr').textContent();
  expect(parseAmt(dr)).toBeGreaterThan(0);
  expect(dr).toBe(cr);
  const rowsBefore = await page.locator('[data-screen="report.trial-balance"] .t-fin-row').count();
  await press(page, 'Alt+F1');
  await expect
    .poll(() => page.locator('[data-screen="report.trial-balance"] .t-fin-row').count())
    .toBeGreaterThan(rowsBefore);
  await press(page, 'Alt+F1');

  // Move to the 3rd line, drill into it, come back: cursor stays on the 3rd line.
  await press(page, 'Down');
  await press(page, 'Down');
  const active = page.locator('[data-screen="report.trial-balance"] .t-fin-row.is-active');
  const activeKey = await active.getAttribute('data-row');
  await press(page, 'Enter');
  await expectScreen(page, 'report.group-summary');
  await press(page, 'Esc');
  await expectScreen(page, 'report.trial-balance');
  await expect(active).toHaveAttribute('data-row', activeKey!);

  // Sundry Debtors → a ledger → Ledger Vouchers → voucher.
  await press(page, 'Esc');
  await goTo(page, 'Group Summary');
  await typeText(page, 'Sundry Debtors');
  await press(page, 'Enter');
  await expectScreen(page, 'report.group-summary');
  await expect(page.getByTestId('t-fin-context-name')).toHaveText('Sundry Debtors');
  await press(page, 'Enter');
  await expectScreen(page, 'report.ledger-vouchers');
  const closing = page.getByTestId('t-ledger-vouchers-closing');
  await expect(closing).toBeVisible();
  await expect(page.locator('[data-screen="report.ledger-vouchers"] .t-fin-row.is-active')).toBeVisible();
  await press(page, 'F5');
  await expectScreen(page, 'report.ledger-monthly');
  await press(page, 'Enter');
  await expectScreen(page, 'report.ledger-vouchers');
  await press(page, 'Enter');
  await expectScreen(page, 'voucher.entry');
});

test('ratio analysis, cash flow, funds flow and dashboard', async ({ page }) => {
  await openTally(page);
  await seedSample(page);
  await goTo(page, 'Ratio Analysis');
  await expectScreen(page, 'report.ratio');
  await expect(page.getByTestId('t-ratio')).toContainText('Working Capital');
  await expect(page.getByTestId('t-ratio')).toContainText('Current Ratio');
  await press(page, 'Esc');

  await goTo(page, 'Cash Flow');
  await expectScreen(page, 'report.cash-flow');
  await expect(page.locator('[data-screen="report.cash-flow"] .t-fin-row.is-link')).toHaveCount(12);
  await press(page, 'Enter');
  await expectScreen(page, 'report.cash-flow');
  await expect(page.getByTestId('t-title')).toHaveText('Cash Flow Summary');
  await press(page, 'Esc');
  await press(page, 'Esc');

  await goTo(page, 'Funds Flow');
  await expectScreen(page, 'report.funds-flow');
  await press(page, 'Esc');

  await goTo(page, 'Dashboard');
  await expectScreen(page, 'report.dashboard');
  await expect(page.getByTestId('t-dash-sales')).toHaveClass(/is-active/);
  await press(page, 'Right');
  await press(page, 'Right');
  await press(page, 'Right');
  await expect(page.getByTestId('t-dash-trading')).toHaveClass(/is-active/);
  await press(page, 'Enter');
  await expectScreen(page, 'report.profit-loss');
});

test('ledger vouchers stay fast with 20,000 vouchers', async ({ page }) => {
  test.setTimeout(900_000);
  await openTally(page);
  await seedSample(page, { vouchers: 20_000 });
  await goTo(page, 'Ledger Vouchers');
  await typeText(page, 'Cash');
  await press(page, 'Enter');
  await expectScreen(page, 'report.ledger-vouchers');
  const rows = page.locator('[data-screen="report.ledger-vouchers"] .t-fin-row.is-link');
  // Windowed: only the visible rows are in the DOM.
  expect(await rows.count()).toBeLessThan(200);
  const t0 = Date.now();
  for (let i = 0; i < 30; i++) await press(page, 'Down');
  await press(page, 'End');
  await expect(page.locator('[data-screen="report.ledger-vouchers"] .t-fin-row.is-active')).toBeVisible();
  expect(Date.now() - t0).toBeLessThan(6000);
  await goTo(page, 'Trial Balance');
  await expectScreen(page, 'report.trial-balance');
  const dr = await page.getByTestId('t-trial-balance-total-cdr').textContent();
  expect(dr).toBe(await page.getByTestId('t-trial-balance-total-ccr').textContent());
});
