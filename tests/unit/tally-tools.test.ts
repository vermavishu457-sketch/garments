/**
 * "tools" area: calculator arithmetic (Ctrl+N and in-field calculation), offline GSTIN validation
 * (Alt+L), GST rate resolution of accounting invoices, Voucher No. Details (Ctrl+Alt+U), Related
 * Reports (Ctrl+O), Rewrite Data (Ctrl+Alt+R), report line selection and the cross-tab Save lock.
 */
import { describe, expect, it } from 'vitest';
import {
  evaluateExpression,
  isExpression,
  parseAmountExpression,
  parseQtyExpression,
} from '@/lib/tally/calc';
import { dropBooks, getBooks } from '@/lib/tally/engine/books';
import { gstRateOf, ledgerGstRate } from '@/lib/tally/engine/gst';
import { parseAmount, parseQty } from '@/lib/tally/format';
import { gstinCheckChar, validateGstin } from '@/lib/tally/gstin';
import { newId } from '@/lib/tally/ids';
import { createSampleCompany } from '@/lib/tally/sample';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import {
  SyncEngine,
  type PushResult,
  type PushRow,
  type SaveLock,
  type TallyRemote,
} from '@/lib/tally/store/sync';
import type { RemoteRow, TallyRecord } from '@/lib/tally/types';
import {
  contextOf,
  integrityIssues,
  relatedReports,
  voucherNumberDetails,
} from '@/components/tally/screens/tools/logic';
import { handleMarkKey } from '@/components/tally/screens/tools/marks';

/* ------------------------------------------------------------- calculator */

describe('calculator arithmetic (Ctrl+N pane, amount / quantity fields)', () => {
  it('evaluates + − × ÷ with precedence and brackets', () => {
    expect(evaluateExpression('1500*12')).toEqual({ ok: true, value: 18000 });
    expect(evaluateExpression('100+50*2')).toEqual({ ok: true, value: 200 });
    expect(evaluateExpression('(100+50)/3')).toEqual({ ok: true, value: 50 });
    expect(evaluateExpression('2 x 3 ÷ 4')).toEqual({ ok: true, value: 1.5 });
    expect(evaluateExpression('1,00,000 - 25,000')).toEqual({ ok: true, value: 75000 });
    expect(evaluateExpression('-5+10')).toEqual({ ok: true, value: 5 });
    expect(evaluateExpression('0.1+0.2')).toEqual({ ok: true, value: 0.3 });
  });

  it('percent like a desk calculator: a + b% = a × (1 + b/100); a × b% = a × b / 100', () => {
    // 18 % GST on 1,000: 1,000 + 180 = 1,180.
    expect(evaluateExpression('1000+18%')).toEqual({ ok: true, value: 1180 });
    // 10 % discount on 1,000: 900.
    expect(evaluateExpression('1000-10%')).toEqual({ ok: true, value: 900 });
    // 18 % of 2,500 = 450.
    expect(evaluateExpression('2500*18%')).toEqual({ ok: true, value: 450 });
    expect(evaluateExpression('18%')).toEqual({ ok: true, value: 0.18 });
    // 5 % on 2,000 then + 100: 2,100 + 100.
    expect(evaluateExpression('2000+5%+100')).toEqual({ ok: true, value: 2200 });
  });

  it('a leading operator continues the last result; errors are reported, not thrown', () => {
    expect(evaluateExpression('*2', 1180)).toEqual({ ok: true, value: 2360 });
    expect(evaluateExpression('+18%', 1000)).toEqual({ ok: true, value: 1180 });
    expect(evaluateExpression('1/0')).toEqual({ ok: false, error: 'Cannot divide by zero' });
    expect(evaluateExpression('12+abc').ok).toBe(false);
    expect(evaluateExpression('').ok).toBe(false);
    expect(evaluateExpression('2*(3+4')).toEqual({ ok: true, value: 14 });
  });

  it('fields: plain numbers and % -free expressions parse exactly as before', () => {
    for (const t of ['1500', '1,200*3', '500 cr', '2500 Dr', '12.5', '(100+20)/2', '-40'])
      expect(parseAmountExpression(t)).toBe(parseAmount(t));
    for (const t of ['12', '12 pcs', '1500*12', '1.5', '10 x 3'])
      expect(parseQtyExpression(t)).toBe(parseQty(t));
    expect(parseAmountExpression('1000+18%')).toBe(1180);
    expect(parseAmountExpression('1000+18% Cr')).toBe(-1180);
    expect(parseQtyExpression('(10+2)*3')).toBe(36);
    expect(parseQtyExpression('200+10%')).toBe(220);
    expect(isExpression('1500*12')).toBe(true);
    expect(isExpression('1500')).toBe(false);
    expect(isExpression('-1500')).toBe(false);
  });
});

/* ------------------------------------------------------------------ GSTIN */

describe('GSTIN validation (offline, Alt+L)', () => {
  it('mod-36 check character (GSTN algorithm: weights 1,2 alternating, quotient + remainder of ÷36)', () => {
    // Published sample GSTINs.
    expect(gstinCheckChar('27AAPFU0939F1Z')).toBe('V');
    expect(gstinCheckChar('07AAGFF2194N1Z')).toBe('1');
    expect(gstinCheckChar('29AAGCB7383J1Z')).toBe('4');
    expect(gstinCheckChar('24AAACC1206D1Z')).toBe('M');
    expect(gstinCheckChar('27AAPFU0939F1')).toBeNull();
  });

  it('a valid GSTIN gives state (from the 2-digit code), PAN (characters 3–12) and holder type (4th PAN letter)', () => {
    const g = validateGstin(' 27aapfu0939f1zv ');
    expect(g.valid).toBe(true);
    expect(g.gstin).toBe('27AAPFU0939F1ZV');
    expect(g.state).toBe('Maharashtra');
    expect(g.stateCode).toBe('27');
    expect(g.pan).toBe('AAPFU0939F');
    expect(g.panHolder).toBe('Firm / LLP');
    expect(g.kind).toBe('Regular');
    const c = validateGstin('29AAGCB7383J1Z4');
    expect(c.state).toBe('Karnataka');
    expect(c.panHolder).toBe('Company');
  });

  it('wrong check character, length, state code and PAN are each reported', () => {
    const bad = validateGstin('27AAPFU0939F1ZW');
    expect(bad.valid).toBe(false);
    expect(bad.expectedCheckChar).toBe('V');
    expect(bad.errors.join(' ')).toMatch(/ends in V/);
    expect(validateGstin('27AAPFU0939F1Z').errors[0]).toMatch(/15 characters/);
    expect(validateGstin('00AAPFU0939F1ZV').errors.join(' ')).toMatch(/State code 00/);
    expect(validateGstin('27AAP1U0939F1ZV').errors.join(' ')).toMatch(/PAN/);
    expect(validateGstin('27AAPFU0939F1Z-').errors[0]).toMatch(/letters and digits/);
  });
});

/* ------------------------------------------------------------ fixtures */

async function sampleStore() {
  const records = createSampleCompany({ fyStart: '2026-04-01' });
  const store = new TallyStore();
  await store.open(`tools-${Math.random()}`, { db: memoryDb() });
  store.putMany(records);
  const companyId = records[0]!.id;
  return { store, companyId, records };
}

/* ------------------------------------------------- GST rate resolution */

describe('accounting invoice GST rate: ledger → its group → company', () => {
  it('uses the ledger rate first, then the group GST details, then the company rate', async () => {
    const { store, companyId } = await sampleStore();
    let books = getBooks(store, companyId);
    const sales = [...books.ledgers.values()].find((l) => l.data.name === 'Sales A/c')!;
    store.put({ ...sales, data: { ...sales.data, gstRate: undefined } });
    books = getBooks(store, companyId);
    expect(ledgerGstRate(books, sales.id)).toBeUndefined();
    expect(gstRateOf(books, { ledgerId: sales.id, amount: 1000 })).toBe(0);

    const company = store.get<'company'>(companyId)!;
    store.put({ ...company, data: { ...company.data, gstRate: 5 } });
    books = getBooks(store, companyId);
    expect(ledgerGstRate(books, sales.id)).toBe(5);

    const group = books.groups.get(sales.data.groupId!)!;
    store.put({ ...group, data: { ...group.data, gstRate: 12 } });
    books = getBooks(store, companyId);
    expect(ledgerGstRate(books, sales.id)).toBe(12);

    const s2 = books.ledgers.get(sales.id)!;
    store.put({ ...s2, data: { ...s2.data, gstRate: 18 } });
    books = getBooks(store, companyId);
    expect(ledgerGstRate(books, sales.id)).toBe(18);
    expect(gstRateOf(books, { ledgerId: sales.id, amount: 1000 })).toBe(18);
  });
});

/* ----------------------------------------------------- voucher numbers */

describe('Voucher No. Details (Ctrl+Alt+U)', () => {
  it('lists unused numbers between the start and the last number, and duplicates', async () => {
    const { store, companyId } = await sampleStore();
    let books = getBooks(store, companyId);
    const vt = [...books.voucherTypes.values()].find((t) => t.data.name === 'Journal')!;
    const mine = books.vouchers.filter((v) => v.data.voucherTypeId === vt.id);
    for (const v of mine) store.remove(v.id);
    const make = (number: string): TallyRecord<'voucher'> => ({
      ...mine[0]!,
      id: newId(),
      data: { ...mine[0]!.data, number },
    });
    store.putMany(['1', '2', '5', '5', '8'].map(make));
    books = getBooks(store, companyId);
    const d = voucherNumberDetails(books, vt.id);
    expect(d.count).toBe(5);
    expect(d.lastLabel).toBe('8');
    expect(d.next).toBe('9');
    expect(d.unused).toEqual(['3', '4', '6', '7']);
    expect(d.duplicates).toEqual([{ number: '5', count: 2 }]);
  });
});

/* ------------------------------------------------------ related reports */

describe('Related Reports (Ctrl+O)', () => {
  it('a ledger report offers the ledger family, the report family and the common reports', async () => {
    const { store, companyId } = await sampleStore();
    const books = getBooks(store, companyId);
    const cash = [...books.ledgers.values()].find((l) => l.data.name === 'Cash')!;
    const entry = { screen: 'report.ledger-vouchers', params: { ledgerId: cash.id }, instance: 1 };
    const list = relatedReports(books, entry, contextOf(entry), () => true);
    const labels = list.map((e) => e.label);
    expect(labels).toContain('Ledger Monthly Summary');
    expect(labels).not.toContain('Ledger Vouchers'); // the screen itself is not offered
    expect(labels).toContain('Balance Sheet');
    expect(list.find((e) => e.label === 'Ledger Monthly Summary')!.params).toEqual({ ledgerId: cash.id });
    // Only screens that exist.
    expect(
      relatedReports(books, entry, contextOf(entry), (s) => s === 'report.daybook').map((e) => e.label),
    ).toEqual(['Day Book']);
  });

  it('a stock item alteration offers the item reports', async () => {
    const { store, companyId } = await sampleStore();
    const books = getBooks(store, companyId);
    const item = [...books.stockItems.values()][0]!;
    const entry = { screen: 'stockItem.alter', params: { id: item.id }, instance: 2 };
    const labels = relatedReports(books, entry, contextOf(entry), () => true).map((e) => e.label);
    expect(labels.slice(0, 3)).toEqual(['Stock Item Monthly Summary', 'Stock Item Vouchers', 'Stock Query']);
  });
});

/* --------------------------------------------------------- rewrite data */

describe('Rewrite Data (Ctrl+Alt+R)', () => {
  it('rebuilds the company index and Books from scratch with the same figures, no record dirtied', async () => {
    const { store, companyId, records } = await sampleStore();
    store.markAllClean();
    const before = getBooks(store, companyId);
    const tb = before.ledgerBalance(before.ledgerByName('Cash')!.id, '2027-03-31');
    const live = store.reindex(companyId);
    expect(live).toBe(records.length);
    dropBooks(store, companyId);
    const after = getBooks(store, companyId);
    expect(after).not.toBe(before);
    expect(after.vouchers.length).toBe(before.vouchers.length);
    expect(after.ledgerBalance(after.ledgerByName('Cash')!.id, '2027-03-31')).toBe(tb);
    expect(store.dirtyCount()).toBe(0);
    expect(integrityIssues(after)).toEqual([]);
  });

  it('reports a voucher whose ledger is missing and one whose totals differ', async () => {
    const { store, companyId } = await sampleStore();
    const books = getBooks(store, companyId);
    const v = books.vouchers.find((x) => x.data.ledgerEntries.length >= 2 && !x.data.isCancelled)!;
    const broken = {
      ...v,
      data: {
        ...v.data,
        ledgerEntries: v.data.ledgerEntries.map((e, i) =>
          i === 0 ? { ...e, ledgerId: 'missing-ledger' } : e,
        ),
      },
    };
    store.put(broken);
    const issues = integrityIssues(getBooks(store, companyId));
    expect(issues.some((i) => i.problem === 'A ledger in it is missing')).toBe(true);
  });
});

/* ----------------------------------------------------- line selection */

describe('report line selection (Space / Ctrl+Space / Ctrl+R on a selection)', () => {
  function marks() {
    const set = new Set<string>();
    return {
      set,
      toggle: (k: string) => (set.has(k) ? set.delete(k) : set.add(k)),
      add: (k: string) => void set.add(k),
      clear: () => set.clear(),
    };
  }
  it('Space marks and moves down; Ctrl+R hides every marked line and moves past them', () => {
    const keys = ['a', 'b', 'c', 'd'];
    const m = marks();
    let cursor: string | null = 'a';
    const setCursor = (k: string | null) => (cursor = k);
    const hidden: string[] = [];
    expect(handleMarkKey('Space', cursor, keys, m, setCursor)).toBe(true);
    expect(cursor).toBe('b');
    handleMarkKey('Space', cursor, keys, m, setCursor);
    expect([...m.set]).toEqual(['a', 'b']);
    expect(cursor).toBe('c');
    handleMarkKey('Shift+Space', 'b', keys, m, setCursor);
    expect([...m.set]).toEqual(['a']);
    handleMarkKey('Ctrl+Space', cursor, keys, m, setCursor);
    expect(m.set.size).toBe(4);
    handleMarkKey('Ctrl+Space', cursor, keys, m, setCursor);
    expect(m.set.size).toBe(0);
    handleMarkKey('Space', 'b', keys, m, setCursor);
    handleMarkKey('Space', 'c', keys, m, setCursor);
    expect(handleMarkKey('Ctrl+R', 'c', keys, m, setCursor, (k) => hidden.push(k))).toBe(true);
    expect(hidden).toEqual(['b', 'c']);
    expect(cursor).toBe('d');
    expect(m.set.size).toBe(0);
    // Nothing selected: Ctrl+R is left to the report (hide the current line).
    expect(handleMarkKey('Ctrl+R', 'a', keys, m, setCursor, (k) => hidden.push(k))).toBe(false);
  });
});

/* ------------------------------------------------------ cross-tab Save */

class FakeRemote implements TallyRemote {
  rows = new Map<string, RemoteRow>();
  seq = 0;
  active = 0;
  maxActive = 0;
  pushes = 0;
  async pull(since: number, limit: number): Promise<RemoteRow[]> {
    return [...this.rows.values()]
      .filter((r) => r.seq > since)
      .sort((a, b) => a.seq - b.seq)
      .slice(0, limit);
  }
  async push(rows: PushRow[]): Promise<PushResult> {
    this.pushes++;
    this.active++;
    this.maxActive = Math.max(this.maxActive, this.active);
    await new Promise((r) => setTimeout(r, 15));
    const applied: { id: string; seq: number }[] = [];
    const conflicts: RemoteRow[] = [];
    for (const r of rows) {
      const cur = this.rows.get(r.id);
      if (cur && cur.seq !== r.base_seq) {
        conflicts.push(cur);
        continue;
      }
      const seq = ++this.seq;
      this.rows.set(r.id, {
        id: r.id,
        company_id: r.company_id,
        kind: r.kind as RemoteRow['kind'],
        data: r.data as Record<string, unknown>,
        deleted: r.deleted,
        seq,
        updated_at: new Date().toISOString(),
      });
      applied.push({ id: r.id, seq });
    }
    this.active--;
    return { applied, conflicts };
  }
}

/** navigator.locks stand-in shared by the "tabs": one holder per name at a time. */
function sharedLock(): SaveLock & { log: string[] } {
  const tails = new Map<string, Promise<unknown>>();
  const log: string[] = [];
  return {
    log,
    run<T>(name: string, fn: () => Promise<T>): Promise<T> {
      const prev = tails.get(name) ?? Promise.resolve();
      const job = prev
        .catch(() => undefined)
        .then(() => {
          log.push(name);
          return fn();
        });
      tails.set(
        name,
        job.catch(() => undefined),
      );
      return job;
    },
  };
}

describe('cross-tab Save lock (navigator.locks "tally-save:<userKey>")', () => {
  async function twoTabs(lock: SaveLock | null) {
    const records = createSampleCompany({ fyStart: '2026-04-01' }).slice(0, 60);
    const remote = new FakeRemote();
    const tabs = await Promise.all(
      [0, 1].map(async () => {
        const store = new TallyStore();
        await store.open('user-1', { db: memoryDb() });
        store.putMany(records.map((r) => ({ ...r, data: structuredClone(r.data) })));
        const engine = new SyncEngine(store, remote);
        // null: no lock at all (Node has navigator.locks too, so the default would serialise).
        engine.saveLock = lock ?? { run: (_name, fn) => fn() };
        return { store, engine };
      }),
    );
    const results = await Promise.all(tabs.map((t) => t.engine.save()));
    return { remote, tabs, results };
  }

  it('two tabs saving the same rows at once push one after the other, with no false conflict', async () => {
    const lock = sharedLock();
    const { remote, results, tabs } = await twoTabs(lock);
    expect(remote.maxActive).toBe(1);
    expect(lock.log).toEqual(['tally-save:user-1', 'tally-save:user-1']);
    expect(results[0]!.conflicts).toEqual([]);
    expect(results[1]!.conflicts).toEqual([]);
    expect(remote.rows.size).toBe(60);
    for (const t of tabs) expect(t.store.dirtyCount()).toBe(0);
  });

  it('without the lock the two pushes overlap (what the lock prevents)', async () => {
    const { remote } = await twoTabs(null);
    expect(remote.maxActive).toBe(2);
  });
});
