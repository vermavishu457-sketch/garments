/**
 * Navigation coverage: every Gateway item, every Display More Reports leaf and
 * every Go To (Alt+G) entry opens a real screen — never the "not available yet"
 * placeholder, never a console error or a crashed (empty) app.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts navigation
 */
import { expect, test, type Page } from '@playwright/test';
import { expectScreen, openTally, press, seedSample, typeText } from './support';

test.describe.configure({ timeout: 300_000 });

/** Console errors and uncaught exceptions of the page (browser noise filtered out). */
function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    if (/favicon|Failed to load resource|Download the React DevTools|\[HMR\]|\[Fast Refresh\]/i.test(text))
      return;
    errors.push(text);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

/** Back to the Gateway with no dialog left open (dev hook, no key round-trips). */
async function home(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { __tally: { nav: { home(): void } } }).__tally.nav.home());
  for (let i = 0; i < 6 && (await page.locator('.t-dialog-backdrop').count()); i++) await press(page, 'Esc');
  await expect(page.locator('.t-dialog-backdrop')).toHaveCount(0);
  await expect(page.getByTestId('t-gateway')).toBeVisible();
}

/** The top screen is a real, rendered screen (not the placeholder, app not crashed). */
async function expectRealScreen(page: Page, errors: string[], what: string): Promise<string> {
  const top = page.getByTestId('t-screen');
  await expect(top, what).toBeVisible();
  const id = (await top.getAttribute('data-screen')) ?? '';
  await expect(page.getByTestId('t-missing'), `${what} → ${id}`).toHaveCount(0);
  // Next's dev error overlay (when run against `next dev`).
  await expect(page.locator('[data-nextjs-dialog], [data-nextjs-dialog-overlay]'), what).toHaveCount(0);
  expect(await top.innerText(), `${what} → ${id} renders something`).not.toBe('');
  expect(errors, `${what} → ${id}: console errors`).toEqual([]);
  return id;
}

async function openMore(page: Page, path: string): Promise<void> {
  await page.evaluate(
    (p) =>
      (
        window as unknown as { __tally: { nav: { push(s: string, params: unknown): void } } }
      ).__tally.nav.push('report.more', { path: p }),
    path,
  );
  await expect(page.getByTestId('t-more-reports')).toBeVisible();
}

const MORE_PATHS = [
  '',
  'account-books',
  'statements-of-accounts',
  'outstandings',
  'inventory-books',
  'statements-of-inventory',
  'gst-reports',
  'exception-reports',
  'analysis-verification',
];

/**
 * Menu items whose screens no area has built yet (an advanced wave adds them).
 * They must stay greyed; nothing else may be greyed.
 */
const NOT_BUILT_YET = new Set([
  'Stock Query',
  'Ageing Analysis',
  'Sales Bills Pending',
  'Purchase Bills Pending',
  'GSTR-2A',
  'GSTR-2B',
  'GSTR-9',
  'e-Way Bill',
  'e-Invoice',
  'GST Rate Setup',
]);

test('every Gateway item opens a real screen (keyboard hot keys and mouse)', async ({ page }) => {
  const errors = trackErrors(page);
  await openTally(page);
  await seedSample(page);
  const items = page.locator('[data-testid="t-gateway-menu"] .t-menu-item');
  const labels = (await items.locator('.t-menu-label').allTextContents()).map((s) => s.trim());
  expect(labels).toEqual(
    expect.arrayContaining([
      'Create',
      'Alter',
      'Vouchers',
      'Day Book',
      'Balance Sheet',
      'Profit & Loss A/c',
      'Stock Summary',
      'Ratio Analysis',
      'Display More Reports',
    ]),
  );
  const seen = new Map<string, string>();
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] === 'Quit') continue;
    await home(page);
    await items.nth(i).click();
    seen.set(labels[i]!, await expectRealScreen(page, errors, `Gateway › ${labels[i]} (click)`));
  }
  expect(seen.get('Day Book')).toBe('report.daybook');
  expect(seen.get('Balance Sheet')).toBe('report.balance-sheet');
  expect(seen.get('Display More Reports')).toBe('report.more');

  // The same through the hot keys TallyPrime uses.
  const keys: [string, string][] = [
    ['b', 'report.balance-sheet'],
    ['p', 'report.profit-loss'],
    ['s', 'report.stock-summary'],
    ['r', 'report.ratio'],
    ['k', 'report.daybook'],
    ['d', 'report.more'],
    ['o', 'report.dashboard'],
    ['h', 'masters.chart'],
    ['v', 'voucher.entry'],
    ['n', 'utility.banking'],
  ];
  for (const [key, screen] of keys) {
    await home(page);
    await press(page, key);
    await expectScreen(page, screen);
    await expectRealScreen(page, errors, `Gateway hot key ${key}`);
  }
});

test('every Display More Reports leaf opens a real screen; only unbuilt reports are greyed', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await openTally(page);
  await seedSample(page);
  const greyed: string[] = [];
  let leaves = 0;
  for (const path of MORE_PATHS) {
    await home(page);
    await openMore(page, path);
    const items = page.locator('[data-testid="t-more-reports"] .t-menu-item');
    const info = await items.evaluateAll((els) =>
      els.map((e) => ({
        label: e.querySelector('.t-menu-label')?.textContent?.trim() ?? '',
        disabled: e.classList.contains('is-disabled'),
        sub: Boolean(e.querySelector('.t-menu-hint')),
      })),
    );
    expect(info.length, `menu ${path || 'root'} has items`).toBeGreaterThan(1);
    for (let i = 0; i < info.length; i++) {
      const it = info[i]!;
      if (it.disabled) {
        greyed.push(it.label);
        continue;
      }
      if (it.label === 'Quit') continue;
      await home(page);
      await openMore(page, path);
      await items.nth(i).click();
      const what = `More Reports › ${path || 'root'} › ${it.label}`;
      const id = await expectRealScreen(page, errors, what);
      if (it.sub) expect(id, what).toBe('report.more');
      else leaves++;
    }
  }
  expect(leaves).toBeGreaterThan(50);
  // Greyed labels are shown with the hot-key letter capitalised by CSS: compare case-insensitively.
  const lower = new Set([...NOT_BUILT_YET].map((s) => s.toLowerCase()));
  expect(
    greyed.filter((g) => !lower.has(g.toLowerCase())),
    'greyed items that do exist',
  ).toEqual([]);

  // Keyboard path: D → A (Account Books) → S (Sales Register) → Enter on a month → vouchers.
  await home(page);
  await press(page, 'd');
  await expectScreen(page, 'report.more');
  await press(page, 'a');
  await expect(page.getByTestId('t-more-account-books')).toBeVisible();
  await press(page, 's');
  await expectScreen(page, 'report.register');
  await expect(page.getByTestId('t-title')).toContainText('Sales Register');
  // Pickers lead on to their report: Account Books › Ledger › Cash → Ledger Vouchers.
  await press(page, 'Esc');
  await press(page, 'l');
  await expectScreen(page, 'report.pick-ledger');
  await typeText(page, 'Cash');
  await press(page, 'Enter');
  await expectScreen(page, 'report.ledger-vouchers');
  await expectRealScreen(page, errors, 'Account Books › Ledger › Cash');
  // Esc walks back up the menus, keeping each menu's cursor.
  await press(page, 'Esc');
  await expect(page.getByTestId('t-more-account-books')).toBeVisible();
  await expect(page.locator('[data-testid="t-more-account-books"] .t-menu-item.is-active')).toContainText(
    'Ledger',
  );
  await press(page, 'Esc');
  await expect(page.locator('[data-testid="t-more-root"] .t-menu-item.is-active')).toContainText(
    'Account Books',
  );
  await press(page, 'Esc');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
});

test('every Go To (Alt+G) entry opens a real screen', async ({ page }) => {
  test.setTimeout(600_000);
  const errors = trackErrors(page);
  await openTally(page);
  await seedSample(page);

  await press(page, 'Alt+G');
  const dialog = page.getByTestId('t-goto');
  await expect(dialog).toBeVisible();
  await dialog.locator('.t-list-action', { hasText: 'Expand All' }).click();
  const entries = dialog.locator('.t-list-item');
  const labels = (await entries.allInnerTexts()).map((s) => s.trim());
  expect(labels.length).toBeGreaterThan(100);
  for (const must of [
    'Balance Sheet',
    'Profit & Loss A/c',
    'Trial Balance',
    'Day Book',
    'Stock Summary',
    'GSTR-1',
    'GSTR-3B',
    'Ratio Analysis',
    'Sales Register',
    'Bills Receivable',
  ]) {
    expect(labels, `Go To lists ${must}`).toContain(must);
  }
  await press(page, 'Esc');
  await expect(dialog).toHaveCount(0);

  const screens = new Map<string, string>();
  for (let i = 0; i < labels.length; i++) {
    await home(page);
    await press(page, 'Alt+G');
    await expect(dialog).toBeVisible();
    await dialog.locator('.t-list-action', { hasText: 'Expand All' }).click();
    await entries.nth(i).click();
    await expect(dialog).toHaveCount(0);
    screens.set(labels[i]!, await expectRealScreen(page, errors, `Go To › ${labels[i]}`));
  }
  expect(screens.get('Balance Sheet')).toBe('report.balance-sheet');
  expect(screens.get('GSTR-3B')).toBe('report.gstr3b');

  // Keyboard: type to filter, Enter opens; from inside a report Go To stacks on top (Esc returns).
  await home(page);
  await press(page, 'Alt+G');
  await typeText(page, 'trial bal');
  await press(page, 'Enter');
  await expectScreen(page, 'report.trial-balance');
  await press(page, 'Alt+G');
  await typeText(page, 'Day Book');
  await press(page, 'Enter');
  await expectScreen(page, 'report.daybook');
  await press(page, 'Esc');
  await expectScreen(page, 'report.trial-balance');
  // Ctrl+G (Switch To) replaces the report instead.
  await press(page, 'Ctrl+G');
  await typeText(page, 'Balance Sheet');
  await press(page, 'Enter');
  await expectScreen(page, 'report.balance-sheet');
  await press(page, 'Esc');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  expect(errors).toEqual([]);
});
