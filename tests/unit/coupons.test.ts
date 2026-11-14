import { describe, expect, it } from 'vitest';
import { COUPON_ERROR_KEYS, evaluateCoupon, type CouponContext, type CouponRow } from '@/lib/pricing/coupons';

const NOW = new Date('2026-06-15T10:00:00+05:30');

const coupon = (overrides: Partial<CouponRow> = {}): CouponRow => ({
  code: 'WELCOME10',
  type: 'percent',
  value: 10,
  min_order_value: 0,
  max_discount: null,
  usage_limit: null,
  per_user_limit: 1,
  used_count: 0,
  first_order_only: false,
  channel: null,
  starts_at: null,
  ends_at: null,
  is_active: true,
  ...overrides,
});

const ctx = (overrides: Partial<CouponContext> = {}): CouponContext => ({
  itemsValue: 2000,
  channel: 'd2c',
  redemptionsByBuyer: 0,
  previousOrders: 0,
  now: NOW,
  ...overrides,
});

describe('evaluateCoupon – failure reasons', () => {
  it.each([
    ['inactive', coupon({ is_active: false }), ctx()],
    ['not_started', coupon({ starts_at: '2026-06-16T00:00:00+05:30' }), ctx()],
    ['expired', coupon({ ends_at: '2026-06-15T09:59:59+05:30' }), ctx()],
    ['channel', coupon({ channel: 'b2b' }), ctx({ channel: 'd2c' })],
    ['channel', coupon({ channel: 'd2c' }), ctx({ channel: 'b2b' })],
    ['usage_limit', coupon({ usage_limit: 100, used_count: 100 }), ctx()],
    ['usage_limit', coupon({ usage_limit: 0 }), ctx()],
    ['per_user_limit', coupon({ per_user_limit: 1 }), ctx({ redemptionsByBuyer: 1 })],
    ['per_user_limit', coupon({ per_user_limit: 3 }), ctx({ redemptionsByBuyer: 5 })],
    ['first_order_only', coupon({ first_order_only: true }), ctx({ previousOrders: 2 })],
    ['min_order', coupon({ min_order_value: 2000.01 }), ctx({ itemsValue: 2000 })],
  ] as const)('%s', (reason, row, context) => {
    expect(evaluateCoupon(row, context)).toEqual({ ok: false, reason });
  });

  it('has a customer-facing message for every reason', () => {
    const reasons = [
      'inactive',
      'not_started',
      'expired',
      'usage_limit',
      'per_user_limit',
      'min_order',
      'first_order_only',
      'channel',
    ] as const;
    expect(Object.keys(COUPON_ERROR_KEYS).sort()).toEqual([...reasons].sort());
    for (const reason of reasons) expect(COUPON_ERROR_KEYS[reason].length).toBeGreaterThan(10);
  });

  it('reports the most fundamental problem first (inactive beats everything)', () => {
    const broken = coupon({
      is_active: false,
      ends_at: '2020-01-01T00:00:00Z',
      usage_limit: 1,
      used_count: 1,
      min_order_value: 99999,
    });
    expect(evaluateCoupon(broken, ctx())).toEqual({ ok: false, reason: 'inactive' });
    expect(evaluateCoupon({ ...broken, is_active: true }, ctx())).toEqual({ ok: false, reason: 'expired' });
  });
});

describe('evaluateCoupon – boundaries that must pass', () => {
  it.each([
    ['starts exactly now', coupon({ starts_at: NOW.toISOString() })],
    ['ends exactly now', coupon({ ends_at: NOW.toISOString() })],
    ['one use left', coupon({ usage_limit: 100, used_count: 99 })],
    ['order exactly at the minimum', coupon({ min_order_value: 2000 })],
    ['matching channel', coupon({ channel: 'd2c' })],
    ['first order, first-order-only coupon', coupon({ first_order_only: true })],
    ['second use of a 2-per-user coupon', coupon({ per_user_limit: 2 })],
  ])('%s', (_label, row) => {
    const context = _label.startsWith('second') ? ctx({ redemptionsByBuyer: 1 }) : ctx();
    expect(evaluateCoupon(row, context).ok).toBe(true);
  });

  it('defaults "now" to the current time', () => {
    expect(evaluateCoupon(coupon({ ends_at: '2000-01-01T00:00:00Z' }), { ...ctx(), now: undefined })).toEqual(
      {
        ok: false,
        reason: 'expired',
      },
    );
  });
});

describe('evaluateCoupon – discount amount', () => {
  it('percent of the items value', () => {
    expect(evaluateCoupon(coupon(), ctx())).toEqual({
      ok: true,
      code: 'WELCOME10',
      discount: 200,
      freeShipping: false,
    });
  });

  it('percent is capped by max_discount', () => {
    const capped = coupon({ value: 20, max_discount: 250 });
    expect(evaluateCoupon(capped, ctx({ itemsValue: 5000 }))).toMatchObject({ ok: true, discount: 250 });
    // below the cap the plain percentage applies
    expect(evaluateCoupon(capped, ctx({ itemsValue: 1000 }))).toMatchObject({ ok: true, discount: 200 });
  });

  it('percent rounds to paise', () => {
    expect(evaluateCoupon(coupon({ value: 7.5 }), ctx({ itemsValue: 333.33 }))).toMatchObject({
      ok: true,
      discount: 25,
    });
    expect(evaluateCoupon(coupon({ value: 15 }), ctx({ itemsValue: 99.99 }))).toMatchObject({
      ok: true,
      discount: 15,
    });
  });

  it('flat amount', () => {
    expect(evaluateCoupon(coupon({ type: 'flat', value: 150 }), ctx())).toMatchObject({
      ok: true,
      discount: 150,
      freeShipping: false,
    });
  });

  it('flat amount never exceeds the items value', () => {
    expect(evaluateCoupon(coupon({ type: 'flat', value: 500 }), ctx({ itemsValue: 320 }))).toMatchObject({
      ok: true,
      discount: 320,
    });
  });

  it('100% coupon makes the items free, not negative', () => {
    expect(evaluateCoupon(coupon({ value: 100 }), ctx({ itemsValue: 749 }))).toMatchObject({
      ok: true,
      discount: 749,
    });
  });

  it('free shipping gives no item discount', () => {
    expect(evaluateCoupon(coupon({ code: 'SHIPFREE', type: 'free_shipping', value: 0 }), ctx())).toEqual({
      ok: true,
      code: 'SHIPFREE',
      discount: 0,
      freeShipping: true,
    });
  });

  it('free shipping still honours the minimum order value', () => {
    const row = coupon({ type: 'free_shipping', min_order_value: 999 });
    expect(evaluateCoupon(row, ctx({ itemsValue: 998 }))).toEqual({ ok: false, reason: 'min_order' });
  });

  it('accepts numeric strings (PostgREST numerics)', () => {
    const row = coupon({
      value: '10' as unknown as number,
      max_discount: '50' as unknown as number,
      min_order_value: '100' as unknown as number,
    });
    expect(evaluateCoupon(row, ctx())).toMatchObject({ ok: true, discount: 50 });
  });
});
