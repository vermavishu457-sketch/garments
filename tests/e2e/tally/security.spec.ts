/**
 * Sign-out wipes this browser's copy of the cloud books (review-security).
 *
 * POST /auth/signout answers a signed-in user with lib/tally/signout.ts → forgetBooksHtml:
 * it deletes `tally-books:<user id>` and goes home. The page is served here on the
 * harness origin (route interception) so it sees the same IndexedDB as the app.
 */
import { expect, test, type Page } from '@playwright/test';
import { CHUNK_PREFIX } from '../../../lib/tally/store/idb';
import { forgetBooksHtml } from '../../../lib/tally/signout';
import { openTally } from './support';

const UID = '11111111-2222-4333-8444-555555555555';
const CLOUD_DB = `tally-books:${UID}`;
const SIGNOUT = '/__test-signout';
const HOME = '/__test-home';

type Raw = { id: string; dirty: 0 | 1 };

/** A books database as lib/tally/store/idb.ts writes it: rows on their own plus one chunk. */
async function makeDb(page: Page, name: string, journal: Raw[], chunk: Raw[]): Promise<void> {
  await page.evaluate(
    async ([name, journal, chunk, prefix]) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(name, 1);
        req.onupgradeneeded = () => {
          req.result.createObjectStore('records', { keyPath: 'id' });
          req.result.createObjectStore('meta', { keyPath: 'key' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction('records', 'readwrite');
      const store = tx.objectStore('records');
      for (const r of journal)
        store.put({ ...r, companyId: 'c', kind: 'ledger', data: { name: r.id }, deleted: false });
      if (chunk.length)
        store.put({
          id: `${prefix}000000`,
          json: JSON.stringify(chunk.map((r) => ({ ...r, data: { name: r.id } }))),
        });
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    },
    [name, journal, chunk, CHUNK_PREFIX] as const,
  );
}

const dbNames = (page: Page) =>
  page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name ?? ''));

test.beforeEach(async ({ page }) => {
  await page.route(`**${SIGNOUT}`, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: forgetBooksHtml(UID, HOME) }),
  );
  await page.route(`**${HOME}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><title>Home</title><p>home</p>',
    }),
  );
  await page.goto(HOME);
});

test('sign-out deletes the cloud copy of the books and keeps local-mode books', async ({ page }) => {
  await makeDb(page, CLOUD_DB, [{ id: 'a', dirty: 0 }], [{ id: 'b', dirty: 0 }]);
  await makeDb(page, 'tally-books:local', [{ id: 'l', dirty: 1 }], []);
  await page.goto(SIGNOUT);
  await expect(page).toHaveURL(new RegExp(HOME));
  await expect.poll(() => dbNames(page)).not.toContain(CLOUD_DB);
  expect(await dbNames(page)).toContain('tally-books:local');
});

test('unsaved changes are never dropped silently: Cancel keeps the copy, OK deletes it', async ({ page }) => {
  // The dirty row lives inside a chunk; a saved copy on its own wins for 'a'.
  await makeDb(
    page,
    CLOUD_DB,
    [{ id: 'a', dirty: 0 }],
    [
      { id: 'a', dirty: 1 },
      { id: 'b', dirty: 1 },
    ],
  );
  let message = '';
  page.once('dialog', (d) => {
    message = d.message();
    void d.dismiss();
  });
  await page.goto(SIGNOUT);
  await expect(page).toHaveURL(new RegExp(HOME));
  expect(message).toContain('1 change(s) in Accounts are not saved');
  expect(await dbNames(page)).toContain(CLOUD_DB);

  page.once('dialog', (d) => void d.accept());
  await page.goto(SIGNOUT);
  await expect(page).toHaveURL(new RegExp(HOME));
  await expect.poll(() => dbNames(page)).not.toContain(CLOUD_DB);
});

test('nothing stored: goes straight home without creating a database', async ({ page }) => {
  await page.goto(SIGNOUT);
  await expect(page).toHaveURL(new RegExp(HOME));
  expect(await dbNames(page)).not.toContain(CLOUD_DB);
});

test('an open Accounts tab lets go of its database when another page deletes it', async ({
  page,
  context,
}) => {
  const app = await context.newPage();
  await openTally(app);
  const outcome = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const req = indexedDB.deleteDatabase('tally-books:local');
        req.onsuccess = () => resolve('deleted');
        req.onerror = () => resolve('error');
        setTimeout(() => resolve('blocked'), 5000);
      }),
  );
  expect(outcome).toBe('deleted');
  await app.close();
});
