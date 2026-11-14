/**
 * npm run admin:promote -- you@example.com                         → admin
 * npm run admin:promote -- helper@example.com staff --permissions=orders,dispatch
 * npm run admin:promote -- former@example.com customer             → remove admin / staff access
 *
 * The person must have signed up on the site first (/signup). The user is looked up in
 * Supabase Auth (the source of truth for e-mail addresses – `profiles.email` is only a
 * display copy), then `profiles.role` is set with the service-role key, which is the only
 * way besides an existing admin to change a role (see the `protect_profile_columns` trigger).
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY from .env.local.
 */
import { existsSync } from 'node:fs';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { PERMISSION_LABELS, PERMISSIONS, type Permission } from '../lib/auth/permissions';
import type { Database } from '../types/database';

const ROLES = ['admin', 'staff', 'customer'] as const;
type Role = (typeof ROLES)[number];

const USAGE = `Usage:
  npm run admin:promote -- <email> [admin|staff|customer] [--permissions=a,b,c]

  admin      full access to /admin (default)
  staff      access only to the areas listed in --permissions
  customer   removes admin / staff access

Staff permissions:
${PERMISSIONS.map((p) => `  ${p.padEnd(11)} ${PERMISSION_LABELS[p]}`).join('\n')}`;

class UsageError extends Error {}

function parseArgs(argv: string[]): { email: string; role: Role; permissions: Permission[] } {
  const positional = argv.filter((a) => !a.startsWith('--'));
  const flags = argv.filter((a) => a.startsWith('--'));
  const [email, roleArg = 'admin', ...rest] = positional;

  if (!email) throw new UsageError('Missing e-mail address.');
  if (rest.length) throw new UsageError(`Unexpected argument: ${rest.join(' ')}`);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UsageError(`"${email}" is not an e-mail address.`);
  if (!(ROLES as readonly string[]).includes(roleArg)) {
    throw new UsageError(`Unknown role "${roleArg}". Use one of: ${ROLES.join(', ')}.`);
  }
  const role = roleArg as Role;

  let permissions: Permission[] = [];
  for (const flag of flags) {
    const match = /^--permissions=(.*)$/.exec(flag);
    if (!match) throw new UsageError(`Unknown option: ${flag}`);
    const requested = match[1]!
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    const invalid = requested.filter((p) => !(PERMISSIONS as readonly string[]).includes(p));
    if (invalid.length) throw new UsageError(`Unknown permission: ${invalid.join(', ')}`);
    permissions = [...new Set(requested)] as Permission[];
  }
  if (permissions.length && role !== 'staff') {
    throw new UsageError('--permissions only applies to the staff role (admins can do everything).');
  }
  return { email: email.toLowerCase(), role, permissions };
}

function connect(): SupabaseClient<Database> {
  for (const file of ['.env.local', '.env']) {
    if (existsSync(file)) {
      try {
        process.loadEnvFile(file);
      } catch {
        // unreadable env file: fall through to the "not configured" message below
      }
    }
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) {
    throw new Error(
      'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local\n' +
        '(Supabase dashboard → Project Settings → API).',
    );
  }
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** The Auth admin API has no "get by e-mail", so page through the user list (newest projects are small). */
async function findUserByEmail(db: SupabaseClient<Database>, email: string): Promise<User | null> {
  const perPage = 200;
  for (let page = 1; page <= 500; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw new Error(
        `Could not list users: ${error.message}\n` +
          'Check that SUPABASE_SERVICE_ROLE_KEY is the service_role key (not the anon key) of this project.',
      );
    }
    const match = data.users.find((u) => u.email?.toLowerCase() === email);
    if (match) return match;
    if (data.users.length < perPage) return null;
  }
  return null;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    return;
  }
  const { email, role, permissions } = parseArgs(argv);
  const db = connect();

  const user = await findUserByEmail(db, email);
  if (!user) {
    throw new Error(
      `No account found for ${email}.\n` +
        'Ask them to sign up on the website first (/signup), then run this command again.',
    );
  }
  if (!user.email_confirmed_at) {
    console.warn(`! ${email} has not confirmed their e-mail address yet. Promoting anyway.`);
  }

  const { data: before, error: readError } = await db
    .from('profiles')
    .select('role, staff_permissions')
    .eq('id', user.id)
    .maybeSingle();
  if (readError) {
    throw new Error(
      `Could not read the profile: ${readError.message}\n` +
        'If the table does not exist yet, apply the migrations first: npm run db:push',
    );
  }

  // Staff keep exactly the listed areas; admins and customers carry no per-area list.
  const staffPermissions = role === 'staff' ? permissions : [];
  const { data: after, error: writeError } = before
    ? await db
        .from('profiles')
        .update({ role, staff_permissions: staffPermissions })
        .eq('id', user.id)
        .select('role, staff_permissions')
        .single()
    : // the signup trigger normally creates the row; create it if the user predates the migrations
      await db
        .from('profiles')
        .insert({
          id: user.id,
          email: user.email ?? email,
          phone: user.phone || null,
          role,
          staff_permissions: staffPermissions,
        })
        .select('role, staff_permissions')
        .single();
  if (writeError || !after)
    throw new Error(`Could not update the profile: ${writeError?.message ?? 'no row returned'}`);
  if (after.role !== role) {
    throw new Error(
      `The role is still "${after.role}". The key in SUPABASE_SERVICE_ROLE_KEY is probably the anon key – ` +
        'only the service_role key may change roles.',
    );
  }

  const { error: auditError } = await db.from('audit_log').insert({
    actor_id: null,
    actor_email: 'cli:admin:promote',
    action: 'team.role',
    entity_type: 'profile',
    entity_id: user.id,
    summary: `Role of ${email} set to ${role} from the command line`,
    diff: { before: before ?? null, after },
  });
  if (auditError)
    console.warn(`! role changed, but the audit entry could not be written: ${auditError.message}`);

  console.log(
    `✓ ${email} is now ${role === 'customer' ? 'a customer (no admin access)' : role}${before ? ` (was ${before.role})` : ''}.`,
  );
  if (role === 'staff') {
    console.log(
      staffPermissions.length
        ? `  Areas: ${staffPermissions.join(', ')}`
        : '  No areas granted yet: they can open the dashboard only. Add areas with --permissions=… or in Admin → Team.',
    );
  }
  if (role !== 'customer')
    console.log('  They can sign in at /login and open /admin (sign out and in again if already signed in).');
}

main().catch((error: unknown) => {
  if (error instanceof UsageError) {
    console.error(`${error.message}\n\n${USAGE}`);
  } else {
    console.error(error instanceof Error ? error.message : error);
  }
  process.exit(1);
});
