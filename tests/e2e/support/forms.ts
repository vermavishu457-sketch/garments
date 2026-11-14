import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Small form drivers that find controls by ROLE + accessible name.
 *
 * Role queries (not `getByLabel`) on purpose: public forms contain a honeypot
 * input labelled "Company website" inside an aria-hidden wrapper. Role queries
 * ignore aria-hidden content, exactly like a screen reader, so a test can never
 * trip the bot trap by "helpfully" filling it.
 */
type Scope = Page | Locator;

/** Text-like input (text, email, tel, number, search, textarea) by accessible name. */
export function textField(scope: Scope, name: RegExp): Locator {
  return scope
    .getByRole('textbox', { name })
    .or(scope.getByRole('spinbutton', { name }))
    .or(scope.getByRole('searchbox', { name }))
    .first();
}

/**
 * Fill a field only when the current step shows it and it is still empty
 * (signed-in buyers get their profile pre-filled; multi-step forms show a few
 * fields at a time). Returns whether it typed anything.
 */
export async function fillIfEmpty(scope: Scope, name: RegExp, value: string): Promise<boolean> {
  const field = textField(scope, name);
  if (!(await field.isVisible()) || !(await field.isEditable())) return false;
  if ((await field.inputValue()).trim() !== '') return false;
  await field.fill(value);
  return true;
}

/**
 * Choose an option in a native <select> or an ARIA combobox/listbox (Radix).
 * Returns false when no such control is visible.
 */
export async function chooseOption(scope: Scope, name: RegExp, option: RegExp): Promise<boolean> {
  const control = scope.getByRole('combobox', { name }).first();
  if (!(await control.isVisible())) return false;

  const isNative = await control.evaluate((el) => el.tagName === 'SELECT');
  if (isNative) {
    const labels = await control.locator('option').allTextContents();
    const label = labels.find((text) => option.test(text.trim()));
    expect(label, `an option matching ${option} in select ${name}`).toBeTruthy();
    await control.selectOption({ label: label!.trim() });
    return true;
  }
  await control.click();
  // Radix renders the listbox in a portal at the end of <body>, outside `scope`.
  await control.page().getByRole('option', { name: option }).first().click();
  return true;
}

/** Same as chooseOption, but the control must exist. */
export async function mustChoose(scope: Scope, name: RegExp, option: RegExp): Promise<void> {
  expect(await chooseOption(scope, name, option), `select ${name} should be on the page`).toBe(true);
}

/**
 * A choice that may be rendered as a radio, a tab, a toggle button or a switch
 * depending on the screen (retail/bulk toggle, colour and size swatches,
 * payment methods).
 */
export function choice(scope: Scope, name: RegExp): Locator {
  return scope
    .getByRole('radio', { name })
    .or(scope.getByRole('tab', { name }))
    .or(scope.getByRole('button', { name }))
    .or(scope.getByRole('option', { name }))
    .first();
}

/**
 * Public forms reject submissions made less than 2.5 s after the form was
 * rendered (lib/security/bot.ts). A scripted browser is faster than that, so
 * wait for the same clock the server checks instead of sleeping blindly.
 */
export async function waitForBotTimer(openedAt: number): Promise<void> {
  await expect
    .poll(() => Date.now() - openedAt, { message: 'anti-bot minimum form time', timeout: 10_000 })
    .toBeGreaterThan(3_000);
}

/** Admin actions confirm with window.confirm(); accept those dialogs for the lifetime of the page. */
export function acceptDialogs(page: Page): void {
  if (pagesAcceptingDialogs.has(page)) return; // one listener per page, however many helpers ask for it
  pagesAcceptingDialogs.add(page);
  page.on('dialog', (dialog) => {
    // the page may close while a dialog is open; nothing left to accept then
    dialog.accept().catch(() => undefined);
  });
}
const pagesAcceptingDialogs = new WeakSet<Page>();

/** Smallest valid PNG (1×1). Real magic bytes, so server-side MIME sniffing accepts it as an image. */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
