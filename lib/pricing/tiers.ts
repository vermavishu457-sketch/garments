/**
 * B2B tier pricing + quote engine (pure, unit-tested).
 * Tier prices are per piece, GST-exclusive, and apply to the TOTAL quantity of a
 * product across all sizes and colours (that is how garment factories quote).
 */
import { round2 } from '@/lib/utils';

export type PriceTier = { min_qty: number; max_qty: number | null; price_per_piece: number };

export function sortTiers<T extends PriceTier>(tiers: T[]): T[] {
  return [...tiers].sort((a, b) => a.min_qty - b.min_qty);
}

/** Tier that applies to `qty`, or null when qty is below the first tier. */
export function tierFor<T extends PriceTier>(tiers: T[], qty: number): T | null {
  let match: T | null = null;
  for (const tier of sortTiers(tiers)) {
    if (qty >= tier.min_qty) match = tier;
  }
  return match;
}

export function tierLabel(tier: PriceTier): string {
  return tier.max_qty ? `${tier.min_qty}–${tier.max_qty}` : `${tier.min_qty}+`;
}

export function priceRange(tiers: PriceTier[]): { min: number; max: number } | null {
  if (tiers.length === 0) return null;
  const prices = tiers.map((t) => Number(t.price_per_piece));
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

/** Validate an admin-entered tier table: ascending, non-overlapping, prices non-increasing. */
export function validateTiers(tiers: PriceTier[]): string[] {
  const errors: string[] = [];
  const sorted = sortTiers(tiers);
  sorted.forEach((tier, i) => {
    if (tier.max_qty !== null && tier.max_qty < tier.min_qty) errors.push(`Tier ${i + 1}: max is below min`);
    const next = sorted[i + 1];
    if (!next) return;
    if (tier.max_qty === null) errors.push(`Tier ${i + 1}: only the last tier can be open-ended`);
    else if (next.min_qty <= tier.max_qty) errors.push(`Tier ${i + 1} overlaps tier ${i + 2}`);
    if (next.price_per_piece > tier.price_per_piece) {
      errors.push(`Tier ${i + 2}: price should not be higher than the smaller-quantity tier`);
    }
  });
  return errors;
}

/* ---- customization charges (admin-editable in Site settings → Customization) ---- */

export type CustomizationCharges = {
  logo_print: { per_piece: number; setup: number };
  logo_embroidery: { per_piece: number; setup: number };
  woven_label: { per_piece: number; setup: number };
  hang_tag: { per_piece: number; setup: number };
  custom_packaging: { per_piece: number; setup: number };
};

export type CustomizationSelection = {
  logo?: 'none' | 'print' | 'embroidery';
  woven_label?: boolean;
  hang_tag?: boolean;
  custom_packaging?: boolean;
  notes?: string;
};

export function customizationCost(
  selection: CustomizationSelection | null | undefined,
  charges: CustomizationCharges,
): { perPiece: number; setup: Array<{ label: string; amount: number }> } {
  let perPiece = 0;
  const setup: Array<{ label: string; amount: number }> = [];
  const add = (key: keyof CustomizationCharges, label: string) => {
    perPiece += charges[key].per_piece;
    if (charges[key].setup > 0)
      setup.push({ label: `${label} – one-time setup`, amount: charges[key].setup });
  };
  if (selection?.logo === 'print') add('logo_print', 'Logo printing (screen)');
  if (selection?.logo === 'embroidery') add('logo_embroidery', 'Logo embroidery (digitising)');
  if (selection?.woven_label) add('woven_label', 'Woven labels');
  if (selection?.hang_tag) add('hang_tag', 'Hang tags');
  if (selection?.custom_packaging) add('custom_packaging', 'Custom packaging');
  return { perPiece: round2(perPiece), setup };
}

/* ---- quote engine ------------------------------------------------------------ */

export type QuoteRequestItem = {
  product_id: string;
  product_name: string;
  matrix: Array<{ color: string; size: string; qty: number }>;
  total_qty: number;
  customization?: CustomizationSelection | null;
};

export type QuoteLine = {
  product_id: string | null;
  description: string;
  hsn_code: string | null;
  qty: number;
  unit_price: number;
  customization_charge: number;
  gst_percent: number;
  /** true when the admin typed the price instead of the engine */
  overridden?: boolean;
  /** below MOQ or no tier found → the admin must price it manually */
  needs_review?: boolean;
};

export type QuoteCharge = { label: string; amount: number; gst_percent: number };

export type QuoteProductInfo = {
  id: string;
  name: string;
  hsn_code: string | null;
  gst_percent: number;
  moq: number;
  tiers: PriceTier[];
};

/** First-pass pricing of an RFQ from price_tiers + customization charges. Admin can override every line. */
export function buildQuoteLines(
  items: QuoteRequestItem[],
  products: Map<string, QuoteProductInfo>,
  charges: CustomizationCharges,
): { lines: QuoteLine[]; charges: QuoteCharge[] } {
  const lines: QuoteLine[] = [];
  const setupCharges = new Map<string, QuoteCharge>();
  for (const item of items) {
    const product = products.get(item.product_id);
    const qty = item.total_qty || item.matrix.reduce((s, m) => s + m.qty, 0);
    const tier = product ? tierFor(product.tiers, qty) : null;
    const custom = customizationCost(item.customization, charges);
    const gstPercent = product?.gst_percent ?? 5;
    lines.push({
      product_id: product?.id ?? null,
      description: product?.name ?? item.product_name,
      hsn_code: product?.hsn_code ?? null,
      qty,
      unit_price: tier ? Number(tier.price_per_piece) : 0,
      customization_charge: custom.perPiece,
      gst_percent: gstPercent,
      needs_review: !product || !tier || qty < (product?.moq ?? 0),
    });
    for (const s of custom.setup) {
      // one setup charge per kind per quote, not per product line
      if (!setupCharges.has(s.label))
        setupCharges.set(s.label, { label: s.label, amount: s.amount, gst_percent: 18 });
    }
  }
  return { lines, charges: [...setupCharges.values()] };
}

export function quoteLineUnitTotal(line: Pick<QuoteLine, 'unit_price' | 'customization_charge'>): number {
  return round2(Number(line.unit_price) + Number(line.customization_charge ?? 0));
}

/** Advance amount (rounded up to the rupee) for a B2B order. */
export function advanceAmount(total: number, advancePercent: number): number {
  return Math.min(total, Math.ceil((total * advancePercent) / 100));
}
