'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { audit } from '@/lib/audit';
import { CACHE_TAGS, invalidate } from '@/lib/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';
import { couponInputSchema } from './schemas';
import { dbMessage } from './service';

/* Coupons and review moderation (permission: marketing). */

const idSchema = z.string().uuid();

/* ---- coupons ---------------------------------------------------------------------- */

export async function saveCoupon(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return staffAction('marketing', async (user) => {
    const parsed = parseInput(couponInputSchema, formData);
    if (!parsed.ok) return parsed.error;
    const { id, ...data } = parsed.data;
    const db = createAdminClient();

    let clash = db.from('coupons').select('id').eq('code', data.code);
    if (id) clash = clash.neq('id', id);
    if (((await clash.limit(1)).data ?? []).length > 0)
      return fail('Please check the highlighted fields.', { code: ['This code already exists'] });

    const row = {
      ...data,
      // fields that do not apply to the chosen type are cleared so the checkout engine never misreads them
      value: data.type === 'free_shipping' ? 0 : data.value,
      max_discount: data.type === 'percent' ? data.max_discount : null,
    };
    let couponId = id;
    if (couponId) {
      const { error } = await db.from('coupons').update(row).eq('id', couponId);
      if (error) return fail(dbMessage(error, 'Coupon'));
    } else {
      const { data: created, error } = await db.from('coupons').insert(row).select('id').single();
      if (error || !created) return fail(dbMessage(error ?? { message: 'insert failed' }, 'Coupon'));
      couponId = created.id;
    }
    await audit(user, id ? 'coupon.update' : 'coupon.create', {
      entityType: 'coupon',
      entityId: couponId,
      summary: `${id ? 'Updated' : 'Created'} coupon ${data.code}`,
      diff: { type: row.type, value: row.value, is_active: row.is_active, ends_at: row.ends_at },
    });
    return ok({ id: couponId }, 'Coupon saved');
  });
}

export async function setCouponActive(id: string, active: boolean): Promise<ActionResult<undefined>> {
  return staffAction('marketing', async (user) => {
    if (!idSchema.safeParse(id).success || typeof active !== 'boolean') return fail('Unknown coupon.');
    const db = createAdminClient();
    const { data, error } = await db
      .from('coupons')
      .update({ is_active: active })
      .eq('id', id)
      .select('code')
      .maybeSingle();
    if (error || !data) return fail(error ? dbMessage(error, 'Coupon') : 'This coupon no longer exists.');
    await audit(user, active ? 'coupon.activate' : 'coupon.deactivate', {
      entityType: 'coupon',
      entityId: id,
      summary: `${active ? 'Activated' : 'Deactivated'} coupon ${data.code}`,
    });
    return ok(undefined, active ? 'Coupon activated' : 'Coupon deactivated');
  });
}

export async function deleteCoupon(id: string): Promise<ActionResult<undefined>> {
  return staffAction('marketing', async (user) => {
    if (!idSchema.safeParse(id).success) return fail('Unknown coupon.');
    const db = createAdminClient();
    const [{ data: coupon }, redemptions] = await Promise.all([
      db.from('coupons').select('code').eq('id', id).maybeSingle(),
      db.from('coupon_redemptions').select('id', { count: 'exact', head: true }).eq('coupon_id', id),
    ]);
    if (!coupon) return fail('This coupon no longer exists.');
    // redemptions cascade with the coupon; keep the history of used coupons for reports
    if ((redemptions.count ?? 0) > 0)
      return fail('This coupon has been used on orders, so it cannot be deleted. Deactivate it instead.');
    const { error } = await db.from('coupons').delete().eq('id', id);
    if (error) return fail(dbMessage(error, 'Delete'));
    await audit(user, 'coupon.delete', {
      entityType: 'coupon',
      entityId: id,
      summary: `Deleted coupon ${coupon.code}`,
    });
    return ok(undefined, 'Coupon deleted');
  });
}

/* ---- reviews ---------------------------------------------------------------------- */

const reviewStatus = z.enum(['approved', 'rejected', 'pending']);

/** Approve / reject a pending review, or unpublish an approved one. Reviews are only ever written by buyers. */
export async function moderateReview(id: string, status: string): Promise<ActionResult<undefined>> {
  return staffAction('marketing', async (user) => {
    const next = reviewStatus.safeParse(status);
    if (!idSchema.safeParse(id).success || !next.success) return fail('Unknown review.');
    const db = createAdminClient();
    const { data: before } = await db
      .from('product_reviews')
      .select('status, product_id')
      .eq('id', id)
      .maybeSingle();
    if (!before) return fail('This review no longer exists.');
    if (before.status === next.data) return ok(undefined);
    const { error } = await db
      .from('product_reviews')
      .update({ status: next.data, moderated_by: user.id, moderated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) return fail(dbMessage(error, 'Review'));
    await audit(user, `review.${next.data}`, {
      entityType: 'product_review',
      entityId: id,
      summary: `Review ${before.status} → ${next.data}`,
      diff: { product_id: before.product_id, from: before.status, to: next.data },
    });
    // ratings are part of product pages / JSON-LD, so both tags are refreshed
    invalidate(CACHE_TAGS.reviews, CACHE_TAGS.products);
    const message =
      next.data === 'approved'
        ? 'Review published'
        : next.data === 'rejected'
          ? 'Review hidden'
          : 'Moved back to the queue';
    return ok(undefined, message);
  });
}
