'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { can, type Permission, type RoleLike } from '@/lib/auth/permissions';
import { createAdminClient } from '@/lib/supabase/admin';
import { ok, type ActionResult } from '@/lib/utils';

/** Server actions behind the staff notification bell (components/admin/NotificationBell.tsx). */

export type StaffNotification = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  href: string | null;
  created_at: string;
  read: boolean;
};

/**
 * Which admin area a notification type belongs to ("order", "order.placed" → orders).
 * Staff only hear about the areas they are allowed to open; unknown types go to everyone.
 */
const TYPE_PERMISSION: Record<string, Permission> = {
  order: 'orders',
  payment: 'orders',
  refund: 'orders',
  return: 'orders',
  quote: 'quotes',
  sample: 'quotes',
  enquiry: 'enquiries',
  b2b: 'customers',
  customer: 'customers',
  review: 'marketing',
  stock: 'products',
  product: 'products',
};

function hiddenTypesFor(profile: RoleLike): string[] {
  return Object.entries(TYPE_PERMISSION)
    .filter(([, permission]) => !can(profile, permission))
    .map(([prefix]) => prefix);
}

const FEED_SIZE = 40;

export async function loadStaffNotifications(): Promise<
  ActionResult<{ items: StaffNotification[]; hiddenTypes: string[] }>
> {
  return staffAction('dashboard', async (user) => {
    const supabase = createAdminClient();
    const hiddenTypes = hiddenTypesFor(user.profile);
    const { data: rows, error } = await supabase
      .from('notifications')
      .select('id, type, title, body, href, created_at')
      .eq('audience', 'staff')
      .order('created_at', { ascending: false })
      .limit(FEED_SIZE * 2);
    if (error) throw new Error(error.message);

    const visible = rows
      .filter((row) => !hiddenTypes.includes(row.type.split(/[._:]/)[0] ?? row.type))
      .slice(0, FEED_SIZE);
    const ids = visible.map((row) => row.id);
    // staff-wide notifications have one row for everyone; read state is per user
    const { data: reads } = ids.length
      ? await supabase
          .from('notification_reads')
          .select('notification_id')
          .eq('user_id', user.id)
          .in('notification_id', ids)
      : { data: [] };
    const read = new Set((reads ?? []).map((r) => r.notification_id));
    return ok({ items: visible.map((row) => ({ ...row, read: read.has(row.id) })), hiddenTypes });
  });
}

const markSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(100) });

/** Mark one or many staff notifications as read for the signed-in staff member. */
export async function markNotificationsRead(ids: string[]): Promise<ActionResult> {
  return staffAction('dashboard', async (user) => {
    const input = parseInput(markSchema, { ids });
    if (!input.ok) return input.error;
    const { error } = await createAdminClient()
      .from('notification_reads')
      .upsert(
        input.data.ids.map((id) => ({ notification_id: id, user_id: user.id })),
        { onConflict: 'notification_id,user_id', ignoreDuplicates: true },
      );
    if (error) throw new Error(error.message);
    return ok(undefined);
  });
}
