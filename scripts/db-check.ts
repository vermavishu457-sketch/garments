/**
 * npm run db:check
 * Applies every migration to an in-memory Postgres and verifies the invariants
 * we promise in the README: RLS enabled on every public table, and no public
 * table without at least a documented reason for having zero policies.
 */
import { createLocalDb, listMigrations } from './lib/local-db';

const SERVICE_ONLY = new Set([
  'number_series',
  'order_otps',
  'webhook_events',
  'rate_limits',
  'email_suppressions',
]);

async function main() {
  const started = Date.now();
  const db = await createLocalDb();
  console.log(`✓ applied ${listMigrations().length} migrations in ${Date.now() - started}ms`);

  const tables = await db.query<{ tablename: string; rowsecurity: boolean; policies: number }>(`
    select t.tablename, t.rowsecurity,
           (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = t.tablename) as policies
    from pg_tables t
    where t.schemaname = 'public'
    order by t.tablename
  `);

  const problems: string[] = [];
  for (const t of tables.rows) {
    if (!t.rowsecurity) problems.push(`RLS is NOT enabled on public.${t.tablename}`);
    if (t.policies === 0 && !SERVICE_ONLY.has(t.tablename)) {
      problems.push(
        `public.${t.tablename} has RLS but no policies (add policies or list it as service-only)`,
      );
    }
  }

  console.log(`✓ ${tables.rows.length} tables, ${tables.rows.reduce((n, t) => n + t.policies, 0)} policies`);
  if (problems.length) {
    console.error('\n✗ Problems:\n' + problems.map((p) => `  - ${p}`).join('\n'));
    process.exit(1);
  }
  console.log('✓ RLS enabled on every table');
  await db.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
