/**
 * GST return filing end-to-end on the sample company (keyboard first):
 *   Go To "GST Returns – Export JSON" → Alt+F2 April → sections → Ctrl+J "Not ready for filing" →
 *   Enter opens the party ledger → fix the GSTIN → the list is empty → Alt+J GSTR-1 JSON (parsed,
 *   equal to the GSTR-1 engine) → F4 GSTR-3B → Alt+J GSTR-3B JSON → F8 mark Filed (ARN + date) →
 *   altering an April sale asks before saving; Journal Alt+J Stat Adjustment (ITC set-off) and
 *   Payment Ctrl+F Stat Payment (GST payable in cash) → Challan Reconciliation.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts gst-filing.spec --workers=2 --output=test-results/tally-gst-filing
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { confirmBox, expectScreen, openTally, press, seedSample, typeText, withTally } from './support';

test.describe.configure({ timeout: 180_000 });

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

const top = (page: Page, id: string) => page.getByTestId('t-screen').getByTestId(id);
const active = (page: Page) => page.locator('[data-testid="t-screen"] [data-row].is-active');

/**
 * Sample company with valid GSTIN check digits everywhere, one party ("Typo Traders") whose GSTIN
 * has a wrong check digit and one April sale to it, and the current date 20-May of the year.
 */
async function seedFiling(page: Page) {
  await openTally(page);
  const { companyId } = await seedSample(page);
  const info = await withTally(
    page,
    (t, cid: string) => {
      type R = { id: string; kind: string; companyId: string; data: Record<string, unknown> };
      const s = t.store as unknown as {
        get(id: string): R | undefined;
        list(c: string, k: string): R[];
        putMany(r: R[]): void;
      };
      const CP = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      const fix = (g: string) => {
        let sum = 0;
        for (let i = 0; i < 14; i++) {
          const p = CP.indexOf(g[i]!) * (i % 2 === 0 ? 1 : 2);
          sum += Math.floor(p / 36) + (p % 36);
        }
        return g.slice(0, 14) + CP[(36 - (sum % 36)) % 36];
      };
      const out: R[] = [];
      const company = s.get(cid)!;
      out.push({ ...company, data: { ...company.data, gstin: fix(String(company.data.gstin)) } });
      for (const l of s.list(cid, 'ledger')) {
        const g = l.data.gstin;
        if (typeof g === 'string' && g.length === 15) out.push({ ...l, data: { ...l.data, gstin: fix(g) } });
      }
      const vouchers = s.list(cid, 'voucher');
      for (const v of vouchers) {
        const party = v.data.party as { gstin?: string } | undefined;
        if (party?.gstin && party.gstin.length === 15)
          out.push({ ...v, data: { ...v.data, party: { ...party, gstin: fix(party.gstin) } } });
      }
      const fy = String(company.data.fyStart);
      const month = fy.slice(0, 7);
      const salesType = s
        .list(cid, 'voucherType')
        .find((x) => x.data.name === 'Sales' && x.data.base === 'Sales')!.id;
      const sale = vouchers.find(
        (v) =>
          v.data.voucherTypeId === salesType &&
          String(v.data.date).startsWith(month) &&
          v.data.partyLedgerId &&
          (v.data.inventoryEntries as unknown[]).length > 0,
      )!;
      const party = s.get(String(sale.data.partyLedgerId))!;
      const good = fix(String(party.data.gstin));
      const bad = good.slice(0, 14) + (good[14] === 'A' ? 'B' : 'A');
      const badId = crypto.randomUUID();
      out.push({ ...party, id: badId, data: { ...party.data, name: 'Typo Traders', gstin: bad } });
      const entries = (sale.data.ledgerEntries as { ledgerId: string; billAllocations?: unknown }[]).map(
        (e) => (e.ledgerId === party.id ? { ...e, ledgerId: badId, billAllocations: undefined } : e),
      );
      const data: Record<string, unknown> = { ...sale.data, number: 'TYPO/1', partyLedgerId: badId };
      data.ledgerEntries = entries;
      delete data.party;
      delete data.tally;
      out.push({ ...sale, id: crypto.randomUUID(), data });
      s.putMany(out);
      const y = Number(fy.slice(0, 4));
      return { fy, good, badId, from: fy, to: `${month}-30`, may: `${y}-05-20`, y };
    },
    companyId,
  );
  await withTally(
    page,
    (t, d: string) => (t.app as unknown as { setDate(d: string): void }).setDate(d),
    info.may,
  );
  return { companyId, ...info };
}

async function goTo(page: Page, label: string, screenId: string) {
  await press(page, 'Alt+G');
  await expect(page.getByTestId('t-goto')).toBeVisible();
  await typeText(page, label);
  await press(page, 'Enter');
  await expectScreen(page, screenId);
}

/** Press the export key; when the "Not ready for filing" box comes first, answer Yes (export the rest). */
async function download(page: Page, key: string): Promise<{ name: string; json: Record<string, unknown> }> {
  const dl = page.waitForEvent('download');
  await press(page, key);
  const box = page
    .getByTestId('t-agst-issues')
    .waitFor({ timeout: 15_000 })
    .then(() => 'box' as const)
    .catch(() => 'none' as const);
  if ((await Promise.race([dl.then(() => 'dl' as const), box])) === 'box') await press(page, 'y');
  const d = await dl;
  const path = await d.path();
  return { name: d.suggestedFilename(), json: JSON.parse(readFileSync(path!, 'utf8')) };
}

test('GST Returns – Export JSON: Not ready list, fix the party, both JSON files, filing status', async ({
  page,
}) => {
  const errors = trackErrors(page);
  const s = await seedFiling(page);
  await goTo(page, 'GST Returns', 'gst.filing');
  await expect(top(page, 't-gst-filing')).toHaveAttribute('data-ret', 'R1');

  // Alt+F2: April.
  await press(page, 'Alt+F2');
  await expect(page.getByTestId('t-period-from')).toBeFocused();
  await typeText(page, `1-4-${s.y}`);
  await press(page, 'Enter');
  await typeText(page, `30-4-${s.y}`);
  await press(page, 'Enter');
  await expect(top(page, 't-filing-fp')).toContainText(`Apr-${s.y} (04${s.y})`);
  await expect(top(page, 't-filing-notready')).toContainText('1');
  await expect(top(page, 't-filing-status')).toContainText('Not Filed');
  // The sections that go into the file, with their table numbers.
  const table = top(page, 't-gst-filing-table');
  await expect(table).toContainText('B2B Invoices');
  await expect(table).toContainText('4A, 4B, 6B, 6C');
  await expect(table).toContainText('HSN/SAC Summary - B2C');
  await expect(table).toContainText('Documents Issued');

  // Ctrl+J: the "Not ready for filing" list; Enter opens the ledger to correct.
  await press(page, 'Ctrl+J');
  await expect(top(page, 't-gst-filing-issues')).toBeVisible();
  await expect(active(page)).toContainText('Typo Traders');
  await expect(active(page)).toContainText('wrong check digit');
  await expect(active(page)).toContainText('Ledger');
  await press(page, 'Enter');
  await expectScreen(page, 'ledger.alter');
  const gstin = page.getByTestId('t-ledger-gstin');
  await gstin.click();
  await gstin.fill(s.good);
  await press(page, 'Ctrl+A');
  if (
    await confirmBox(page)
      .isVisible()
      .catch(() => false)
  )
    await press(page, 'y');
  await expect(top(page, 't-gst-filing-issues')).toBeVisible();
  await expect(top(page, 't-gst-filing-table')).toContainText('All the vouchers are ready for filing.');
  await expect(top(page, 't-filing-notready')).toContainText('0');

  // Back to the summary: Alt+J → returns_<MMYYYY>_R1_<GSTIN>.json, equal to the GSTR-1 engine.
  await press(page, 'Esc');
  await expect(top(page, 't-gst-filing')).toBeVisible();
  const r1 = await download(page, 'Alt+J');
  const gstinCo = await withTally(page, (t, id: string) => String(t.store.get(id)!.data.gstin), s.companyId);
  expect(r1.name).toBe(`returns_04${s.y}_R1_${gstinCo}.json`);
  const j1 = r1.json as {
    gstin: string;
    fp: string;
    version: string;
    hash: string;
    b2b?: {
      ctin: string;
      inv: { inum: string; idt: string; val: number; itms: { itm_det: { txval: number } }[] }[];
    }[];
    hsn?: unknown;
    doc_issue?: unknown;
  };
  expect(j1).toMatchObject({ gstin: gstinCo, fp: `04${s.y}`, hash: 'hash' });
  expect(typeof j1.version).toBe('string');
  expect(j1.hsn).toBeTruthy();
  expect(j1.doc_issue).toBeTruthy();
  const invs = (j1.b2b ?? []).flatMap((g) => g.inv);
  expect(invs.map((i) => i.inum)).toContain('TYPO/1');
  for (const i of invs) expect(i.idt).toMatch(/^\d{2}-04-\d{4}$/);
  const b2bTaxable = invs.reduce((t, i) => t + i.itms.reduce((u, x) => u + x.itm_det.txval, 0), 0);
  const engine = await withTally(
    page,
    (t, a: { cid: string; from: string; to: string }) => {
      const e = (t as unknown as { engine: { getBooks(s: unknown, c: string): unknown; gstr1(b: unknown, f: string, to: string): { sections: { id: string; totals: { taxable: number } }[] }; gstr3b(b: unknown, f: string, to: string): { rows: { id: string; taxable: number; igst: number }[] } } }).engine;
      const b = e.getBooks(t.store, a.cid);
      return {
        b2b: e.gstr1(b, a.from, a.to).sections.find((x) => x.id === 'b2b')!.totals.taxable,
        a31: e.gstr3b(b, a.from, a.to).rows.find((x) => x.id === '3.1a')!,
      };
    },
    { cid: s.companyId, from: `${s.y}-04-01`, to: `${s.y}-04-30` },
  ); // prettier-ignore
  expect(Math.round(b2bTaxable * 100) / 100).toBe(engine.b2b);

  // F4 → GSTR-3B; Alt+J → returns_<MMYYYY>_R3B_<GSTIN>.json with the report's 3.1(a).
  await press(page, 'F4');
  await typeText(page, 'GSTR-3B');
  await press(page, 'Enter');
  await expect(top(page, 't-gst-filing')).toHaveAttribute('data-ret', 'R3B');
  const r3 = await download(page, 'Alt+J');
  expect(r3.name).toBe(`returns_04${s.y}_R3B_${gstinCo}.json`);
  const j3 = r3.json as {
    ret_period: string;
    sup_details: { osup_det: { txval: number; iamt: number } };
    itc_elg: { itc_avl: { ty: string }[]; itc_net: unknown };
    inter_sup: unknown;
    inward_sup: unknown;
    intr_ltfee: unknown;
  };
  expect(j3.ret_period).toBe(`04${s.y}`);
  expect(j3.sup_details.osup_det.txval).toBe(engine.a31.taxable);
  expect(j3.sup_details.osup_det.iamt).toBe(engine.a31.igst);
  expect(j3.itc_elg.itc_avl.map((x) => x.ty)).toEqual(['IMPG', 'IMPS', 'ISRC', 'ISD', 'OTH']);
  for (const k of ['inter_sup', 'inward_sup', 'intr_ltfee'] as const) expect(j3[k]).toBeTruthy();

  // F8: mark GSTR-1 for April Filed with ARN + date.
  await press(page, 'F4');
  await typeText(page, 'GSTR-1');
  await press(page, 'Enter');
  await expect(top(page, 't-gst-filing')).toHaveAttribute('data-ret', 'R1');
  await press(page, 'F8');
  await expect(page.getByTestId('t-filing-filed')).toBeFocused();
  await press(page, 'y');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-filing-arn')).toBeFocused();
  await typeText(page, 'AA2704260123456');
  await press(page, 'Enter');
  await typeText(page, `11-5-${s.y}`);
  await press(page, 'Enter');
  await expect(confirmBox(page)).toBeVisible();
  await press(page, 'y');
  await expect(top(page, 't-filing-status')).toContainText('ARN AA2704260123456');

  // Altering an April sale now asks (not a block).
  const saleId = await withTally(
    page,
    (t, a: { cid: string; m: string }) =>
      (t.store as unknown as { list(c: string, k: string): { id: string; data: { date: string; number: string } }[] })
        .list(a.cid, 'voucher')
        .find((v) => v.data.number === 'TYPO/1')!.id,
    { cid: s.companyId, m: s.fy },
  ); // prettier-ignore
  await withTally(page, (t, id: string) => (t as unknown as { nav: { push(s: string, p: unknown): void } }).nav.push('voucher.entry', { voucherId: id }), saleId); // prettier-ignore
  await expectScreen(page, 'voucher.entry');
  await press(page, 'Ctrl+A');
  await expect(confirmBox(page)).toContainText(`GSTR-1 for Apr-${s.y} is filed (ARN AA2704260123456`);
  await press(page, 'y');
  await expect(top(page, 't-gst-filing')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Journal Alt+J Stat Adjustment (ITC set-off), Payment Ctrl+F Stat Payment, Challan Reconciliation', async ({
  page,
}) => {
  const errors = trackErrors(page);
  const s = await seedFiling(page);
  const from = `${s.y}-04-01`;
  const to = `${s.y}-04-30`;
  const want = await withTally(
    page,
    (t, a: { cid: string; from: string; to: string }) => {
      const e = (t as unknown as { engine: { getBooks(s: unknown, c: string): unknown; gstr3b(b: unknown, f: string, to: string): { payment: { head: string; cash: number; byIgst: number; byCgst: number; bySgst: number }[] } } }).engine;
      const p = e.gstr3b(e.getBooks(t.store, a.cid), a.from, a.to).payment;
      return Object.fromEntries(p.map((x) => [x.head, { cash: x.cash, itc: x.byIgst + x.byCgst + x.bySgst }]));
    },
    { cid: s.companyId, from, to },
  ); // prettier-ignore

  // Journal (F7) → Alt+J: GST · Set Off of Input Tax Credit · April (the month before the voucher date).
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  await withTally(page, (t) => (t as unknown as { nav: { push(s: string, p: unknown): void } }).nav.push('voucher.entry', { base: 'Journal' })); // prettier-ignore
  await expectScreen(page, 'voucher.entry');
  await press(page, 'Alt+J');
  await expect(page.getByTestId('t-stat-form')).toBeVisible();
  await expect(page.getByTestId('t-stat-from')).toHaveValue(`1-Apr-${String(s.y).slice(2)}`);
  for (let i = 0; i < 6 && (await page.getByTestId('t-stat-form').count()); i++) await press(page, 'Enter');
  await expect(page.getByTestId('t-stat-form')).toHaveCount(0);
  await expect(page.getByTestId('t-vch')).toContainText('Being GST Set Off of Input Tax Credit');
  await press(page, 'Ctrl+A');
  if (
    await confirmBox(page)
      .isVisible()
      .catch(() => false)
  )
    await press(page, 'y');
  await expect(page.getByTestId('t-vch')).toBeVisible();
  const journal = await withTally(
    page,
    (t, cid: string) =>
      (t.store as unknown as { list(c: string, k: string): { data: { stat?: { adjustment?: string }; ledgerEntries: { amount: number }[] } }[] })
        .list(cid, 'voucher')
        .filter((v) => v.data.stat?.adjustment === 'set-off')
        .map((v) => v.data.ledgerEntries.reduce((s, e) => s + Math.max(0, e.amount), 0)),
    s.companyId,
  ); // prettier-ignore
  const itcUsed = Object.values(want).reduce((u, x) => u + x.itc, 0);
  expect(journal).toHaveLength(1);
  expect(Math.round(journal[0]! * 100) / 100).toBe(Math.round(itcUsed * 100) / 100);

  // Payment (F5) → Ctrl+F: GST · April · Tax · CPIN → the cash payable per head.
  await press(page, 'F5');
  await expect(page.locator('.t-vch--payment')).toBeVisible();
  await press(page, 'Ctrl+F');
  await expect(page.getByTestId('t-stat-form')).toBeVisible();
  for (let i = 0; i < 4; i++) await press(page, 'Enter'); // Tax Type, From, To, Type of Payment
  await expect(page.getByTestId('t-stat-ch-cpin')).toBeFocused();
  await typeText(page, '26042700012345');
  for (let i = 0; i < 6 && (await page.getByTestId('t-stat-form').count()); i++) await press(page, 'Enter');
  await expect(page.getByTestId('t-stat-form')).toHaveCount(0);
  await expect(page.getByTestId('t-vch')).toContainText(
    `Being GST paid for the period 1-Apr-${String(s.y).slice(2)}`,
  );
  // Account: the bank.
  await typeText(page, 'HDFC');
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  if (
    await confirmBox(page)
      .isVisible()
      .catch(() => false)
  )
    await press(page, 'y');
  const pay = await withTally(
    page,
    (t, cid: string) => {
      const st = t.store as unknown as { list(c: string, k: string): { data: { stat?: { kind: string; challan?: Record<string, string> }; ledgerEntries: { ledgerId: string; amount: number }[] } }[]; get(id: string): { data: { name: string } } | undefined };
      const v = st.list(cid, 'voucher').find((x) => x.data.stat?.kind === 'payment')!;
      return { challan: v.data.stat!.challan, lines: v.data.ledgerEntries.map((e) => [st.get(e.ledgerId)!.data.name, e.amount] as const) };
    },
    s.companyId,
  ); // prettier-ignore
  expect(pay.challan).toMatchObject({ cpin: '26042700012345' });
  const paid = (re: RegExp) =>
    pay.lines.filter(([n, a]) => re.test(n) && a > 0).reduce((u, [, a]) => u + a, 0);
  expect(Math.round(paid(/output.*igst/i) * 100) / 100).toBe(want.igst!.cash);
  expect(Math.round(paid(/output.*cgst/i) * 100) / 100).toBe(want.cgst!.cash);
  expect(Math.round(paid(/output.*sgst/i) * 100) / 100).toBe(want.sgst!.cash);

  // Challan Reconciliation: Not Reconciled → Enter → CIN + date → Reconciled.
  await press(page, 'Esc');
  if (
    await confirmBox(page)
      .isVisible()
      .catch(() => false)
  )
    await press(page, 'y');
  await goTo(page, 'Challan Reconciliation', 'gst.challan-recon');
  await expect(top(page, 't-challan-pending')).toContainText('1');
  await expect(active(page)).toContainText('Not Reconciled');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-challan-form')).toBeVisible();
  await expect(page.getByTestId('t-stat-ch-cpin')).toHaveValue('26042700012345');
  await press(page, 'Enter');
  await typeText(page, `20-5-${s.y}`);
  await press(page, 'Enter');
  await typeText(page, 'HDFC0001234567890123');
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-challan-form')).toHaveCount(0);
  await expect(top(page, 't-challan-reconciled')).toContainText('1');
  await expect(active(page)).toContainText('Reconciled');
  expect(errors).toEqual([]);
});

test('GST Reports menu and the GSTR-1 / GSTR-3B reports offer Export JSON (Alt+J)', async ({ page }) => {
  const errors = trackErrors(page);
  const s = await seedFiling(page);
  await withTally(page, (t) => (t as unknown as { nav: { push(s: string, p: unknown): void } }).nav.push('report.more', { path: 'gst-reports' })); // prettier-ignore
  const menu = page.getByTestId('t-screen');
  for (const label of ['GST Returns – Export JSON', 'Return Filing Status', 'Challan Reconciliation']) {
    const item = menu.locator('.t-menu-item', { hasText: label }).first();
    await expect(item).toBeVisible();
    await expect(item).not.toHaveClass(/is-disabled/);
  }
  await press(page, 's');
  await expectScreen(page, 'gst.return-status');
  await expect(top(page, 't-gst-return-status-table')).toContainText(`Apr-${s.y} (04${s.y})`);
  await press(page, 'Esc');
  await withTally(page, (t, a: { from: string; to: string }) => (t as unknown as { nav: { push(s: string, p: unknown): void } }).nav.push('report.gstr1', a), { from: `${s.y}-04-01`, to: `${s.y}-04-30` }); // prettier-ignore
  await expect(page.locator('[data-testid="t-buttons"] [data-key="Alt+J"]')).toBeVisible();
  const r1 = await download(page, 'Alt+J');
  expect(r1.name).toMatch(new RegExp(`^returns_04${s.y}_R1_`));
  await press(page, 'Esc');
  await withTally(page, (t, a: { from: string; to: string }) => (t as unknown as { nav: { push(s: string, p: unknown): void } }).nav.push('report.gstr3b', a), { from: `${s.y}-04-01`, to: `${s.y}-04-30` }); // prettier-ignore
  const r3 = await download(page, 'Alt+J');
  expect(r3.name).toMatch(new RegExp(`^returns_04${s.y}_R3B_`));
  expect(errors).toEqual([]);
});
