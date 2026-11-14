/**
 * GST engine (pure functions, unit-tested in tests/unit/gst.test.ts).
 *
 *  · Intra-state supply (seller state = place of supply) → CGST + SGST (half each)
 *  · Inter-state supply                                   → IGST
 *  · Rates are product-wise (products.gst_percent, driven by HSN). CONFIRM rates with your CA.
 *  · Retail (D2C) prices are GST-INCLUSIVE (like MRP). B2B tier prices are GST-EXCLUSIVE.
 *  · Shipping / COD fees are taxed at the highest GST rate among the goods (composite supply).
 *
 * All stored amounts are TAXABLE values; `gst_amount` holds the tax. So:
 *   total = subtotal − discount + shipping_charge + cod_fee + gst_amount
 */
import { sameState } from '@/lib/india/states';
import { round2 } from '@/lib/utils';

export type TaxLineInput = {
  key: string;
  qty: number;
  /** price per piece as shown to the buyer */
  unitPrice: number;
  gstPercent: number;
};

export type TaxLine = TaxLineInput & {
  /** taxable value of the line after discount */
  taxable: number;
  /** taxable unit price before discount (what the invoice shows) */
  unitTaxable: number;
  /** taxable line value before discount */
  lineTaxable: number;
  discount: number;
  cgst: number;
  sgst: number;
  igst: number;
  gst: number;
  /** amount payable for the line (taxable + gst) */
  gross: number;
};

export type TotalsInput = {
  lines: TaxLineInput[];
  /** true → unitPrice includes GST (D2C); false → GST is added on top (B2B) */
  pricesIncludeGst: boolean;
  /** discount in the same terms as unitPrice (inclusive for D2C, exclusive for B2B) */
  discount?: number;
  /** shipping / COD in the same terms as unitPrice */
  shipping?: number;
  codFee?: number;
  /** extra charges such as screen setup / digitising: always GST-exclusive */
  charges?: Array<{ label: string; amount: number; gstPercent: number }>;
  sellerState: string | null;
  /** place of supply = shipping state */
  buyerState: string | null;
};

export type Totals = {
  lines: TaxLine[];
  isInterState: boolean;
  /** taxable value of goods + extra charges before discount */
  subtotal: number;
  /** taxable discount */
  discount: number;
  /** taxable shipping */
  shippingCharge: number;
  /** taxable COD fee */
  codFee: number;
  cgst: number;
  sgst: number;
  igst: number;
  gstAmount: number;
  total: number;
  /** customer-facing figures (what was typed / shown, in input terms) */
  display: { items: number; discount: number; shipping: number; codFee: number; charges: number };
  /** tax grouped by rate – used on the invoice */
  byRate: Array<{ rate: number; taxable: number; cgst: number; sgst: number; igst: number }>;
};

function splitTax(tax: number, interState: boolean): { cgst: number; sgst: number; igst: number } {
  if (interState) return { cgst: 0, sgst: 0, igst: tax };
  const cgst = round2(tax / 2);
  return { cgst, sgst: round2(tax - cgst), igst: 0 };
}

function toTaxable(amount: number, rate: number, inclusive: boolean): number {
  return inclusive ? round2(amount / (1 + rate / 100)) : round2(amount);
}

export function isInterState(sellerState: string | null, buyerState: string | null): boolean {
  // Unknown place of supply → treat as intra-state until the address is known.
  if (!sellerState || !buyerState) return false;
  return !sameState(sellerState, buyerState);
}

export function computeTotals(input: TotalsInput): Totals {
  const inclusive = input.pricesIncludeGst;
  const interState = isInterState(input.sellerState, input.buyerState);
  const itemsValue = input.lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0);
  const discountInput = Math.min(Math.max(input.discount ?? 0, 0), itemsValue);

  const byRate = new Map<
    number,
    { rate: number; taxable: number; cgst: number; sgst: number; igst: number }
  >();
  const addRate = (rate: number, taxable: number, tax: { cgst: number; sgst: number; igst: number }) => {
    const row = byRate.get(rate) ?? { rate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    row.taxable = round2(row.taxable + taxable);
    row.cgst = round2(row.cgst + tax.cgst);
    row.sgst = round2(row.sgst + tax.sgst);
    row.igst = round2(row.igst + tax.igst);
    byRate.set(rate, row);
  };

  // Allocate the discount across lines in proportion to line value (last line takes the remainder).
  let discountLeft = round2(discountInput);
  const lines: TaxLine[] = input.lines.map((line, index) => {
    const value = line.qty * line.unitPrice;
    const share =
      index === input.lines.length - 1 || itemsValue === 0
        ? discountLeft
        : Math.min(round2((discountInput * value) / itemsValue), discountLeft);
    discountLeft = round2(discountLeft - share);

    const lineTaxable = toTaxable(value, line.gstPercent, inclusive);
    const taxable = toTaxable(value - share, line.gstPercent, inclusive);
    const gst = inclusive ? round2(value - share - taxable) : round2((taxable * line.gstPercent) / 100);
    const tax = splitTax(gst, interState);
    addRate(line.gstPercent, taxable, tax);
    return {
      ...line,
      taxable,
      lineTaxable,
      unitTaxable: line.qty > 0 ? round2(lineTaxable / line.qty) : 0,
      discount: round2(lineTaxable - taxable),
      ...tax,
      gst,
      gross: round2(taxable + gst),
    };
  });

  const maxRate = input.lines.reduce((max, l) => Math.max(max, l.gstPercent), 0);

  let chargesTaxable = 0;
  let chargesTax = 0;
  for (const charge of input.charges ?? []) {
    if (charge.amount <= 0) continue;
    const taxable = round2(charge.amount);
    const gst = round2((taxable * charge.gstPercent) / 100);
    chargesTaxable = round2(chargesTaxable + taxable);
    chargesTax = round2(chargesTax + gst);
    addRate(charge.gstPercent, taxable, splitTax(gst, interState));
  }

  const feeTax = (amount: number) => {
    if (amount <= 0) return { taxable: 0, gst: 0 };
    const taxable = toTaxable(amount, maxRate, inclusive);
    const gst = inclusive ? round2(amount - taxable) : round2((taxable * maxRate) / 100);
    addRate(maxRate, taxable, splitTax(gst, interState));
    return { taxable, gst };
  };
  const shipping = feeTax(input.shipping ?? 0);
  const cod = feeTax(input.codFee ?? 0);

  const goodsTaxableBeforeDiscount = round2(lines.reduce((s, l) => s + l.lineTaxable, 0));
  const goodsTaxable = round2(lines.reduce((s, l) => s + l.taxable, 0));
  const goodsTax = round2(lines.reduce((s, l) => s + l.gst, 0));

  const subtotal = round2(goodsTaxableBeforeDiscount + chargesTaxable);
  const discount = round2(goodsTaxableBeforeDiscount - goodsTaxable);
  const gstAmount = round2(goodsTax + chargesTax + shipping.gst + cod.gst);
  const rates = [...byRate.values()].sort((a, b) => a.rate - b.rate);
  const cgst = round2(rates.reduce((s, r) => s + r.cgst, 0));
  const sgst = round2(rates.reduce((s, r) => s + r.sgst, 0));
  const igst = round2(rates.reduce((s, r) => s + r.igst, 0));
  const total = round2(subtotal - discount + shipping.taxable + cod.taxable + gstAmount);

  return {
    lines,
    isInterState: interState,
    subtotal,
    discount,
    shippingCharge: shipping.taxable,
    codFee: cod.taxable,
    cgst,
    sgst,
    igst,
    gstAmount,
    total,
    display: {
      items: round2(itemsValue),
      discount: round2(discountInput),
      shipping: round2(input.shipping ?? 0),
      codFee: round2(input.codFee ?? 0),
      charges: chargesTaxable,
    },
    byRate: rates,
  };
}

/** Amount in words for invoices: 1234.5 → "Rupees One Thousand Two Hundred Thirty Four and Fifty Paise Only" */
export function amountInWords(amount: number): string {
  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (n: number): string =>
    n < 20 ? ones[n]! : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`;
  const three = (n: number): string =>
    n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${two(n % 100)}` : ''}` : two(n);
  const words = (n: number): string => {
    if (n === 0) return 'Zero';
    const parts: string[] = [];
    const crore = Math.floor(n / 10000000);
    const lakh = Math.floor((n % 10000000) / 100000);
    const thousand = Math.floor((n % 100000) / 1000);
    const rest = n % 1000;
    if (crore) parts.push(`${words(crore)} Crore`);
    if (lakh) parts.push(`${two(lakh)} Lakh`);
    if (thousand) parts.push(`${two(thousand)} Thousand`);
    if (rest) parts.push(three(rest));
    return parts.join(' ');
  };
  const rounded = round2(Math.abs(amount));
  const rupees = Math.floor(rounded);
  const paise = Math.round((rounded - rupees) * 100);
  return `Rupees ${words(rupees)}${paise ? ` and ${two(paise)} Paise` : ''} Only`;
}
