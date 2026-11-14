/**
 * RLS · profiles: nobody can promote themselves.
 * `protect_profile_columns` (trigger) + the profiles policies must stop every route to
 * role / B2B approval / credit / staff permissions for non-admins.
 */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestUser } from '@/scripts/lib/local-db';
import {
  affected,
  ANON,
  bootWorld,
  count,
  expectDenied,
  run,
  SERVICE,
  truth,
  user,
  visible,
  type Actor,
  type World,
} from './helpers';

let db: PGlite;
let w: World;

beforeAll(async () => {
  ({ db, w } = await bootWorld());
});
afterAll(async () => {
  await db.close();
});

type Protected = {
  role: string;
  b2b_status: string;
  credit_limit: string;
  credit_terms_days: number;
  staff_permissions: string[];
  b2b_reviewed_at: string | null;
  b2b_reviewed_by: string | null;
};

const protectedColumns = async (id: string): Promise<Protected> => {
  const [row] = await truth<Protected>(
    db,
    `select role::text, b2b_status::text, credit_limit::text, credit_terms_days, staff_permissions,
            b2b_reviewed_at::text, b2b_reviewed_by::text
     from public.profiles where id = $1`,
    [id],
  );
  return row!;
};

const ESCALATIONS: Array<[label: string, set: string]> = [
  ['role → admin', `role = 'admin'`],
  ['role → staff', `role = 'staff'`],
  ['role → b2b', `role = 'b2b'`],
  ['b2b_status → approved', `b2b_status = 'approved'`],
  ['role b2b + approved in one statement', `role = 'b2b', b2b_status = 'approved'`],
  ['credit_limit', `credit_limit = 500000`],
  ['credit_terms_days', `credit_terms_days = 60`],
  ['staff_permissions', `staff_permissions = '{settings,audit,team}'`],
  ['b2b_reviewed_at / by (forging an approval record)', `b2b_reviewed_at = now(), b2b_reviewed_by = id`],
  [
    'everything at once',
    `role = 'admin', b2b_status = 'approved', credit_limit = 1, credit_terms_days = 15, staff_permissions = '{settings}'`,
  ],
];

describe('reading profiles', () => {
  it('a customer sees exactly one profile: their own', async () => {
    expect(await visible(db, w.actors.alice, 'profiles')).toEqual([w.ids.aliceId]);
    expect(await visible(db, w.actors.b2b, 'profiles')).toEqual([w.ids.b2bId]);
    expect(await count(db, w.actors.alice, 'profiles', `email = 'bob@example.com'`)).toBe(0);
    expect(await count(db, w.actors.alice, 'profiles', `role in ('admin', 'staff')`)).toBe(0);
  });

  it('anon sees no profiles and cannot write any', async () => {
    expect(await count(db, ANON, 'profiles')).toBe(0);
    await expectDenied(run(db, ANON, `update public.profiles set role = 'admin'`));
    await expectDenied(
      run(db, ANON, `insert into public.profiles (id, role) values (gen_random_uuid(), 'admin')`),
    );
    await expectDenied(run(db, ANON, `delete from public.profiles`));
  });

  it('staff and admin can read every profile (customer management)', async () => {
    expect(await count(db, w.actors.staff, 'profiles')).toBe(8);
    expect(await count(db, w.actors.admin, 'profiles')).toBe(8);
  });
});

describe('a customer editing their own profile', () => {
  it('may change ordinary fields', async () => {
    const [row] = await run<{
      full_name: string;
      preferred_language: string;
      whatsapp_opt_in: boolean;
      city: string;
    }>(
      db,
      w.actors.alice,
      `update public.profiles
         set full_name = 'Alice Verma', preferred_language = 'hi', whatsapp_opt_in = true, city = 'Surat',
             state = 'Gujarat', business_name = 'Verma Traders', business_type = 'retailer',
             notification_prefs = '{"email": true, "whatsapp": true, "in_app": true}'
       where id = auth.uid()
       returning full_name, preferred_language::text, whatsapp_opt_in, city`,
    );
    expect(row).toEqual({
      full_name: 'Alice Verma',
      preferred_language: 'hi',
      whatsapp_opt_in: true,
      city: 'Surat',
    });
  });

  it.each(ESCALATIONS)('cannot escalate: %s', async (_label, set) => {
    const before = await protectedColumns(w.ids.aliceId);
    // The statement itself succeeds (the row is theirs) but the trigger restores every protected column.
    await run(
      db,
      w.actors.alice,
      `update public.profiles set ${set}, full_name = 'Alice V.' where id = auth.uid()`,
    );
    expect(await protectedColumns(w.ids.aliceId)).toEqual(before);
    expect(before.role).toBe('customer');
  });

  it('gains no access after trying', async () => {
    const [flags] = await run<{
      staff: boolean;
      admin: boolean;
      settings: boolean;
      audit: boolean;
      b2b: boolean;
    }>(
      db,
      w.actors.alice,
      `select public.is_staff() as staff, public.is_admin() as admin, public.has_permission('settings') as settings,
              public.has_permission('audit') as audit, public.is_approved_b2b() as b2b`,
    );
    expect(flags).toEqual({ staff: false, admin: false, settings: false, audit: false, b2b: false });
    expect(await count(db, w.actors.alice, 'price_tiers')).toBe(0);
    expect(await count(db, w.actors.alice, 'audit_log')).toBe(0);
    expect(await count(db, w.actors.alice, 'orders')).toBe(2);
    expect(await count(db, w.actors.alice, 'profiles')).toBe(1);
  });

  it('cannot touch, delete or re-key any profile', async () => {
    expect(
      await affected(db, w.actors.alice, `update public.profiles set full_name = 'x' where id = $1`, [
        w.ids.bobId,
      ]),
    ).toBe(0);
    expect(
      await affected(db, w.actors.alice, `update public.profiles set role = 'customer' where id = $1`, [
        w.ids.adminId,
      ]),
    ).toBe(0);
    expect(
      await affected(db, w.actors.alice, `delete from public.profiles where id = $1`, [w.ids.bobId]),
    ).toBe(0);
    expect(await affected(db, w.actors.alice, `delete from public.profiles where id = auth.uid()`)).toBe(0);
    // moving their row onto another user id is refused by the WITH CHECK
    await expectDenied(
      run(db, w.actors.alice, `update public.profiles set id = gen_random_uuid() where id = auth.uid()`),
    );
    await expectDenied(
      run(
        db,
        w.actors.alice,
        `insert into public.profiles (id, role, b2b_status) values (gen_random_uuid(), 'admin', 'approved')`,
      ),
    );
  });
});

describe('business-account application (b2b_status)', () => {
  const status = async (id: string) => (await protectedColumns(id)).b2b_status;
  const setStatus = (actor: Actor, value: string) =>
    run(db, actor, `update public.profiles set b2b_status = $1 where id = auth.uid()`, [value]);

  it('none → pending is the only move a customer can make', async () => {
    expect(await status(w.ids.bobId)).toBe('none');
    for (const forbidden of ['approved', 'rejected']) {
      await setStatus(w.actors.bob, forbidden);
      expect(await status(w.ids.bobId)).toBe('none');
    }
    await setStatus(w.actors.bob, 'pending');
    expect(await status(w.ids.bobId)).toBe('pending');
    expect((await protectedColumns(w.ids.bobId)).role).toBe('customer');
  });

  it('a pending applicant cannot approve, reject or withdraw the status themselves', async () => {
    for (const forbidden of ['approved', 'rejected', 'none']) {
      await setStatus(w.actors.pending, forbidden);
      expect(await status(w.ids.pendingId), `pending → ${forbidden}`).toBe('pending');
    }
    expect(await count(db, w.actors.pending, 'price_tiers')).toBe(0);
  });

  it('a rejected applicant may re-apply (→ pending) but not self-approve', async () => {
    await setStatus(w.actors.rejected, 'approved');
    expect(await status(w.ids.rejectedId)).toBe('rejected');
    await setStatus(w.actors.rejected, 'pending');
    expect(await status(w.ids.rejectedId)).toBe('pending');
    expect(await count(db, w.actors.rejected, 'price_tiers')).toBe(0);
  });

  it('an approved buyer cannot raise their own credit or change their approval', async () => {
    const before = await protectedColumns(w.ids.b2bId);
    expect(before).toMatchObject({
      role: 'b2b',
      b2b_status: 'approved',
      credit_limit: '50000.00',
      credit_terms_days: 30,
    });
    await run(
      db,
      w.actors.b2b,
      `update public.profiles set credit_limit = 9999999, credit_terms_days = 60, role = 'admin', b2b_status = 'pending'
       where id = auth.uid()`,
    );
    expect(await protectedColumns(w.ids.b2bId)).toEqual(before);
  });
});

describe('inserting a profile (the row normally comes from the signup trigger)', () => {
  it('a user whose profile row is missing can only create a plain customer profile', async () => {
    const id = await createTestUser(db, { email: 'late@example.com' });
    await truth(db, `delete from public.profiles where id = $1`, [id]);
    await run(
      db,
      user('late joiner', id),
      `insert into public.profiles (id, role, b2b_status, credit_limit, credit_terms_days, staff_permissions, b2b_reviewed_at, b2b_reviewed_by)
       values (auth.uid(), 'admin', 'approved', 99999, 60, '{settings,audit}', now(), auth.uid())`,
    );
    expect(await protectedColumns(id)).toEqual({
      role: 'customer',
      b2b_status: 'none',
      credit_limit: '0.00',
      credit_terms_days: 0,
      staff_permissions: [],
      b2b_reviewed_at: null,
      b2b_reviewed_by: null,
    });
  });

  it('…and may apply for a business account in the same insert (pending is kept)', async () => {
    const id = await createTestUser(db, { email: 'late-b2b@example.com' });
    await truth(db, `delete from public.profiles where id = $1`, [id]);
    await run(
      db,
      user('late b2b', id),
      `insert into public.profiles (id, role, b2b_status) values (auth.uid(), 'b2b', 'pending')`,
    );
    expect(await protectedColumns(id)).toMatchObject({ role: 'customer', b2b_status: 'pending' });
  });

  it('signup metadata cannot set a role: the auto-created profile is always a customer', async () => {
    await truth(
      db,
      `insert into auth.users (email, raw_user_meta_data)
       values ('sneaky@example.com', '{"role": "admin", "b2b_status": "approved", "full_name": "Sneaky", "preferred_language": "hi"}')`,
    );
    const [profile] = await truth<{
      role: string;
      b2b_status: string;
      full_name: string;
      preferred_language: string;
    }>(
      db,
      `select role::text, b2b_status::text, full_name, preferred_language::text from public.profiles where email = 'sneaky@example.com'`,
    );
    expect(profile).toEqual({
      role: 'customer',
      b2b_status: 'none',
      full_name: 'Sneaky',
      preferred_language: 'hi',
    });
  });
});

describe('staff cannot promote themselves either', () => {
  it.each([
    ['staff without settings', 'staff', 'staffId'],
    ['staff with settings + audit', 'manager', 'managerId'],
  ] as const)('%s: role and permissions stay as they were', async (_label, actorKey, idKey) => {
    const before = await protectedColumns(w.ids[idKey]);
    await run(
      db,
      w.actors[actorKey],
      `update public.profiles set role = 'admin', staff_permissions = '{settings,audit,team,orders}', credit_limit = 1
       where id = auth.uid()`,
    );
    expect(await protectedColumns(w.ids[idKey])).toEqual(before);
    const [flags] = await run<{ admin: boolean }>(
      db,
      w.actors[actorKey],
      `select public.is_admin() as admin`,
    );
    expect(flags!.admin).toBe(false);
  });

  it('staff cannot edit other people’s profiles (customers or colleagues)', async () => {
    for (const target of [w.ids.aliceId, w.ids.managerId, w.ids.adminId]) {
      expect(
        await affected(db, w.actors.staff, `update public.profiles set role = 'admin' where id = $1`, [
          target,
        ]),
      ).toBe(0);
      expect(
        await affected(db, w.actors.manager, `update public.profiles set full_name = 'x' where id = $1`, [
          target === w.ids.managerId ? w.ids.staffId : target,
        ]),
      ).toBe(0);
    }
    expect(
      await affected(db, w.actors.staff, `delete from public.profiles where id = $1`, [w.ids.aliceId]),
    ).toBe(0);
  });
});

describe('who CAN change protected columns', () => {
  it('an admin approves a B2B application; the buyer then sees wholesale tiers', async () => {
    const applicantId = await createTestUser(db, {
      email: 'newshop@example.com',
      b2bStatus: 'pending',
      role: 'customer',
    });
    const applicant = user('new shop', applicantId);
    expect(await count(db, applicant, 'price_tiers')).toBe(0);

    expect(
      await affected(
        db,
        w.actors.admin,
        `update public.profiles
           set role = 'b2b', b2b_status = 'approved', credit_limit = 25000, credit_terms_days = 15,
               b2b_reviewed_at = now(), b2b_reviewed_by = auth.uid()
         where id = $1`,
        [applicantId],
      ),
    ).toBe(1);
    expect(await protectedColumns(applicantId)).toMatchObject({
      role: 'b2b',
      b2b_status: 'approved',
      credit_limit: '25000.00',
      credit_terms_days: 15,
      b2b_reviewed_by: w.ids.adminId,
    });
    expect(await count(db, applicant, 'price_tiers')).toBe(2);
  });

  it('an admin can make someone staff and take it away again; access follows immediately', async () => {
    const helperId = await createTestUser(db, { email: 'helper@factory.example' });
    const helper = user('helper', helperId);
    expect(await count(db, helper, 'orders')).toBe(0);

    await run(
      db,
      w.actors.admin,
      `update public.profiles set role = 'staff', staff_permissions = '{orders}' where id = $1`,
      [helperId],
    );
    expect(await count(db, helper, 'orders')).toBe(5);

    await run(
      db,
      w.actors.admin,
      `update public.profiles set role = 'customer', staff_permissions = '{}' where id = $1`,
      [helperId],
    );
    expect(await count(db, helper, 'orders')).toBe(0);
    expect(await count(db, helper, 'internal_notes')).toBe(0);
  });

  it('trusted server code (service role) can set any column', async () => {
    const id = await createTestUser(db, { email: 'promoted@factory.example' });
    await run(db, SERVICE, `update public.profiles set role = 'admin' where id = $1`, [id]);
    expect((await protectedColumns(id)).role).toBe('admin');
  });
});

describe('profiles.email / phone are display copies, not identity', () => {
  // A user can edit the denormalised e-mail / phone on their own profile row (documented in
  // docs/SECURITY.md). Nothing security-relevant may key off them: guest orders are claimed
  // from the VERIFIED address in auth.users only.
  it('pointing a profile at someone else’s e-mail does not let the user claim their guest order', async () => {
    await run(
      db,
      w.actors.pending,
      `update public.profiles set email = 'guest.buyer@example.com', phone = '9811100009' where id = auth.uid()`,
    );
    const claimed = await run<{ n: number }>(db, SERVICE, `select public.claim_guest_records($1) as n`, [
      w.ids.pendingId,
    ]);
    expect(claimed[0]!.n).toBe(0);
    const [order] = await truth<{ user_id: string | null }>(
      db,
      `select user_id::text from public.orders where id = $1`,
      [w.ids.guestOrder],
    );
    expect(order!.user_id).toBeNull();
    expect(await count(db, w.actors.pending, 'orders')).toBe(0);
  });
});
