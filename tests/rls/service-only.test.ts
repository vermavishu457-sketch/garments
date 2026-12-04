/**
 * RLS · things only trusted server code (service role) may touch, plus schema-wide
 * invariants read from the Postgres catalog so a future migration cannot quietly
 * add an unprotected table or a callable privileged function.
 */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ANON, bootWorld, count, expectDenied, run, SERVICE, truth, type Actor, type World } from './helpers';

let db: PGlite;
let w: World;

beforeAll(async () => {
  ({ db, w } = await bootWorld());
});
afterAll(async () => {
  await db.close();
});

const SERVICE_ONLY_TABLES = [
  'number_series',
  'order_otps',
  'webhook_events',
  'rate_limits',
  'email_suppressions',
] as const;

const NIL = '00000000-0000-0000-0000-000000000000';
/** Privileged functions and a syntactically valid call for each. */
const SERVICE_ONLY_RPCS: Array<[name: string, call: string]> = [
  ['create_order', `select public.create_order('{"shipping_address": {}}'::jsonb, '[]'::jsonb)`],
  ['next_number', `select public.next_number('order', 'ORD')`],
  ['next_number (invoice series)', `select public.next_number('invoice', 'INV', 5)`],
  ['check_rate_limit', `select public.check_rate_limit('login:1.2.3.4', 1000000, 60)`],
  ['claim_guest_records', `select public.claim_guest_records('${NIL}'::uuid)`],
  ['restock_order', `select public.restock_order('${NIL}'::uuid)`],
  ['recompute_order_payment_totals', `select public.recompute_order_payment_totals('${NIL}'::uuid)`],
  ['refresh_product_facets', `select public.refresh_product_facets('${NIL}'::uuid)`],
];

const callers = (): Array<[string, Actor]> => [
  ['anon', ANON],
  ['a customer', w.actors.alice],
  ['an approved B2B buyer', w.actors.b2b],
  ['staff', w.actors.staff],
  ['an admin', w.actors.admin],
];

describe('service-only tables', () => {
  it.each(SERVICE_ONLY_TABLES.map((t) => [t]))(
    '%s: unreadable and unwritable for anon and every signed-in role',
    async (table) => {
      for (const [label, actor] of callers()) {
        await expectDenied(run(db, actor, `select * from public.${table}`)).catch((error: unknown) => {
          throw new Error(`${label} could read ${table}: ${String(error)}`);
        });
        await expectDenied(run(db, actor, `insert into public.${table} default values`));
        await expectDenied(
          run(
            db,
            actor,
            `update public.${table} set ${table === 'email_suppressions' ? 'reason' : table === 'rate_limits' ? 'count' : table === 'number_series' ? 'last_value' : table === 'order_otps' ? 'attempts' : 'status'} = default`,
          ),
        );
        await expectDenied(run(db, actor, `delete from public.${table}`));
      }
    },
  );

  it.each(SERVICE_ONLY_TABLES.map((t) => [t]))('%s: the service role can read it', async (table) => {
    expect(await count(db, SERVICE, table)).toBeGreaterThan(0);
  });

  it('no API role holds any privilege on them', async () => {
    for (const table of SERVICE_ONLY_TABLES) {
      for (const role of ['anon', 'authenticated']) {
        for (const privilege of [
          'select',
          'insert',
          'update',
          'delete',
          'truncate',
          'references',
          'trigger',
        ]) {
          const [row] = await truth<{ ok: boolean }>(db, `select has_table_privilege($1, $2, $3) as ok`, [
            role,
            `public.${table}`,
            privilege,
          ]);
          expect(row!.ok, `${role} ${privilege} on ${table}`).toBe(false);
        }
      }
    }
  });

  it('OTP hashes, webhook payloads and the invoice counter cannot leak through joins', async () => {
    await expectDenied(
      run(
        db,
        w.actors.alice,
        `select o.order_number, t.code_hash from public.orders o join public.order_otps t on t.order_id = o.id`,
      ),
    );
    await expectDenied(run(db, w.actors.admin, `select payload from public.webhook_events`));
    await expectDenied(
      run(db, w.actors.staff, `select last_value from public.number_series where series = 'invoice'`),
    );
  });
});

describe('service-only functions (RPC)', () => {
  it.each(SERVICE_ONLY_RPCS)('%s cannot be executed by anon or any signed-in user', async (_name, call) => {
    for (const [label, actor] of callers()) {
      await expect(run(db, actor, call), `${label}: ${call}`).rejects.toThrow(
        /permission denied for function/i,
      );
    }
  });

  it('nothing happened as a side effect of the refused calls', async () => {
    expect((await truth(db, `select 1 from public.orders where order_number like 'ORD-20%'`)).length).toBe(0);
    expect((await truth(db, `select 1 from public.number_series where series = 'order'`)).length).toBe(0);
    expect((await truth(db, `select 1 from public.rate_limits where key = 'login:1.2.3.4'`)).length).toBe(0);
    const [invoice] = await truth<{ last_value: number }>(
      db,
      `select last_value from public.number_series where series = 'invoice'`,
    );
    expect(invoice!.last_value).toBe(41);
  });

  it('the service role can execute all of them', async () => {
    for (const [name, call] of SERVICE_ONLY_RPCS) {
      if (name === 'create_order') continue; // exercised with real data in functions.test.ts
      await expect(run(db, SERVICE, call), name).resolves.toBeDefined();
    }
  });

  it('exactly seven helper functions are callable by API roles', async () => {
    const rows = await truth<{ name: string; anon: boolean; authenticated: boolean }>(
      db,
      `select p.proname as name,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as authenticated
       from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.prokind = 'f'
         and p.prorettype <> 'pg_catalog.trigger'::regtype   -- trigger functions cannot be called directly
       order by 1`,
    );
    const callable = rows.filter((r) => r.anon || r.authenticated).map((r) => r.name);
    expect(callable).toEqual([
      'has_permission',
      'has_purchased',
      'is_admin',
      'is_approved_b2b',
      'is_staff',
      'search_products',
      // Accounts books sync (/admin/tally): authenticated only, checks has_permission('accounts')
      // itself (tests/rls/tally.test.ts covers the refusal for everyone else).
      'tally_push',
    ]);
    // every other function is locked for both roles
    for (const row of rows) {
      if (!callable.includes(row.name))
        expect([row.name, row.anon, row.authenticated]).toEqual([row.name, false, false]);
    }
  });

  it('PUBLIC (the implicit everyone-role) holds no EXECUTE on privileged functions', async () => {
    const rows = await truth<{ name: string }>(
      db,
      `select p.proname as name
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prokind = 'f' and p.prosecdef
         and p.prorettype <> 'pg_catalog.trigger'::regtype
         and (p.proacl is null or exists (
           select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'
         ))`,
    );
    expect(rows.map((r) => r.name)).toEqual([]);
  });
});

describe('schema-wide invariants', () => {
  it('row level security is enabled on every public table', async () => {
    const rows = await truth<{ tablename: string; rowsecurity: boolean }>(
      db,
      `select tablename, rowsecurity from pg_tables where schemaname = 'public'`,
    );
    expect(rows.length).toBeGreaterThan(50);
    expect(rows.filter((r) => !r.rowsecurity).map((r) => r.tablename)).toEqual([]);
  });

  it('only the documented service-only tables have zero policies', async () => {
    const rows = await truth<{ tablename: string }>(
      db,
      `select t.tablename from pg_tables t
       where t.schemaname = 'public'
         and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t.tablename)
       order by 1`,
    );
    expect(rows.map((r) => r.tablename)).toEqual([...SERVICE_ONLY_TABLES].sort());
  });

  it('no policy is written for the PUBLIC role with a bare "true" on a private table', async () => {
    const rows = await truth<{ tablename: string; policyname: string; cmd: string }>(
      db,
      `select tablename, policyname, cmd from pg_policies
       where schemaname = 'public' and (qual = 'true' or with_check = 'true') order by 1, 2`,
    );
    // open READ policies are fine only on reference data that is public by nature
    expect(rows.map((r) => `${r.tablename}:${r.cmd}`)).toEqual([
      'collection_products:SELECT',
      'size_charts:SELECT',
      'translations:SELECT',
    ]);
  });

  it('every SECURITY DEFINER function pins its search_path (no schema-hijack)', async () => {
    const rows = await truth<{ name: string; config: string[] | null }>(
      db,
      `select p.proname as name, p.proconfig as config
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosecdef order by 1`,
    );
    expect(rows.length).toBeGreaterThan(10);
    for (const row of rows) {
      expect(
        row.config?.some((c) => c.startsWith('search_path=')),
        `${row.name} has no search_path`,
      ).toBe(true);
    }
  });

  it('there are no views or materialized views that could bypass RLS', async () => {
    const views = await truth(db, `select viewname from pg_views where schemaname = 'public'`);
    const matviews = await truth(db, `select matviewname from pg_matviews where schemaname = 'public'`);
    expect(views).toEqual([]);
    expect(matviews).toEqual([]);
  });

  it('API roles cannot create objects in, or alter, the public schema', async () => {
    for (const actor of [ANON, w.actors.alice, w.actors.admin]) {
      await expect(run(db, actor, `create table public.loot (x int)`)).rejects.toThrow(/permission denied/i);
      await expect(run(db, actor, `alter table public.orders disable row level security`)).rejects.toThrow(
        /must be owner|permission denied/i,
      );
      await expect(
        run(db, actor, `drop policy "orders: read own or staff" on public.orders`),
      ).rejects.toThrow(/must be owner|permission denied/i);
      await expect(run(db, actor, `truncate public.audit_log`)).rejects.toThrow(/permission denied/i);
    }
  });

  it('auth.users is not readable through the API roles', async () => {
    for (const actor of [ANON, w.actors.alice, w.actors.admin]) {
      await expect(run(db, actor, `select email from auth.users`)).rejects.toThrow(/permission denied/i);
    }
  });

  it('forging the JWT role claim does not help: the database role decides', async () => {
    // an "authenticated" connection whose token claims role=service_role still runs as authenticated
    await db.exec('reset role');
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [
      JSON.stringify({
        sub: w.ids.aliceId,
        role: 'service_role',
        app_metadata: { role: 'admin' },
        user_metadata: { role: 'admin' },
      }),
    ]);
    await db.exec('set role authenticated');
    try {
      const orders = await db.query<{ n: number }>(`select count(*)::int as n from public.orders`);
      expect(orders.rows[0]!.n).toBe(2);
      const flags = await db.query<{ admin: boolean; staff: boolean }>(
        `select public.is_admin() as admin, public.is_staff() as staff`,
      );
      expect(flags.rows[0]).toEqual({ admin: false, staff: false });
      await expect(db.query(`select * from public.webhook_events`)).rejects.toThrow(/permission denied/i);
    } finally {
      await db.exec('reset role');
      await db.query(`select set_config('request.jwt.claims', '', false)`);
    }
  });
});
