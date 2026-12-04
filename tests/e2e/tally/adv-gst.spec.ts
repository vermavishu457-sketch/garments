/**
 * Advanced GST screens end-to-end on the sample company (keyboard first):
 *   GSTR-2B import (Alt+O, portal JSON) → reconciliation → mismatch differences → voucher,
 *   GSTR-9 against the GSTR-3B engine, e-Way Bill details + NIC JSON export,
 *   e-Invoice IRN details + INV-01 JSON export, GST Rate Setup in-place edit + Ctrl+A.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts adv-gst.spec --workers=2 --output=test-results/tally-adv-gst
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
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

/** "1,17,869.70" / "(-)36.40" → number. */
function num(text: string | null | undefined): number {
  const s = (text ?? '').trim();
  const n = Number(s.replace(/[^\d.]/g, '') || 0);
  return s.startsWith('(-)') || s.startsWith('-') ? -n : n;
}

function top(page: Page, testId: string): Locator {
  return page.getByTestId('t-screen').getByTestId(testId);
}

function row(page: Page, key: string): Locator {
  return page.locator(`[data-testid="t-screen"] [data-row="${key}"]`);
}

function active(page: Page): Locator {
  return page.locator('[data-testid="t-screen"] [data-row].is-active');
}

/** Cell `i` (0-based) of a report line. */
function cell(r: Locator, i: number): Locator {
  return r.locator('[role="gridcell"]').nth(i);
}

async function goTo(page: Page, label: string, screenId: string): Promise<void> {
  await press(page, 'Alt+G');
  await expect(page.getByTestId('t-goto')).toBeVisible();
  await typeText(page, label);
  await press(page, 'Enter');
  await expect(page.getByTestId('t-goto')).toHaveCount(0);
  await expectScreen(page, screenId);
}

/** Press Down until the highlighted line has this data-row key. */
async function cursorToKey(page: Page, key: string, dir: 'Down' | 'Up' = 'Down', max = 400): Promise<void> {
  for (let i = 0; i < max; i++) {
    if ((await active(page).getAttribute('data-row')) === key) return;
    await press(page, dir);
  }
  await expect(active(page)).toHaveAttribute('data-row', key);
}

test('every advanced GST report opens from Go To and the GST Reports menu', async ({ page }) => {
  const errors = trackErrors(page);
  await openTally(page);
  await seedSample(page);
  for (const [label, id] of [
    ['GSTR-2A', 'report.gstr2a'],
    ['GSTR-2B', 'report.gstr2b'],
    ['GSTR-9', 'report.gstr9'],
    ['e-Way Bill', 'report.eway-bill'],
    ['e-Invoice', 'report.einvoice'],
    ['GST Rate Setup', 'report.gst-rate-setup'],
  ] as const) {
    await goTo(page, label, id);
    await press(page, 'Esc');
    await expect(page.getByTestId('t-gateway')).toBeVisible();
  }
  // Display More Reports → GST Reports: the items are enabled now.
  await withTally(page, (t) =>
    (t as unknown as { nav: { push(s: string, p: unknown): void } }).nav.push('report.more', {
      path: 'gst-reports',
    }),
  );
  const menu = page.getByTestId('t-screen');
  for (const label of ['GSTR-2A', 'GSTR-2B', 'GSTR-9', 'e-Way Bill', 'e-Invoice', 'GST Rate Setup']) {
    const item = menu.locator('.t-menu-item', { hasText: label }).first();
    await expect(item).toBeVisible();
    await expect(item).not.toHaveClass(/is-disabled/);
  }
  await press(page, 'b');
  await expectScreen(page, 'report.gstr2b');
  expect(errors).toEqual([]);
});

test('GSTR-2B: import the portal JSON, reconcile, see the differences, drill to the voucher', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await openTally(page);
  const { companyId } = await seedSample(page);

  // Build a GSTR-2B file from the sample's April purchases: #0 exact, #1 SGST +5, #2 left out, + one unknown invoice.
  const built = await withTally(
    page,
    (t, cid: string) => {
      const store = t.store;
      const ledgers = new Map(store.list(cid, 'ledger').map((l) => [l.id, l.data]));
      const types = new Map(store.list(cid, 'voucherType').map((v) => [v.id, v.data]));
      const company = store.get(cid)!.data as { fyStart: string; gstin: string };
      const all = store
        .list(cid, 'voucher')
        .map((v) => ({ id: v.id, d: v.data as Record<string, unknown> }))
        .filter(
          (v) =>
            (types.get(v.d.voucherTypeId as string) as { base?: string })?.base === 'Purchase' &&
            !v.d.isOptional &&
            !v.d.isCancelled,
        );
      const perMonth = new Map<string, number>();
      for (const v of all)
        perMonth.set(String(v.d.date).slice(0, 7), (perMonth.get(String(v.d.date).slice(0, 7)) ?? 0) + 1);
      const month = [...perMonth.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
      const y = month.slice(0, 4);
      const mm = month.slice(5, 7);
      const purchases = all
        .filter((v) => String(v.d.date).startsWith(month))
        .sort((a, b) => String(a.d.date).localeCompare(String(b.d.date)));
      const lastDay = new Date(Date.UTC(Number(y), Number(mm), 0)).getUTCDate();
      const dmy = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
      const byCtin = new Map<string, { ctin: string; inv: unknown[] }>();
      const inv = purchases.slice(0, 2).map((p, i) => {
        const party = ledgers.get(p.d.partyLedgerId as string) as { gstin?: string };
        const sums = { txval: 0, iamt: 0, camt: 0, samt: 0 };
        for (const e of p.d.inventoryEntries as { amount: number }[]) sums.txval += e.amount;
        for (const e of p.d.ledgerEntries as { ledgerId: string; amount: number }[]) {
          const l = ledgers.get(e.ledgerId) as { gstDutyHead?: string } | undefined;
          if (l?.gstDutyHead === 'IGST') sums.iamt += e.amount;
          if (l?.gstDutyHead === 'CGST') sums.camt += e.amount;
          if (l?.gstDutyHead === 'SGST') sums.samt += e.amount;
        }
        if (i === 1) sums.samt += 5;
        const r2 = (n: number) => Math.round(n * 100) / 100;
        const entry = {
          inum: p.d.reference,
          idt: dmy(String(p.d.referenceDate ?? p.d.date)),
          val: 0,
          pos: '27',
          rchrg: 'N',
          itms: [
            {
              num: 1,
              itm_det: {
                rt: 5,
                txval: r2(sums.txval),
                iamt: r2(sums.iamt),
                camt: r2(sums.camt),
                samt: r2(sums.samt),
                csamt: 0,
              },
            },
          ],
        };
        const c = byCtin.get(party.gstin!) ?? { ctin: party.gstin!, inv: [] };
        c.inv.push(entry);
        byCtin.set(party.gstin!, c);
        return { id: p.id, ref: String(p.d.reference) };
      });
      byCtin.set('27ZZZZZ9999Z1Z5', {
        ctin: '27ZZZZZ9999Z1Z5',
        inv: [
          {
            inum: 'ZZ/77',
            idt: `05-${mm}-${y}`,
            val: 1050,
            pos: '27',
            rchrg: 'N',
            itms: [{ num: 1, itm_det: { rt: 5, txval: 1000, camt: 25, samt: 25 } }],
          },
        ],
      });
      const json = {
        data: { gstin: company.gstin, rtnprd: `${mm}${y}`, docdata: { b2b: [...byCtin.values()] } },
      };
      const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][
        Number(mm) - 1
      ];
      return { json: JSON.stringify(json), inv, books: purchases.length, y, mm, mon, lastDay };
    },
    companyId,
  );
  expect(built.books).toBeGreaterThan(2);

  await goTo(page, 'GSTR-2B', 'report.gstr2b');
  await expect(top(page, 't-gstr2-imported')).toContainText('Not imported');
  const chooser = page.waitForEvent('filechooser');
  await press(page, 'Alt+O');
  await (
    await chooser
  ).setFiles({ name: 'returns_R2B.json', mimeType: 'application/json', buffer: Buffer.from(built.json) });
  await expect(page.getByTestId('t-message')).toContainText('Imported 3 invoice(s)/note(s) of GSTR-2B');
  await expect(top(page, 't-gstr2-imported')).toContainText(`${built.mon}-${built.y} (3)`);
  // The report moved to the return period.
  await expect(top(page, 't-gstr2-table')).toContainText(
    `1-${built.mon}-${built.y.slice(2)} to ${built.lastDay}-${built.mon}-${built.y.slice(2)}`,
  );

  const count = async (status: string) =>
    Number((await cell(row(page, `st-${status}`), 1).innerText()).trim() || 0);
  await expect.poll(() => count('matched')).toBe(1);
  expect(await count('mismatched')).toBe(1);
  expect(await count('portal')).toBe(1);
  expect(await count('books')).toBe(built.books - 2);
  // ITC difference = the extra ₹5 SGST on the portal + the unknown invoice (25 / 25) − purchases only in books.
  await expect(row(page, 'itc-diff')).toBeVisible();

  // Mismatched → the differing field → the voucher.
  await cursorToKey(page, 'st-mismatched');
  await press(page, 'Enter');
  await expectScreen(page, 'report.gstr2b');
  await expect(top(page, 't-gstr2-section')).toHaveAttribute('data-status', 'mismatched');
  await expect(top(page, 't-gstr2-section')).toContainText('Differences: SGST');
  await expect(top(page, 't-gstr2-section')).toContainText(built.inv[1]!.ref);
  await press(page, 'Enter');
  await expectScreen(page, 'voucher.entry');
  await press(page, 'Esc');
  await expectScreen(page, 'report.gstr2b');
  await press(page, 'Esc');
  await expect(top(page, 't-gstr2')).toBeVisible();
  // Only in Portal shows the unknown supplier invoice.
  await cursorToKey(page, 'st-portal');
  await press(page, 'Enter');
  await expect(top(page, 't-gstr2-section')).toContainText('ZZ/77');
  await press(page, 'Esc');

  // Stored as one gstPortal record for the period.
  const stored = await withTally(
    page,
    (t, cid: string) =>
      t.store.list(cid, 'gstPortal').map((r) => ({
        type: r.data.returnType,
        period: r.data.period,
        n: (r.data.invoices as unknown[]).length,
      })),
    companyId,
  );
  expect(stored).toEqual([{ type: 'GSTR-2B', period: `${built.mm}${built.y}`, n: 3 }]);

  // Alt+D deletes the imported data (Yes).
  await press(page, 'Alt+D');
  await expect(confirmBox(page)).toBeVisible();
  await press(page, 'y');
  await expect(top(page, 't-gstr2-imported')).toContainText('Not imported');
  expect(errors).toEqual([]);
});

test('GSTR-9 agrees with GSTR-3B and drills down to vouchers', async ({ page }) => {
  const errors = trackErrors(page);
  await openTally(page);
  const { companyId } = await seedSample(page);
  const eng = await withTally(
    page,
    (t, cid: string) => {
      const h = t as unknown as {
        engine: {
          getBooks(s: unknown, c: string): unknown;
          gstr3b(
            b: unknown,
            f: string,
            to: string,
          ): {
            liability: Record<string, number>;
            rows: { id: string; cgst: number; sgst: number; igst: number }[];
          };
        };
        store: unknown;
      };
      const fy = (t.store.get(cid)!.data as { fyStart: string }).fyStart;
      const y = Number(fy.slice(0, 4));
      const to = `${y + 1}-03-31`;
      const b = h.engine.getBooks(h.store, cid);
      const g = h.engine.gstr3b(b, fy, to);
      const a4 = g.rows.find((r) => r.id === '4A')!;
      return { liability: g.liability, itc4a: { cgst: a4.cgst, sgst: a4.sgst, igst: a4.igst } };
    },
    companyId,
  );
  await goTo(page, 'GSTR-9', 'report.gstr9');
  await expect(top(page, 't-gstr9')).toBeVisible();
  // 4B (B2B) → its vouchers → a voucher.
  await cursorToKey(page, '4B');
  const b2b = num(await cell(row(page, '4B'), 1).innerText());
  expect(b2b).toBeGreaterThan(0);
  await press(page, 'Enter');
  await expect(top(page, 't-gstr9-vouchers')).toBeVisible();
  const foot = page.locator('[data-testid="t-screen"] .t-report-foot [class*="t-report-td"]').nth(1); // Total spans the text columns
  expect(num(await foot.innerText())).toBeCloseTo(b2b, 2);
  await press(page, 'Enter');
  await expectScreen(page, 'voucher.entry');
  await press(page, 'Esc');
  await press(page, 'Esc');
  await expect(top(page, 't-gstr9')).toBeVisible();
  // 6A = GSTR-3B 4A; Table 9 "Tax Payable" = GSTR-3B liability of the year.
  // Columns: Particulars | Taxable | Central | State | Integrated | Cess
  await cursorToKey(page, '6A');
  expect(num(await cell(row(page, '6A'), 2).innerText())).toBeCloseTo(eng.itc4a.cgst, 2);
  await cursorToKey(page, '9-payable');
  const payable = row(page, '9-payable');
  expect(num(await cell(payable, 2).innerText())).toBeCloseTo(eng.liability.cgst, 2);
  expect(num(await cell(payable, 3).innerText())).toBeCloseTo(eng.liability.sgst, 2);
  expect(num(await cell(payable, 4).innerText())).toBeCloseTo(eng.liability.igst, 2);
  await press(page, 'Enter');
  await expect(top(page, 't-gstr9-table9')).toBeVisible();
  expect(num(await cell(row(page, 'cgst'), 1).innerText())).toBeCloseTo(eng.liability.cgst, 2);
  // Ctrl+E export is registered (the export dialog opens).
  await press(page, 'Esc');
  expect(errors).toEqual([]);
});

test('e-Way Bill: details dialog from the keyboard, NIC JSON export of a marked voucher', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await openTally(page);
  const { companyId } = await seedSample(page);
  await goTo(page, 'e-Way Bill', 'report.eway-bill');
  await expect(top(page, 't-eway')).toBeVisible();
  const pending = Number(await top(page, 't-eway-pending').locator('b').innerText());
  expect(pending).toBeGreaterThan(1);
  await expect(top(page, 't-eway-threshold')).toContainText('50,000.00');

  // Pending view (Ctrl+J), first line → Enter → details (distance only: stays pending, becomes ready).
  await press(page, 'Ctrl+J');
  await expect(page.getByTestId('t-title')).toHaveText('e-Way Bill — Pending');
  const first = await active(page).getAttribute('data-row');
  expect(first).toBeTruthy();
  await press(page, 'Enter');
  await expect(page.getByTestId('t-ewb-form')).toBeVisible();
  await expect(page.getByTestId('t-ewb-number')).toBeFocused();
  await press(page, 'Enter'); // no EWB no.
  await press(page, 'Enter'); // date
  await press(page, 'Enter'); // valid upto
  await typeText(page, '27aavfs1186z1z4');
  await press(page, 'Enter');
  await page.getByTestId('t-ewb-tname').fill('Swift Logistics');
  await press(page, 'Enter');
  await press(page, 'Enter'); // mode: Road
  await typeText(page, 'MH04 AB 1234');
  await press(page, 'Enter');
  await typeText(page, '265');
  await press(page, 'Enter');
  await expect(confirmBox(page)).toBeVisible();
  await press(page, 'y');
  await expect(page.getByTestId('t-ewb-form')).toHaveCount(0);
  const saved = await withTally(page, (t, id: string) => t.store.get(id)!.data, first!);
  expect(saved.eWayBill).toEqual({
    transporterId: '27AAVFS1186Z1Z4',
    transporterName: 'Swift Logistics',
    mode: 'road',
    vehicleNo: 'MH04AB1234',
    distance: 265,
  });
  expect((saved.inventoryEntries as unknown[]).length).toBeGreaterThan(0);

  // Space marks it, Alt+E exports the NIC JSON (no information missing → straight to the file).
  await cursorToKey(page, first!);
  await press(page, 'Space');
  const download = page.waitForEvent('download');
  await press(page, 'Alt+E');
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^eWayBill_27.*\.json$/);
  const json = JSON.parse(readFileSync((await file.path())!, 'utf8')) as {
    version: string;
    billLists: Record<string, unknown>[];
  };
  expect(json.version).toBe('1.0.0621');
  expect(json.billLists).toHaveLength(1);
  expect(json.billLists[0]).toMatchObject({
    supplyType: expect.stringMatching(/^[OI]$/),
    docNo: saved.number,
    transDistance: 265,
    transMode: 1,
    vehicleNo: 'MH04AB1234',
    vehicleType: 'R',
  });
  expect((json.billLists[0]!.itemList as unknown[]).length).toBeGreaterThan(0);

  // Recording the EWB number makes it "Generated" (Space moved the cursor down).
  await cursorToKey(page, first!, 'Up');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-ewb-number')).toBeFocused();
  await typeText(page, '331001234567');
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-ewb-form')).toHaveCount(0);
  await expect(row(page, first!)).toHaveCount(0); // left the Pending view
  const ewb = await withTally(
    page,
    (t, id: string) => t.store.get(id)!.data.eWayBill as Record<string, unknown>,
    first!,
  );
  expect(ewb).toMatchObject({ number: '331001234567', distance: 265, validUpto: expect.any(String) });
  await press(page, 'Esc');
  await expect(top(page, 't-eway-generated').locator('b')).toHaveText('1');

  // Alt+E on everything pending: the validation list names the missing distance; N cancels.
  await press(page, 'Alt+E');
  await expect(page.getByTestId('t-agst-issues')).toContainText('Approximate distance (km) is not specified');
  await press(page, 'n');
  await expect(page.getByTestId('t-agst-issues')).toHaveCount(0);

  // F12: threshold.
  await press(page, 'F12');
  await expect(page.getByTestId('t-eway-threshold-input')).toBeFocused();
  await page.getByTestId('t-eway-threshold-input').fill('1000000');
  await press(page, 'Ctrl+A');
  await expect(top(page, 't-eway-threshold')).toContainText('10,00,000.00');
  expect(await withTally(page, (t, cid: string) => t.store.get(cid)!.data.ewayBillThreshold, companyId)).toBe(
    1000000,
  );
  expect(errors).toEqual([]);
});

test('e-Invoice: IRN details and INV-01 JSON export', async ({ page }) => {
  const errors = trackErrors(page);
  await openTally(page);
  await seedSample(page);
  await goTo(page, 'e-Invoice', 'report.einvoice');
  await expect(top(page, 't-einv')).toBeVisible();
  await expect(top(page, 't-einv-na')).toHaveCount(0);
  const pending = Number(await top(page, 't-einv-pending').locator('b').innerText());
  expect(pending).toBeGreaterThan(2);

  const first = await active(page).getAttribute('data-row');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-irn-irn')).toBeFocused();
  await typeText(page, 'ab'.repeat(32));
  await press(page, 'Enter');
  await typeText(page, '112410012345678');
  await press(page, 'Enter');
  await typeText(page, '15-4');
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-irn-form')).toHaveCount(0);
  await expect(row(page, first!)).toContainText('IRN Generated');
  await expect(row(page, first!)).toContainText('112410012345678');
  const einv = await withTally(
    page,
    (t, id: string) => t.store.get(id)!.data.eInvoice as Record<string, unknown>,
    first!,
  );
  expect(einv).toMatchObject({ irn: 'ab'.repeat(32), ackNo: '112410012345678' });
  expect(String(einv.ackDate)).toMatch(/-04-15$/);

  // The printed invoice carries the IRN / Ack No. (Ctrl+P from the voucher).
  await withTally(
    page,
    (t, id: string) =>
      (t as unknown as { nav: { push(s: string, p: unknown): void } }).nav.push('voucher.entry', {
        voucherId: id,
      }),
    first!,
  );
  await expectScreen(page, 'voucher.entry');
  await press(page, 'Ctrl+P');
  await expect(page.getByTestId('t-print-doc')).toContainText(`IRN : ${'ab'.repeat(32)}`);
  await expect(page.getByTestId('t-print-doc')).toContainText('Ack No. : 112410012345678');
  await press(page, 'Esc');
  await expect(page.getByTestId('t-print-preview')).toHaveCount(0);
  await press(page, 'Esc');
  if (await confirmBox(page).count()) await press(page, 'y');
  await expectScreen(page, 'report.einvoice');
  await expect(active(page)).toHaveAttribute('data-row', first!);

  // A bad IRN is refused.
  await press(page, 'Down');
  const second = await active(page).getAttribute('data-row');
  await press(page, 'Enter');
  await typeText(page, 'xyz');
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-message')).toContainText('IRN must be');
  // SPEC §6.3: the first Esc removes the typed IRN; the next one asks "Quit ?".
  await press(page, 'Esc');
  await expect(page.getByTestId('t-irn-irn')).toHaveValue('');
  await press(page, 'Esc');
  await expect(confirmBox(page)).toContainText('Quit');
  await press(page, 'y');
  await expect(page.getByTestId('t-irn-form')).toHaveCount(0);

  // Mark the second document and export it.
  await cursorToKey(page, second!);
  await press(page, 'Space');
  const download = page.waitForEvent('download');
  await press(page, 'Alt+E');
  const file = await download;
  const json = JSON.parse(readFileSync((await file.path())!, 'utf8')) as Record<
    string,
    Record<string, unknown>
  >[];
  expect(json).toHaveLength(1);
  expect(json[0]!.Version).toBe('1.1');
  expect(json[0]!.TranDtls).toMatchObject({ TaxSch: 'GST', SupTyp: 'B2B' });
  expect(json[0]!.DocDtls).toMatchObject({ Typ: expect.stringMatching(/^(INV|CRN|DBN)$/) });
  const val = json[0]!.ValDtls as Record<string, number>;
  expect(val.TotInvVal).toBeCloseTo(
    val.AssVal + val.CgstVal + val.SgstVal + val.IgstVal + val.CesVal + val.RndOffAmt + (val.OthChrg ?? 0),
    2,
  );
  expect(errors).toEqual([]);
});

test('GST Rate Setup: edit HSN and rate in place, save with Ctrl+A, set a whole group', async ({ page }) => {
  const errors = trackErrors(page);
  await openTally(page);
  const { companyId } = await seedSample(page);
  const ids = await withTally(
    page,
    (t, cid: string) => {
      const items = t.store.list(cid, 'stockItem');
      const groups = t.store.list(cid, 'stockGroup');
      const poplin = items.find((i) => i.data.name === 'Cotton Poplin Fabric')!;
      const fabric = groups.find((g) => g.data.name === 'Fabric')!;
      return {
        poplin: poplin.id,
        before: poplin.data,
        fabric: fabric.id,
        fabricItems: items.filter((i) => i.data.groupId === fabric.id).length,
      };
    },
    companyId,
  );
  await goTo(page, 'GST Rate Setup', 'report.gst-rate-setup');
  const line = row(page, `i:${ids.poplin}`);
  await expect(line).toContainText('5208');
  await expect(line).toContainText('5 %');
  await cursorToKey(page, `i:${ids.poplin}`);
  await press(page, 'Enter');
  await expect(page.getByTestId('t-rate-edit-hsn')).toBeFocused();
  await typeText(page, '5210');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-rate-edit-rate')).toBeFocused();
  await typeText(page, '12');
  await press(page, 'Enter');
  await expect(line.locator('.t-agst-changed')).toHaveCount(2);
  await expect(top(page, 't-rate-pending')).toHaveText('1');
  // Esc with unsaved changes asks "Quit ?" — No stays.
  await press(page, 'Esc');
  await expect(confirmBox(page)).toBeVisible();
  await press(page, 'n');
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-message')).toContainText('Saved the GST details of 1 master(s)');
  const after = await withTally(page, (t, id: string) => t.store.get(id)!.data, ids.poplin);
  expect(after).toMatchObject({ hsn: '5210', gstRate: 12, taxability: 'taxable', gstApplicable: true });
  expect({ ...after, hsn: undefined, gstRate: undefined, taxability: undefined }).toEqual({
    ...ids.before,
    hsn: undefined,
    gstRate: undefined,
    taxability: undefined,
  });
  await expect(line).toContainText('Stock Item');

  // Alt+S on the Fabric group: every item under it gets HSN 5208 / 5 %.
  await cursorToKey(page, `g:${ids.fabric}`, 'Up');
  await press(page, 'Alt+S');
  await expect(page.getByTestId('t-rate-group-hsn')).toBeFocused();
  await page.getByTestId('t-rate-group-hsn').fill('5208');
  await press(page, 'Enter');
  await page.getByTestId('t-rate-group-rate').fill('5');
  await press(page, 'Ctrl+A');
  await expect(top(page, 't-rate-pending')).toHaveText(String(ids.fabricItems + 1));
  await press(page, 'Ctrl+A');
  const poplin = await withTally(page, (t, id: string) => t.store.get(id)!.data, ids.poplin);
  expect(poplin).toMatchObject({ hsn: '5208', gstRate: 5 });
  await press(page, 'Esc');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  expect(errors).toEqual([]);
});
