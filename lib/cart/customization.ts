/**
 * Customization chosen for a bulk matrix (stored in cart_items.customization on
 * every line of the product). Isomorphic: the product page validates with the
 * same schema the server action uses.
 */
import { z } from 'zod';
import { customizationCost, type CustomizationCharges } from '@/lib/pricing/tiers';
import { round2 } from '@/lib/utils';
import { EMPTY_CUSTOMIZATION } from './customization-defaults';

/** Same shape as quote_requests.files, so a cart line can be turned into an RFQ without mapping. */
export const cartFileSchema = z.object({
  path: z.string().min(1).max(300),
  name: z.string().min(1).max(160),
  size: z.number().int().nonnegative().optional(),
  mime: z.string().max(100).optional(),
});
export type CartFile = z.infer<typeof cartFileSchema>;

export const cartCustomizationSchema = z.object({
  logo: z.enum(['none', 'print', 'embroidery']).default('none'),
  woven_label: z.boolean().default(false),
  hang_tag: z.boolean().default(false),
  custom_packaging: z.boolean().default(false),
  notes: z.string().trim().max(1000).default(''),
  files: z.array(cartFileSchema).max(5).default([]),
});
export type CartCustomization = z.infer<typeof cartCustomizationSchema>;

export { EMPTY_CUSTOMIZATION } from './customization-defaults';

/** jsonb → typed selection (anything unexpected degrades to "no customization"). */
export function parseCustomization(value: unknown): CartCustomization {
  const parsed = cartCustomizationSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : EMPTY_CUSTOMIZATION;
}

/** True when a chargeable option is selected (notes / files alone are free). */
export function hasPaidCustomization(c: CartCustomization): boolean {
  return c.logo !== 'none' || c.woven_label || c.hang_tag || c.custom_packaging;
}

export function hasCustomization(c: CartCustomization): boolean {
  return hasPaidCustomization(c) || c.notes !== '' || c.files.length > 0;
}

type ChargeLine = {
  productId: string;
  name: string;
  qty: number;
  gstPercent: number;
  customization: unknown;
};

/**
 * Customization charges of a bulk cart, GST-exclusive, ready for
 * `computeTotals({ charges })`: one per-piece charge per product (at the
 * product's GST rate) plus each one-time setup charge once per cart (18 %,
 * like lib/pricing/tiers → buildQuoteLines).
 */
export function bulkCustomizationCharges(
  lines: ChargeLine[],
  charges: CustomizationCharges,
): Array<{ label: string; amount: number; gstPercent: number }> {
  const groups = new Map<string, ChargeLine>();
  for (const line of lines) {
    const group = groups.get(line.productId);
    if (group) group.qty += line.qty;
    else groups.set(line.productId, { ...line });
  }
  const out: Array<{ label: string; amount: number; gstPercent: number }> = [];
  const setup = new Map<string, number>();
  for (const group of groups.values()) {
    const cost = customizationCost(parseCustomization(group.customization), charges);
    if (cost.perPiece > 0) {
      out.push({
        label: `Customization – ${group.name} (${group.qty} pcs)`,
        amount: round2(cost.perPiece * group.qty),
        gstPercent: group.gstPercent,
      });
    }
    for (const s of cost.setup) if (!setup.has(s.label)) setup.set(s.label, s.amount);
  }
  for (const [label, amount] of setup) out.push({ label, amount, gstPercent: 18 });
  return out;
}
