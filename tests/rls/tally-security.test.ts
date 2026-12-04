/**
 * tally_push hardening (review-security):
 *  · a push can never move a record to another company or turn it into another kind
 *    (it is answered with the stored row as a conflict), and a company row must have
 *    company_id = id;
 *  · deletes keep no data in the cloud (tombstones are stored as `{}`);
 *  · one call is capped in total size, not only per row.
 */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootWorld, run, truth, type World } from './helpers';

let db: PGlite;
let w: World;

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000001';
const LEDGER_A = 'aaaaaaaa-0000-4000-8000-000000000002';
const VOUCHER_B = 'bbbbbbbb-0000-4000-8000-000000000002';
const EMPLOYEE_A = 'aaaaaaaa-0000-4000-8000-000000000003';

type Row = {
  id: string;
  company_id: string;
  kind: string;
  data: Record<string, unknown>;
  deleted: boolean;
  base_seq: number;
};
type PushResult = {
  applied: { id: string; seq: number }[];
  conflicts: { id: string; company_id: string; kind: string; seq: number }[];
};

const row = (
  id: string,
  company_id: string,
  kind: string,
  data: Record<string, unknown>,
  base_seq = 0,
  deleted = false,
): Row => ({
  id,
  company_id,
  kind,
  data,
  deleted,
  base_seq,
});

async function push(rows: Row[]): Promise<PushResult> {
  const [res] = await run<{ r: PushResult }>(db, w.actors.admin, `select public.tally_push($1::jsonb) as r`, [
    JSON.stringify(rows),
  ]);
  return res!.r;
}

async function stored(id: string) {
  const [r] = await truth<{
    company_id: string;
    kind: string;
    data: Record<string, unknown>;
    deleted: boolean;
    seq: string;
  }>(db, `select company_id::text, kind, data, deleted, seq::text from public.tally_records where id = $1`, [
    id,
  ]);
  return r;
}

beforeAll(async () => {
  ({ db, w } = await bootWorld());
  const res = await push([
    row(A, A, 'company', { name: 'A Garments' }),
    row(B, B, 'company', { name: 'B Exports' }),
    row(LEDGER_A, A, 'ledger', { name: 'Cash' }),
    row(VOUCHER_B, B, 'voucher', { date: '2026-04-01' }),
    row(EMPLOYEE_A, A, 'employee', { name: 'Ravi', pan: 'ABCDE1234F', bankAccount: '1234567890' }),
  ]);
  expect(res.applied).toHaveLength(5);
});
afterAll(async () => {
  await db.close();
});

describe('tally_push: a record keeps its company and kind', () => {
  it('a push that would move a ledger to another company and re-type it is a conflict, not a write', async () => {
    const before = await stored(LEDGER_A);
    const res = await push([row(LEDGER_A, B, 'voucher', { date: '2026-04-02' }, Number(before!.seq))]);
    expect(res.applied).toEqual([]);
    expect(res.conflicts).toHaveLength(1);
    expect(res.conflicts[0]).toMatchObject({ id: LEDGER_A, company_id: A, kind: 'ledger' });
    expect(await stored(LEDGER_A)).toEqual(before);
  });

  it("company B's row cannot be turned into a ledger of company A (B would vanish everywhere)", async () => {
    const before = await stored(B);
    const res = await push([row(B, A, 'ledger', { name: 'Hijacked' }, Number(before!.seq))]);
    expect(res.applied).toEqual([]);
    expect(res.conflicts.map((c) => c.id)).toEqual([B]);
    expect(await stored(B)).toEqual(before);
  });

  it('a company row must have company_id = id', async () => {
    await expect(
      push([row('cccccccc-0000-4000-8000-000000000001', A, 'company', { name: 'Odd' })]),
    ).rejects.toThrow(/company_id = id/);
    const [n] = await truth<{ n: number }>(
      db,
      `select count(*)::int as n from public.tally_records where id = 'cccccccc-0000-4000-8000-000000000001'`,
    );
    expect(n!.n).toBe(0);
  });

  it('a normal update of the same record still works', async () => {
    const before = await stored(VOUCHER_B);
    const res = await push([row(VOUCHER_B, B, 'voucher', { date: '2026-04-03' }, Number(before!.seq))]);
    expect(res.conflicts).toEqual([]);
    expect((await stored(VOUCHER_B))!.data).toEqual({ date: '2026-04-03' });
  });
});

describe('tally_push: deletes keep no personal data', () => {
  it('a tombstone is stored with empty data even when the client sends the old details', async () => {
    const before = await stored(EMPLOYEE_A);
    const res = await push([
      row(EMPLOYEE_A, A, 'employee', { name: 'Ravi', pan: 'ABCDE1234F' }, Number(before!.seq), true),
    ]);
    expect(res.applied).toHaveLength(1);
    const after = await stored(EMPLOYEE_A);
    expect(after).toMatchObject({ deleted: true, data: {} });
    // …and that is what every device downloads.
    const rows = await run<{ data: Record<string, unknown> }>(
      db,
      w.actors.admin,
      `select data from public.tally_records where id = $1`,
      [EMPLOYEE_A],
    );
    expect(rows).toEqual([{ data: {} }]);
  });
});

describe('tally_push: size of one call', () => {
  it('refuses a call over 16 MB before taking the writers lock', async () => {
    const big = 'x'.repeat(400_000);
    const rows = Array.from({ length: 41 }, (_, i) =>
      row(`dddddddd-0000-4000-8000-${String(i).padStart(12, '0')}`, A, 'ledger', {
        name: `L${i}`,
        notes: big,
      }),
    );
    await expect(push(rows)).rejects.toThrow(/push too large/);
    const [n] = await truth<{ n: number }>(
      db,
      `select count(*)::int as n from public.tally_records where id::text like 'dddddddd%'`,
    );
    expect(n!.n).toBe(0);
  });
});
