import { expect, test } from '@playwright/test';
import { expectScreen, openTally, press, seedSample, typeText } from './support';

/**
 * Window chrome (header, title strip, right button bar, bottom bar, Go To,
 * "Accept ?" box, list popups) — TallyPrime 4.x–6.x look and keys.
 */
test.describe('tally chrome', () => {
  test('gateway chrome: header, title strip, F2/F3 right bar, bottom bar', async ({ page }) => {
    await openTally(page);
    await seedSample(page);

    // Header: brand where the logo sits, MANAGE group, top menu keys.
    await expect(page.locator('.t-top .t-top-group')).toHaveText('MANAGE');
    for (const key of ['K', 'Y', 'Z', 'G', 'O', 'E', 'M', 'P', 'F1']) {
      await expect(page.getByTestId(`t-top-${key}`)).toBeVisible();
    }
    // Title strip: no "Ctrl+M" text, a ✕ close button.
    await expect(page.getByTestId('t-title')).toHaveText('Gateway of Tally');
    await expect(page.locator('.t-titlebar')).not.toContainText('Ctrl');
    // Right bar: Gateway shows only F2: Date and F3: Company, both with "‹" alternates.
    const buttons = page.getByTestId('t-buttons').locator('.t-button');
    await expect(buttons).toHaveCount(2);
    await expect(buttons.nth(0)).toContainText('F2:');
    await expect(buttons.nth(0)).toContainText('Date');
    await expect(buttons.nth(1)).toContainText('Company');
    await expect(page.locator('.t-button-chev.is-on')).toHaveCount(2);
    // Bottom bar: Save slot with the pending count, sync and date slots.
    await expect(page.getByTestId('t-save')).toContainText('Save');
    await expect(page.getByTestId('t-sync')).toBeVisible();
    await expect(page.getByTestId('t-status-date')).toBeVisible();

    // Colours from the spec.
    const colors = await page.evaluate(() => {
      const bg = (sel: string) => getComputedStyle(document.querySelector(sel)!).backgroundColor;
      return {
        header: bg('.t-top'),
        title: bg('.t-titlebar'),
        rightBar: bg('.t-buttons'),
        bottom: bg('.t-status'),
        selection: bg('.t-menu-item.is-active'),
        panel: bg('.t-gw-menu .t-menu'),
      };
    });
    expect(colors).toEqual({
      header: 'rgb(42, 103, 177)',
      title: 'rgb(136, 190, 230)',
      rightBar: 'rgb(222, 241, 252)',
      bottom: 'rgb(183, 216, 240)',
      selection: 'rgb(254, 197, 48)',
      panel: 'rgb(226, 241, 252)',
    });

    // No horizontal page scroll.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('Go To: type to filter, Esc clears then closes, Enter opens', async ({ page }) => {
    await openTally(page);
    await seedSample(page);
    await press(page, 'Alt+G');
    const goto = page.getByTestId('t-goto');
    await expect(goto).toBeVisible();
    await expect(goto.locator('.t-pickbox-head')).toHaveText('Go To');
    await expect(goto.locator('.t-list-title')).toHaveText('List of Reports');
    // The screen behind is dimmed and the right bar is emptied.
    await expect(page.locator('.t-dialog-backdrop.is-dim')).toBeVisible();
    await expect(page.getByTestId('t-buttons').locator('.t-button').first()).toBeHidden();

    await typeText(page, 'zzzz-nothing');
    await expect(goto.locator('.t-list-empty')).toBeVisible();
    await press(page, 'Escape');
    await expect(goto).toBeVisible();
    await expect(goto.locator('input')).toHaveValue('');
    await press(page, 'Escape');
    await expect(goto).toBeHidden();

    await press(page, 'Alt+G');
    await typeText(page, 'Trial Balance');
    await expect(goto.locator('.t-list-item.is-active')).toContainText('Trial Balance');
    await press(page, 'Enter');
    await expect(goto).toBeHidden();
    await expectScreen(page, 'report.trial-balance');
    // Report right bar: fixed TallyPrime slots, F12: Configure pinned on the bottom-bar row.
    await expect(page.locator('.t-button[data-key="F2"]')).toBeVisible();
    const [f12, bottom] = await Promise.all([
      page.locator('.t-button.is-pinned[data-key="F12"]').boundingBox(),
      page.getByTestId('t-status').boundingBox(),
    ]);
    expect(Math.abs(f12!.y + f12!.height - (bottom!.y + bottom!.height))).toBeLessThanOrEqual(6);
  });

  test('Quit ? box sits at the bottom-right of the main area; N keeps the app', async ({ page }) => {
    await openTally(page);
    await seedSample(page);
    await press(page, 'Escape');
    const box = page.getByTestId('t-confirm');
    await expect(box).toBeVisible();
    await expect(box).toContainText('Quit ?');
    await expect(box).toContainText('Yes');
    await expect(box).toContainText('No');
    const [b, main] = await Promise.all([box.boundingBox(), page.getByTestId('t-main').boundingBox()]);
    expect(Math.abs(b!.x + b!.width - (main!.x + main!.width))).toBeLessThanOrEqual(2);
    await press(page, 'n');
    await expect(box).toBeHidden();
    await expect(page.getByTestId('t-gateway')).toBeVisible();
  });

  test('top menu opens under its item and closes with Esc; right-bar alternates fly out', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    await press(page, 'Alt+K');
    const dd = page.getByTestId('t-dropdown');
    await expect(dd).toBeVisible();
    const [item, menu] = await Promise.all([page.getByTestId('t-top-K').boundingBox(), dd.boundingBox()]);
    expect(Math.abs(menu!.x - item!.x)).toBeLessThanOrEqual(2);
    await press(page, 'Escape');
    await expect(dd).toBeHidden();

    await page.locator('.t-button[data-key="F3"] .t-button-chev').click();
    await expect(page.locator('.t-flyout')).toContainText('Shut Company');
    await press(page, 'Escape');
    await expect(page.locator('.t-flyout')).toBeHidden();
  });

  test('master alteration picker: centred Name box, List of Ledger Accounts, typing filters', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    await press(page, 'a'); // Alter
    await expectScreen(page, 'masters.alter');
    await press(page, 'l'); // Ledger
    await expectScreen(page, 'master.pick');
    await expect(page.locator('.t-pickbox-head')).toHaveText('Name of Ledger');
    const list = page.getByTestId('t-list');
    await expect(list.locator('.t-list-title')).toHaveText('List of Ledger Accounts');
    await expect(list.locator('.t-list-create')).toContainText('Create');
    await typeText(page, 'cash');
    await expect(list.locator('.t-list-item.is-active')).toContainText('Cash');
    await press(page, 'Escape'); // clears the typed name first
    await expect(page.getByTestId('t-pick-query')).toHaveText('');
    await expectScreen(page, 'master.pick');
  });

  test('phone width: no horizontal page scroll, Save and menus reachable', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openTally(page);
    await seedSample(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.getByTestId('t-save')).toBeVisible();
    await expect(page.getByTestId('t-gateway-menu')).toBeVisible();
    await page.getByTestId('t-top-K').click();
    await expect(page.getByTestId('t-dropdown')).toBeVisible();
  });
});
