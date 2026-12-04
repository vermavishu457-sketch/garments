/**
 * Company screens: create / alter / select / shut / delete from the keyboard,
 * persistence in IndexedDB, live updates between tabs, the sample company.
 */
import { expect, test, type Page } from '@playwright/test';
import {
  confirmBox,
  createCompanyViaUI,
  expectScreen,
  expectTitle,
  openTally,
  press,
  SAMPLE_COMPANY_NAME,
  waitReady,
} from './support';

type Hook = {
  store: {
    companies(): {
      id: string;
      data: {
        name: string;
        mailingName: string;
        pincode: string;
        state: string;
        gstin: string;
        features: { billWise: boolean };
      };
    }[];
    list(companyId: string, kind: string): unknown[];
    flushed(): Promise<void>;
  };
  app: { companyId: string | null };
};

const companies = (page: Page) =>
  page.evaluate(() => (window as unknown as { __tally: Hook }).__tally.store.companies().map((c) => c.data));
const openCompanyId = (page: Page) =>
  page.evaluate(() => (window as unknown as { __tally: Hook }).__tally.app.companyId);

test.describe('company', () => {
  test('create, alter and select companies with the keyboard', async ({ page }) => {
    await openTally(page);
    await expect(page.locator('.t-gw-company')).toHaveCount(0);

    // Alt+K → Create: Company Creation form, cursor on Company Name.
    await press(page, 'Alt+K');
    await press(page, 'c');
    await expectScreen(page, 'company.create');
    await expectTitle(page, 'Company Creation');
    const name = page.getByTestId('t-company-name');
    await expect(name).toBeFocused();
    await page.keyboard.type('Kiran Knitwear');
    await press(page, 'Enter');
    // Mailing Name follows the company name until it is typed over.
    await expect(page.getByTestId('t-company-mailing')).toBeFocused();
    await expect(page.getByTestId('t-company-mailing')).toHaveValue('Kiran Knitwear');
    await press(page, 'Enter');
    await page.keyboard.type('Plot 7, MIDC');
    await press(page, 'Enter');
    await page.keyboard.type('Tiruppur Road');
    await press(page, 'Enter');
    await press(page, 'Enter'); // empty address line → State
    await expect(page.getByTestId('t-company-state')).toBeFocused();
    await page.keyboard.type('tamil');
    await press(page, 'Enter');
    await expect(page.getByTestId('t-company-state')).toHaveValue('Tamil Nadu');
    await expect(page.getByTestId('t-company-country')).toBeFocused();
    await press(page, 'Enter');
    await page.keyboard.type('641603');
    // GSTIN must match the state (33 = Tamil Nadu).
    await page.getByTestId('t-company-gstin').fill('27AAPFK1234L1Z5');
    await press(page, 'Ctrl+A');
    await expect(page.getByTestId('t-message')).toContainText('must begin with 33');
    await expect(page.getByTestId('t-company-gstin')).toBeFocused();
    await page.getByTestId('t-company-gstin').fill('33AAPFK1234L1Z5');
    await press(page, 'Ctrl+A');

    // Accepting opens Company Features with "Company created successfully."
    await expectScreen(page, 'features');
    await expect(page.getByTestId('t-screen')).toContainText('Company created successfully.');
    await press(page, 'Ctrl+A');
    await expect(page.getByTestId('t-gateway')).toBeVisible();
    await expect(page.locator('.t-gw-company.is-open')).toContainText('Kiran Knitwear');
    let all = await companies(page);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      name: 'Kiran Knitwear',
      mailingName: 'Kiran Knitwear',
      state: 'Tamil Nadu',
      pincode: '641603',
      gstin: '33AAPFK1234L1Z5',
    });

    // Alt+K → Alter: change the mailing name.
    await press(page, 'Alt+K');
    await press(page, 'a');
    await expectScreen(page, 'company.alter');
    await expectTitle(page, 'Company Alteration');
    await expect(page.getByTestId('t-company-name')).toHaveValue('Kiran Knitwear');
    await press(page, 'Enter');
    await expect(page.getByTestId('t-company-mailing')).toBeFocused();
    await page.getByTestId('t-company-mailing').fill('Kiran Knitwear Pvt. Ltd.');
    await press(page, 'Ctrl+A');
    await expect(page.getByTestId('t-gateway')).toBeVisible();
    all = await companies(page);
    expect(all[0]!.mailingName).toBe('Kiran Knitwear Pvt. Ltd.');

    // A second company, then F3 → type to filter → Enter opens it.
    await createCompanyViaUI(page, 'Second Apparels');
    expect(await companies(page)).toHaveLength(2);
    await press(page, 'F3');
    await expectScreen(page, 'company.select');
    await expectTitle(page, 'Select Company');
    await expect(page.getByTestId('t-company-row')).toHaveCount(2);
    await page.keyboard.type('kir');
    await expect(page.getByTestId('t-company-row')).toHaveCount(1);
    await expect(page.locator('[data-testid="t-company-row"].is-active')).toContainText('Kiran Knitwear');
    await press(page, 'Enter');
    await expect(page.getByTestId('t-gateway')).toBeVisible();
    await expect(page.locator('.t-gw-company.is-open')).toContainText('Kiran Knitwear');

    // Duplicate names are refused.
    await press(page, 'Alt+K');
    await press(page, 'c');
    // Wait for the form: keys typed before it mounts would land on the Gateway.
    await expect(page.getByTestId('t-company-name')).toBeFocused();
    await page.keyboard.type('second apparels');
    await press(page, 'Ctrl+A');
    await expect(page.getByTestId('t-message')).toContainText('already exists');
    await expectScreen(page, 'company.create');
    // SPEC §6.3: the first Esc removes the typed name; on the changed form the next Esc
    // asks "Quit ?"; Yes leaves without saving.
    await press(page, 'Esc');
    await expect(page.getByTestId('t-company-name')).toHaveValue('');
    await press(page, 'Esc');
    await expect(confirmBox(page)).toBeVisible();
    await press(page, 'y');
    await expect(page.getByTestId('t-gateway')).toBeVisible();
    expect(await companies(page)).toHaveLength(2);
  });

  test('select company works with the mouse too', async ({ page }) => {
    await openTally(page);
    await createCompanyViaUI(page, 'Alpha Garments');
    await createCompanyViaUI(page, 'Beta Garments');
    await press(page, 'F3');
    await page.locator('[data-testid="t-company-row"]', { hasText: 'Alpha Garments' }).click();
    await expect(page.locator('.t-gw-company.is-open')).toContainText('Alpha Garments');
  });

  test('shut (Ctrl+F3) and delete (Alt+D) a company', async ({ page }) => {
    await openTally(page);
    await createCompanyViaUI(page, 'Temporary Traders');
    await createCompanyViaUI(page, 'Keeper Exports');

    // Shut: no company open any more, the data stays.
    await press(page, 'Ctrl+F3');
    await expect(page.locator('.t-gw-company.is-open')).toHaveCount(0);
    expect(await openCompanyId(page)).toBeNull();
    expect(await companies(page)).toHaveLength(2);

    // Open it again and delete it from Company Alteration.
    await press(page, 'F3');
    await page.keyboard.type('temporary');
    await press(page, 'Enter');
    await expect(page.locator('.t-gw-company.is-open')).toContainText('Temporary Traders');
    await press(page, 'Alt+K');
    await press(page, 'a');
    await expectScreen(page, 'company.alter');
    await press(page, 'Alt+D');
    await expect(confirmBox(page)).toBeVisible();
    await press(page, 'n');
    await expectScreen(page, 'company.alter');
    await press(page, 'Alt+D');
    await press(page, 'y');
    await expect(page.getByTestId('t-gateway')).toBeVisible();
    const left = await companies(page);
    expect(left.map((c) => c.name)).toEqual(['Keeper Exports']);
    expect(await openCompanyId(page)).toBeNull();
  });

  test('books survive a reload (IndexedDB)', async ({ page }) => {
    await openTally(page);
    await createCompanyViaUI(page, 'Persistent Prints');
    await page.evaluate(() => (window as unknown as { __tally: Hook }).__tally.store.flushed());
    await page.reload();
    await waitReady(page);
    await expect(page.locator('.t-gw-company.is-open')).toContainText('Persistent Prints');
    expect((await companies(page)).map((c) => c.name)).toEqual(['Persistent Prints']);
  });

  test('two tabs see each other’s changes', async ({ page, context }) => {
    await openTally(page);
    const other = await context.newPage();
    await openTally(other);
    await expect(other.locator('.t-gw-company')).toHaveCount(0);

    await createCompanyViaUI(page, 'Shared Tab Textiles');
    await expect(other.locator('.t-gw-company')).toContainText('Shared Tab Textiles');
    await expect.poll(() => companies(other)).toHaveLength(1);

    // And back: the other tab alters it, the first tab sees the new mailing name.
    await press(other, 'F3');
    await press(other, 'Enter');
    await press(other, 'Alt+K');
    await press(other, 'a');
    await expectScreen(other, 'company.alter');
    await press(other, 'Enter');
    await other.getByTestId('t-company-mailing').fill('Shared Tab Textiles LLP');
    await press(other, 'Ctrl+A');
    await expect.poll(async () => (await companies(page))[0]?.mailingName).toBe('Shared Tab Textiles LLP');
  });

  test('conflicts from a save are shown and resolved from the keyboard', async ({ page }) => {
    await openTally(page);
    await createCompanyViaUI(page, 'Conflict Cottons');
    // Pretend a cloud save reported two rows changed on another computer.
    await page.evaluate(() => {
      type Row = { id: string; companyId: string; kind: string; data: Record<string, unknown> };
      const h = (
        window as unknown as {
          __tally: {
            app: { companyId: string };
            store: { list(c: string, k: string): Row[] };
            sync: { status: { conflicts: unknown[] }; resolve(c: unknown, k: string): void };
          };
        }
      ).__tally;
      const ledgers = h.store.list(h.app.companyId, 'ledger');
      const cash = ledgers.find((l) => l.data.name === 'Cash')!;
      const pl = ledgers.find((l) => l.data.name === 'Profit & Loss A/c')!;
      const theirs = (r: Row, name: string) => ({
        id: r.id,
        company_id: r.companyId,
        kind: r.kind,
        data: { ...r.data, name },
        deleted: false,
        seq: 42,
        updated_at: new Date().toISOString(),
      });
      h.sync.status.conflicts = [theirs(cash, 'Cash (their version)'), theirs(pl, 'P&L (their version)')];
      // Any status change notifies the UI; resolving an unknown row is a harmless way to emit one.
      h.sync.resolve({ id: 'none', seq: 0 }, 'mine');
    });
    const box = page.getByTestId('t-conflicts');
    await expect(box).toBeVisible();
    await expect(page.getByTestId('t-conflict-row')).toHaveCount(2);
    await expect(page.getByTestId('t-conflict-row').first()).toContainText('changed on another computer');
    await expect(page.getByTestId('t-conflict-row').first()).toContainText('Ledger');
    // T on the first row takes their version; Alt+M keeps mine for the rest.
    await press(page, 't');
    await expect(page.getByTestId('t-conflict-row')).toHaveCount(1);
    await press(page, 'Alt+M');
    await expect(box).toBeHidden();
    const names = await page.evaluate(() => {
      const h = (
        window as unknown as {
          __tally: {
            app: { companyId: string };
            store: { list(c: string, k: string): { data: { name: string } }[] };
          };
        }
      ).__tally;
      return h.store
        .list(h.app.companyId, 'ledger')
        .map((l) => l.data.name)
        .sort();
    });
    expect(names).toEqual(['Cash (their version)', 'Profit & Loss A/c']);
  });

  test('load the sample company (Alt+S on Select Company, Gateway menu)', async ({ page }) => {
    await openTally(page);
    await press(page, 'F3');
    await expectScreen(page, 'company.select');
    await press(page, 'Alt+S');
    await expect(page.getByTestId('t-gateway')).toBeVisible();
    await expect(page.locator('.t-gw-company.is-open')).toContainText(SAMPLE_COMPANY_NAME);
    const counts = await page.evaluate(() => {
      const h = (window as unknown as { __tally: Hook }).__tally;
      const id = h.app.companyId!;
      return { vouchers: h.store.list(id, 'voucher').length, ledgers: h.store.list(id, 'ledger').length };
    });
    expect(counts.vouchers).toBe(300);
    expect(counts.ledgers).toBeGreaterThanOrEqual(40);

    // From the Gateway's no-company menu (after Shut) a second copy gets a new name.
    await press(page, 'Ctrl+F3');
    await page.getByTestId('t-gateway-menu').getByText('Load Sample Company').click();
    await expect(page.locator('.t-gw-company.is-open')).toContainText(`${SAMPLE_COMPANY_NAME} (2)`);
  });
});
