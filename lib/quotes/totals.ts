import { computeTotals, type Totals } from '@/lib/pricing/gst';
import { quoteLineUnitTotal, type QuoteCharge, type QuoteLine } from '@/lib/pricing/tiers';

/**
 * The one place quotation totals are computed (save, PDF and conversion to an
 * order all call it): B2B prices are GST-exclusive; a line's unit price is
 * price + customization per piece; the place of supply (buyer state) decides
 * CGST+SGST vs IGST.
 */
export function quotationTotals(
  input: { lines: QuoteLine[]; charges: QuoteCharge[]; shipping: number },
  sellerState: string | null,
  buyerState: string | null,
): Totals {
  return computeTotals({
    pricesIncludeGst: false,
    lines: input.lines.map((line, i) => ({
      key: String(i),
      qty: line.qty,
      unitPrice: quoteLineUnitTotal(line),
      gstPercent: Number(line.gst_percent),
    })),
    charges: input.charges.map((c) => ({
      label: c.label,
      amount: Number(c.amount),
      gstPercent: Number(c.gst_percent),
    })),
    shipping: input.shipping,
    sellerState: sellerState || null,
    buyerState: buyerState || null,
  });
}
