/**
 * Security Control and TallyVault (components/tally/screens/security), from the keyboard:
 *  · Alt+K → Users and Passwords turns Security Control on (administrator) and adds a Data Entry
 *    user; a reload asks for a user name and password before the company opens; a Data Entry
 *    user gets "Access Denied" for deleting a voucher and for F11; Alt+K → Change User switches
 *  · Alt+K → TallyVault encrypts the company: IndexedDB holds only ciphertext (rows and 500-row
 *    blocks), a reload shows it as "Encrypted Company" in Select Company, a wrong password is
 *    refused, the right one brings the same books back
 */
import { expect, test, type Page } from '@playwright/test';
import { confirmBox, expectScreen, openTally, press, seedSample, typeText, waitReady } from './support';

test.describe.configure({ timeout: 180_000 });

type Hook = {
  store: {
    list(companyId: string, kind: string): { id: string; data: Record<string, unknown> }[];
    get(id: string): unknown;
    companies(): { id: string; data: { name: string } }[];
  };
  nav: { push(screen: string, params?: Record<string, unknown>): void };
};

async function hook<T>(page: Page, fn: (h: Hook, arg: string) => T, arg = ''): Promise<T> {
  return page.evaluate(
    ([src, a]) => {
      const f = new Function(`return (${src})`)() as (h: unknown, a: string) => T;
      return f((window as unknown as { __tally: unknown }).__tally, a);
    },
    [fn.toString(), arg] as const,
  );
}

async function enter(page: Page, text: string) {
  await typeText(page, text);
  await press(page, 'Enter');
}

test('Security Control: login on open, Data Entry is denied a voucher delete and F11, Change User', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page, { name: 'Secure Stitches' });

  // Alt+K → Users and Passwords: turn Security Control on with an administrator.
  await press(page, 'Alt+K');
  await press(page, 'u');
  await expect(page.getByTestId('t-sec-enable')).toBeVisible();
  await expect(page.getByTestId('t-sec-enable-on')).toBeFocused();
  await press(page, 'Enter');
  await enter(page, 'admin');
  await enter(page, 'admin123');
  await enter(page, 'admin123');
  await expect(confirmBox(page)).toContainText(/Accept ?\?/);
  await press(page, 'y');

  // The table: Owner (Administrator) row, then a Data Entry user.
  await expect(page.getByTestId('t-sec-users')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('t-user-role-0')).toHaveText('Owner (Administrator)');
  await expect(page.getByTestId('t-user-name-0')).toBeFocused();
  await press(page, 'Enter'); // name
  await press(page, 'Enter'); // password (blank = unchanged) → next row's User Role
  await expect(page.getByTestId('t-user-role-1')).toBeFocused();
  await enter(page, 'Data');
  await expect(page.getByTestId('t-user-role-1')).toHaveValue('Data Entry');
  await enter(page, 'clerk');
  await enter(page, 'clerk123');
  await enter(page, 'clerk123');
  await expect(page.getByTestId('t-user-role-2')).toBeFocused();
  await press(page, 'Enter'); // ♦ End of List
  await expect(confirmBox(page)).toContainText(/Accept ?\?/);
  await press(page, 'y');
  await expect(page.getByTestId('t-gateway')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('t-current-user')).toContainText('admin');
  const users = await hook(page, (h, id) => h.store.list(id, 'securityUser').map((u) => u.data), companyId);
  expect(users.map((u) => u.name).sort()).toEqual(['admin', 'clerk']);
  // Only a salted hash is stored.
  expect(JSON.stringify(users)).not.toContain('clerk123');

  // Reload: the company asks for a user name and password before it opens.
  await page.reload();
  await waitReady(page);
  await expect(page.getByRole('dialog', { name: 'Login' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('t-login-company')).toHaveText('Secure Stitches');
  await expect(page.locator('.t-gw-company.is-open')).toHaveCount(0);
  await enter(page, 'clerk');
  await enter(page, 'wrong-pass');
  await expect(page.getByTestId('t-login-error')).toHaveText('Invalid user name or password.', {
    timeout: 20_000,
  });
  await page.getByTestId('t-login-password').fill('clerk123');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-current-user')).toContainText('clerk', { timeout: 20_000 });
  await expect(page.locator('.t-gw-company.is-open')).toContainText('Secure Stitches');

  // Data Entry: F11 is refused.
  await press(page, 'F11');
  await expect(page.locator('.t-alert')).toContainText('Access Denied!');
  await expect(page.locator('.t-alert')).toContainText('Company Features (F11)');
  await press(page, 'Enter');
  await expect(page.locator('.t-alert')).toHaveCount(0);
  await expectScreen(page, 'gateway');

  // Data Entry: a voucher opens (display) but Alt+D is refused, and the voucher stays.
  const voucherId = await hook(page, (h, id) => h.store.list(id, 'voucher')[0]!.id, companyId);
  await hook(page, (h, id) => h.nav.push('voucher.entry', { voucherId: id }), voucherId);
  await expectScreen(page, 'voucher.entry');
  await press(page, 'Alt+D');
  await expect(page.locator('.t-alert')).toContainText(/not allowed to delete/);
  await press(page, 'Enter');
  await expect(confirmBox(page)).toHaveCount(0);
  expect(await hook(page, (h, id) => Boolean(h.store.get(id)), voucherId)).toBe(true);
  await press(page, 'Esc');
  await expectScreen(page, 'gateway');

  // Alt+K → Change User → the administrator may open F11.
  await press(page, 'Alt+K');
  await press(page, 'n');
  await expect(page.getByRole('dialog', { name: 'Change User' })).toBeVisible();
  await enter(page, 'admin');
  await enter(page, 'admin123');
  await expect(page.getByTestId('t-current-user')).toContainText('admin', { timeout: 20_000 });
  await press(page, 'F11');
  await expectScreen(page, 'features');
});

test('TallyVault: books are ciphertext in IndexedDB, locked after a reload, opened with the password', async ({
  page,
}) => {
  await openTally(page);
  const { companyId, vouchers } = await seedSample(page, { name: 'Vault Garments' });

  await press(page, 'Alt+K');
  await press(page, 'v');
  await expectScreen(page, 'security.vault');
  await expect(page.getByTestId('t-vault-new')).toBeFocused();
  await enter(page, 'vault-pass-1');
  await enter(page, 'vault-pass-1');
  await expect(confirmBox(page)).toContainText(/Accept ?\?/);
  await press(page, 'y');
  await expect(page.getByTestId('t-message')).toContainText('TallyVault is on', { timeout: 30_000 });

  // Everything this company keeps in IndexedDB (rows on their own and 500-row blocks) is ciphertext.
  const raw = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('tally-books:local');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const values = await new Promise<unknown[]>((resolve, reject) => {
      const req = db.transaction('records', 'readonly').objectStore('records').getAll();
      req.onsuccess = () => resolve(req.result as unknown[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    // Blocks hold their rows as one JSON string: unpack them so every row is checked.
    const rows = values.flatMap((v) => {
      const json = (v as { json?: unknown }).json;
      return typeof json === 'string' ? (JSON.parse(json) as unknown[]) : [v];
    });
    return JSON.stringify(rows);
  });
  expect(raw).toContain('"ct"');
  expect(raw).not.toContain('Vault Garments');
  expect(raw).not.toContain('Sundry Debtors');

  // Reload: the company is locked; the start asks for its TallyVault password.
  await page.reload();
  await waitReady(page);
  const dialog = page.getByRole('dialog', { name: 'TallyVault' });
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('t-vault-company')).toContainText('Encrypted Company');
  await enter(page, 'not-the-password');
  await expect(page.getByTestId('t-vault-error')).toHaveText('Invalid TallyVault password.', {
    timeout: 20_000,
  });
  await press(page, 'Esc');
  await expect(dialog).toHaveCount(0);
  expect(await hook(page, (h, id) => Boolean(h.store.get(id)), companyId)).toBe(false);

  // Select Company lists it as encrypted; Enter asks for the password and opens it.
  await press(page, 'F3');
  await expectScreen(page, 'company.select');
  const row = page.locator(`[data-testid="t-company-row"][data-company-id="${companyId}"]`);
  await expect(row).toContainText('Encrypted Company');
  await expect(row).toContainText('TallyVault');
  await row.click();
  await expect(dialog).toBeVisible();
  await enter(page, 'vault-pass-1');
  await expect(page.locator('.t-gw-company.is-open')).toContainText('Vault Garments', { timeout: 30_000 });
  expect(await hook(page, (h, id) => h.store.list(id, 'voucher').length, companyId)).toBe(vouchers);

  // Reports work as before (memory is plain).
  await press(page, 'Alt+G');
  await typeText(page, 'trial balance');
  await press(page, 'Enter');
  await expectScreen(page, 'report.trial-balance');
});
