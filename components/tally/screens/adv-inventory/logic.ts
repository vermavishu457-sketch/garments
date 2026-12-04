/**
 * Pure helpers of the adv-inventory screens (no React), shared with the unit tests.
 */
import type { ISODate, PriceListEntry, PriceSlab, StockItem } from '@/lib/tally/types';

/** Draft slabs → stored slabs (From = previous Less Than; blank rates dropped). */
export function draftToSlabs(
  list: { lessThan: number | null; rate: number | null; disc: number | null }[],
): PriceSlab[] {
  const out: PriceSlab[] = [];
  let from = 0;
  for (const s of list) {
    if (s.rate === null || s.rate <= 0) {
      if (s.lessThan !== null) from = s.lessThan;
      continue;
    }
    const slab: PriceSlab = { rate: s.rate };
    if (from) slab.fromQty = from;
    if (s.lessThan !== null && s.lessThan > from) slab.lessThanQty = s.lessThan;
    if (s.disc) slab.discount = s.disc;
    out.push(slab);
    if (s.lessThan !== null) from = s.lessThan;
  }
  return out;
}

/** Item price list with the entry for (level, from) replaced (null slabs → removed). */
export function withPriceList(
  item: StockItem,
  level: string,
  from: ISODate,
  slabs: PriceSlab[] | null,
): PriceListEntry[] {
  const rest = (item.priceList ?? []).filter(
    (p) => !(p.level.toLowerCase() === level.toLowerCase() && p.from === from),
  );
  if (slabs && slabs.length) rest.push({ level, from, slabs });
  return rest.sort((a, b) => a.level.localeCompare(b.level) || a.from.localeCompare(b.from));
}
