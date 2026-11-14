import { describe, expect, it } from 'vitest';
import { amountInWords, computeTotals, isInterState, type Totals, type TotalsInput } from '@/lib/pricing/gst';
import { round2 } from '@/lib/utils';

const SELLER = 'Maharashtra';

function totals(input: Partial<TotalsInput> & Pick<TotalsInput, 'lines'>): Totals {
  return computeTotals({
    pricesIncludeGst: false,
    sellerState: SELLER,
    buyerState: SELLER,
    ...input,
  });
}

/** The invariant every invoice, order row and payment link relies on. */
function expectIdentity(t: Totals) {
  expect(t.total).toBe(round2(t.subtotal - t.discount + t.shippingCharge + t.codFee + t.gstAmount));
  expect(round2(t.cgst + t.sgst + t.igst)).toBe(t.gstAmount);
}

/** Small deterministic PRNG so the property tests are reproducible. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('isInterState', () => {
  it.each([
    ['Maharashtra', 'Maharashtra', false],
    ['Maharashtra', ' maharashtra ', false],
    ['Maharashtra', 'Gujarat', true],
    ['Delhi', 'Haryana', true],
    // unknown place of supply → intra-state until the address is known
    ['Maharashtra', null, false],
    [null, 'Gujarat', false],
    ['', '', false],
  ] as const)('seller %s → buyer %s = %s', (seller, buyer, expected) => {
    expect(isInterState(seller, buyer)).toBe(expected);
  });
});

describe('computeTotals – B2B (GST-exclusive prices)', () => {
  const lines = [{ key: 'tee', qty: 100, unitPrice: 200, gstPercent: 5 }];

  it('intra-state: splits tax into equal CGST + SGST', () => {
    const t = totals({ lines });
    expect(t.isInterState).toBe(false);
    expect(t.subtotal).toBe(20000);
    expect(t.gstAmount).toBe(1000);
    expect(t.cgst).toBe(500);
    expect(t.sgst).toBe(500);
    expect(t.igst).toBe(0);
    expect(t.total).toBe(21000);
    expect(t.lines[0]).toMatchObject({ taxable: 20000, unitTaxable: 200, gst: 1000, gross: 21000 });
    expectIdentity(t);
  });

  it('inter-state: charges IGST only', () => {
    const t = totals({ lines, buyerState: 'Gujarat' });
    expect(t.isInterState).toBe(true);
    expect(t.igst).toBe(1000);
    expect(t.cgst).toBe(0);
    expect(t.sgst).toBe(0);
    expect(t.total).toBe(21000);
    expect(t.lines[0]).toMatchObject({ igst: 1000, cgst: 0, sgst: 0 });
    expectIdentity(t);
  });

  it('intra-state and inter-state totals are identical (only the split changes)', () => {
    const mixed = [
      { key: 'a', qty: 7, unitPrice: 133.33, gstPercent: 5 },
      { key: 'b', qty: 3, unitPrice: 1249.5, gstPercent: 12 },
    ];
    const intra = totals({ lines: mixed, shipping: 80 });
    const inter = totals({ lines: mixed, shipping: 80, buyerState: 'Kerala' });
    expect(inter.total).toBe(intra.total);
    expect(inter.igst).toBe(intra.gstAmount);
    expect(round2(intra.cgst + intra.sgst)).toBe(intra.gstAmount);
  });

  it('an odd paisa of tax goes to one half, never lost or duplicated', () => {
    // 1 × ₹1.00 @ 5% → 5 paise tax → 3 + 2
    const t = totals({ lines: [{ key: 'x', qty: 1, unitPrice: 1, gstPercent: 5 }] });
    expect(t.gstAmount).toBe(0.05);
    expect(round2(t.cgst + t.sgst)).toBe(0.05);
    expect(Math.abs(t.cgst - t.sgst)).toBeLessThanOrEqual(0.01);
  });

  it('groups tax by rate, ascending, for the invoice', () => {
    const t = totals({
      lines: [
        { key: 'jacket', qty: 10, unitPrice: 1500, gstPercent: 12 },
        { key: 'tee', qty: 50, unitPrice: 200, gstPercent: 5 },
        { key: 'tee2', qty: 50, unitPrice: 100, gstPercent: 5 },
      ],
    });
    expect(t.byRate).toEqual([
      { rate: 5, taxable: 15000, cgst: 375, sgst: 375, igst: 0 },
      { rate: 12, taxable: 15000, cgst: 900, sgst: 900, igst: 0 },
    ]);
    expect(t.gstAmount).toBe(2550);
    expectIdentity(t);
  });

  it('adds extra charges (screen setup, digitising) at their own rate, always exclusive', () => {
    const t = totals({
      lines,
      charges: [
        { label: 'Screen setup', amount: 1500, gstPercent: 18 },
        { label: 'Free item', amount: 0, gstPercent: 18 },
        { label: 'Negative is ignored', amount: -50, gstPercent: 18 },
      ],
    });
    expect(t.subtotal).toBe(21500);
    expect(t.display.charges).toBe(1500);
    expect(t.gstAmount).toBe(1000 + 270);
    expect(t.byRate.find((r) => r.rate === 18)).toMatchObject({ taxable: 1500, cgst: 135, sgst: 135 });
    expect(t.total).toBe(22770);
    expectIdentity(t);
  });
});

describe('computeTotals – D2C (GST-inclusive prices)', () => {
  it('backs the tax out of the price: the customer pays exactly the shown price', () => {
    const t = totals({
      pricesIncludeGst: true,
      lines: [{ key: 'tee', qty: 1, unitPrice: 1050, gstPercent: 5 }],
    });
    expect(t.subtotal).toBe(1000);
    expect(t.gstAmount).toBe(50);
    expect(t.cgst).toBe(25);
    expect(t.sgst).toBe(25);
    expect(t.total).toBe(1050);
    expectIdentity(t);
  });

  it.each([
    [499, 5],
    [999, 5],
    [1299, 12],
    [333.33, 5],
    [0.01, 5],
    [2499, 18],
  ])('inclusive ₹%d @ %d%%: taxable + gst === price', (price, rate) => {
    const t = totals({
      pricesIncludeGst: true,
      lines: [{ key: 'p', qty: 3, unitPrice: price, gstPercent: rate }],
    });
    expect(t.total).toBe(round2(3 * price));
    expect(round2(t.lines[0]!.taxable + t.lines[0]!.gst)).toBe(round2(3 * price));
    expectIdentity(t);
  });

  it('the same sticker price yields less taxable value than an exclusive price', () => {
    const line = [{ key: 'p', qty: 2, unitPrice: 560, gstPercent: 12 }];
    const inclusive = totals({ pricesIncludeGst: true, lines: line });
    const exclusive = totals({ pricesIncludeGst: false, lines: line });
    expect(inclusive.subtotal).toBe(1000);
    expect(inclusive.total).toBe(1120);
    expect(exclusive.subtotal).toBe(1120);
    expect(exclusive.total).toBe(1254.4);
  });

  it('inclusive shipping and COD fee: the customer pays the shown fee, tax is backed out', () => {
    const t = totals({
      pricesIncludeGst: true,
      lines: [{ key: 'tee', qty: 1, unitPrice: 1050, gstPercent: 5 }],
      shipping: 105,
      codFee: 52.5,
    });
    expect(t.shippingCharge).toBe(100);
    expect(t.codFee).toBe(50);
    expect(t.gstAmount).toBe(50 + 5 + 2.5);
    expect(t.total).toBe(1050 + 105 + 52.5);
    expect(t.display).toMatchObject({ items: 1050, shipping: 105, codFee: 52.5, discount: 0 });
    expectIdentity(t);
  });
});

describe('computeTotals – discounts', () => {
  it('allocates the discount across lines in proportion to line value', () => {
    const t = totals({
      lines: [
        { key: 'a', qty: 2, unitPrice: 500, gstPercent: 5 },
        { key: 'b', qty: 1, unitPrice: 1000, gstPercent: 5 },
      ],
      discount: 300,
    });
    expect(t.lines.map((l) => l.discount)).toEqual([150, 150]);
    expect(t.lines.map((l) => l.taxable)).toEqual([850, 850]);
    expect(t.subtotal).toBe(2000);
    expect(t.discount).toBe(300);
    expect(t.gstAmount).toBe(85);
    expect(t.total).toBe(1785);
    expectIdentity(t);
  });

  it('the last line absorbs the rounding remainder so nothing is lost', () => {
    const t = totals({
      lines: [
        { key: 'a', qty: 1, unitPrice: 100, gstPercent: 5 },
        { key: 'b', qty: 1, unitPrice: 200, gstPercent: 5 },
        { key: 'c', qty: 1, unitPrice: 700, gstPercent: 5 },
      ],
      discount: 33.33,
    });
    expect(t.lines.map((l) => l.discount)).toEqual([3.33, 6.67, 23.33]);
    expect(round2(t.lines.reduce((s, l) => s + l.discount, 0))).toBe(33.33);
    expect(t.discount).toBe(33.33);
    expectIdentity(t);
  });

  it('taxes each line on its discounted value at its own rate', () => {
    const t = totals({
      lines: [
        { key: 'tee', qty: 1, unitPrice: 1000, gstPercent: 5 },
        { key: 'jacket', qty: 1, unitPrice: 1000, gstPercent: 12 },
      ],
      discount: 200,
    });
    expect(t.lines[0]).toMatchObject({ taxable: 900, gst: 45 });
    expect(t.lines[1]).toMatchObject({ taxable: 900, gst: 108 });
    expect(t.total).toBe(1800 + 153);
    expectIdentity(t);
  });

  it('inclusive discount: customer pays items − discount, the taxable discount is smaller', () => {
    const t = totals({
      pricesIncludeGst: true,
      lines: [{ key: 'tee', qty: 2, unitPrice: 525, gstPercent: 5 }],
      discount: 105,
    });
    expect(t.subtotal).toBe(1000);
    expect(t.discount).toBe(100);
    expect(t.gstAmount).toBe(45);
    expect(t.total).toBe(945);
    expect(t.display.discount).toBe(105);
    expectIdentity(t);
  });

  it.each([
    ['more than the items value', 5000, 0],
    ['exactly the items value', 1000, 0],
  ])('caps a discount that is %s', (_label, discount, expectedTotal) => {
    const t = totals({ lines: [{ key: 'a', qty: 1, unitPrice: 1000, gstPercent: 5 }], discount });
    expect(t.discount).toBe(1000);
    expect(t.gstAmount).toBe(0);
    expect(t.total).toBe(expectedTotal);
    expectIdentity(t);
  });

  it('ignores a negative discount', () => {
    const t = totals({ lines: [{ key: 'a', qty: 1, unitPrice: 1000, gstPercent: 5 }], discount: -50 });
    expect(t.discount).toBe(0);
    expect(t.total).toBe(1050);
  });

  it('the discount never reduces shipping or COD', () => {
    const t = totals({
      lines: [{ key: 'a', qty: 1, unitPrice: 100, gstPercent: 5 }],
      discount: 500,
      shipping: 60,
      codFee: 40,
    });
    expect(t.shippingCharge).toBe(60);
    expect(t.codFee).toBe(40);
    expect(t.total).toBe(105);
    expectIdentity(t);
  });
});

describe('computeTotals – shipping and COD fee tax (composite supply)', () => {
  const lines = [
    { key: 'tee', qty: 1, unitPrice: 1000, gstPercent: 5 },
    { key: 'jacket', qty: 1, unitPrice: 1000, gstPercent: 12 },
  ];

  it('taxes shipping and COD at the HIGHEST rate among the goods', () => {
    const t = totals({ lines, shipping: 100, codFee: 50 });
    expect(t.shippingCharge).toBe(100);
    expect(t.codFee).toBe(50);
    // goods 50 + 120, shipping 12, COD 6
    expect(t.gstAmount).toBe(188);
    expect(t.byRate).toEqual([
      { rate: 5, taxable: 1000, cgst: 25, sgst: 25, igst: 0 },
      { rate: 12, taxable: 1150, cgst: 69, sgst: 69, igst: 0 },
    ]);
    expect(t.total).toBe(2000 + 150 + 188);
    expectIdentity(t);
  });

  it('uses IGST for the fees on an inter-state order', () => {
    const t = totals({ lines, shipping: 100, buyerState: 'Punjab' });
    expect(t.igst).toBe(50 + 120 + 12);
    expect(t.cgst).toBe(0);
  });

  it('zero or negative fees add nothing', () => {
    const t = totals({ lines, shipping: 0, codFee: -10 });
    expect(t.shippingCharge).toBe(0);
    expect(t.codFee).toBe(0);
    expect(t.total).toBe(2170);
  });

  it('with no goods there is no rate to borrow: fees are untaxed', () => {
    const t = totals({ lines: [], shipping: 100 });
    expect(t.subtotal).toBe(0);
    expect(t.gstAmount).toBe(0);
    expect(t.total).toBe(100);
    expectIdentity(t);
  });
});

describe('computeTotals – edge cases and invariants', () => {
  it('empty cart → all zeros', () => {
    const t = totals({ lines: [] });
    expect(t).toMatchObject({ subtotal: 0, discount: 0, gstAmount: 0, total: 0, lines: [], byRate: [] });
  });

  it('0% GST goods', () => {
    const t = totals({ lines: [{ key: 'a', qty: 4, unitPrice: 250, gstPercent: 0 }], shipping: 50 });
    expect(t.gstAmount).toBe(0);
    expect(t.total).toBe(1050);
  });

  it('a zero-quantity line does not divide by zero', () => {
    const t = totals({ lines: [{ key: 'a', qty: 0, unitPrice: 250, gstPercent: 5 }] });
    expect(t.lines[0]!.unitTaxable).toBe(0);
    expect(t.total).toBe(0);
  });

  it('rounds half-paise up (1.005 → 1.01), not down', () => {
    expect(round2(1.005)).toBe(1.01);
    // 1 × ₹20.10 @ 5% = ₹1.005 tax
    const t = totals({ lines: [{ key: 'a', qty: 1, unitPrice: 20.1, gstPercent: 5 }] });
    expect(t.gstAmount).toBe(1.01);
    expect(t.total).toBe(21.11);
  });

  it('floating point noise (0.1 + 0.2) never leaks into amounts', () => {
    const t = totals({
      lines: [
        { key: 'a', qty: 3, unitPrice: 0.1, gstPercent: 5 },
        { key: 'b', qty: 1, unitPrice: 0.2, gstPercent: 5 },
      ],
    });
    expect(t.subtotal).toBe(0.5);
    for (const value of [t.subtotal, t.gstAmount, t.total, t.cgst, t.sgst]) {
      expect(value).toBe(round2(value));
    }
  });

  it('identity holds for 500 random carts (both price modes, both supply types)', () => {
    const random = mulberry32(20260101);
    const rates = [0, 5, 12, 18, 28];
    for (let i = 0; i < 500; i++) {
      const lineCount = 1 + Math.floor(random() * 5);
      const lines = Array.from({ length: lineCount }, (_, n) => ({
        key: `l${n}`,
        qty: 1 + Math.floor(random() * 300),
        unitPrice: round2(1 + random() * 2500),
        gstPercent: rates[Math.floor(random() * rates.length)]!,
      }));
      const itemsValue = lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
      const inclusive = random() < 0.5;
      const t = computeTotals({
        lines,
        pricesIncludeGst: inclusive,
        discount: random() < 0.6 ? round2(random() * itemsValue * 0.4) : 0,
        shipping: random() < 0.7 ? round2(random() * 400) : 0,
        codFee: random() < 0.3 ? round2(random() * 80) : 0,
        charges: random() < 0.3 ? [{ label: 'Setup', amount: round2(random() * 3000), gstPercent: 18 }] : [],
        sellerState: SELLER,
        buyerState: random() < 0.5 ? SELLER : 'Karnataka',
      });

      expectIdentity(t);
      // every figure is a whole number of paise
      for (const value of [t.subtotal, t.discount, t.shippingCharge, t.codFee, t.gstAmount, t.total]) {
        expect(Math.abs(value * 100 - Math.round(value * 100))).toBeLessThan(1e-6);
        expect(value).toBeGreaterThanOrEqual(0);
      }
      // per-line figures add up to the header
      expect(round2(t.lines.reduce((s, l) => s + l.discount, 0))).toBe(t.discount);
      for (const line of t.lines) {
        // toBeCloseTo: an inclusive 0% line can legitimately produce −0 tax
        expect(round2(line.cgst + line.sgst + line.igst)).toBeCloseTo(line.gst, 9);
        expect(line.gross).toBeCloseTo(round2(line.taxable + line.gst), 9);
        if (t.isInterState) expect(line.cgst + line.sgst).toBe(0);
        else expect(line.igst).toBe(0);
      }
      // the rate summary on the invoice adds up to the header tax
      expect(round2(t.byRate.reduce((s, r) => s + r.cgst + r.sgst + r.igst, 0))).toBe(t.gstAmount);
      expect(round2(t.byRate.reduce((s, r) => s + r.taxable, 0))).toBe(
        round2(t.subtotal - t.discount + t.shippingCharge + t.codFee),
      );

      if (inclusive) {
        // D2C promise: what the customer pays = what the cart showed (+ exclusive extra charges with tax)
        const chargesGross = round2(
          t.display.charges +
            (t.byRate.find((r) => r.rate === 18 && t.display.charges > 0) ? t.display.charges * 0.18 : 0),
        );
        const shown = t.display.items - t.display.discount + t.display.shipping + t.display.codFee;
        expect(Math.abs(t.total - (shown + chargesGross))).toBeLessThanOrEqual(0.02);
      }
    }
  });
});

describe('amountInWords', () => {
  it.each([
    [0, 'Rupees Zero Only'],
    [1, 'Rupees One Only'],
    [13, 'Rupees Thirteen Only'],
    [21, 'Rupees Twenty One Only'],
    [40, 'Rupees Forty Only'],
    [100, 'Rupees One Hundred Only'],
    [110, 'Rupees One Hundred Ten Only'],
    [999, 'Rupees Nine Hundred Ninety Nine Only'],
    [1000, 'Rupees One Thousand Only'],
    [1234.5, 'Rupees One Thousand Two Hundred Thirty Four and Fifty Paise Only'],
    [10001, 'Rupees Ten Thousand One Only'],
    [99999.99, 'Rupees Ninety Nine Thousand Nine Hundred Ninety Nine and Ninety Nine Paise Only'],
    [100000, 'Rupees One Lakh Only'],
    [250000, 'Rupees Two Lakh Fifty Thousand Only'],
    [1234567, 'Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven Only'],
    [9999999, 'Rupees Ninety Nine Lakh Ninety Nine Thousand Nine Hundred Ninety Nine Only'],
    [10000000, 'Rupees One Crore Only'],
    [12345678, 'Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Only'],
    [10500000.05, 'Rupees One Crore Five Lakh and Five Paise Only'],
    [1000000000, 'Rupees One Hundred Crore Only'],
    [0.05, 'Rupees Zero and Five Paise Only'],
    [0.5, 'Rupees Zero and Fifty Paise Only'],
    [19.99, 'Rupees Nineteen and Ninety Nine Paise Only'],
  ])('%d → %s', (amount, words) => {
    expect(amountInWords(amount)).toBe(words);
  });

  it('rounds to the paisa first (0.999 → one rupee, 1.005 → one paisa)', () => {
    expect(amountInWords(0.999)).toBe('Rupees One Only');
    expect(amountInWords(1.005)).toBe('Rupees One and One Paise Only');
    expect(amountInWords(1234.567)).toBe(
      'Rupees One Thousand Two Hundred Thirty Four and Fifty Seven Paise Only',
    );
  });

  it('uses the absolute value (credit notes pass negative amounts)', () => {
    expect(amountInWords(-500)).toBe('Rupees Five Hundred Only');
  });
});
