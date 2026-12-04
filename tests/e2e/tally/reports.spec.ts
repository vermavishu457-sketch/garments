/**
 * Reports end-to-end on the sample company, checked against the engine
 * (window.__tally.engine) computed in the page:
 *   Balance Sheet / Trial Balance / P&L totals, drill-downs with the cursor kept
 *   on Esc, Day Book (F2, Alt+F2, Enter, detailed), registers, outstandings,
 *   Stock Summary → item → vouchers, GSTR-1 / GSTR-3B, Ratio Analysis, Ctrl+E.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts reports.spec
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { TallyDevHook } from '../../../components/tally/TallyApp';
import { expectScreen, openTally, press, seedSample, typeText } from './support';

test.describe.configure({ timeout: 180_000 });

/** window.__tally with the engine (dev builds always set it). */
type Hook = Required<TallyDevHook>;

/* ------------------------------------------------------------- helpers --- */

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

/** "1,17,17,869.70" / "75,56,176.88 Dr" / "(-)36,113.40" → number ("(-)" and "Cr" negative only when `signed`). */
function num(text: string | null | undefined, signed = false): number {
  const s = (text ?? '').trim();
  const n = Number(s.replace(/[^\d.]/g, '') || 0);
  if (!signed) return s.startsWith('(-)') || s.startsWith('-') ? -n : n;
  return /\(-\)|^-|Cr\b/.test(s) ? -n : n;
}

/** "2026-09-12" → "12-Sep-26" (format.ts formatDate). */
function tallyDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1];
  return `${d}-${mon}-${String(y).slice(2)}`;
}

function screen(page: Page, id: string): Locator {
  return page.locator(`[data-testid="t-screen"][data-screen="${id}"]`);
}

/** The highlighted line of the top screen. */
function active(page: Page): Locator {
  return page.locator('[data-testid="t-screen"] [data-row].is-active');
}

/** An element of the visible screen (screens below it on the stack stay in the DOM, hidden). */
function inTop(page: Page, testId: string): Locator {
  return page.getByTestId('t-screen').getByTestId(testId);
}

async function activeKey(page: Page): Promise<string> {
  await expect(active(page)).toHaveCount(1);
  return (await active(page).getAttribute('data-row')) ?? '';
}

/** Press `key` until the highlighted line contains `text`. */
async function cursorTo(page: Page, text: string | RegExp, key = 'Down', max = 60): Promise<void> {
  for (let i = 0; i < max; i++) {
    const t = (await active(page).count()) ? await active(page).innerText() : '';
    if (typeof text === 'string' ? t.includes(text) : text.test(t)) return;
    await press(page, key);
  }
  await expect(active(page)).toContainText(text);
}

/** Press `key` until the highlighted line is the one with this data-row key. */
async function cursorToKey(page: Page, rowKey: string, key = 'Down', max = 80): Promise<void> {
  for (let i = 0; i < max; i++) {
    if ((await active(page).count()) && (await active(page).getAttribute('data-row')) === rowKey) return;
    await press(page, key);
  }
  await expect(active(page)).toHaveAttribute('data-row', rowKey);
}

async function goTo(page: Page, label: string, screenId: string): Promise<void> {
  await press(page, 'Alt+G');
  await expect(page.getByTestId('t-goto')).toBeVisible();
  await typeText(page, label);
  await press(page, 'Enter');
  await expect(page.getByTestId('t-goto')).toHaveCount(0);
  await expectScreen(page, screenId);
}

/** The amount printed on a financial-statement line (inner "sub" column or main column). */
async function finAmount(row: Locator): Promise<number> {
  const texts = (await row.locator('.t-fin-num').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  expect(texts.length, 'line shows an amount').toBeGreaterThan(0);
  return num(texts[texts.length - 1]);
}

/** Cells of a reports-books / inventory table row or footer. */
async function cells(row: Locator): Promise<string[]> {
  return row.locator(':scope > .t-report-td').allInnerTexts();
}

async function start(page: Page): Promise<string[]> {
  const errors = trackErrors(page);
  try {
    await openTally(page);
  } catch (e) {
    // Surface what broke the page load (e.g. a runtime error in the bundle).
    throw new Error(`${(e as Error).message}\npage errors: ${JSON.stringify(errors)}`);
  }
  await seedSample(page);
  return errors;
}

/* --------------------------------------------------------------- tests --- */

/** Engine figures for a period (default: the current period): BS, P&L and the Trial Balance with gross group balances. */
async function statementTotals(page: Page, period?: { from: string; to: string }) {
  return page.evaluate((p) => {
    const h = (window as unknown as { __tally: Hook }).__tally;
    const b = h.engine.getBooks(h.store, h.app.companyId!);
    const { from, to } = p ?? h.app.period;
    const bs = h.engine.balanceSheet(b, from, to);
    const pl = h.engine.profitAndLoss(b, from, to);
    const tb = h.engine.trialBalance(b, from, to);
    // Tally prints a group's gross Dr and gross Cr ledger balances (net only for "nett balances" groups).
    const gross = (gid: string): { dr: number; cr: number; net: number } => {
      let dr = 0;
      let cr = 0;
      let net = 0;
      for (const c of b.groupChildren.get(gid) ?? []) {
        const x = gross(c);
        dr += x.dr;
        cr += x.cr;
        net += x.net;
      }
      for (const lid of b.groupLedgers.get(gid) ?? []) {
        const c = b.statementBalance(lid, from, to).closing;
        net += c;
        if (c > 0) dr += c;
        else cr -= c;
      }
      if (b.groups.get(gid)?.data.nettBalances) return { dr: net > 0 ? net : 0, cr: net < 0 ? -net : 0, net };
      return { dr, cr, net };
    };
    let dr = 0;
    let cr = 0;
    for (const l of tb.lines) {
      if (l.kind === 'group' && l.refId) {
        const x = gross(l.refId);
        dr += x.dr;
        cr += x.cr;
      } else if (l.signed > 0) dr += l.signed;
      else cr -= l.signed;
    }
    const r2 = (n: number) => Math.round(n * 100) / 100;
    return {
      bsL: bs.totalLiabilities,
      bsA: bs.totalAssets,
      np: pl.netProfit,
      plTotal: pl.plTotal,
      tbDr: tb.totalDebit,
      tbCr: tb.totalCredit,
      grossDr: r2(dr),
      grossCr: r2(cr),
    };
  }, period ?? null);
}

test('Balance Sheet, Trial Balance and P&L agree with each other and with the engine', async ({ page }) => {
  const errors = await start(page);
  const eng = await statementTotals(page);
  expect(eng.bsL).toBeCloseTo(eng.bsA, 2);
  expect(eng.tbDr).toBeCloseTo(eng.tbCr, 2);
  expect(eng.np).not.toBe(0);

  // Balance Sheet (Gateway › B): both sides total the engine figure.
  await press(page, 'b');
  await expectScreen(page, 'report.balance-sheet');
  const left = await inTop(page, 't-balance-sheet-total-left').innerText();
  const right = await inTop(page, 't-balance-sheet-total-right').innerText();
  expect(left).toBe(right);
  expect(num(left)).toBeCloseTo(eng.bsL, 2);
  const current = screen(page, 'report.balance-sheet').locator('[data-row$="pl/pl-cur"]');
  expect(await finAmount(current)).toBeCloseTo(Math.abs(eng.np), 2);

  // Profit & Loss (Gateway › P): Nett Profit = engine = Balance Sheet "Current Period".
  await press(page, 'Esc');
  await press(page, 'p');
  await expectScreen(page, 'report.profit-loss');
  const np = screen(page, 'report.profit-loss').locator(
    eng.np > 0 ? '[data-row="PL:np"]' : '[data-row="PR:nl"]',
  );
  await expect(np).toContainText(eng.np > 0 ? 'Nett Profit' : 'Nett Loss');
  expect(await finAmount(np)).toBeCloseTo(Math.abs(eng.np), 2);
  await expect(inTop(page, 't-profit-loss-total-left')).toHaveText(
    await inTop(page, 't-profit-loss-total-right').innerText(),
  );
  expect(num(await inTop(page, 't-profit-loss-total-left').innerText())).toBeCloseTo(eng.plTotal, 2);

  // Trial Balance: Dr = Cr = the engine's gross ledger balances.
  await press(page, 'Esc');
  await goTo(page, 'Trial Balance', 'report.trial-balance');
  const dr = await inTop(page, 't-trial-balance-total-cdr').innerText();
  const cr = await inTop(page, 't-trial-balance-total-ccr').innerText();
  expect(dr).toBe(cr);
  expect(num(dr)).toBeCloseTo(eng.grossDr, 2);
  expect(num(cr)).toBeCloseTo(eng.grossCr, 2);
  // Grossing up adds the same amount to both sides of the engine's net Trial Balance.
  expect(eng.grossDr - eng.tbDr).toBeCloseTo(eng.grossCr - eng.tbCr, 2);

  // F2 → a mid-year period (2nd to 6th month): the Trial Balance still balances and matches the engine,
  // and the P&L for that period agrees with the Balance Sheet's Current Period as at its end.
  const fy = await page.evaluate(() => (window as unknown as { __tally: Hook }).__tally.app.period);
  const [y, m] = fy.from.split('-').map(Number) as [number, number];
  const iso = (yy: number, mm: number, dd: number) =>
    new Date(Date.UTC(yy, mm - 1, dd)).toISOString().slice(0, 10);
  const mid = { from: iso(y, m + 1, 1), to: iso(y, m + 6, 0) };
  const engMid = await statementTotals(page, mid);
  await press(page, 'F2');
  await expect(page.getByTestId('t-period-from')).toBeFocused();
  await page.getByTestId('t-period-from').fill(tallyDate(mid.from));
  await press(page, 'Enter');
  await page.getByTestId('t-period-to').fill(tallyDate(mid.to));
  await press(page, 'Enter');
  await expect(page.getByTestId('t-period-to')).toHaveCount(0);
  await expect(page.getByTestId('t-screen')).toContainText(`${tallyDate(mid.from)} to ${tallyDate(mid.to)}`);
  const midDr = await inTop(page, 't-trial-balance-total-cdr').innerText();
  expect(midDr).toBe(await inTop(page, 't-trial-balance-total-ccr').innerText());
  expect(num(midDr)).toBeCloseTo(engMid.grossDr, 2);
  expect(engMid.tbDr).toBeCloseTo(engMid.tbCr, 2);
  // The new period carries over to the next report (TallyPrime keeps the current period).
  await goTo(page, 'Balance Sheet', 'report.balance-sheet');
  await expect(inTop(page, 't-balance-sheet-total-left')).toHaveText(
    await inTop(page, 't-balance-sheet-total-right').innerText(),
  );
  expect(num(await inTop(page, 't-balance-sheet-total-left').innerText())).toBeCloseTo(engMid.bsL, 2);
  expect(
    await finAmount(screen(page, 'report.balance-sheet').locator('[data-row$="pl/pl-cur"]')),
  ).toBeCloseTo(Math.abs(engMid.np), 2);
  expect(errors).toEqual([]);
});

test('drill down Balance Sheet → Group Summary → Ledger Vouchers → voucher alteration; Esc keeps the cursor', async ({
  page,
}) => {
  const errors = await start(page);
  const eng = await page.evaluate(() => {
    const h = (window as unknown as { __tally: Hook }).__tally;
    const b = h.engine.getBooks(h.store, h.app.companyId!);
    const { from, to } = h.app.period;
    const debtors = b.groupByName('Sundry Debtors')!;
    const ledgers = b.ledgersUnder(debtors.id).map((id) => ({
      id,
      name: b.ledgers.get(id)!.data.name,
      closing: b.statementBalance(id, from, to).closing,
      postings: b.ledgerPostings(id, from, to).length,
    }));
    return { debtors: b.groupClosing(debtors.id, from, to), ledgers };
  });

  await press(page, 'b');
  await expectScreen(page, 'report.balance-sheet');
  await press(page, 'Right');
  await cursorTo(page, 'Current Assets');
  const bsKey = await activeKey(page);

  await press(page, 'Enter');
  await expectScreen(page, 'report.group-summary');
  await expect(inTop(page, 't-fin-context-name')).toHaveText('Current Assets');
  await cursorTo(page, 'Sundry Debtors');
  const caKey = await activeKey(page);
  expect(await finAmount(active(page))).toBeCloseTo(Math.abs(eng.debtors), 2);

  await press(page, 'Enter');
  await expectScreen(page, 'report.group-summary');
  await expect(inTop(page, 't-fin-context-name')).toHaveText('Sundry Debtors');
  expect(num(await inTop(page, 't-group-summary-total-cdr').innerText())).toBeCloseTo(eng.debtors, 2);
  // A party with several vouchers in the period.
  const party = [...eng.ledgers].sort((a, b) => b.postings - a.postings)[0]!;
  expect(party.postings).toBeGreaterThan(2);
  await cursorTo(page, party.name);
  const sdKey = await activeKey(page);

  await press(page, 'Enter');
  await expectScreen(page, 'report.ledger-vouchers');
  await expect(inTop(page, 't-fin-context-name')).toHaveText(party.name);
  expect(num(await inTop(page, 't-ledger-vouchers-closing').innerText())).toBeCloseTo(
    Math.abs(party.closing),
    2,
  );
  await press(page, 'Down');
  await press(page, 'Down');
  const lvKey = await activeKey(page);

  await press(page, 'Enter');
  await expectScreen(page, 'voucher.entry');
  await expect(page.getByTestId('t-title')).toContainText('Alteration');

  // Esc back up: every level still has its line highlighted.
  await press(page, 'Esc');
  await expectScreen(page, 'report.ledger-vouchers');
  expect(await activeKey(page)).toBe(lvKey);
  await press(page, 'Esc');
  await expectScreen(page, 'report.group-summary');
  expect(await activeKey(page)).toBe(sdKey);
  await press(page, 'Esc');
  await expect(inTop(page, 't-fin-context-name')).toHaveText('Current Assets');
  expect(await activeKey(page)).toBe(caKey);
  await press(page, 'Esc');
  await expectScreen(page, 'report.balance-sheet');
  expect(await activeKey(page)).toBe(bsKey);
  await press(page, 'Esc');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Day Book: F2 date, Alt+F2 period, Enter opens the voucher, Esc keeps the line, Alt+F1 detailed', async ({
  page,
}) => {
  const errors = await start(page);
  const eng = await page.evaluate(() => {
    const h = (window as unknown as { __tally: Hook }).__tally;
    const b = h.engine.getBooks(h.store, h.app.companyId!);
    const { from, to } = h.app.period;
    const perDay = new Map<string, number>();
    for (const v of b.vouchersIn(from, to)) {
      if (v.data.isOptional) continue;
      perDay.set(v.data.date, (perDay.get(v.data.date) ?? 0) + 1);
    }
    // The busiest day that still fits on the screen.
    const [day, count] = [...perDay.entries()]
      .filter(([, n]) => n <= 12)
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]!;
    return { date: h.app.date, from, to, day, count };
  });

  await press(page, 'k');
  await expectScreen(page, 'report.daybook');
  const head = screen(page, 'report.daybook').locator('.t-rb-head-period');
  await expect(head).toHaveText(`For ${tallyDate(eng.date)}`);
  const rows = page.locator('[data-testid="t-daybook-table"] [data-row]');

  // F2: change the date.
  await press(page, 'F2');
  const dateInput = page.getByTestId('t-date-input');
  await expect(dateInput).toBeFocused();
  await dateInput.fill(tallyDate(eng.day));
  await press(page, 'Enter');
  await expect(dateInput).toHaveCount(0);
  await expect(head).toHaveText(`For ${tallyDate(eng.day)}`);
  await expect(rows).toHaveCount(eng.count);

  // Alt+F2: the whole financial year.
  await press(page, 'Alt+F2');
  const fromInput = page.getByTestId('t-period-from');
  await expect(fromInput).toBeFocused();
  await fromInput.fill(tallyDate(eng.from));
  await press(page, 'Enter');
  const toInput = page.getByTestId('t-period-to');
  await expect(toInput).toBeFocused();
  await toInput.fill(tallyDate(eng.to));
  await press(page, 'Enter');
  await expect(toInput).toHaveCount(0);
  await expect(head).toHaveText(`${tallyDate(eng.from)} to ${tallyDate(eng.to)}`);
  await expect(rows.first()).toBeVisible();

  // Enter on the third voucher opens it in alteration; Esc comes back to the same line.
  await press(page, 'Down');
  await press(page, 'Down');
  const key = await activeKey(page);
  await press(page, 'Enter');
  await expectScreen(page, 'voucher.entry');
  await expect(page.getByTestId('t-title')).toContainText('Alteration');
  await press(page, 'Esc');
  await expectScreen(page, 'report.daybook');
  expect(await activeKey(page)).toBe(key);
  await expect(head).toHaveText(`${tallyDate(eng.from)} to ${tallyDate(eng.to)}`);

  // Alt+F1: detailed (ledger lines under each voucher) and back.
  const details = page.locator('[data-testid="t-daybook-table"] .t-rb-dl');
  await expect(details).toHaveCount(0);
  await press(page, 'Alt+F1');
  await expect(details.first()).toBeVisible();
  expect(await activeKey(page)).toBe(key);
  await press(page, 'Alt+F1');
  await expect(details).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('registers: month-wise totals equal the vouchers; month → vouchers → voucher and back', async ({
  page,
}) => {
  const errors = await start(page);
  const eng = await page.evaluate(() => {
    const h = (window as unknown as { __tally: Hook }).__tally;
    const b = h.engine.getBooks(h.store, h.app.companyId!);
    const { from, to } = h.app.period;
    const out: Record<string, { total: number; count: number; months: Record<string, number> }> = {};
    for (const v of b.vouchersIn(from, to)) {
      if (v.data.isOptional || v.data.isCancelled) continue;
      const base = b.baseOf(v);
      const r = (out[base] ??= { total: 0, count: 0, months: {} });
      r.total = Math.round((r.total + b.voucherAmount(v)) * 100) / 100;
      r.count++;
      const m = v.data.date.slice(0, 7);
      r.months[m] = (r.months[m] ?? 0) + 1;
    }
    return out;
  });

  // Which column TallyPrime prints each register's total in (Sales on the sales side → Cr,
  // Purchase → Dr; Payment / Receipt the same side as the Day Book: Dr / Cr).
  const side: Record<string, 'dr' | 'cr' | 'any'> = {
    Sales: 'cr',
    Purchase: 'dr',
    Payment: 'dr',
    Receipt: 'cr',
    Contra: 'any',
    Journal: 'any',
    'Credit Note': 'dr',
    'Debit Note': 'cr',
  };
  for (const [base, where] of Object.entries(side)) {
    const e = eng[base];
    expect(e, `sample has ${base} vouchers`).toBeTruthy();
    await goTo(page, `${base} Register`, 'report.register');
    await expect(page.getByTestId('t-title')).toContainText(`${base} Register`);
    const foot = await cells(screen(page, 'report.register').locator('.t-report-foot'));
    const [, drText, crText, clText] = foot;
    const dr = num(drText);
    const cr = num(crText);
    if (where === 'dr') {
      expect(dr, `${base} Register debit`).toBeCloseTo(e!.total, 2);
      expect(cr, `${base} Register credit`).toBe(0);
      expect(clText, `${base} Register closing`).toMatch(/Dr$/);
    } else if (where === 'cr') {
      expect(cr, `${base} Register credit`).toBeCloseTo(e!.total, 2);
      expect(dr, `${base} Register debit`).toBe(0);
      expect(clText, `${base} Register closing`).toMatch(/Cr$/);
    } else {
      expect(dr + cr, `${base} Register debit + credit`).toBeCloseTo(e!.total, 2);
    }
    expect(Math.abs(num(clText))).toBeCloseTo(Math.abs(dr - cr), 2);
    await press(page, 'Esc');
  }

  // Sales Register: a month → its vouchers → a voucher, then back with the cursor kept.
  const sales = eng.Sales!;
  const [month, count] = Object.entries(sales.months).sort((a, b) => b[1] - a[1])[0]!;
  await goTo(page, 'Sales Register', 'report.register');
  const monthKey = `${month}-01`;
  await cursorToKey(page, monthKey);
  await press(page, 'Enter');
  await expectScreen(page, 'report.register-vouchers');
  await expect(page.locator('[data-testid="t-screen"] .t-rb-vt [data-row]')).toHaveCount(count);
  await press(page, 'Down');
  const vKey = await activeKey(page);
  await press(page, 'Enter');
  await expectScreen(page, 'voucher.entry');
  await expect(page.getByTestId('t-title')).toContainText('Alteration');
  await press(page, 'Esc');
  await expectScreen(page, 'report.register-vouchers');
  expect(await activeKey(page)).toBe(vKey);
  await press(page, 'Esc');
  await expectScreen(page, 'report.register');
  expect(await activeKey(page)).toBe(monthKey);
  expect(errors).toEqual([]);
});

test('outstandings list the pending bills of the bill-wise entries', async ({ page }) => {
  const errors = await start(page);
  const eng = await page.evaluate(() => {
    const h = (window as unknown as { __tally: Hook }).__tally;
    const b = h.engine.getBooks(h.store, h.app.companyId!);
    const asOf = h.app.date;
    const bills = (groupName: string) => {
      const out: { key: string; amount: number; fromVoucher: boolean }[] = [];
      for (const lid of b.ledgersUnder(b.groupByName(groupName)!.id)) {
        const l = b.ledgers.get(lid)!;
        for (const p of h.engine.pendingBills(b, lid, asOf)) {
          const v = p.voucherId ? b.voucherById.get(p.voucherId) : undefined;
          // The bill was created by a voucher's bill-wise allocation (New Ref).
          const fromVoucher = Boolean(
            v?.data.ledgerEntries.some(
              (e) => e.ledgerId === lid && e.billAllocations?.some((a) => a.name === p.name),
            ),
          );
          out.push({
            key: `${p.name}|${l.data.name}|${Math.abs(p.amount).toFixed(2)}`,
            amount: p.amount,
            fromVoucher,
          });
        }
      }
      return out;
    };
    return {
      asOf,
      receivable: bills('Sundry Debtors').filter((x) => x.amount > 0),
      payable: bills('Sundry Creditors').filter((x) => x.amount < 0),
    };
  });
  expect(eng.receivable.length).toBeGreaterThan(0);
  expect(eng.payable.length).toBeGreaterThan(0);
  expect(eng.receivable.some((x) => x.fromVoucher)).toBe(true);

  for (const [label, list] of [
    ['Bills Receivable', eng.receivable],
    ['Bills Payable', eng.payable],
  ] as const) {
    await goTo(page, label, 'report.outstanding');
    const report = inTop(page, 't-outstanding');
    await expect(report).toContainText(label);
    await expect(report).toContainText(`As on ${tallyDate(eng.asOf)}`);
    const rows = report.locator('[data-row]');
    await expect(rows).toHaveCount(list.length);
    const ui = (await rows.evaluateAll((els) =>
      els.map((e) =>
        [...e.querySelectorAll(':scope > .t-report-td')].map((c) => (c as HTMLElement).innerText.trim()),
      ),
    )) as string[][];
    // Columns: Date, Ref. No., Party's Name, Pending Amount (Dr), (Cr), Due on, Overdue by days.
    const keys = ui.map((c) => `${c[1]}|${c[2]}|${num(c[3] || c[4]).toFixed(2)}`);
    expect(keys.sort()).toEqual(list.map((x) => x.key).sort());
    const total = list.reduce((s, x) => s + Math.abs(x.amount), 0);
    const foot = await cells(report.locator('.t-report-foot'));
    expect(num(foot[3] || foot[4])).toBeCloseTo(total, 2);
    // Enter on a bill opens the voucher that raised it; Esc returns to the same bill.
    const key = await activeKey(page);
    await press(page, 'Enter');
    await expectScreen(page, 'voucher.entry');
    await press(page, 'Esc');
    await expectScreen(page, 'report.outstanding');
    expect(await activeKey(page)).toBe(key);
    await press(page, 'Esc');
  }
  expect(errors).toEqual([]);
});

test('Stock Summary → group → item → month → stock vouchers → voucher and back', async ({ page }) => {
  const errors = await start(page);
  const eng = await page.evaluate(() => {
    const h = (window as unknown as { __tally: Hook }).__tally;
    const b = h.engine.getBooks(h.store, h.app.companyId!);
    const bs = h.engine.balanceSheet(b, h.app.period.from, h.app.period.to);
    const stockLine = (lines: typeof bs.assets): number | undefined => {
      for (const l of lines) {
        if (l.kind === 'stock') return l.display;
        const c = l.children ? stockLine(l.children) : undefined;
        if (c !== undefined) return c;
      }
      return undefined;
    };
    return { closing: b.closingStock(h.app.period.to), bsStock: stockLine(bs.assets) };
  });
  expect(eng.closing).toBeGreaterThan(0);

  await press(page, 's');
  await expectScreen(page, 'report.stock-summary');
  const summary = inTop(page, 't-stock-summary');
  const foot = await cells(summary.locator('.t-report-foot'));
  expect(num(foot[foot.length - 1])).toBeCloseTo(eng.closing, 2);
  if (eng.bsStock !== undefined) expect(eng.bsStock).toBeCloseTo(eng.closing, 2);

  await cursorTo(page, 'Fabric');
  const groupKey = await activeKey(page);
  await press(page, 'Enter');
  await expectScreen(page, 'report.stock-summary');
  await expect(active(page)).toHaveAttribute('data-row', /^item:/);
  const itemKey = await activeKey(page);
  const itemName = (await active(page).locator(':scope > .t-report-td').first().innerText()).trim();

  await press(page, 'Enter');
  await expectScreen(page, 'report.stock-item');
  await expect(page.getByTestId('t-screen')).toContainText(itemName);
  // First month with movement (Inwards or Outwards filled in).
  const months = (await page.locator('[data-testid="t-screen"] [data-row]').evaluateAll((els) =>
    els.map((e) => ({
      key: e.getAttribute('data-row') ?? '',
      cells: [...e.querySelectorAll(':scope > .t-report-td')].map((c) => (c as HTMLElement).innerText.trim()),
    })),
  )) as { key: string; cells: string[] }[];
  const moved = months.find((m) => /^\d{4}-\d\d-\d\d$/.test(m.key) && Boolean(m.cells[1] || m.cells[3]));
  expect(moved, 'a month with stock movement').toBeTruthy();
  const monthKey = moved!.key;
  await cursorToKey(page, monthKey);
  await press(page, 'Enter');
  await expectScreen(page, 'report.stock-vouchers');
  const vrows = page.locator('[data-testid="t-stock-vouchers"] [data-row]');
  await expect(vrows.first()).toBeVisible();
  const vKey = await activeKey(page);
  await press(page, 'Enter');
  await expectScreen(page, 'voucher.entry');
  await press(page, 'Esc');
  await expectScreen(page, 'report.stock-vouchers');
  expect(await activeKey(page)).toBe(vKey);
  await press(page, 'Esc');
  await expectScreen(page, 'report.stock-item');
  expect(await activeKey(page)).toBe(monthKey);
  await press(page, 'Esc');
  await expectScreen(page, 'report.stock-summary');
  expect(await activeKey(page)).toBe(itemKey);
  await press(page, 'Esc');
  await expectScreen(page, 'report.stock-summary');
  expect(await activeKey(page)).toBe(groupKey);
  expect(errors).toEqual([]);
});

test('GSTR-1 and GSTR-3B are filled in and agree with the sales and purchase books', async ({ page }) => {
  const errors = await start(page);
  const eng = await page.evaluate(() => {
    const h = (window as unknown as { __tally: Hook }).__tally;
    const b = h.engine.getBooks(h.store, h.app.companyId!);
    const { from, to } = h.app.period;
    const sales = b.groupPeriod(b.groupByName('Sales Accounts')!.id, from, to);
    const purchase = b.groupPeriod(b.groupByName('Purchase Accounts')!.id, from, to);
    const salesVouchers = b
      .vouchersIn(from, to, ['Sales'])
      .filter((v) => !v.data.isCancelled && !v.data.isOptional).length;
    const g1 = h.engine.gstr1(b, from, to);
    const g3 = h.engine.gstr3b(b, from, to);
    // The busiest sales month, for a one-month return.
    const perMonth = new Map<string, number>();
    for (const v of b.vouchersIn(from, to, ['Sales']))
      perMonth.set(v.data.date.slice(0, 7), (perMonth.get(v.data.date.slice(0, 7)) ?? 0) + 1);
    const ym = [...perMonth.entries()].sort((x, y) => y[1] - x[1])[0]![0];
    const [yy, mm] = ym.split('-').map(Number) as [number, number];
    const mFrom = `${ym}-01`;
    const mTo = new Date(Date.UTC(yy, mm, 0)).toISOString().slice(0, 10);
    const month = {
      from: mFrom,
      to: mTo,
      count: b.vouchersIn(mFrom, mTo, ['Sales']).filter((v) => !v.data.isCancelled && !v.data.isOptional)
        .length,
      taxable: b.groupPeriod(b.groupByName('Sales Accounts')!.id, mFrom, mTo).credit,
    };
    return {
      sales,
      purchase,
      salesVouchers,
      g1Total: g1.total,
      uncertain: g1.stats.uncertain,
      liability: g3.liability,
      month,
    };
  });

  // GSTR-1: B2B carries every sales invoice; taxable values equal the Sales Accounts postings.
  await goTo(page, 'GSTR-1', 'report.gstr1');
  const g1 = inTop(page, 't-gstr1');
  const row = async (key: string) => cells(g1.locator(`[data-row="${key}"]`));
  // Columns: Particulars, Voucher Count, Taxable, IGST, CGST, SGST, Cess, Tax, Invoice.
  const b2b = await row('sec-b2b');
  expect(Number(b2b[1])).toBe(eng.salesVouchers);
  expect(num(b2b[2])).toBeCloseTo(eng.sales.credit, 2);
  expect(num(b2b[7])).toBeGreaterThan(0);
  const cdnr = await row('sec-cdnr');
  expect(Math.abs(num(cdnr[2]))).toBeCloseTo(eng.sales.debit, 2);
  const total = await row('total');
  expect(num(total[2])).toBeCloseTo(-eng.sales.closing, 2);
  expect(num(total[7])).toBeCloseTo(eng.g1Total.tax, 2);
  expect(num(total[3]) + num(total[4]) + num(total[5]) + num(total[6])).toBeCloseTo(num(total[7]), 2);
  expect(Number((await row('s-unc'))[1])).toBe(eng.uncertain);
  expect(Number((await row('s-incl'))[1])).toBeGreaterThan(0);
  const hsn = await row('sec-hsn');
  expect(num(hsn[2])).toBeCloseTo(num(total[2]), 2);
  expect(num(hsn[7])).toBeCloseTo(num(total[7]), 2);
  // B2B → invoice list → voucher → back.
  await cursorTo(page, 'B2B Invoices');
  await press(page, 'Enter');
  await expect(page.locator('[data-testid="t-screen"] [data-testid="t-gstr1-section"]')).toBeVisible();
  await expect(page.locator('[data-testid="t-gstr1-section"] [data-row]').first()).toBeVisible();
  await press(page, 'Enter');
  await expectScreen(page, 'voucher.entry');
  await press(page, 'Esc');
  await expect(page.locator('[data-testid="t-screen"] [data-testid="t-gstr1-section"]')).toBeVisible();
  await press(page, 'Esc');
  await expect(inTop(page, 't-gstr1')).toBeVisible();
  await press(page, 'Esc');

  // GSTR-3B: 3.1(a) = GSTR-1 net outward; 4(A)/(B) = purchase postings; 6.1 payable = liability.
  await goTo(page, 'GSTR-3B', 'report.gstr3b');
  const g3 = inTop(page, 't-gstr3b');
  const row3 = async (key: string) => cells(g3.locator(`[data-row="${key}"]`));
  // Columns: Particulars, Taxable, IGST, CGST, SGST, Cess, Tax.
  const a31 = await row3('3.1a');
  expect(num(a31[1])).toBeCloseTo(num(total[2]), 2);
  expect(num(a31[6])).toBeCloseTo(num(total[7]), 2);
  const itcA = await row3('4A');
  expect(num(itcA[1])).toBeCloseTo(eng.purchase.debit, 2);
  expect(num(itcA[6])).toBeGreaterThan(0);
  const itcB = await row3('4B');
  expect(num(itcB[1])).toBeCloseTo(eng.purchase.credit, 2);
  const itcC = await row3('4C');
  expect(num(itcC[6])).toBeCloseTo(num(itcA[6]) - num(itcB[6]), 2);
  const payable = await row3('p-pay');
  expect(num(payable[2])).toBeCloseTo(eng.liability.igst, 2);
  expect(num(payable[3])).toBeCloseTo(eng.liability.cgst, 2);
  expect(num(payable[4])).toBeCloseTo(eng.liability.sgst, 2);
  const itc = await row3('p-itc');
  const cash = await row3('p-cash');
  // Tax payable = paid through ITC + paid in cash, per head.
  for (const i of [2, 3, 4]) expect(num(itc[i]) + num(cash[i])).toBeCloseTo(num(payable[i]), 2);

  // F2 → one month on GSTR-1: the return covers just that month's invoices.
  await press(page, 'Esc');
  await goTo(page, 'GSTR-1', 'report.gstr1');
  await press(page, 'F2');
  await expect(page.getByTestId('t-period-from')).toBeFocused();
  await page.getByTestId('t-period-from').fill(tallyDate(eng.month.from));
  await press(page, 'Enter');
  await page.getByTestId('t-period-to').fill(tallyDate(eng.month.to));
  await press(page, 'Enter');
  await expect(page.getByTestId('t-period-to')).toHaveCount(0);
  await expect(inTop(page, 't-gstr1')).toContainText(
    `${tallyDate(eng.month.from)} to ${tallyDate(eng.month.to)}`,
  );
  const b2bMonth = await row('sec-b2b');
  expect(Number(b2bMonth[1])).toBe(eng.month.count);
  expect(num(b2bMonth[2])).toBeCloseTo(eng.month.taxable, 2);
  expect(errors).toEqual([]);
});

test('Ratio Analysis shows principal groups and ratios from the books', async ({ page }) => {
  const errors = await start(page);
  const eng = await page.evaluate(() => {
    const h = (window as unknown as { __tally: Hook }).__tally;
    const b = h.engine.getBooks(h.store, h.app.companyId!);
    const { from, to } = h.app.period;
    const bs = h.engine.balanceSheet(b, from, to);
    const find = (name: string) =>
      [...bs.assets, ...bs.liabilities].find((l) => l.name === name)?.display ?? 0;
    const ca = find('Current Assets');
    const cl = find('Current Liabilities');
    return { wc: ca - cl, ratio: cl ? ca / cl : 0, np: h.engine.profitAndLoss(b, from, to).netProfit };
  });
  await press(page, 'r');
  await expectScreen(page, 'report.ratio');
  const ratio = inTop(page, 't-ratio');
  for (const label of [
    'Working Capital',
    'Current Ratio',
    'Quick Ratio',
    'Debt/Equity Ratio',
    'Gross Profit %',
    'Nett Profit %',
    'Return on Investment %',
    'Inventory Turnover',
    'Cash-in-Hand',
    'Bank Accounts',
    'Sundry Debtors',
    'Sundry Creditors',
    'Sales Accounts',
    'Purchase Accounts',
    'Stock-in-Hand',
    'Nett Profit',
  ]) {
    await expect(ratio, label).toContainText(label);
  }
  const fmt = (n: number) =>
    new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
      Math.abs(n),
    );
  await expect(ratio).toContainText(fmt(eng.wc));
  await expect(ratio).toContainText(`${eng.ratio.toFixed(2)} : 1`);
  await expect(ratio).toContainText(fmt(eng.np));
  // Enter on a principal group drills into its report; Esc returns.
  await press(page, 'Enter');
  await expect(page.getByTestId('t-screen')).not.toHaveAttribute('data-screen', 'report.ratio');
  await press(page, 'Esc');
  await expectScreen(page, 'report.ratio');
  expect(errors).toEqual([]);
});

test('Ctrl+E exports the Trial Balance and the Day Book as downloads', async ({ page }) => {
  const errors = await start(page);
  await goTo(page, 'Trial Balance', 'report.trial-balance');
  const total = await inTop(page, 't-trial-balance-total-cdr').innerText();
  await press(page, 'Ctrl+E');
  const format = page.getByTestId('t-export-dialog-format');
  await expect(format).toBeFocused();
  await typeText(page, 'csv');
  await press(page, 'Enter');
  let download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  let file = await download;
  expect(file.suggestedFilename()).toMatch(/^Trial-Balance.*\.csv$/);
  let text = readFileSync((await file.path())!, 'utf8');
  expect(text).toContain('Capital Account');
  expect(text).toContain('Grand Total');
  expect(text.replace(/,/g, '')).toContain(String(num(total)));
  await expectScreen(page, 'report.trial-balance');

  // The Day Book for the whole year (Alt+F2) exports the same way.
  const period = await page.evaluate(() => (window as unknown as { __tally: Hook }).__tally.app.period);
  await press(page, 'Esc');
  await press(page, 'k');
  await expectScreen(page, 'report.daybook');
  await press(page, 'Alt+F2');
  await expect(page.getByTestId('t-period-from')).toBeFocused();
  await page.getByTestId('t-period-from').fill(tallyDate(period.from));
  await press(page, 'Enter');
  await page.getByTestId('t-period-to').fill(tallyDate(period.to));
  await press(page, 'Enter');
  await expect(page.getByTestId('t-period-to')).toHaveCount(0);
  await press(page, 'Ctrl+E');
  await expect(format).toBeFocused();
  await typeText(page, 'csv');
  await press(page, 'Enter');
  download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  file = await download;
  expect(file.suggestedFilename()).toMatch(/^Day-Book.*\.csv$/);
  text = readFileSync((await file.path())!, 'utf8');
  expect(text).toContain('Vch Type');
  expect(text.split('\n').length).toBeGreaterThan(3);
  expect(errors).toEqual([]);
});
