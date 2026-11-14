import type { PublicTierInfo, VariantView } from '@/lib/data/catalog';
import type { CustomizationCharges } from '@/lib/pricing/tiers';

/** The slice of ProductDetailView the buy panel needs (keeps the client payload small). */
export type BuyProduct = {
  id: string;
  slug: string;
  name: string;
  href: string;
  moq: number;
  leadTimeDays: number;
  madeToOrder: boolean;
  retailEnabled: boolean;
  b2bEnabled: boolean;
  customizationAvailable: boolean;
  showStockCounts: boolean;
  gstPercent: number;
  variants: VariantView[];
  tierInfo: PublicTierInfo;
};

/** Site settings → Customization (admin-editable charges; 0 = "quoted separately"). */
export type CustomizationConfig = { charges: CustomizationCharges; minQty: number };

export type BuyMode = 'retail' | 'bulk';

/** Id of the CSS-sticky element (rendered by the product page) the mobile buy bar is portalled into. */
export const BUY_BAR_SLOT_ID = 'product-buy-bar';

export function uniqueColors(variants: VariantView[]): Array<{ name: string; hex: string | null }> {
  const seen = new Map<string, string | null>();
  for (const v of variants) if (!seen.has(v.color)) seen.set(v.color, v.color_hex);
  return [...seen].map(([name, hex]) => ({ name, hex }));
}

export function uniqueSizes(variants: VariantView[]): string[] {
  return [...new Set(variants.map((v) => v.size))];
}
