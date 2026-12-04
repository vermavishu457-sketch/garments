/**
 * Shared helpers for the /admin/tally end-to-end tests (tests/e2e/tally/*.spec.ts).
 *
 *   import { openTally, seedSample, press, expectTitle, topScreen } from './support';
 *
 *   test('…', async ({ page }) => {
 *     await openTally(page);                     // fresh browser context → empty books
 *     const { companyId } = await seedSample(page); // sample garment company, opened at the Gateway
 *     await press(page, 'Alt+G');
 *     await expectTitle(page, 'Gateway of Tally');
 *   });
 *
 * Every test runs in a fresh browser context, so IndexedDB / localStorage start
 * empty (local mode, no login). The page exposes `window.__tally` in dev builds
 * (see components/tally/TallyApp.tsx → TallyDevHook).
 */
import { expect, type Locator, type Page } from '@playwright/test';
import { SAMPLE_COMPANY_NAME } from '../../../lib/tally/sample';

export { SAMPLE_COMPANY_NAME };

export const TALLY_URL = '/admin/tally';

/** Open /admin/tally and wait until the Gateway and the dev hook are ready. */
export async function openTally(page: Page): Promise<void> {
  // 'commit': don't wait for every dev chunk; the Gateway check below is what matters.
  await page.goto(TALLY_URL, { waitUntil: 'commit' });
  await waitReady(page);
}

/** Wait for the Gateway screen (and the test hook) after a goto / reload. */
export async function waitReady(page: Page): Promise<void> {
  await expect(page.getByTestId('t-gateway')).toBeVisible({ timeout: 180_000 });
  await page.waitForFunction(() => {
    const h = (window as unknown as { __tally?: { sample?: unknown; selectCompany?: unknown } }).__tally;
    return Boolean(h?.sample && h.selectCompany);
  });
}

export interface SeedOptions {
  /** Company name (default "Sample Garments Pvt. Ltd."). */
  name?: string;
  /** Financial year beginning, ISO (default: the FY containing today). */
  fyStart?: string;
  /** Build the large dataset with exactly this many vouchers instead of the ~300-voucher sample. */
  vouchers?: number;
  /** Reload the page after seeding (proves it came back from IndexedDB). Default false. */
  reload?: boolean;
}

/**
 * Put the sample company into the books and open it (Gateway, company selected,
 * current period = its financial year). Returns the company id and record counts.
 */
export async function seedSample(
  page: Page,
  opts: SeedOptions = {},
): Promise<{ companyId: string; name: string; records: number; vouchers: number }> {
  const result = await page.evaluate(async (o) => {
    type Rec = { id: string; kind: string; data: { name?: string; fyStart?: string } };
    const h = (
      window as unknown as {
        __tally: {
          store: { putMany(r: Rec[]): void; flushed(): Promise<void> };
          sample: {
            createSampleCompany(x: { name?: string; fyStart?: string }): Rec[];
            createLargeDataset(n: number, x: { name?: string; fyStart?: string }): Rec[];
          };
        };
      }
    ).__tally;
    const records = o.vouchers
      ? h.sample.createLargeDataset(o.vouchers, { name: o.name, fyStart: o.fyStart })
      : h.sample.createSampleCompany({ name: o.name, fyStart: o.fyStart });
    h.store.putMany(records);
    await h.store.flushed();
    const company = records[0]!;
    const fyStart = company.data.fyStart!;
    const [y, m, d] = fyStart.split('-').map(Number) as [number, number, number];
    const end = new Date(Date.UTC(y + 1, m - 1, d - 1)).toISOString().slice(0, 10);
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const date = today < fyStart ? fyStart : today > end ? end : today;
    let prefs: { companyId?: string; dates?: Record<string, unknown> } = {};
    try {
      prefs = JSON.parse(localStorage.getItem('tally-prefs') ?? '{}');
    } catch {
      prefs = {};
    }
    prefs.companyId = company.id;
    prefs.dates = { ...prefs.dates, [company.id]: { date, from: fyStart, to: end } };
    localStorage.setItem('tally-prefs', JSON.stringify(prefs));
    return {
      companyId: company.id,
      name: company.data.name!,
      records: records.length,
      vouchers: records.filter((r) => r.kind === 'voucher').length,
    };
  }, opts);
  if (opts.reload) {
    await page.reload();
    await waitReady(page);
  } else {
    await selectCompany(page, result.companyId);
  }
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  await expect(page.locator('.t-gw-company.is-open')).toContainText(result.name);
  return result;
}

/** Open a company by id and go to the Gateway (no UI round-trip). */
export async function selectCompany(page: Page, companyId: string | null): Promise<void> {
  await page.evaluate((id) => {
    (window as unknown as { __tally: { selectCompany(id: string | null): void } }).__tally.selectCompany(id);
  }, companyId);
  await expect(page.getByTestId('t-gateway')).toBeVisible();
}

/**
 * Create a company through the UI (Alt+K → Create → name → Ctrl+A → features
 * → Ctrl+A). Ends on the Gateway with the new company open.
 */
export async function createCompanyViaUI(
  page: Page,
  name: string,
  opts: { state?: string; fy?: string } = {},
): Promise<void> {
  await press(page, 'Alt+K');
  await expect(page.getByTestId('t-dropdown')).toBeVisible();
  await press(page, 'c');
  await expectScreen(page, 'company.create');
  const nameInput = page.getByTestId('t-company-name');
  await expect(nameInput).toBeFocused();
  await nameInput.fill(name);
  if (opts.state) {
    const state = page.getByTestId('t-company-state');
    await state.focus();
    await page.keyboard.type(opts.state);
    await press(page, 'Enter');
  }
  if (opts.fy) {
    const fy = page.getByTestId('t-company-fy');
    await fy.focus();
    await fy.fill(opts.fy);
  }
  await press(page, 'Ctrl+A');
  await expectScreen(page, 'features');
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  await expect(page.locator('.t-gw-company.is-open')).toContainText(name);
}

/* ------------------------------------------------------------------ keys --- */

const KEY_NAMES: Record<string, string> = {
  Esc: 'Escape',
  Up: 'ArrowUp',
  Down: 'ArrowDown',
  Left: 'ArrowLeft',
  Right: 'ArrowRight',
  Space: ' ',
  Ctrl: 'Control',
};

/** Press a Tally combo as written in the app ("Alt+K", "Ctrl+A", "F2", "Esc", "Up", "Enter", "c"). */
export async function press(page: Page, combo: string): Promise<void> {
  const parts = combo.split('+');
  const key = parts.pop()!;
  const mods = parts.map((p) => KEY_NAMES[p] ?? p);
  const main = KEY_NAMES[key] ?? key;
  await page.keyboard.press([...mods, main].join('+'));
}

/** Press several combos in order. */
export async function pressAll(page: Page, ...combos: string[]): Promise<void> {
  for (const c of combos) await press(page, c);
}

/** Type text into whatever has focus (character by character, like a user). */
export async function typeText(page: Page, text: string): Promise<void> {
  await page.keyboard.type(text);
}

/* -------------------------------------------------------------- locators --- */

/** The visible (top) screen. */
export function topScreen(page: Page): Locator {
  return page.getByTestId('t-screen');
}

/** The visible screen if it has this screen id. */
export function screenById(page: Page, screen: string): Locator {
  return page.locator(`[data-testid="t-screen"][data-screen="${screen}"]`);
}

export async function expectScreen(page: Page, screen: string): Promise<void> {
  await expect(screenById(page, screen)).toBeVisible();
}

/** Title strip text (left side). */
export function title(page: Page): Locator {
  return page.getByTestId('t-title');
}

export async function expectTitle(page: Page, text: string | RegExp): Promise<void> {
  await expect(title(page)).toHaveText(text);
}

/** Status-line message (notify()). */
export function message(page: Page): Locator {
  return page.getByTestId('t-message');
}

/** The "List of …" popup currently shown. */
export function listPopup(page: Page): Locator {
  return page.getByTestId('t-list');
}

/** Right-side button bar button by its key ("F2", "Alt+D", "Ctrl+A"). */
export function barButton(page: Page, key: string): Locator {
  return page.locator(`[data-testid="t-buttons"] [data-key="${key}"]`);
}

/** Yes/No box (Accept ? / Quit ? / Delete ?). */
export function confirmBox(page: Page): Locator {
  return page.locator('.t-confirm');
}

/** Run a function against window.__tally in the page (dev hook). */
export async function withTally<T, A = undefined>(
  page: Page,
  fn: (tally: TallyHook, arg: A) => T | Promise<T>,
  arg?: A,
): Promise<T> {
  return page.evaluate(
    ([src, a]) => {
      const f = new Function(`return (${src})`)() as (t: unknown, a: unknown) => unknown;
      return f((window as unknown as { __tally: unknown }).__tally, a);
    },
    [fn.toString(), arg] as const,
  ) as Promise<T>;
}

/** Shape of window.__tally as seen from tests (loosely typed: it runs in the page). */
export interface TallyHook {
  store: {
    get(
      id: string,
    ): { id: string; kind: string; companyId: string; data: Record<string, unknown> } | undefined;
    list(companyId: string, kind: string): { id: string; data: Record<string, unknown> }[];
    companies(): { id: string; data: { name: string } }[];
    putMany(records: unknown[]): unknown[];
    remove(id: string): void;
    dirtyCount(): number;
    flushed(): Promise<void>;
    size(): number;
  };
  sync: { save(): Promise<unknown>; pull(): Promise<number> };
  sample: {
    createSampleCompany(opts?: { name?: string; fyStart?: string }): unknown[];
    createLargeDataset(vouchers: number, opts?: { name?: string; fyStart?: string }): unknown[];
  };
  app: { companyId: string | null; date: string; period: { from: string; to: string } };
  selectCompany(id: string | null): void;
}
