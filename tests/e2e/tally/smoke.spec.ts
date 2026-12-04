/**
 * Smoke pass over the whole app, the way the owner would try it by hand:
 *
 *  1. Basics on a NEW company, from the keyboard: company → party, GST sales and
 *     CGST/SGST ledgers → GST sales invoice → receipt against that bill → Balance Sheet,
 *     Profit & Loss, Day Book, Stock Summary → Save → reload → everything still there.
 *  2. Every Go To entry (basic and advanced: GST returns, e-Way Bill / e-Invoice, cost
 *     centres, budgets, interest, ageing, stock query, batches, price lists, payroll …)
 *     opens on the sample company with every feature switched on, without a screen
 *     crash, a page error or a console error.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts smoke --output=test-results/tally-smoke
 */
import { expect, test, type Page } from '@playwright/test';
import {
  confirmBox,
  createCompanyViaUI,
  expectScreen,
  listPopup,
  message,
  openTally,
  press,
  seedSample,
  typeText,
  waitReady,
  withTally,
} from './support';

/* ----------------------------------------------------------------- helpers */

/** Visible element by test id (screens lower in the stack stay mounted but hidden). */
function vis(page: Page, testId: string) {
  return page.locator(`[data-testid="${testId}"]:visible`);
}

async function focusedId(page: Page): Promise<string | null> {
  return page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid ?? null);
}

/** Number / amount fields select their text on the next frame; let that happen before typing. */
async function settle(page: Page) {
  await page.waitForTimeout(60);
}

/** Press Enter field by field until `testId` has focus. */
async function enterUntil(page: Page, testId: string, max = 25) {
  for (let i = 0; i < max; i++) {
    if ((await focusedId(page)) === testId) return;
    await press(page, 'Enter');
    await settle(page);
  }
  expect(await focusedId(page)).toBe(testId);
}

/** Type into the focused list field, check the list offers it, Enter. */
async function pick(page: Page, testId: string, typed: string, full: string) {
  await expect.poll(() => focusedId(page)).toBe(testId);
  await typeText(page, typed);
  await expect(listPopup(page)).toContainText(full);
  await press(page, 'Enter');
  await expect(page.getByTestId(testId)).toHaveValue(full);
}

/**
 * Gateway → Create → Ledger: name, Under, then `steps` (field → text; '' = keep the
 * offered value), Ctrl+A. Back on the Gateway afterwards.
 */
async function createLedger(page: Page, name: string, group: string, steps: [string, string][] = []) {
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  await press(page, 'c');
  await expectScreen(page, 'masters.create');
  await press(page, 'l');
  await expectScreen(page, 'ledger.create');
  await expect(vis(page, 't-ledger-name')).toBeFocused();
  await typeText(page, name);
  await press(page, 'Enter');
  await press(page, 'Enter'); // alias
  await expect(vis(page, 't-ledger-under')).toBeFocused();
  await typeText(page, group);
  await expect(listPopup(page)).toContainText(group);
  await press(page, 'Enter');
  for (const [field, text] of steps) {
    await enterUntil(page, field);
    await settle(page);
    if (text) await typeText(page, text);
    await press(page, 'Enter');
  }
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText(`Ledger "${name}" created`);
  await press(page, 'Esc'); // empty form → Create menu
  await expectScreen(page, 'masters.create');
  await press(page, 'Esc');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
}

async function goTo(page: Page, label: string, screen: string) {
  await press(page, 'Alt+G');
  await expect(page.getByTestId('t-goto')).toBeVisible();
  await typeText(page, label);
  await press(page, 'Enter');
  await expectScreen(page, screen);
}

type Snapshot = {
  ledgers: string[];
  vouchers: { type: string; number: string; narration: string }[];
  balances: Record<string, number>;
};

/** What the books hold (ledgers, vouchers, closing balances by ledger name). */
async function snapshot(page: Page): Promise<Snapshot> {
  return withTally(page, (t) => {
    const h = t as unknown as {
      app: { companyId: string; period: { to: string } };
      store: {
        list(c: string, k: string): { id: string; data: Record<string, unknown> }[];
        get(id: string): { data: Record<string, unknown> } | undefined;
      };
      engine: { getBooks(s: unknown, c: string): { ledgerBalance(id: string, date: string): number } };
    };
    const cid = h.app.companyId;
    const books = h.engine.getBooks(h.store, cid);
    const ledgers = h.store.list(cid, 'ledger');
    const balances: Record<string, number> = {};
    for (const l of ledgers) balances[l.data.name as string] = books.ledgerBalance(l.id, h.app.period.to);
    return {
      ledgers: ledgers.map((l) => l.data.name as string).sort(),
      vouchers: h.store
        .list(cid, 'voucher')
        .map((v) => ({
          type: (h.store.get(v.data.voucherTypeId as string)?.data.name as string) ?? '',
          number: String(v.data.number ?? ''),
          narration: String(v.data.narration ?? ''),
        }))
        .sort((a, b) => a.type.localeCompare(b.type)),
      balances,
    };
  });
}

/* ------------------------------------------------------------------ tests */

test.describe('smoke', () => {
  test.describe.configure({ timeout: 240_000 });

  test('basics on a new company: ledgers → GST invoice → receipt → reports → Save → reload', async ({
    page,
  }) => {
    await openTally(page);
    await createCompanyViaUI(page, 'Smoke Test Traders', { state: 'Maharashtra' });

    // Masters, from the keyboard.
    await createLedger(page, 'Ramesh Textiles', 'Sundry Debtors');
    await createLedger(page, 'Local Sales', 'Sales Accounts', [
      ['t-ledger-gstapp', 'Applicable'],
      ['t-ledger-hsn', '6203'],
      ['t-ledger-taxability', ''],
      ['t-ledger-gstrate', '12'],
    ]);
    await createLedger(page, 'Output CGST', 'Duties & Taxes', [
      ['t-ledger-taxtype', ''],
      ['t-ledger-dutyhead', 'Central'],
    ]);
    await createLedger(page, 'Output SGST', 'Duties & Taxes', [
      ['t-ledger-taxtype', ''],
      ['t-ledger-dutyhead', 'State'],
    ]);

    // GST sales invoice (accounting invoice): 10,000 + CGST 600 + SGST 600.
    await press(page, 'v');
    await expect(page.getByTestId('t-vch')).toBeVisible();
    await press(page, 'F8');
    await expect(page.getByTestId('t-vch-type')).toHaveText('Sales');
    const invNo = (await page.getByTestId('t-vch-number').textContent())?.trim() ?? '';
    await press(page, 'Ctrl+H');
    await expect(page.getByText('Change Mode').first()).toBeVisible();
    await typeText(page, 'Accounting');
    await press(page, 'Enter');
    await expect(page.locator('.t-vch[data-mode="accounting-invoice"]')).toBeVisible();
    await pick(page, 't-vch-party', 'Ramesh', 'Ramesh Textiles');
    await pick(page, 't-vch-ledger-inv-0', 'Local S', 'Local Sales');
    await settle(page);
    await typeText(page, '10000');
    await press(page, 'Enter');
    await pick(page, 't-vch-ledger-inv-1', 'Output CG', 'Output CGST');
    await expect(page.getByTestId('t-vch-amount-inv-1')).toHaveValue('600.00');
    await press(page, 'Enter');
    await pick(page, 't-vch-ledger-inv-2', 'Output SG', 'Output SGST');
    await expect(page.getByTestId('t-vch-amount-inv-2')).toHaveValue('600.00');
    await press(page, 'Enter');
    await expect(page.getByTestId('t-vch-total')).toHaveText('11,200.00');
    await expect.poll(() => focusedId(page)).toBe('t-vch-ledger-inv-3');
    await press(page, 'Enter'); // End of List → bill-wise
    await expect(page.getByTestId('t-bill-type-0')).toHaveValue('New Ref');
    await press(page, 'Ctrl+A');
    await expect.poll(() => focusedId(page)).toBe('t-vch-narration');
    await typeText(page, 'Smoke invoice');
    await press(page, 'Enter');
    await expect(confirmBox(page)).toContainText('Accept');
    await press(page, 'y');
    await expect(message(page)).toContainText('saved');

    // Receipt against that bill (F6, single entry, Agst Ref).
    await press(page, 'F6');
    await expect(page.getByTestId('t-vch-type')).toHaveText('Receipt');
    await pick(page, 't-vch-account', 'Cash', 'Cash');
    await pick(page, 't-vch-ledger-lines-0', 'Ramesh', 'Ramesh Textiles');
    await settle(page);
    await typeText(page, '11200');
    await press(page, 'Enter');
    await expect(page.getByTestId('t-bill-type-0')).toHaveValue('Agst Ref');
    await press(page, 'Enter'); // Type of Ref
    await expect.poll(() => focusedId(page)).toBe('t-bill-name-0');
    await expect(listPopup(page).or(page.getByText('Pending Bills')).first()).toBeVisible();
    await press(page, 'Enter'); // the pending bill
    await expect(page.getByTestId('t-bill-name-0')).toHaveValue(invNo);
    await expect(page.getByTestId('t-bill-amount-0')).toHaveValue('11,200.00');
    await press(page, 'Ctrl+A');
    await expect(page.getByTestId('t-billwise')).toHaveCount(0);
    await expect.poll(() => focusedId(page)).toBe('t-vch-ledger-lines-1');
    await press(page, 'Enter'); // End of List
    await expect.poll(() => focusedId(page)).toBe('t-vch-narration');
    await typeText(page, 'Smoke receipt');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('saved');
    await press(page, 'Esc');
    await expect(page.getByTestId('t-gateway')).toBeVisible();

    const before = await snapshot(page);
    expect(before.ledgers).toEqual(
      expect.arrayContaining(['Cash', 'Local Sales', 'Output CGST', 'Output SGST', 'Ramesh Textiles']),
    );
    expect(before.vouchers.map((v) => `${v.type} ${v.narration}`)).toEqual([
      'Receipt Smoke receipt',
      'Sales Smoke invoice',
    ]);
    expect(before.vouchers.find((v) => v.type === 'Sales')?.number).toBe(invNo);
    expect(before.balances).toMatchObject({
      Cash: 11200,
      'Ramesh Textiles': 0,
      'Local Sales': -10000,
      'Output CGST': -600,
      'Output SGST': -600,
    });
    // The bill is settled: nothing outstanding.
    const pending = await withTally(page, (t) => {
      const h = t as unknown as {
        app: { companyId: string; period: { to: string } };
        store: { list(c: string, k: string): { id: string; data: Record<string, unknown> }[] };
        engine: {
          getBooks(s: unknown, c: string): unknown;
          pendingBills(b: unknown, ledgerId: string, asOf: string): unknown[];
        };
      };
      const party = h.store.list(h.app.companyId, 'ledger').find((l) => l.data.name === 'Ramesh Textiles')!;
      return h.engine.pendingBills(h.engine.getBooks(h.store, h.app.companyId), party.id, h.app.period.to)
        .length;
    });
    expect(pending).toBe(0);

    // Reports.
    await goTo(page, 'Balance Sheet', 'report.balance-sheet');
    await expect(page.getByTestId('t-screen')).toContainText('11,200.00');
    await press(page, 'Esc');
    await goTo(page, 'Profit & Loss', 'report.profit-loss');
    await expect(page.getByTestId('t-screen')).toContainText('10,000.00');
    await press(page, 'Esc');
    await goTo(page, 'Day Book', 'report.daybook');
    await expect(page.getByTestId('t-screen')).toContainText('Ramesh Textiles');
    await expect(page.getByTestId('t-screen')).toContainText('11,200.00');
    await press(page, 'Esc');
    await goTo(page, 'Stock Summary', 'report.stock-summary');
    await expect(page.getByTestId('t-title')).toContainText('Stock Summary');
    await press(page, 'Esc');
    await expect(page.getByTestId('t-gateway')).toBeVisible();

    // Save (local mode: clears the pending counter), reload: everything is still there.
    await expect(page.getByTestId('t-save-count')).toBeVisible();
    await press(page, 'Ctrl+S');
    await expect(page.getByTestId('t-save-count')).toHaveCount(0);
    await page.reload();
    await waitReady(page);
    await expect(page.locator('.t-gw-company.is-open')).toContainText('Smoke Test Traders');
    expect(await snapshot(page)).toEqual(before);
    await expect(page.getByTestId('t-save-count')).toHaveCount(0);
    await goTo(page, 'Day Book', 'report.daybook');
    await expect(page.getByTestId('t-screen')).toContainText('Ramesh Textiles');
  });

  test('every Go To entry opens with every feature on, without a crash or an error', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`console: ${m.text()}`);
    });
    await openTally(page);
    const { companyId } = await seedSample(page);
    // Every optional feature on (payroll, cost centres, budgets, interest, batches, price levels …).
    await withTally(
      page,
      (t, cid: string) => {
        const h = t as unknown as {
          store: {
            get(id: string): { id: string; data: { features: Record<string, boolean> } } | undefined;
            put(r: unknown): unknown;
          };
        };
        const c = h.store.get(cid)!;
        const features = Object.fromEntries(Object.keys(c.data.features).map((k) => [k, true]));
        h.store.put({ ...c, data: { ...c.data, features: { ...features, priceLevels: true } } });
      },
      companyId,
    );

    const entries = await withTally(page, (t) =>
      ((t as unknown as { goto: { label: string; screen: string; params?: unknown }[] }).goto ?? []).map(
        (e) => ({ label: e.label, screen: e.screen, params: e.params ?? {} }),
      ),
    );
    expect(entries.length).toBeGreaterThan(100);

    const failures: string[] = [];
    for (const e of entries) {
      const seen = errors.length;
      await withTally(
        page,
        (t, x: { screen: string; params: Record<string, unknown> }) => {
          const h = t as unknown as {
            nav: { home(): void; push(s: string, p: Record<string, unknown>): void };
          };
          h.nav.push(x.screen, x.params);
        },
        { screen: e.screen, params: e.params as Record<string, unknown> },
      );
      // Let it render (and any effect run), then look.
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30))));
      const bad = await page.evaluate(() => ({
        crashed: Boolean(document.querySelector('[data-testid="t-screen-error"]')),
        missing: Boolean(document.querySelector('[data-testid="t-screen"] [data-testid="t-missing"]')),
        app: Boolean(document.querySelector('[data-testid="tally-app"]')),
      }));
      if (!bad.app || bad.crashed || bad.missing || errors.length > seen)
        failures.push(
          `${e.label} (${e.screen}): ${!bad.app ? 'app gone ' : ''}${bad.crashed ? 'screen crashed ' : ''}${
            bad.missing ? 'screen missing ' : ''
          }${errors.slice(seen).join(' | ')}`,
        );
      await backToGateway(page, companyId);
    }
    expect(failures).toEqual([]);
  });
});

test('type-to-filter pickers take spaces (Stock Query, Ledger Vouchers)', async ({ page }) => {
  await openTally(page);
  await seedSample(page);
  await goTo(page, 'Stock Query', 'report.stock-query');
  await typeText(page, 'cotton pop');
  await expect(page.getByTestId('t-pick-query')).toHaveText('cotton pop');
  await expect(listPopup(page)).toContainText('Cotton Poplin Fabric');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-stock-query')).toContainText('Cotton Poplin Fabric');
  await press(page, 'Esc');
  await goTo(page, 'Ledger Vouchers', 'report.ledger-vouchers');
  await typeText(page, 'mumbai fa');
  await expect(listPopup(page)).toContainText('Mumbai Fashion House');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-screen')).toContainText('Mumbai Fashion House');
});

/**
 * Close whatever the last screen opened (dialogs, Quit? boxes, screens) and return to the
 * Gateway. Falls back to a reload when something refuses to close.
 */
async function backToGateway(page: Page, companyId: string) {
  await withTally(page, (t) => (t as unknown as { nav: { home(): void } }).nav.home());
  for (let i = 0; i < 8; i++) {
    const state = await page.evaluate(() => ({
      confirm: Boolean(document.querySelector('.t-confirm')),
      dialog: Boolean(document.querySelector('.t-dialog-backdrop, .t-confirm-layer')),
      gateway: Boolean(document.querySelector('[data-testid="t-screen"] [data-testid="t-gateway"]')),
    }));
    if (state.gateway && !state.dialog) return;
    await press(page, state.confirm ? 'y' : 'Esc');
    await page.waitForTimeout(30);
  }
  await page.reload();
  await waitReady(page);
  await withTally(
    page,
    (t, cid: string) => (t as unknown as { selectCompany(id: string): void }).selectCompany(cid),
    companyId,
  );
  await expect(page.getByTestId('t-gateway')).toBeVisible();
}
