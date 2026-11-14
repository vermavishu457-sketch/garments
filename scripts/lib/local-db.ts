/**
 * In-memory Postgres (PGlite = real Postgres compiled to WASM) with just enough
 * of Supabase's environment stubbed (auth schema, storage schema, API roles) to
 * apply `supabase/migrations/*.sql` unchanged.
 *
 * Used by:
 *   - `npm run db:check`  → proves every migration applies cleanly
 *   - `npm run db:types`  → generates types/database.ts from the real schema
 *   - `tests/rls/*`       → RLS test-suite (no Docker / Supabase project needed)
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';

export const MIGRATIONS_DIR = join(process.cwd(), 'supabase', 'migrations');

const SUPABASE_STUBS = /* sql */ `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;

  create schema if not exists extensions;
  grant usage on schema extensions to anon, authenticated, service_role;
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text unique,
    phone text unique,
    raw_user_meta_data jsonb not null default '{}'::jsonb,
    email_confirmed_at timestamptz,
    phone_confirmed_at timestamptz,
    created_at timestamptz not null default now()
  );

  -- Same contract as Supabase: the API sets request.jwt.claims per request.
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(
      coalesce(
        nullif(current_setting('request.jwt.claim.sub', true), ''),
        nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
      ), ''
    )::uuid
  $$;
  create function auth.role() returns text language sql stable as $$
    select coalesce(
      nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
      current_user::text
    )
  $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on all functions in schema auth to anon, authenticated, service_role;
  grant select on auth.users to service_role;

  create schema storage;
  create table storage.buckets (
    id text primary key,
    name text not null,
    public boolean not null default false,
    file_size_limit bigint,
    allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text,
    owner uuid,
    created_at timestamptz default now()
  );
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1 : array_length(string_to_array(name, '/'), 1) - 1]
  $$;
  grant usage on schema storage to anon, authenticated, service_role;
  grant all on all tables in schema storage to anon, authenticated, service_role;
`;

export function listMigrations(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

export async function createLocalDb(options: { migrate?: boolean } = {}): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { pg_trgm } });
  await db.exec(SUPABASE_STUBS);
  if (options.migrate !== false) {
    for (const file of listMigrations()) {
      const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
      try {
        await db.exec(sql);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`Migration ${file} failed: ${message}`, { cause: error });
      }
    }
  }
  return db;
}

/* ----------------------------- test helpers ------------------------------ */

export type ApiRole = 'anon' | 'authenticated' | 'service_role';

/**
 * Run `fn` the way a Supabase API request would: inside a transaction, as the
 * given Postgres role, with the JWT `sub` claim set. Always rolls back the role.
 */
export async function asRole<T>(
  db: PGlite,
  role: ApiRole,
  userId: string | null,
  fn: (q: <R = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<R[]>) => Promise<T>,
): Promise<T> {
  const claims = JSON.stringify({ sub: userId ?? '', role });
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [claims]);
  await db.exec(`set role ${role}`);
  try {
    return await fn(async <R>(sql: string, params: unknown[] = []) => {
      const result = await db.query<R>(sql, params);
      return result.rows;
    });
  } finally {
    await db.exec('reset role');
    await db.query(`select set_config('request.jwt.claims', '', false)`);
  }
}

/** Insert an auth user (fires the profile trigger) and optionally elevate the profile. */
export async function createTestUser(
  db: PGlite,
  input: {
    email: string;
    phone?: string;
    role?: 'customer' | 'b2b' | 'staff' | 'admin';
    b2bStatus?: 'none' | 'pending' | 'approved' | 'rejected';
    staffPermissions?: string[];
  },
): Promise<string> {
  await db.exec('reset role');
  const { rows } = await db.query<{ id: string }>(
    `insert into auth.users (email, phone, email_confirmed_at) values ($1, $2, now()) returning id`,
    [input.email, input.phone ?? null],
  );
  const id = rows[0]!.id;
  if (input.role || input.b2bStatus || input.staffPermissions) {
    await db.query(
      `update public.profiles set role = $2, b2b_status = $3, staff_permissions = $4 where id = $1`,
      [id, input.role ?? 'customer', input.b2bStatus ?? 'none', input.staffPermissions ?? []],
    );
  }
  return id;
}
