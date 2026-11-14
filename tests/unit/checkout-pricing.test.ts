import { describe, expect, it } from 'vitest';
import { calculateCheckout, type CalcLine, type CheckoutCalcInput } from '@/lib/checkout/calc';
import type { CouponRow } from '@/lib/pricing/coupons';
import type { ShippingSettings, ShippingZone } from '@/lib/shipping/rules';

/**
 * The pure part of priceCheckout(): what the customer is charged at checkout.
 * Figures are test fixtures, not real prices.
 */
const settings: ShippingSettings = {
  mode: 'flat',
  flat_rate: 60,
  free_above: 999,
  cod_enabled: true,
  cod_fee: 40,
  cod_max_order: 3000,
  default_eta_min_days: 3,
  default_eta_max_days: 7,
  dispatch_days: 1,
};

const zone = (overrides: Partial<ShippingZone>): ShippingZone => ({
  id: 'z',
  name: 'Zone',
  states: [],
  base_rate: 0,
  per_500g_rate: 0,
  free_above: null,
  cod_available: true,
  eta_min_days: 3,
  eta_max_days: 7,
  is_active: true,
  ...overrides,
});

const line = (overrides: Partial<CalcLine> = {}): CalcLine => ({
  id: 'l1',
  qty: 1,
  unitPrice: 525,
  gstPercent: 5,
  weightGrams: 250,
  stockQty: 10,
  madeToOrder: false,
  ...overrides,
});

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

const base = (overrides: Partial<CheckoutCalcInput> = {}): CheckoutCalcInput => ({
  channel: 'd2c',
  lines: [line()],
  sellerState: 'Punjab',
  buyerState: 'Punjab',
  shipping: { settings, zones: [] },
  paymentMethod: 'razorpay',
  advancePercent: 50,
  ...overrides,
});

describe('calculateCheckout – retail (GST-inclusive)', () => {
  it('adds flat shipping and splits GST into CGST + SGST inside the seller state', () => {
    const calc = calculateCheckout(base());
    expect(calc.pricesIncludeGst).toBe(true);
    expect(calc.shipping.charge).toBe(60);
    // 525 incl. 5 % → 500 taxable + 25 GST; shipping 60 incl. 5 % → 57.14 + 2.86
    expect(calc.totals.subtotal).toBe(500);
    expect(calc.totals.shippingCharge).toBe(57.14);
    expect(calc.totals.gstAmount).toBe(27.86);
    expect(calc.totals.igst).toBe(0);
    expect(calc.totals.cgst + calc.totals.sgst).toBeCloseTo(27.86, 2);
    expect(calc.totals.total).toBe(585);
    expect(calc.payNow).toBe(585);
    expect(calc.advanceDue).toBe(585);
  });

  it('charges IGST for another state without changing the total', () => {
    const intra = calculateCheckout(base());
    const inter = calculateCheckout(base({ buyerState: 'Maharashtra' }));
    expect(inter.totals.isInterState).toBe(true);
    expect(inter.totals.igst).toBe(27.86);
    expect(inter.totals.cgst).toBe(0);
    expect(inter.totals.total).toBe(intra.totals.total);
  });

  it('gives free shipping at the threshold', () => {
    const calc = calculateCheckout(base({ lines: [line({ qty: 2 })] }));
    expect(calc.shipping.isFree).toBe(true);
    expect(calc.shipping.charge).toBe(0);
    expect(calc.totals.total).toBe(1050);
  });

  it('checks the free-shipping threshold AFTER the coupon discount', () => {
    const calc = calculateCheckout(
      base({
        lines: [line({ qty: 2 })],
        coupon: { row: coupon(), redemptionsByBuyer: 0, previousOrders: 0 },
      }),
    );
    // 1050 − 10 % = 945 < 999 → shipping is charged again
    expect(calc.coupon).toEqual({ code: 'WELCOME10', discount: 105, freeShipping: false });
    expect(calc.shipping.isFree).toBe(false);
    expect(calc.totals.total).toBe(1050 - 105 + 60);
  });

  it('applies a free-shipping coupon', () => {
    const calc = calculateCheckout(
      base({
        coupon: {
          row: coupon({ code: 'SHIPFREE', type: 'free_shipping', value: 0 }),
          redemptionsByBuyer: 0,
          previousOrders: 0,
        },
      }),
    );
    expect(calc.coupon?.freeShipping).toBe(true);
    expect(calc.shipping.charge).toBe(0);
    expect(calc.totals.total).toBe(525);
  });

  it('rejects a first-order coupon for a returning buyer and prices without it', () => {
    const calc = calculateCheckout(
      base({
        coupon: { row: coupon({ first_order_only: true }), redemptionsByBuyer: 0, previousOrders: 2 },
      }),
    );
    expect(calc.coupon).toBeNull();
    expect(calc.couponError).toBe('first_order_only');
    expect(calc.totals.discount).toBe(0);
  });

  it('reports an unknown coupon code', () => {
    const calc = calculateCheckout(base({ coupon: { row: null, redemptionsByBuyer: 0, previousOrders: 0 } }));
    expect(calc.couponError).toBe('not_found');
    expect(calc.totals.total).toBe(585);
  });

  it('enforces the per-buyer limit and the retail-only channel', () => {
    const used = calculateCheckout(
      base({ coupon: { row: coupon(), redemptionsByBuyer: 1, previousOrders: 1 } }),
    );
    expect(used.couponError).toBe('per_user_limit');
    const wrongChannel = calculateCheckout(
      base({ coupon: { row: coupon({ channel: 'b2b' }), redemptionsByBuyer: 0, previousOrders: 0 } }),
    );
    expect(wrongChannel.couponError).toBe('channel');
  });
});

describe('calculateCheckout – cash on delivery', () => {
  it('adds the COD fee only when COD is the chosen method, and collects nothing online', () => {
    const online = calculateCheckout(base());
    const cod = calculateCheckout(base({ paymentMethod: 'cod' }));
    expect(online.cod).toEqual({ available: true, fee: 40, reason: null });
    expect(online.totals.codFee).toBe(0);
    expect(cod.totals.display.codFee).toBe(40);
    expect(cod.totals.total).toBe(online.totals.total + 40);
    expect(cod.payNow).toBe(0);
    expect(cod.paymentMethod).toBe('cod');
  });

  it('drops COD above the order-value limit', () => {
    const calc = calculateCheckout(base({ lines: [line({ qty: 7 })], paymentMethod: 'cod' }));
    expect(calc.cod.available).toBe(false);
    expect(calc.cod.reason).toBe('limit');
    expect(calc.paymentMethod).toBeNull();
    expect(calc.totals.codFee).toBe(0);
  });

  it('drops COD when disabled, blocked for the PIN code, or refused by the courier', () => {
    const disabled = calculateCheckout(
      base({ shipping: { settings: { ...settings, cod_enabled: false }, zones: [] } }),
    );
    expect(disabled.cod.reason).toBe('disabled');

    const pin = calculateCheckout(
      base({
        shipping: { settings, zones: [], pincodeRule: { cod_blocked: true, delivery_blocked: false } },
      }),
    );
    expect(pin.cod.reason).toBe('pincode');
    expect(pin.shipping.serviceable).toBe(true);

    const courier = calculateCheckout(
      base({ shipping: { settings, zones: [], courier: { serviceable: true, codAvailable: false } } }),
    );
    expect(courier.cod).toEqual({ available: false, fee: 0, reason: 'courier' });
  });

  it('is never offered for B2B', () => {
    const calc = calculateCheckout(base({ channel: 'b2b', paymentMethod: 'cod' }));
    expect(calc.cod.reason).toBe('channel');
    expect(calc.paymentMethod).toBeNull();
  });
});

describe('calculateCheckout – serviceability and stock', () => {
  it('marks a delivery-blocked PIN code unserviceable and charges no shipping', () => {
    const calc = calculateCheckout(
      base({ shipping: { settings, zones: [], pincodeRule: { cod_blocked: true, delivery_blocked: true } } }),
    );
    expect(calc.shipping.serviceable).toBe(false);
    expect(calc.shipping.charge).toBe(0);
    expect(calc.cod.available).toBe(false);
  });

  it('respects the courier saying it cannot deliver', () => {
    const calc = calculateCheckout(
      base({ shipping: { settings, zones: [], courier: { serviceable: false, codAvailable: false } } }),
    );
    expect(calc.shipping.serviceable).toBe(false);
  });

  it('uses the zone of the delivery state (weight slabs)', () => {
    const zones = [
      zone({ id: 'n', name: 'North', states: ['Punjab'], base_rate: 40, per_500g_rate: 20 }),
      zone({ id: 'r', name: 'Rest of India', base_rate: 70, per_500g_rate: 35 }),
    ];
    const weight = { settings: { ...settings, mode: 'weight' as const, free_above: null }, zones };
    const north = calculateCheckout(base({ lines: [line({ qty: 3 })], shipping: weight }));
    // 750 g → 2 slabs → 40 + 20
    expect(north.shipping.zone).toBe('North');
    expect(north.shipping.charge).toBe(60);
    const south = calculateCheckout(
      base({ lines: [line({ qty: 3 })], buyerState: 'Kerala', shipping: weight }),
    );
    expect(south.shipping.zone).toBe('Rest of India');
    expect(south.shipping.charge).toBe(105);
  });

  it('flags ready-stock lines that exceed stock but not made-to-order lines', () => {
    const calc = calculateCheckout(
      base({
        lines: [
          line({ id: 'a', qty: 5, stockQty: 2 }),
          line({ id: 'b', qty: 5, stockQty: 0, madeToOrder: true }),
        ],
      }),
    );
    expect(calc.stockIssues).toEqual(['a']);
  });
});

describe('calculateCheckout – bulk (GST-exclusive, advance)', () => {
  const bulk = (overrides: Partial<CheckoutCalcInput> = {}) =>
    base({
      channel: 'b2b',
      lines: [line({ id: 'b1', qty: 200, unitPrice: 180, gstPercent: 5, weightGrams: 200 })],
      buyerState: 'Gujarat',
      shipping: { settings: { ...settings, free_above: null }, zones: [] },
      ...overrides,
    });

  it('adds GST on top of tier prices, freight and customization charges', () => {
    const calc = calculateCheckout(
      bulk({ charges: [{ label: 'Screen setup', amount: 1500, gstPercent: 18 }] }),
    );
    expect(calc.pricesIncludeGst).toBe(false);
    // goods 36,000 @5 % = 1,800 · setup 1,500 @18 % = 270 · freight 60 @5 % = 3
    expect(calc.totals.subtotal).toBe(37500);
    expect(calc.totals.shippingCharge).toBe(60);
    expect(calc.totals.gstAmount).toBe(2073);
    expect(calc.totals.igst).toBe(2073);
    expect(calc.totals.total).toBe(39633);
  });

  it('asks for the advance now and never for more than the total', () => {
    const half = calculateCheckout(bulk());
    expect(half.totals.total).toBe(37863);
    expect(half.advancePercent).toBe(50);
    expect(half.advanceDue).toBe(18932); // rounded up to the rupee
    expect(half.payNow).toBe(18932);

    const full = calculateCheckout(bulk({ advancePercent: 100 }));
    expect(full.advanceDue).toBe(full.totals.total);
    const clamped = calculateCheckout(bulk({ advancePercent: 250 }));
    expect(clamped.advancePercent).toBe(100);
    expect(clamped.advanceDue).toBe(clamped.totals.total);
  });

  it('ignores customization charges on retail orders', () => {
    const calc = calculateCheckout(base({ charges: [{ label: 'x', amount: 500, gstPercent: 18 }] }));
    expect(calc.totals.total).toBe(585);
  });
});
