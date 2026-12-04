/**
 * Offline-first persistence of the books (/admin/tally, local mode):
 *
 *  · company, ledgers and vouchers entered from the keyboard live in IndexedDB
 *    `tally-books:local` and survive a reload and a full browser restart
 *    (persistent profile in a temp dir);
 *  · two tabs of the same profile see each other's changes without a reload
 *    (BroadcastChannel), including the Save counter;
 *  · going offline keeps everything working and shows "Offline" in the status bar;
 *  · the boot screen ("Opening books…") shows while the local copy opens;
 *  · the Save counter counts changed records and resets on Save.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts persistence
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  createCompanyViaUI,
  expectScreen,
  listPopup,
  message,
  openTally,
  press,
  seedSample,
  TALLY_URL,
  typeText,
  waitReady,
  withTally,
} from './support';

const DB_NAME = 'tally-books:local';

/* ----------------------------------------------------------------- helpers */

/** Visible element by test id (screens lower in the stack stay mounted but hidden). */
function vis(page: Page, testId: string) {
  return page.locator(`[data-testid="${testId}"]:visible`);
}

async function focusedId(page: Page): Promise<string | null> {
  return page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid ?? null);
}

type Snapshot = {
  size: number;
  dirty: number;
  companies: string[];
  openCompany: string | null;
  ledgers: string[];
  vouchers: { id: string; narration: string; total: number }[];
};

/** What the store holds right now (via the dev hook). */
async function snapshot(page: Page): Promise<Snapshot> {
  return withTally(page, (t) => {
    const cid = t.app.companyId;
    const vouchers = cid
      ? (t.store.list(cid, 'voucher') as unknown as {
          id: string;
          data: { narration?: string; ledgerEntries: { amount: number }[] };
        }[])
      : [];
    return {
      size: t.store.size(),
      dirty: t.store.dirtyCount(),
      companies: t.store.companies().map((c) => c.data.name),
      openCompany: cid ? ((t.store.get(cid)?.data.name as string | undefined) ?? null) : null,
      ledgers: cid
        ? t.store
            .list(cid, 'ledger')
            .map((l) => String(l.data.name))
            .sort()
        : [],
      vouchers: vouchers
        .map((v) => ({
          id: v.id,
          narration: v.data.narration ?? '',
          total:
            Math.round(
              v.data.ledgerEntries.filter((e) => e.amount > 0).reduce((s, e) => s + e.amount, 0) * 100,
            ) / 100,
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    };
  });
}

async function flushed(page: Page) {
  await withTally(page, (t) => t.store.flushed());
}

/** Trial Balance totals of the open company for the current period (engine, via the dev hook). */
async function trialTotals(page: Page): Promise<{ totalDebit: number; totalCredit: number }> {
  return withTally(page, (t) => {
    const h = t as unknown as {
      app: { companyId: string; period: { from: string; to: string } };
      engine: {
        getBooks(s: unknown, c: string): unknown;
        trialBalance(b: unknown, f: string, to: string): { totalDebit: number; totalCredit: number };
      };
      store: unknown;
    };
    const r = h.engine.trialBalance(
      h.engine.getBooks(h.store, h.app.companyId),
      h.app.period.from,
      h.app.period.to,
    );
    return { totalDebit: r.totalDebit, totalCredit: r.totalCredit };
  });
}

/**
 * Raw look into IndexedDB, bypassing the app: database names, record count, dirty
 * count, one row. Big books are stored partly as "chunk" values holding many rows
 * as JSON (lib/tally/store/idb.ts); rows stored on their own win over chunk copies.
 */
async function rawIdb(page: Page, probeId?: string) {
  return page.evaluate(
    async ([name, id]) => {
      const names = (await indexedDB.databases()).map((d) => d.name ?? '');
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(name);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      try {
        const stores = [...db.objectStoreNames];
        type Row = { id: string; kind: string; dirty: number; deleted: boolean; data: { name?: string } };
        const tx = db.transaction('records', 'readonly');
        const values = await new Promise<unknown[]>((resolve, reject) => {
          const req = tx.objectStore('records').getAll();
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        const isChunk = (v: unknown): v is { json: string } =>
          typeof (v as { json?: unknown }).json === 'string';
        const rows = new Map<string, Row>();
        for (const v of values)
          if (isChunk(v)) for (const r of JSON.parse(v.json) as Row[]) rows.set(r.id, r);
        for (const v of values) if (!isChunk(v)) rows.set((v as Row).id, v as Row);
        const all = [...rows.values()];
        const probe = id ? (rows.get(id) ?? null) : null;
        return {
          names,
          stores,
          count: all.length,
          dirty: all.filter((r) => r.dirty).length,
          kinds: [...new Set(all.map((r) => r.kind))].sort(),
          probe: probe
            ? { kind: probe.kind, dirty: probe.dirty, deleted: probe.deleted, name: probe.data.name ?? null }
            : null,
        };
      } finally {
        db.close();
      }
    },
    [DB_NAME, probeId ?? ''] as const,
  );
}

/** The Save slot's pending-changes badge (absent when everything is saved). */
function saveCount(page: Page) {
  return page.getByTestId('t-save-count');
}

async function expectSaveCount(page: Page, n: number) {
  if (n === 0) await expect(saveCount(page)).toHaveCount(0);
  else await expect(saveCount(page)).toHaveText(String(n));
}

/** Gateway → Create → Ledger, name + group from the keyboard, Ctrl+A; back to the Gateway. */
async function createLedgerViaUI(page: Page, name: string, group: string) {
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  await press(page, 'c');
  await expectScreen(page, 'masters.create');
  await press(page, 'l');
  await expectScreen(page, 'ledger.create');
  await expect(vis(page, 't-ledger-name')).toBeFocused();
  await typeText(page, name);
  await press(page, 'Enter');
  await expect(vis(page, 't-ledger-alias')).toBeFocused();
  await press(page, 'Enter');
  await expect(vis(page, 't-ledger-under')).toBeFocused();
  await expect(listPopup(page)).toContainText('List of Groups');
  await typeText(page, group);
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText(`Ledger "${name}" created`);
  await expect(vis(page, 't-ledger-name')).toHaveValue('');
  await press(page, 'Esc'); // empty form → back to the Create menu
  await expectScreen(page, 'masters.create');
  await press(page, 'Esc');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
}

/** Gateway → Vouchers → F6 Receipt: Cash ← <ledger> for <amount>, narration, Ctrl+A; back to the Gateway. */
async function createReceiptViaUI(page: Page, ledger: string, amount: string, narration: string) {
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  await press(page, 'v');
  await expect(page.locator('[data-testid="t-screen"] [data-testid="t-vch"]')).toBeVisible();
  await press(page, 'F6');
  await expect(vis(page, 't-vch-type')).toHaveText('Receipt');
  await expect.poll(() => focusedId(page)).toBe('t-vch-account');
  await typeText(page, 'Cash');
  await press(page, 'Enter');
  await expect.poll(() => focusedId(page)).toBe('t-vch-ledger-lines-0');
  await typeText(page, ledger);
  await press(page, 'Enter');
  await expect.poll(() => focusedId(page)).toBe('t-vch-amount-lines-0');
  await page.waitForTimeout(60); // amount fields select their text on the next frame
  await typeText(page, amount);
  await press(page, 'Enter');
  await expect.poll(() => focusedId(page)).toBe('t-vch-ledger-lines-1');
  await press(page, 'Enter'); // End of List
  await expect.poll(() => focusedId(page)).toBe('t-vch-narration');
  await typeText(page, narration);
  await press(page, 'Ctrl+A');
  // A fresh Receipt opens after saving.
  await expect.poll(() => focusedId(page)).toBe('t-vch-account');
  await press(page, 'Esc');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
}

/* ------------------------------------------------------------------- tests */

test.describe('persistence and live sync between tabs (local mode)', () => {
  test.describe.configure({ timeout: 180_000 });

  test('company, ledger and voucher entered from the keyboard survive a reload (IndexedDB tally-books:local)', async ({
    page,
  }) => {
    await openTally(page);
    await createCompanyViaUI(page, 'Persistent Prints');
    await createLedgerViaUI(page, 'Commission Received', 'Indirect Inc');
    await createReceiptViaUI(page, 'Commission Received', '1500', 'Commission for November');

    const before = await snapshot(page);
    expect(before.openCompany).toBe('Persistent Prints');
    expect(before.ledgers).toContain('Commission Received');
    expect(before.vouchers).toHaveLength(1);
    expect(before.vouchers[0]).toMatchObject({ narration: 'Commission for November', total: 1500 });
    // Nothing saved yet: every record entered is pending, and the badge says so.
    expect(before.dirty).toBe(before.size);
    await expectSaveCount(page, before.dirty);

    // The local copy is the namespaced IndexedDB database, holding exactly what the app shows.
    await flushed(page);
    const raw = await rawIdb(page, before.vouchers[0]!.id);
    expect(raw.names).toContain(DB_NAME);
    expect(raw.stores.sort()).toEqual(['meta', 'records']);
    expect(raw.count).toBe(before.size);
    expect(raw.dirty).toBe(before.dirty);
    expect(raw.kinds).toEqual(
      expect.arrayContaining(['company', 'group', 'ledger', 'voucher', 'voucherType']),
    );
    expect(raw.probe).toMatchObject({ kind: 'voucher', dirty: 1, deleted: false });

    await page.reload();
    await waitReady(page);
    await expect(page.locator('.t-gw-company.is-open')).toContainText('Persistent Prints');
    expect(await snapshot(page)).toEqual(before);
    // Unsaved changes are still unsaved after the reload.
    await expectSaveCount(page, before.dirty);

    // And the screens show them: Day Book lists today's receipt.
    await press(page, 'k');
    await expectScreen(page, 'report.daybook');
    await expect(page.getByTestId('t-screen').last()).toContainText('Commission Received');
    await expect(page.getByTestId('t-screen').last()).toContainText('1,500.00');
  });

  test('the books survive closing and restarting the browser (same profile)', async ({}, testInfo) => {
    // Own temp dir (not test-results/, which a parallel Playwright run may wipe while this browser uses it).
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tally-profile-'));
    const launch = () =>
      chromium.launchPersistentContext(profile, {
        channel: (testInfo.project.use as { channel?: string }).channel ?? 'msedge',
        headless: true,
        baseURL: String(testInfo.project.use.baseURL),
        viewport: { width: 1440, height: 860 },
        locale: 'en-IN',
        timezoneId: 'Asia/Kolkata',
      });
    /** One browser process: open the page, run `fn`, always close the browser. */
    const session = async <T>(fn: (page: Page) => Promise<T>): Promise<T> => {
      const context: BrowserContext = await launch();
      try {
        return await fn(context.pages()[0] ?? (await context.newPage()));
      } finally {
        await context.close();
      }
    };

    try {
      const before = await session(async (page) => {
        await openTally(page);
        await seedSample(page, { name: 'Restart Garments' });
        await createLedgerViaUI(page, 'Restart Ledger', 'Indirect Exp');
        // Save (local mode: "saved on this computer"), then one more unsaved change.
        await press(page, 'Ctrl+S');
        await expect(message(page)).toContainText('Saved on this computer');
        await expectSaveCount(page, 0);
        await withTally(page, (t) => {
          const cid = t.app.companyId!;
          const rent = t.store.list(cid, 'ledger').find((l) => l.data.name === 'Rent')!;
          t.store.putMany([{ ...rent, data: { ...rent.data, name: 'Rent (Godown)' } }]);
        });
        await expectSaveCount(page, 1);
        await flushed(page);
        return { snap: await snapshot(page), tb: await trialTotals(page) };
      });

      // A brand-new browser process on the same profile directory.
      await session(async (page) => {
        await page.goto(TALLY_URL, { waitUntil: 'commit' });
        await waitReady(page);
        await expect(page.locator('.t-gw-company.is-open')).toContainText('Restart Garments');
        const after = await snapshot(page);
        expect(after).toEqual(before.snap);
        expect(after.ledgers).toEqual(expect.arrayContaining(['Restart Ledger', 'Rent (Godown)']));
        expect(after.vouchers.length).toBe(300);
        await expectSaveCount(page, 1);
        const tb = await trialTotals(page);
        expect(tb).toEqual(before.tb);
        expect(tb.totalDebit).toBe(tb.totalCredit);
      });
    } finally {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });

  test('two tabs of the same profile see each other’s changes without a reload', async ({ context }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    await openTally(a);
    await openTally(b);
    const { companyId, records } = await seedSample(a, { name: 'Twin Tab Traders' });

    // Tab B received the company through the BroadcastChannel; it can open it straight away.
    await expect(b.locator('.t-gw-company')).toContainText('Twin Tab Traders');
    await withTally(b, (t, id: string) => t.selectCompany(id), companyId);
    await expect(b.locator('.t-gw-company.is-open')).toContainText('Twin Tab Traders');
    // Unsaved changes made in A count as unsaved in B too.
    await expectSaveCount(b, records);

    // A saves → both badges clear.
    await press(a, 'Ctrl+S');
    await expectSaveCount(a, 0);
    await expectSaveCount(b, 0);

    // A creates a ledger from the keyboard → B lists it.
    await createLedgerViaUI(a, 'Tab A Ledger', 'Sundry Cred');
    await expect.poll(async () => (await snapshot(b)).ledgers).toContain('Tab A Ledger');
    await expectSaveCount(b, 1);

    // B renames the company and deletes a voucher → A's Gateway and store follow.
    const victim = (await snapshot(b)).vouchers[0]!.id;
    await withTally(
      b,
      (t, arg: { companyId: string; victim: string }) => {
        const c = t.store.get(arg.companyId)!;
        t.store.putMany([{ ...c, data: { ...c.data, name: 'Twin Tab Traders LLP' } }]);
        t.store.remove(arg.victim);
      },
      { companyId, victim },
    );
    await expect(a.locator('.t-gw-company.is-open')).toContainText('Twin Tab Traders LLP');
    await expect.poll(async () => (await snapshot(a)).vouchers.length).toBe(299);
    await expect.poll(async () => (await snapshot(a)).vouchers.some((v) => v.id === victim)).toBe(false);
    await expectSaveCount(a, 3);

    // Both tabs agree on everything, and a third tab opened now starts from the same copy.
    await expect.poll(async () => JSON.stringify(await snapshot(a))).toBe(JSON.stringify(await snapshot(b)));
    const c = await context.newPage();
    await openTally(c);
    await expect(c.locator('.t-gw-company.is-open')).toContainText('Twin Tab Traders LLP');
    expect(await snapshot(c)).toEqual(await snapshot(a));

    // Saving in B clears A's badge too.
    await b.bringToFront();
    await press(b, 'Ctrl+S');
    await expectSaveCount(b, 0);
    await expectSaveCount(a, 0);
    await expectSaveCount(c, 0);
  });

  test('offline: everything keeps working and the status bar says Offline', async ({ page, context }) => {
    await openTally(page);
    await seedSample(page, { name: 'Offline Overalls' });
    const sync = page.getByTestId('t-sync');
    await expect(sync).toContainText('Local mode');

    await context.setOffline(true);
    await expect(sync).toContainText('Offline');
    await expect(sync.locator('.t-sync-dot')).toHaveClass(/is-offline/);

    // Masters, vouchers and Save all work without a network.
    await createLedgerViaUI(page, 'Offline Income', 'Indirect Inc');
    await createReceiptViaUI(page, 'Offline Income', '2500', 'Entered while offline');
    const offline = await snapshot(page);
    expect(offline.ledgers).toContain('Offline Income');
    expect(offline.vouchers.some((v) => v.narration === 'Entered while offline')).toBe(true);
    await press(page, 'Ctrl+S');
    await expect(message(page)).toContainText('Saved on this computer');
    await expectSaveCount(page, 0);
    await expect(sync).toContainText('Offline');

    await context.setOffline(false);
    await expect(sync).toContainText('Local mode');
    await expect(sync.locator('.t-sync-dot')).not.toHaveClass(/is-offline/);

    await flushed(page);
    await page.reload();
    await waitReady(page);
    const back = await snapshot(page);
    expect(back).toEqual({ ...offline, dirty: 0 });
    await expectSaveCount(page, 0);
  });

  test('the boot screen shows while the local copy opens', async ({ page }) => {
    // Record every boot screen the app renders (it can be gone within a frame on a fast machine).
    await page.addInitScript(() => {
      const w = window as unknown as { __boot: string[] };
      w.__boot = [];
      new MutationObserver(() => {
        const el = document.querySelector('[data-testid="t-boot"]');
        if (el) {
          const text = el.textContent ?? '';
          if (w.__boot[w.__boot.length - 1] !== text) w.__boot.push(text);
        }
      }).observe(document, { childList: true, subtree: true, characterData: true });
    });
    await openTally(page);
    const boot = () => page.evaluate(() => (window as unknown as { __boot: string[] }).__boot);
    expect(await boot()).toEqual([expect.stringMatching(/Accounts.*Opening books…/)]);
    await expect(page.getByTestId('t-boot')).toHaveCount(0);

    // With 5,000 vouchers in the local copy it shows again on the next start, then the Gateway.
    await seedSample(page, { vouchers: 5000, name: 'Boot Bulk Mills' });
    await page.reload();
    await waitReady(page);
    expect((await boot()).some((t) => t.includes('Opening books…'))).toBe(true);
    await expect(page.getByTestId('t-boot')).toHaveCount(0);
    await expect(page.locator('.t-gw-company.is-open')).toContainText('Boot Bulk Mills');
    expect((await snapshot(page)).vouchers.length).toBe(5000);
  });

  test('Save counter counts changed records and resets on Save (local mode)', async ({ page }) => {
    await openTally(page);
    await expectSaveCount(page, 0);
    const { records } = await seedSample(page, { name: 'Counter Cloth Co' });
    await expectSaveCount(page, records);

    // Ctrl+S: saved on this computer, badge gone, IndexedDB rows clean.
    await press(page, 'Ctrl+S');
    await expect(message(page)).toContainText('Saved on this computer');
    await expectSaveCount(page, 0);
    await flushed(page);
    expect((await rawIdb(page)).dirty).toBe(0);

    // A new ledger counts once.
    await createLedgerViaUI(page, 'Counter Ledger', 'Indirect Exp');
    await expectSaveCount(page, 1);
    // Altering the same record again still counts once; another record makes two.
    await withTally(page, (t) => {
      const cid = t.app.companyId!;
      const mine = t.store.list(cid, 'ledger').find((l) => l.data.name === 'Counter Ledger')!;
      t.store.putMany([{ ...mine, data: { ...mine.data, name: 'Counter Ledger 2' } }]);
      t.store.putMany([{ ...mine, data: { ...mine.data, name: 'Counter Ledger 3' } }]);
    });
    await expectSaveCount(page, 1);
    await withTally(page, (t) => {
      const cid = t.app.companyId!;
      t.store.remove(t.store.list(cid, 'voucher')[0]!.id);
    });
    await expectSaveCount(page, 2);
    await expect(page.getByTestId('t-save')).toHaveClass(/has-changes/);

    // Pending changes survive a reload with the same count.
    await flushed(page);
    await page.reload();
    await waitReady(page);
    await expectSaveCount(page, 2);

    // The mouse works too: click Save.
    await page.getByTestId('t-save').click();
    await expect(message(page)).toContainText('Saved on this computer');
    await expectSaveCount(page, 0);
    await expect(page.getByTestId('t-save')).not.toHaveClass(/has-changes/);
    await flushed(page);
    expect((await rawIdb(page)).dirty).toBe(0);

    // …and the clean state survives a reload.
    await page.reload();
    await waitReady(page);
    await expectSaveCount(page, 0);
    expect((await snapshot(page)).ledgers).toContain('Counter Ledger 3');
  });
});
