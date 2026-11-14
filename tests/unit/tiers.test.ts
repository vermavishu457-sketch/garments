import { describe, expect, it } from 'vitest';
import {
  advanceAmount,
  buildQuoteLines,
  customizationCost,
  priceRange,
  quoteLineUnitTotal,
  sortTiers,
  tierFor,
  tierLabel,
  validateTiers,
  type CustomizationCharges,
  type PriceTier,
  type QuoteProductInfo,
  type QuoteRequestItem,
} from '@/lib/pricing/tiers';

const TIERS: PriceTier[] = [
  { min_qty: 50, max_qty: 199, price_per_piece: 220 },
  { min_qty: 200, max_qty: 499, price_per_piece: 205 },
  { min_qty: 500, max_qty: null, price_per_piece: 190 },
];

const CHARGES: CustomizationCharges = {
  logo_print: { per_piece: 12, setup: 1500 },
  logo_embroidery: { per_piece: 25, setup: 800 },
  woven_label: { per_piece: 4, setup: 0 },
  hang_tag: { per_piece: 3, setup: 0 },
  custom_packaging: { per_piece: 8.5, setup: 500 },
};

describe('tierFor', () => {
  it.each([
    [0, null],
    [1, null],
    [49, null],
    [50, 220],
    [51, 220],
    [199, 220],
    [200, 205],
    [499, 205],
    [500, 190],
    [100000, 190],
  ])('qty %d → %s', (qty, price) => {
    expect(tierFor(TIERS, qty)?.price_per_piece ?? null).toBe(price);
  });

  it('does not depend on the order the admin entered the tiers', () => {
    const shuffled = [TIERS[2]!, TIERS[0]!, TIERS[1]!];
    expect(tierFor(shuffled, 250)?.price_per_piece).toBe(205);
    expect(sortTiers(shuffled).map((t) => t.min_qty)).toEqual([50, 200, 500]);
    // sortTiers must not mutate its input
    expect(shuffled.map((t) => t.min_qty)).toEqual([500, 50, 200]);
  });

  it('a quantity that falls in a gap between tiers uses the lower tier', () => {
    const gappy: PriceTier[] = [
      { min_qty: 50, max_qty: 99, price_per_piece: 100 },
      { min_qty: 200, max_qty: null, price_per_piece: 90 },
    ];
    expect(tierFor(gappy, 150)?.price_per_piece).toBe(100);
  });

  it('returns null when there are no tiers', () => {
    expect(tierFor([], 500)).toBeNull();
  });
});

describe('tierLabel / priceRange', () => {
  it('labels closed and open-ended tiers', () => {
    expect(tierLabel(TIERS[0]!)).toBe('50–199');
    expect(tierLabel(TIERS[2]!)).toBe('500+');
  });

  it('gives the min and max price for the public "range" display', () => {
    expect(priceRange(TIERS)).toEqual({ min: 190, max: 220 });
    expect(priceRange([])).toBeNull();
    // PostgREST can hand numerics back as strings
    const asStrings = [{ min_qty: 1, max_qty: null, price_per_piece: '99.50' as unknown as number }];
    expect(priceRange(asStrings)).toEqual({ min: 99.5, max: 99.5 });
  });
});

describe('validateTiers', () => {
  it('accepts a clean ascending table', () => {
    expect(validateTiers(TIERS)).toEqual([]);
    expect(validateTiers([])).toEqual([]);
    expect(validateTiers([{ min_qty: 1, max_qty: null, price_per_piece: 10 }])).toEqual([]);
  });

  it('accepts equal prices in neighbouring tiers', () => {
    expect(
      validateTiers([
        { min_qty: 1, max_qty: 9, price_per_piece: 100 },
        { min_qty: 10, max_qty: null, price_per_piece: 100 },
      ]),
    ).toEqual([]);
  });

  it.each([
    ['max below min', [{ min_qty: 100, max_qty: 50, price_per_piece: 10 }], ['Tier 1: max is below min']],
    [
      'overlap',
      [
        { min_qty: 50, max_qty: 200, price_per_piece: 220 },
        { min_qty: 200, max_qty: null, price_per_piece: 205 },
      ],
      ['Tier 1 overlaps tier 2'],
    ],
    [
      'open-ended tier that is not last',
      [
        { min_qty: 50, max_qty: null, price_per_piece: 220 },
        { min_qty: 200, max_qty: null, price_per_piece: 205 },
      ],
      ['Tier 1: only the last tier can be open-ended'],
    ],
    [
      'price increases with quantity',
      [
        { min_qty: 50, max_qty: 199, price_per_piece: 200 },
        { min_qty: 200, max_qty: null, price_per_piece: 210 },
      ],
      ['Tier 2: price should not be higher than the smaller-quantity tier'],
    ],
  ] as Array<[string, PriceTier[], string[]]>)('rejects: %s', (_label, tiers, errors) => {
    expect(validateTiers(tiers)).toEqual(errors);
  });

  it('reports every problem, in sorted-tier order, even when entered out of order', () => {
    const errors = validateTiers([
      { min_qty: 300, max_qty: null, price_per_piece: 250 },
      { min_qty: 50, max_qty: 400, price_per_piece: 200 },
    ]);
    expect(errors).toEqual([
      'Tier 1 overlaps tier 2',
      'Tier 2: price should not be higher than the smaller-quantity tier',
    ]);
  });
});

describe('customizationCost', () => {
  it('nothing selected → no cost', () => {
    for (const selection of [null, undefined, {}, { logo: 'none' as const }]) {
      expect(customizationCost(selection, CHARGES)).toEqual({ perPiece: 0, setup: [] });
    }
  });

  it('logo printing adds a per-piece charge and a one-time setup', () => {
    expect(customizationCost({ logo: 'print' }, CHARGES)).toEqual({
      perPiece: 12,
      setup: [{ label: 'Logo printing (screen) – one-time setup', amount: 1500 }],
    });
  });

  it('embroidery uses its own charge, never both logo methods', () => {
    const cost = customizationCost({ logo: 'embroidery' }, CHARGES);
    expect(cost.perPiece).toBe(25);
    expect(cost.setup).toEqual([{ label: 'Logo embroidery (digitising) – one-time setup', amount: 800 }]);
  });

  it('sums every selected option and only lists setups that cost something', () => {
    const cost = customizationCost(
      { logo: 'print', woven_label: true, hang_tag: true, custom_packaging: true, notes: 'Pantone 186C' },
      CHARGES,
    );
    expect(cost.perPiece).toBe(27.5);
    expect(cost.setup.map((s) => s.amount)).toEqual([1500, 500]);
  });

  it('rounds the per-piece sum to paise', () => {
    const charges = {
      ...CHARGES,
      woven_label: { per_piece: 0.1, setup: 0 },
      hang_tag: { per_piece: 0.2, setup: 0 },
    };
    expect(customizationCost({ woven_label: true, hang_tag: true }, charges).perPiece).toBe(0.3);
  });
});

describe('buildQuoteLines', () => {
  const product: QuoteProductInfo = {
    id: 'p1',
    name: 'Classic Crew Neck T-Shirt',
    hsn_code: '6109',
    gst_percent: 5,
    moq: 100,
    tiers: TIERS,
  };
  const products = new Map([[product.id, product]]);
  const item = (overrides: Partial<QuoteRequestItem> = {}): QuoteRequestItem => ({
    product_id: 'p1',
    product_name: 'Typed by buyer',
    matrix: [
      { color: 'Black', size: 'M', qty: 120 },
      { color: 'Black', size: 'L', qty: 130 },
    ],
    total_qty: 250,
    ...overrides,
  });

  it('prices a line from the tier of the TOTAL quantity across sizes and colours', () => {
    const { lines, charges } = buildQuoteLines([item()], products, CHARGES);
    expect(lines).toEqual([
      {
        product_id: 'p1',
        description: 'Classic Crew Neck T-Shirt',
        hsn_code: '6109',
        qty: 250,
        unit_price: 205,
        customization_charge: 0,
        gst_percent: 5,
        needs_review: false,
      },
    ]);
    expect(charges).toEqual([]);
  });

  it('falls back to the matrix sum when total_qty is missing', () => {
    const { lines } = buildQuoteLines([item({ total_qty: 0 })], products, CHARGES);
    expect(lines[0]!.qty).toBe(250);
    expect(lines[0]!.unit_price).toBe(205);
  });

  it('adds customization per piece and one setup charge per kind per quote (18% GST)', () => {
    const { lines, charges } = buildQuoteLines(
      [
        item({ customization: { logo: 'print', woven_label: true } }),
        item({ total_qty: 600, customization: { logo: 'print' } }),
      ],
      products,
      CHARGES,
    );
    expect(lines.map((l) => l.customization_charge)).toEqual([16, 12]);
    expect(lines.map((l) => l.unit_price)).toEqual([205, 190]);
    expect(charges).toEqual([
      { label: 'Logo printing (screen) – one-time setup', amount: 1500, gst_percent: 18 },
    ]);
    expect(quoteLineUnitTotal(lines[0]!)).toBe(221);
  });

  describe('needs_review (the admin must price it by hand)', () => {
    it('unknown product: keeps the buyer text, zero price, default 5% GST', () => {
      const { lines } = buildQuoteLines([item({ product_id: 'missing' })], products, CHARGES);
      expect(lines[0]).toMatchObject({
        product_id: null,
        description: 'Typed by buyer',
        hsn_code: null,
        unit_price: 0,
        gst_percent: 5,
        needs_review: true,
      });
    });

    it('quantity below the first tier: no price', () => {
      const { lines } = buildQuoteLines([item({ total_qty: 30 })], products, CHARGES);
      expect(lines[0]).toMatchObject({ qty: 30, unit_price: 0, needs_review: true });
    });

    it('quantity inside a tier but below the product MOQ: priced, still flagged', () => {
      const { lines } = buildQuoteLines([item({ total_qty: 60 })], products, CHARGES);
      expect(lines[0]).toMatchObject({ qty: 60, unit_price: 220, needs_review: true });
    });

    it('product without any tiers', () => {
      const noTiers = new Map([[product.id, { ...product, tiers: [] }]]);
      const { lines } = buildQuoteLines([item()], noTiers, CHARGES);
      expect(lines[0]).toMatchObject({ unit_price: 0, needs_review: true });
    });

    it('exactly at MOQ is fine', () => {
      const { lines } = buildQuoteLines([item({ total_qty: 100 })], products, CHARGES);
      expect(lines[0]).toMatchObject({ unit_price: 220, needs_review: false });
    });
  });

  it('empty request → nothing', () => {
    expect(buildQuoteLines([], products, CHARGES)).toEqual({ lines: [], charges: [] });
  });
});

describe('quoteLineUnitTotal', () => {
  it('adds the customization charge and tolerates numeric strings from JSON', () => {
    expect(quoteLineUnitTotal({ unit_price: 205.5, customization_charge: 12.25 })).toBe(217.75);
    expect(
      quoteLineUnitTotal({
        unit_price: '205' as unknown as number,
        customization_charge: '12' as unknown as number,
      }),
    ).toBe(217);
  });
});

describe('advanceAmount', () => {
  it.each([
    [10000, 50, 5000],
    [10000, 0, 0],
    [10000, 100, 10000],
    [10000, 30, 3000],
    // rounded UP to the rupee so the factory never starts short
    [999, 50, 500],
    [1234.56, 50, 618],
    [333, 33.33, 111],
    // never more than the order total
    [99.5, 100, 99.5],
    [0.4, 50, 0.4],
    [0, 50, 0],
  ])('total %d at %d%% → %d', (total, percent, expected) => {
    expect(advanceAmount(total, percent)).toBe(expected);
  });
});
