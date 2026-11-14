import { describe, expect, it } from 'vitest';
import {
  estimateDeliveryDates,
  findZone,
  quoteShipping,
  type ShippingQuoteInput,
  type ShippingSettings,
  type ShippingZone,
} from '@/lib/shipping/rules';

const settings = (overrides: Partial<ShippingSettings> = {}): ShippingSettings => ({
  mode: 'flat',
  flat_rate: 79,
  free_above: 999,
  cod_enabled: true,
  cod_fee: 40,
  cod_max_order: 5000,
  default_eta_min_days: 4,
  default_eta_max_days: 8,
  dispatch_days: 1,
  ...overrides,
});

const zone = (
  overrides: Partial<ShippingZone> & Pick<ShippingZone, 'id' | 'name' | 'states'>,
): ShippingZone => ({
  base_rate: 0,
  per_500g_rate: 0,
  free_above: null,
  cod_available: true,
  eta_min_days: 3,
  eta_max_days: 6,
  is_active: true,
  ...overrides,
});

const ZONES: ShippingZone[] = [
  zone({
    id: 'north',
    name: 'North',
    states: ['Delhi', 'Haryana', 'Punjab'],
    base_rate: 50,
    per_500g_rate: 20,
  }),
  zone({
    id: 'ne',
    name: 'North East',
    states: ['Assam', 'Manipur'],
    base_rate: 120,
    per_500g_rate: 60,
    cod_available: false,
    eta_min_days: 7,
    eta_max_days: 12,
    free_above: 2500,
  }),
  zone({ id: 'off', name: 'Switched off', states: ['Goa'], base_rate: 10, is_active: false }),
  zone({
    id: 'rest',
    name: 'Rest of India',
    states: [],
    base_rate: 70,
    per_500g_rate: 30,
    eta_min_days: 5,
    eta_max_days: 9,
  }),
];

const quote = (overrides: Partial<ShippingQuoteInput> = {}) =>
  quoteShipping({
    settings: settings(),
    zones: ZONES,
    state: 'Delhi',
    weightGrams: 400,
    orderValue: 500,
    ...overrides,
  });

describe('findZone', () => {
  it.each([
    ['Delhi', 'North'],
    ['  haryana ', 'North'],
    ['ASSAM', 'North East'],
    // not listed anywhere → the zone with no states is the fallback
    ['Kerala', 'Rest of India'],
    // inactive zones are ignored, so Goa falls through
    ['Goa', 'Rest of India'],
    [null, 'Rest of India'],
    ['', 'Rest of India'],
  ])('%s → %s', (state, expected) => {
    expect(findZone(ZONES, state)?.name).toBe(expected);
  });

  it('returns null when nothing matches and there is no fallback zone', () => {
    const noFallback = ZONES.filter((z) => z.states.length > 0);
    expect(findZone(noFallback, 'Kerala')).toBeNull();
    expect(findZone([], 'Delhi')).toBeNull();
  });
});

describe('quoteShipping – flat mode', () => {
  it('uses the zone base rate when the zone has one', () => {
    expect(quote()).toMatchObject({ serviceable: true, charge: 50, isFree: false, zone: 'North' });
  });

  it('uses the global flat rate when the zone has no rate', () => {
    const zones = [zone({ id: 'z', name: 'All India', states: [] })];
    expect(quote({ zones })).toMatchObject({ charge: 79, zone: 'All India' });
  });

  it('uses the global flat rate when there are no zones at all', () => {
    expect(quote({ zones: [] })).toMatchObject({ charge: 79, zone: null, etaMinDays: 5, etaMaxDays: 9 });
  });

  it('weight does not matter in flat mode', () => {
    expect(quote({ weightGrams: 12000 }).charge).toBe(50);
  });
});

describe('quoteShipping – weight mode', () => {
  const weight = (weightGrams: number, state = 'Delhi') =>
    quote({ settings: settings({ mode: 'weight' }), weightGrams, state }).charge;

  it.each([
    [0, 50],
    [1, 50],
    [500, 50],
    [501, 70],
    [1000, 70],
    [1001, 90],
    [2400, 130],
    [10000, 430],
  ])('%d g in the North zone → ₹%d', (grams, expected) => {
    expect(weight(grams)).toBe(expected);
  });

  it('uses the fallback zone slabs for unlisted states', () => {
    expect(weight(1200, 'Tamil Nadu')).toBe(70 + 2 * 30);
  });

  it('falls back to the flat rate when no zone applies', () => {
    expect(quote({ settings: settings({ mode: 'weight' }), zones: [], weightGrams: 5000 }).charge).toBe(79);
  });
});

describe('quoteShipping – free shipping', () => {
  it.each([
    [998.99, false, 50],
    [999, true, 0],
    [1500, true, 0],
  ])('order value ₹%d → free: %s', (orderValue, isFree, charge) => {
    expect(quote({ orderValue })).toMatchObject({ isFree, charge, freeAbove: 999 });
  });

  it('a zone threshold overrides the global one', () => {
    expect(quote({ state: 'Assam', orderValue: 1500 })).toMatchObject({
      isFree: false,
      charge: 120,
      freeAbove: 2500,
    });
    expect(quote({ state: 'Assam', orderValue: 2500 })).toMatchObject({ isFree: true, charge: 0 });
  });

  it('no threshold anywhere → never free by value', () => {
    const q = quote({ settings: settings({ free_above: null }), orderValue: 999999 });
    expect(q).toMatchObject({ isFree: false, charge: 50, freeAbove: null });
  });

  it('a free-shipping coupon waives the charge below the threshold', () => {
    expect(quote({ couponFreeShipping: true, orderValue: 100 })).toMatchObject({ isFree: true, charge: 0 });
  });
});

describe('quoteShipping – delivery estimate', () => {
  it('adds dispatch days to the zone ETA', () => {
    expect(quote()).toMatchObject({ etaMinDays: 4, etaMaxDays: 7 });
    expect(quote({ state: 'Manipur' })).toMatchObject({ etaMinDays: 8, etaMaxDays: 13 });
  });

  it('estimateDeliveryDates offsets from the given day', () => {
    const from = new Date('2026-03-01T06:00:00Z');
    const { min, max } = estimateDeliveryDates(3, 7, from);
    expect(min.toISOString()).toBe('2026-03-04T06:00:00.000Z');
    expect(max.toISOString()).toBe('2026-03-08T06:00:00.000Z');
  });
});

describe('quoteShipping – cash on delivery', () => {
  it('available with the configured fee', () => {
    expect(quote().cod).toEqual({ available: true, fee: 40 });
  });

  it.each([
    ['disabled', { settings: settings({ cod_enabled: false }) }],
    ['pincode', { pincodeRule: { cod_blocked: true, delivery_blocked: false } }],
    ['zone', { state: 'Assam' }],
    ['limit', { orderValue: 5000.01 }],
  ] as Array<[string, Partial<ShippingQuoteInput>]>)('refused: %s', (reason, overrides) => {
    expect(quote(overrides).cod).toEqual({ available: false, fee: 0, reason });
  });

  it('order exactly at the COD limit is allowed', () => {
    expect(quote({ orderValue: 5000 }).cod.available).toBe(true);
  });

  it('reason priority: disabled > pincode > zone > limit', () => {
    const everythingWrong: Partial<ShippingQuoteInput> = {
      state: 'Assam',
      orderValue: 99999,
      pincodeRule: { cod_blocked: true, delivery_blocked: false },
    };
    expect(quote({ ...everythingWrong, settings: settings({ cod_enabled: false }) }).cod.reason).toBe(
      'disabled',
    );
    expect(quote(everythingWrong).cod.reason).toBe('pincode');
    expect(quote({ ...everythingWrong, pincodeRule: null }).cod.reason).toBe('zone');
    expect(quote({ orderValue: 99999 }).cod.reason).toBe('limit');
  });

  it('the default settings (COD not confirmed by the client) refuse COD', () => {
    const q = quote({ settings: settings({ cod_enabled: false, cod_fee: 0, cod_max_order: 0 }) });
    expect(q.cod).toEqual({ available: false, fee: 0, reason: 'disabled' });
  });
});

describe('quoteShipping – blocked pincode', () => {
  it('is not serviceable: no charge, no COD, no free-shipping flag', () => {
    const q = quote({
      orderValue: 5000,
      couponFreeShipping: true,
      pincodeRule: { cod_blocked: false, delivery_blocked: true },
    });
    expect(q).toMatchObject({
      serviceable: false,
      charge: 0,
      isFree: false,
      zone: 'North',
      cod: { available: false, fee: 0, reason: 'pincode' },
    });
  });

  it('a COD-only block keeps delivery available', () => {
    const q = quote({ pincodeRule: { cod_blocked: true, delivery_blocked: false } });
    expect(q.serviceable).toBe(true);
    expect(q.charge).toBe(50);
  });
});
